'use strict';
// Your friends: people you have added once. While both offices are open there is a direct line between the two (link.js), and over it goes only: your name, which of your floors they can walk into, and them asking to come in.
// - Everybody has a friend code. Whoever types yours knocks (Door), and you say yes or no. After that the two of you share a secret nobody else knows, and the code is not needed again.
// - A friend can walk into every floor you made, unless you close it to friends or have taken them off it. Then they get what anybody on the floor gets: a copy of the project and a view of the agents there.
// - What comes from friends is information: checked and cut to size here, shown as text, never run.
const fs = require('fs'), path = require('path'), { randomBytes, createHash, createECDH } = require('crypto'), { Link, Door, Mail, codeOf, secretOf, printOf } = require('./link.js');
const MAX = 30, MIN = 60e3, DAY = 864e5, id8 = () => randomBytes(8).toString('hex'), okId = id => typeof id === 'string' && /^[0-9a-f]{16}$/.test(id), okN = n => typeof n === 'string' && /^[0-9a-f]{16}$/.test(n);
const line = (s, n) => String(s ?? '').replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n), tagOf = secret => createHash('sha256').update('agent-office tag').update(secret).digest('hex').slice(0, 20);

class Friends {
  // dir, house, tell(state), say(text), out(id, text for the wire), page(what to do about a connection)
  constructor(o) {
    Object.assign(this, o); this.file = path.join(o.dir, 'friends.json'); this.mail ||= new Mail(o.fetch); this.L = new Map(); this.doors = new Map(); this.asking = []; this.waits = new Map(); this.house.friends = this;
    try { this.d = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (this.d.v !== 1 || !okId(this.d.me?.id) || !this.d.list) this.d = null; } catch { this.d = null; } this.d ||= { v: 1, me: { id: id8(), name: '' }, door: null, list: {}, out: [], refused: [] };
  }
  get id() { return this.has() ? this.d.me.id : null; }   // floors are only told who you are when you have friends at all
  has(id) { return id === undefined ? Object.keys(this.d.list).length > 0 : Object.hasOwn(this.d.list, id); }
  save() { const f = this.file + '.new'; try { fs.writeFileSync(f, JSON.stringify(this.d), { mode: 0o600 }); fs.renameSync(f, this.file); } catch (e) { console.error('friends:', e.message); } }
  start() { if (this.live) return; this.live = true; this.d.out = this.d.out.filter(x => Date.now() - x.t < 30 * DAY); for (const f of Object.values(this.d.list)) this.line(f); this.myDoor(); for (const x of this.d.out) this.knockAt(x); this.push(); }
  stop() { this.live = false; for (const p of this.L.values()) p.link.stop(); this.L.clear(); for (const x of this.doors.values()) x.stop(); this.doors.clear(); this.door?.stop(); this.door = null; }
  push() { this.pt ||= setTimeout(() => { this.pt = null; this.tell(this.state()); }, 60); }
  state() {
    const d = this.d; return { name: d.me.name, home: this.house.home(), code: d.door ? codeOf(this.mine(), 'AF') : null, asking: this.asking.map(a => ({ id: a.id, name: a.name, again: a.again })), out: d.out.map(x => ({ n: x.n, st: this.doors.get(x.n)?.st || 'finding' })),
      list: Object.values(d.list).map(f => { const p = this.L.get(f.id); return { id: f.id, name: f.name, online: !!p?.up, st: p?.st || 'finding', floors: (p?.up ? p.floors : []).map(x => ({ ...x, at: this.house.at(x.id)?.d.me.id || null })) }; }).sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)) };
  }

  // ---- your friend code: a door that stays open as long as your office is
  mine() { const e = createECDH('prime256v1'); e.setPrivateKey(Buffer.from(this.d.door.priv, 'hex')); return printOf(e.getPublicKey()); }
  myDoor() { if (!this.live || !this.d.door || this.door) return; this.door = new Door({ secret: this.mine(), me: this.d.me.id, role: 'host', name: '', priv: this.d.door.priv, mail: this.mail, fetch: this.fetch, state: () => { }, got: m => this.knock(m) }); this.door.start(); }
  open() { if (!this.d.door) this.fresh(); return { ok: true, code: codeOf(this.mine(), 'AF') }; }
  // a new code: the old one stops working, friends stay friends
  fresh() { const e = createECDH('prime256v1'); e.generateKeys(); this.door?.stop(); this.door = null; this.asking = []; this.d.refused = []; this.d.door = { priv: e.getPrivateKey('hex').padStart(64, '0') }; this.save(); this.myDoor(); this.push(); }
  name(n) { n = line(n, 30); if (!n) return { ok: false, why: 'Type your name first, so your friends know who you are.' }; if (n !== this.d.me.name) { this.d.me.name = n; this.save(); for (const p of this.L.values()) this.hi(p); this.push(); } return { ok: true }; }
  knock({ id, name, pk, old }) {
    const f = this.d.list[id]; if (old || !pk || id === this.d.me.id || this.d.refused.includes(id)) return; if (f) { if (f.pk === pk) { if (Date.now() - (this.again || 0) > 5000) { this.again = Date.now(); this.answer(id); } return; } if (Date.now() - f.t < 10 * MIN) return; }   // they are coming back for the answer, or you have only just added each other
    if (!this.asking.some(a => a.id === id) && this.asking.length < 12) { this.asking.push({ id, name: line(name, 30) || 'Someone', pk, again: !!f }); this.push(); } this.door.wait(id);
  }
  answer(id) { this.door?.open(id, { id: this.d.me.id, name: this.d.me.name }); }
  yes({ id, yes }) {
    const a = this.asking.find(x => x.id === id); if (!a) return { ok: true }; this.asking = this.asking.filter(x => x !== a); this.push(); if (!yes) { this.d.refused = [...this.d.refused, id].slice(-100); this.save(); return { ok: true }; }
    if (!this.d.me.name) { this.asking.push(a); this.push(); return { ok: false, why: 'Type your name first, so your friends know who you are.' }; }
    if (!this.d.list[id] && Object.keys(this.d.list).length >= MAX) return { ok: false, why: `You can have ${MAX} friends here. Remove one first.` }; const key = this.door?.key(a.pk, id, this.d.me.id); if (!key) return { ok: false, why: 'That did not work. Ask them to add you again.' };
    this.befriend({ id, name: a.name, key, by: this.d.me.id, pk: a.pk }); this.answer(id); return { ok: true };
  }

  // ---- adding somebody by their code
  add({ code, name }) {
    const n = this.name(name || this.d.me.name); if (!n.ok) return n; const k = secretOf(code, 'AF'); if (!k) return { ok: false, why: secretOf(code) ? 'That is the code of a floor, not of a person. Use it under “Join with a code” in the lift.' : 'That code is not right. Copy it again, all of it, from AF- to the end.' }; if (this.d.door && this.mine().equals(k)) return { ok: false, why: 'That is your own code. Your friend has to type it, or you type theirs.' };
    const secret = k.toString('hex'); if (this.d.out.some(x => x.secret === secret)) return { ok: true }; if (this.d.out.length >= 12) return { ok: false, why: 'You are already waiting for many answers. Cancel one first.' }; const x = { n: id8(), secret, t: Date.now() }; this.d.out.push(x); this.save(); this.knockAt(x); this.push(); return { ok: true };
  }
  knockAt(x) {
    if (!this.live || this.doors.has(x.n)) return; const door = new Door({ secret: Buffer.from(x.secret, 'hex'), pin: true, me: this.d.me.id, role: 'guest', name: this.d.me.name, priv: x.priv, mail: this.mail, fetch: this.fetch, state: s => { door.st = s.st; this.push(); }, got: m => { if (m.k !== 'in') return; const name = line(m.name, 30) || 'Your friend'; this.cancel(x.n); this.asking = this.asking.filter(a => a.id !== m.id); if (!this.d.list[m.id] && Object.keys(this.d.list).length >= MAX) return; this.befriend({ id: m.id, name, key: m.key, by: m.id }); this.say(`You and ${name} are friends now.`); } });
    this.doors.set(x.n, door); if (!x.priv) { x.priv = door.priv; this.save(); } door.start();
  }
  cancel(n) { this.doors.get(n)?.stop(); this.doors.delete(n); this.d.out = this.d.out.filter(x => x.n !== n); this.save(); this.push(); return { ok: true }; }
  // two people who say yes to each other at the same moment have two secrets: both take the one from the same side. Otherwise the newest counts
  befriend(f) { const was = this.d.list[f.id]; if (was && Date.now() - was.t < 10 * MIN && was.by < f.by) return; if (was) this.unline(f.id); this.d.list[f.id] = { ...f, t: Date.now() }; this.d.refused = this.d.refused.filter(x => x !== f.id); this.save(); if (this.live) this.line(this.d.list[f.id]); for (const r of this.house.rooms) r.iam(); this.push(); }
  remove(id) { const p = this.L.get(id); if (!this.d.list[id]) return { ok: true }; if (p?.up) this.send(p, { k: 'bye' }); delete this.d.list[id]; this.save(); setTimeout(() => { if (!this.d.list[id]) this.unline(id); }, p?.up ? 300 : 0); this.push(); return { ok: true }; }

  // ---- the line with each of them
  line(f) {
    if (this.L.has(f.id)) return; const p = { id: f.id, f, up: false, st: 'finding', floors: [], told: null, asks: [] }; this.L.set(f.id, p);
    p.link = new Link({ secret: Buffer.from(f.key, 'hex'), me: this.d.me.id, role: this.d.me.id < f.id ? 'host' : 'guest', mail: this.mail, fetch: this.fetch, steps: [45e3], others: () => [...this.L.values()].filter(x => !x.up).length, hello: () => ({ v: 1 }), page: m => this.page({ ...m, id: f.id, bare: true }),
      state: s => { if (this.L.get(f.id) !== p) return; const up = s.st === 'up', was = p.up; p.st = s.st; p.up = up; if (up && !was) { p.told = null; this.hi(p); this.tell1(p); } else if (!up && was) { p.floors = []; this.fail(p.id); } this.push(); this.hooks?.(); } }); p.link.start();
  }
  unline(id) { const p = this.L.get(id); if (!p) return; this.L.delete(id); this.fail(id); p.link.stop(); this.push(); }
  get up() { for (const p of this.L.values()) if (p.up) return true; return false; }
  send(p, m) { if (p?.up) this.out(p.id, JSON.stringify(m)); return !!p?.up; }
  hi(p) { this.send(p, { k: 'hi', v: 1, name: this.d.me.name, ...(this.d.door ? { tag: tagOf(this.mine()) } : {}) }); }
  // which of your floors they can walk into, whenever that changes
  tell1(p) { if (!p.up) return; const list = this.house.offers(p.id), k = JSON.stringify(list); if (k !== p.told) { p.told = k; this.send(p, { k: 'floors', list }); } }
  tick() { for (const p of this.L.values()) this.tell1(p); this.push(); }
  got(id, raw) {
    const p = this.L.get(id); if (!p?.up || typeof raw !== 'string' || raw.length > 20000) return; let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.k === 'hi') { const n = line(m.name, 30); if (n && n !== p.f.name) { p.f.name = n; this.save(); } for (const x of typeof m.tag === 'string' ? this.d.out.filter(x => tagOf(Buffer.from(x.secret, 'hex')) === m.tag) : []) this.cancel(x.n); this.push(); }   // you had each typed the other's code
    else if (m.k === 'floors') { p.floors = (Array.isArray(m.list) ? m.list : []).slice(0, 8).filter(x => x && okId(x.id)).map(x => ({ id: x.id, name: line(x.name, 60) || 'Shared floor', n: Number.isInteger(x.n) && x.n > 0 && x.n < 10 ? x.n : 1, full: !!x.full })); this.push(); }
    else if (m.k === 'come' && okN(m.n)) { const now = Date.now(); p.asks = p.asks.filter(t => now - t < 10 * MIN); if (p.asks.push(now) > 20) return; const r = okId(m.floor) && okId(m.me) ? this.house.enter({ friend: id, floor: m.floor, id: m.me, name: p.f.name }) : { ok: false, why: 'That did not work.' }; this.send(p, { k: r.ok ? 'in' : 'no', n: m.n, r }); }
    else if ((m.k === 'in' || m.k === 'no') && okN(m.n)) { const w = this.waits.get(m.n); if (w?.id !== id) return; this.waits.delete(m.n); w.done(m.k === 'in' && m.r && typeof m.r === 'object' ? { ...m.r, ok: true } : { ok: false, why: line(m.r?.why, 200) || 'You cannot go there right now.' }); }
    else if (m.k === 'bye') { delete this.d.list[id]; this.save(); this.unline(id); this.say(`You and ${p.f.name} are no longer friends here.`); }
  }
  fail(id) { for (const [n, w] of this.waits) if (w.id === id) { this.waits.delete(n); w.done({ ok: false, why: 'The connection was lost. Try again in a moment.' }); } }
  // knock at a friend's floor: their office answers by itself
  come(id, floor, me) { const p = this.L.get(id); if (!p?.up) return Promise.resolve({ ok: false, why: `${this.d.list[id]?.name || 'Your friend'} is not online right now.` }); return new Promise(done => { const n = id8(), t = setTimeout(() => { if (this.waits.delete(n)) done({ ok: false, why: `${p.f.name}’s office did not answer. Try again in a moment.` }); }, 15000); this.waits.set(n, { id, done: r => { clearTimeout(t); done(r); } }); this.send(p, { k: 'come', n, floor, me }); }); }
  signal(m) { for (const p of [...this.L.values()]) if (!m.id || m.id === p.id) p.link.signal(m); }
  // what the page asks for
  do(x) { const f = { open: () => this.open(), code: () => { this.fresh(); return { ok: true }; }, name: () => this.name(x.name), add: () => this.add(x), yes: () => this.yes(x), cancel: () => this.cancel(x.n), remove: () => this.remove(String(x.id)) }; return Object.hasOwn(f, x?.do) ? f[x.do]() : null; }
}
module.exports = { Friends };
