'use strict';
// How the offices of a floor find each other. Every two of them talk directly to one another (WebRTC, in game/net.js); this file only passes the few notes needed to set that up.
// - The invite code is a random secret. Whoever has it can knock at the door of the floor (Door), and the host decides who comes in.
// - Once somebody is let in, every two people have a secret of their own (Link), and both make the same key and the same meeting place from it.
// - The notes go through ntfy.sh, a public message service, because two home computers cannot reach each other without having met somewhere first.
//   Every note is locked with the key (AES-256-GCM), so the service sees that something was passed on and from which internet address, but not what it says.
// - A friend code is a door that stays open: it is made from the key of its owner, so nobody else can answer in their place, not even somebody who has seen the code.
// - Nothing is contacted until you invite a friend, join one or open the friends page.
const { hkdfSync, createCipheriv, createDecipheriv, createHash, createECDH, randomBytes } = require('crypto'), zlib = require('zlib');
const POST = process.env.AGENT_OFFICE_POST || 'https://ntfy.sh', ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', MIN = 60e3;

// ---- invite codes: 16 random bytes and a check, in letters that cannot be mixed up
// AO: the code of one floor. AF: the code of a person. Each has a check of its own, so one is not taken for the other
const sum = (b, kind) => createHash('sha256').update(kind === 'AF' ? 'agent-office friend code' : 'agent-office code').update(b).digest().subarray(0, 2);
function codeOf(secret, kind = 'AO') { const b = Buffer.concat([secret, sum(secret, kind)]); let n = 0n, s = ''; for (const x of b) n = n << 8n | BigInt(x); for (let i = 0; i < 29; i++) { s = ABC[Number(n & 31n)] + s; n >>= 5n; } return kind + '-' + s.match(/.{1,5}/g).join('-'); }
function secretOf(code, kind = 'AO') {
  let s = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (s.length === 31 && s.startsWith(kind)) s = s.slice(2); if (s.length !== 29 || [...s].some(c => !ABC.includes(c))) return null;
  let n = 0n; for (const c of s) n = n << 5n | BigInt(ABC.indexOf(c)); if (n >> 144n) return null; const b = Buffer.alloc(18); for (let i = 17; i >= 0; i--) { b[i] = Number(n & 255n); n >>= 8n; } const k = b.subarray(0, 16); return sum(k, kind).equals(b.subarray(16)) ? Buffer.from(k) : null;
}
// what the friend code of somebody with this key looks like inside
const printOf = pk => createHash('sha256').update('agent-office friend').update(pk).digest().subarray(0, 16);
const derive = (secret, what, n) => Buffer.from(hkdfSync('sha256', secret, 'agent-office shared floor v1', what, n));

// One connection to the message service for all the places this office listens to, because the service allows only a limited number of connections.
// When a place is added, a new connection is opened first and the old one is closed after that, so nothing is missed in between.
class Mail {
  constructor(f) { this.f = f || fetch; this.L = new Map(); this.links = new Set(); this.on = new Set(); this.cur = this.next = null; this.wait = 0; }
  add(place, x) { this.L.set(place, x); this.soon(); }
  drop(place, x) { if (this.L.get(place) !== x) return; this.L.delete(place); this.on.delete(place); this.soon(); }
  soon() { clearTimeout(this.nt); this.nt = setTimeout(() => this.renew(), 60); }
  renew() {
    clearTimeout(this.again); this.again = null; const P = [...this.L.keys()].slice(0, 140), end = c => { if (c) { c.dead = true; c.ac.abort(); } }; end(this.next); this.next = null; if (!P.length) { end(this.cur); this.cur = null; return; }
    if (this.cur && this.cur.P.size - P.length < 8 && P.every(p => this.cur.P.has(p) && this.on.has(p))) return; this.run(this.next = { P: new Set(P), ac: new AbortController() });
  }
  async run(c) {
    let quiet, why = ''; const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => c.ac.abort(), c === this.cur ? 2.5 * MIN : 15e3); };   // one that does not even open is given up much sooner
    try {
      alive(); const r = await this.f(`${POST}/${[...c.P].join(',')}/json`, { signal: c.ac.signal, headers: { 'user-agent': 'agent-office' } }); if (!r.ok) throw new Error(r.status === 429 ? 'busy' : 'answer ' + r.status);
      let rest = ''; const dec = new TextDecoder();
      for await (const b of r.body) { alive(); rest += dec.decode(b, { stream: true }); const L = rest.split('\n'); rest = L.pop(); if (rest.length > 20000) throw new Error('too long'); for (const l of L) { let j; try { j = JSON.parse(l); } catch { continue; } if (j.event === 'open') { this.opened(c); alive(); } else if (j.event === 'message') this.L.get(j.topic)?.line(j); } }
    } catch (e) { why = e.message; } finally { clearTimeout(quiet); } if (!c.dead) this.closed(c, why);
  }
  opened(c) { if (c.dead || c !== this.next) return; const old = this.cur; this.cur = c; this.next = null; this.wait = 0; if (old) { old.dead = true; old.ac.abort(); } for (const p of c.P) if (!this.on.has(p) && this.L.has(p)) { this.on.add(p); this.L.get(p).state('there'); } }
  closed(c, why) { if (c === this.cur) { this.cur = null; this.on.clear(); } else if (c === this.next) this.next = null; else return; for (const [p, x] of this.L) if (!this.on.has(p)) x.state('away', why); if (!this.next && !this.again) this.again = setTimeout(() => this.renew(), this.wait = Math.min(2 * MIN, (this.wait || 2000) * 1.8)); }
}

class Finder {
  // got(note) for every note from the other side, state(word) as the meeting place comes and goes
  constructor({ secret, me, role, got, state, mail, fetch: f }) { this.mail = mail || new Mail(f); this.key = derive(secret, 'key', 32); this.place = 'ao' + derive(secret, 'place', 20).toString('hex'); this.me = me; this.role = role; this.got = got; this.state = state; this.seen = new Set(); this.sent = []; }
  start() { if (this.on) return; this.on = true; this.mail.add(this.place, this); }
  stop() { this.on = false; this.mail.drop(this.place, this); }
  lock(o) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key, iv), z = zlib.deflateRawSync(Buffer.from(JSON.stringify(o)), { level: 9 }); return Buffer.concat([iv, c.update(z), c.final(), c.getAuthTag()]).toString('base64url'); }
  unlock(s) { try { const b = Buffer.from(String(s), 'base64url'); if (b.length < 30 || b.length > 6000) return null; const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return JSON.parse(zlib.inflateRawSync(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]), { maxOutputLength: 200000 }).toString('utf8')); } catch { return null; } }
  line(j) {
    if (!this.on) return; const m = this.unlock(j.message); if (!m || m.f === this.me || m.r === this.role || (m.to && m.to !== this.me) || typeof m.k !== 'string' || this.seen.has(m.i)) return; this.seen.add(m.i); if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value); this.got(m);
  }
  async say(k, d = {}, to) {
    if (!this.on) return false; const now = Date.now(); this.sent = this.sent.filter(t => now - t < 10 * MIN); if (this.sent.length > 25) return false; this.sent.push(now);   // the service allows a limited number of notes a day
    try { const r = await this.mail.f(`${POST}/${this.place}`, { method: 'POST', body: this.lock({ i: randomBytes(9).toString('base64url'), f: this.me, r: this.role, k, d, to }), headers: { Cache: 'no', Firebase: 'no', 'user-agent': 'agent-office' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('answer ' + r.status); return true; } catch (e) { if (this.on) this.state('away', e.message); return false; }
  }
}

// Keeps trying until both are there. The page does the connecting: up({k:'call'|'answer'|'offer', ...}) tells it what to do.
class Link {
  constructor({ secret, me, role, hello, page, state, others, mail, steps, fetch }) { Object.assign(this, { role, hello, page, others }); this.steps = steps || [25e3, MIN, 3 * MIN]; this.tell = state; this.up = false; this.tries = 0; this.make = secret => new Finder({ secret, me, role, mail, fetch, got: m => this.got(m), state: (s, why) => { this.there = s === 'there'; if (s === 'there') this.call(); this.show(why); } }); this.finder = this.make(secret); }
  start() { this.finder.start(); this.show(); }
  stop() { this.done = true; clearTimeout(this.timer); this.finder.mail.links.delete(this); this.finder.stop(); this.page({ k: 'hangup' }); }
  show(why) { this.tell({ st: this.up ? 'up' : !this.there ? 'finding' : this.tries > 2 ? 'blocked' : 'alone', why: why || '' }); }
  // say that we are here, then less and less often. Everybody this office is looking for counts, on all floors and on the friends list, because the service allows a limited number of notes a day
  looking() { let n = 0; for (const l of this.finder.mail.links) if (!l.up) n++; return Math.max(1, n, this.others?.() || 1); }
  call() { if (this.done || this.up) return; this.finder.mail.links.add(this); clearTimeout(this.timer); this.finder.say('hello', this.hello()); this.n = (this.n || 0) + 1; this.timer = setTimeout(() => this.call(), this.steps[this.n - 1] || 15 * MIN * this.looking()); }   // whoever comes later says hello first, so with more people it is enough to repeat it less often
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
  // pin (guest): the code is somebody's friend code, so the answer has to come from the owner of the key it was made from.
  constructor({ secret, me, role, name, priv, got, state, mail, pin, fetch }) {
    Object.assign(this, { secret, me, role, got, pin }); this.name = name; this.tell = state; this.ec = createECDH('prime256v1'); if (priv) this.ec.setPrivateKey(Buffer.from(priv, 'hex')); else this.ec.generateKeys(); this.there = false; this.n = 0;
    this.finder = new Finder({ secret, me, role, mail, fetch, got: m => this.note(m), state: (s, why) => { this.there = s === 'there'; if (this.there) this.knock(); this.show(why); } });
  }
  get priv() { return this.ec.getPrivateKey('hex'); }
  start() { this.finder.start(); this.show(); }
  stop() { this.done = true; clearTimeout(this.timer); this.finder.stop(); }
  show(why) { this.tell({ st: this.waiting ? 'waiting' : this.there ? 'alone' : 'finding', why: why || '' }); }
  knock() { if (this.done) return; clearTimeout(this.timer); this.finder.say('hello', { name: this.name, v: 1, n: 2, ...(this.role === 'guest' ? { pk: this.ec.getPublicKey('base64url'), } : {}) }); if (this.role === 'guest') this.timer = setTimeout(() => this.knock(), [25e3, MIN, 3 * MIN][this.n++] || 15 * MIN); }
  note(m) {
    const d = m.d || {}; if (this.role === 'host') { if ((m.k === 'hello' || m.k === 'here') && /^[0-9a-f]{16}$/.test(m.f)) this.got({ id: m.f, name: d.name, pk: typeof d.pk === 'string' && d.pk.length < 100 ? d.pk : '', old: !(d.n >= 2) }); return; }
    if (m.k === 'hello') { if (d.n >= 2) this.knock(); else this.got({ k: 'old' }); } else if (m.k === 'wait') { if (!this.waiting) { this.waiting = true; this.show(); } this.got({ k: 'wait' }); }
    else if (m.k === 'in' && m.to === this.me && /^[0-9a-f]{16}$/.test(d.id)) { if (this.pin && !printOf(Buffer.from(String(d.pk), 'base64url')).equals(this.secret)) return; const key = this.key(d.pk, this.me, d.id); if (key) this.got({ k: 'in', id: d.id, name: d.name, you: d.you, seat: d.seat, key }); }
  }
  key(pk, guest, host) { try { return Buffer.from(hkdfSync('sha256', this.ec.computeSecret(Buffer.from(String(pk), 'base64url')), this.secret, `agent-office pair ${guest} ${host}`, 16)).toString('hex'); } catch { return null; } }
  wait(id) { this.finder.say('wait', {}, id); }
  open(id, d) { return this.finder.say('in', { ...d, pk: this.ec.getPublicKey('base64url') }, id); }
}
module.exports = { Link, Door, Finder, Mail, codeOf, secretOf, printOf };
