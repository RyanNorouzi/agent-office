'use strict';
// How the offices of a floor find each other. Every two of them talk directly to one another (WebRTC, in game/net.js); this file only passes the few notes needed to set that up.
// - The invite code is a random secret. Whoever has it can knock at the door of the floor (Door), and the host decides who comes in.
// - Once somebody is let in, every two people have a secret of their own (Link), and both make the same key and the same meeting place from it.
// - The notes go through ntfy.sh, a public message service, because two home computers cannot reach each other without having met somewhere first.
//   Every note is locked with the key (AES-256-GCM), so the service sees that something was passed on and from which internet address, but not what it says.
// - Nothing is contacted until you invite a friend or join one.
const { hkdfSync, createCipheriv, createDecipheriv, createHash, createECDH, randomBytes } = require('crypto'), zlib = require('zlib');
const POST = process.env.AGENT_OFFICE_POST || 'https://ntfy.sh', ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', MIN = 60e3;

// ---- invite codes: 16 random bytes and a check, in letters that cannot be mixed up
const sum = b => createHash('sha256').update('agent-office code').update(b).digest().subarray(0, 2);
function codeOf(secret) { const b = Buffer.concat([secret, sum(secret)]); let n = 0n, s = ''; for (const x of b) n = n << 8n | BigInt(x); for (let i = 0; i < 29; i++) { s = ABC[Number(n & 31n)] + s; n >>= 5n; } return 'AO-' + s.match(/.{1,5}/g).join('-'); }
function secretOf(code) {
  let s = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (s.length === 31 && s.startsWith('AO')) s = s.slice(2); if (s.length !== 29 || [...s].some(c => !ABC.includes(c))) return null;
  let n = 0n; for (const c of s) n = n << 5n | BigInt(ABC.indexOf(c)); if (n >> 144n) return null; const b = Buffer.alloc(18); for (let i = 17; i >= 0; i--) { b[i] = Number(n & 255n); n >>= 8n; } const k = b.subarray(0, 16); return sum(k).equals(b.subarray(16)) ? Buffer.from(k) : null;
}
const derive = (secret, what, n) => Buffer.from(hkdfSync('sha256', secret, 'agent-office shared floor v1', what, n));

class Finder {
  // got(note) for every note from the other side, state(word) as the meeting place comes and goes
  constructor({ secret, me, role, got, state, fetch: f }) { this.key = derive(secret, 'key', 32); this.place = 'ao' + derive(secret, 'place', 20).toString('hex'); this.me = me; this.role = role; this.got = got; this.state = state; this.f = f || fetch; this.seen = new Set(); this.sent = []; }
  start() { if (this.on) return; this.on = true; this.run(); }
  stop() { this.on = false; this.ac?.abort(); clearTimeout(this.again); }
  lock(o) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key, iv), z = zlib.deflateRawSync(Buffer.from(JSON.stringify(o)), { level: 9 }); return Buffer.concat([iv, c.update(z), c.final(), c.getAuthTag()]).toString('base64url'); }
  unlock(s) { try { const b = Buffer.from(String(s), 'base64url'); if (b.length < 30 || b.length > 6000) return null; const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return JSON.parse(zlib.inflateRawSync(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]), { maxOutputLength: 200000 }).toString('utf8')); } catch { return null; } }
  async run() {
    while (this.on) {
      const ac = this.ac = new AbortController(); let quiet; const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => ac.abort(), 2.5 * MIN); };
      try {
        alive(); const r = await this.f(`${POST}/${this.place}/json`, { signal: ac.signal, headers: { 'user-agent': 'agent-office' } }); if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'answer ' + r.status);
        let rest = ''; const dec = new TextDecoder();
        for await (const b of r.body) { alive(); rest += dec.decode(b, { stream: true }); const L = rest.split('\n'); rest = L.pop(); if (rest.length > 20000) throw new Error('too long'); for (const l of L) this.line(l); }
      } catch (e) { if (this.on) this.state('away', e.message); } finally { clearTimeout(quiet); }
      if (this.on) await new Promise(r => { this.again = setTimeout(r, this.wait = Math.min(2 * MIN, (this.wait || 2000) * 1.8)); });
    }
  }
  line(l) {
    let j; try { j = JSON.parse(l); } catch { return; } if (j.event === 'open') { this.wait = 0; return this.state('there'); } if (j.event !== 'message') return;
    const m = this.unlock(j.message); if (!m || m.f === this.me || m.r === this.role || (m.to && m.to !== this.me) || typeof m.k !== 'string' || this.seen.has(m.i)) return; this.seen.add(m.i); if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value); this.got(m);
  }
  async say(k, d = {}, to) {
    if (!this.on) return false; const now = Date.now(); this.sent = this.sent.filter(t => now - t < 10 * MIN); if (this.sent.length > 25) return false; this.sent.push(now);   // the service allows a limited number of notes a day
    try { const r = await this.f(`${POST}/${this.place}`, { method: 'POST', body: this.lock({ i: randomBytes(9).toString('base64url'), f: this.me, r: this.role, k, d, to }), headers: { Cache: 'no', Firebase: 'no', 'user-agent': 'agent-office' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('answer ' + r.status); return true; } catch (e) { if (this.on) this.state('away', e.message); return false; }
  }
}

// Keeps trying until both are there. The page does the connecting: up({k:'call'|'answer'|'offer', ...}) tells it what to do.
class Link {
  constructor({ secret, me, role, hello, page, state, others, fetch }) { Object.assign(this, { role, hello, page, others }); this.tell = state; this.up = false; this.tries = 0; this.make = secret => new Finder({ secret, me, role, fetch, got: m => this.got(m), state: (s, why) => { this.there = s === 'there'; if (s === 'there') this.call(); this.show(why); } }); this.finder = this.make(secret); }
  start() { this.finder.start(); this.show(); }
  stop() { this.done = true; clearTimeout(this.timer); this.finder.stop(); this.page({ k: 'hangup' }); }
  show(why) { this.tell({ st: this.up ? 'up' : !this.there ? 'finding' : this.tries > 2 ? 'blocked' : 'alone', why: why || '' }); }
  // say that we are here, then less and less often
  call() { if (this.done || this.up) return; clearTimeout(this.timer); this.finder.say('hello', this.hello()); this.n = (this.n || 0) + 1; this.timer = setTimeout(() => this.call(), [25e3, MIN, 3 * MIN][this.n - 1] || 15 * MIN * Math.max(1, this.others?.() || 1)); }   // whoever comes later says hello first, so with more people it is enough to repeat it less often
  got(m) {
    const d = m.d || {}; if (m.k === 'hello' || m.k === 'here') {
      if (this.role === 'guest') { if (m.k === 'hello') this.finder.say('here', this.hello()); return; }
      this.invite();
    }
    else if (m.k === 'offer' && this.role === 'guest') { this.page({ k: 'offer', s: d.s, sdp: d.sdp }); this.watch(); }
    else if (m.k === 'answer' && this.role === 'host') this.page({ k: 'answer', s: d.s, sdp: d.sdp });
  }
  invite() { const now = Date.now(); if (now - (this.askedAt || 0) < 4000) return; this.askedAt = now; this.up = false; this.page({ k: 'call', s: this.s = randomBytes(6).toString('hex') }); this.watch(); }
  watch() { clearTimeout(this.w); this.w = setTimeout(() => { if (!this.up && !this.done) { this.tries++; this.n = 0; this.show(); this.call(); } }, 30e3); }
  // from the page: something to pass on, or how the connection is
  signal(m) { if (m.k === 'offer' || m.k === 'answer') return this.finder.say(m.k, { s: m.s, sdp: m.sdp }); if (m.k === 'up') { this.up = true; this.tries = 0; this.n = 0; clearTimeout(this.timer); clearTimeout(this.w); this.show(); } else if (m.k === 'down') { if (!this.up && !m.force) return; this.up = false; this.n = 0; this.show(); clearTimeout(this.timer); this.timer = setTimeout(() => this.call(), 1500); } }
}

// The door: people with the invite code knock here. Nothing about the floor passes through it, only a name and what is needed to agree on a key for the two of them.
// That key is made on both sides (ECDH) and never sent, so somebody else who has seen the code cannot read it from the notes.
class Door {
  // host: got({ id, name, pk, old }) when somebody knocks. guest: got({ k: 'wait' | 'in' | 'old', ... }) with the answer
  constructor({ secret, me, role, name, priv, got, state, fetch }) {
    Object.assign(this, { secret, me, role, got }); this.name = name; this.tell = state; this.ec = createECDH('prime256v1'); if (priv) this.ec.setPrivateKey(Buffer.from(priv, 'hex')); else this.ec.generateKeys(); this.there = false; this.n = 0;
    this.finder = new Finder({ secret, me, role, fetch, got: m => this.note(m), state: (s, why) => { this.there = s === 'there'; if (this.there) this.knock(); this.show(why); } });
  }
  get priv() { return this.ec.getPrivateKey('hex'); }
  start() { this.finder.start(); this.show(); }
  stop() { this.done = true; clearTimeout(this.timer); this.finder.stop(); }
  show(why) { this.tell({ st: this.waiting ? 'waiting' : this.there ? 'alone' : 'finding', why: why || '' }); }
  knock() { if (this.done) return; clearTimeout(this.timer); this.finder.say('hello', { name: this.name, v: 1, n: 2, ...(this.role === 'guest' ? { pk: this.ec.getPublicKey('base64url') } : {}) }); if (this.role === 'guest') this.timer = setTimeout(() => this.knock(), [25e3, MIN, 3 * MIN][this.n++] || 15 * MIN); }
  note(m) {
    const d = m.d || {}; if (this.role === 'host') { if ((m.k === 'hello' || m.k === 'here') && /^[0-9a-f]{16}$/.test(m.f)) this.got({ id: m.f, name: d.name, pk: typeof d.pk === 'string' && d.pk.length < 100 ? d.pk : '', old: !(d.n >= 2) }); return; }
    if (m.k === 'hello') { if (d.n >= 2) this.knock(); else this.got({ k: 'old' }); } else if (m.k === 'wait') { if (!this.waiting) { this.waiting = true; this.show(); } this.got({ k: 'wait' }); }
    else if (m.k === 'in' && m.to === this.me && /^[0-9a-f]{16}$/.test(d.id)) { const key = this.key(d.pk, this.me, d.id); if (key) this.got({ k: 'in', id: d.id, name: d.name, you: d.you, seat: d.seat, key }); }
  }
  key(pk, guest, host) { try { return Buffer.from(hkdfSync('sha256', this.ec.computeSecret(Buffer.from(String(pk), 'base64url')), this.secret, `agent-office pair ${guest} ${host}`, 16)).toString('hex'); } catch { return null; } }
  wait(id) { this.finder.say('wait', {}, id); }
  open(id, d) { return this.finder.say('in', { ...d, pk: this.ec.getPublicKey('base64url') }, id); }
}
module.exports = { Link, Door, Finder, codeOf, secretOf };
