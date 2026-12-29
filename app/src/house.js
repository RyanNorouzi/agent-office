'use strict';
// All shared floors of this office: your own and those of friends you visit. They all stay connected; the game shows one of them at a time (cur).
const fs = require('fs'), path = require('path'), { randomBytes } = require('crypto'), { Room } = require('./room.js'), { Mail } = require('./link.js'), { git } = require('./share.js');
const MAX = 8, FILE = /^shared-floor(-[0-9a-f]{16})?\.json$/, id8 = () => randomBytes(8).toString('hex'), norm = p => path.resolve(String(p)).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase(), within = (a, b) => norm(a) === norm(b) || norm(a).startsWith(norm(b) + '/');

class House {
  // like a Room: dir, out, page, ask, agents, sendTo, running, screen, hooks, changed. tell(state) gets the floor on show, with a list of all of them; say(text) is for things that happen on another one
  constructor(o) {
    this.o = o; this.dir = o.dir; this.mail = o.mail || new Mail(o.fetch); this.rooms = []; fs.mkdirSync(o.dir, { recursive: true });
    for (const f of fs.readdirSync(o.dir).filter(f => FILE.test(f)).sort()) { const r = this.room(f); if (r.d) this.rooms.push(r); } this.rooms = this.rooms.slice(0, MAX); this.show(this.latest() || this.blank());
  }
  room(file) {
    const o = this.o, here = () => this.cur === r, r = new Room({
      dir: o.dir, file, tmp: 'shared' + file.slice(12, -5), mail: this.mail, fetch: o.fetch, unit: o.unit, out: o.out, page: o.page, agents: o.agents, sendTo: o.sendTo, running: o.running, hooks: o.hooks, changed: o.changed, myFriendId: () => this.friends?.id, isFriend: id => !!this.friends?.has(id),
      elsewhere: a => this.rooms.some(x => x !== r && x.d && x.floorOf(a, o.agents())), tell: () => this.told(r), ask: (q, ms) => (here() ? o.ask(q, ms) : Promise.resolve(null)), screen: (what, x, id) => (here() ? o.screen(what, x, id) : what === 'peer' ? this.told(r) : what === 'open' ? { ok: false, why: 'Your user has another shared floor on show right now. The big screen of this one can be used when they are here.' } : undefined),
    }); return r;
  }
  // an empty one, to be made or joined
  blank() { return this.room(fs.existsSync(path.join(this.dir, 'shared-floor.json')) || this.rooms.some(r => r.file.endsWith('shared-floor.json')) ? `shared-floor-${id8()}.json` : 'shared-floor.json'); }
  latest() { return this.rooms.filter(r => r.d).sort((a, b) => (b.d.last || 0) - (a.d.last || 0))[0] || null; }
  show(r) { this.cur = r; this.o.current?.(r); }
  begin() { for (const r of this.rooms) if (r.d && !r.live) r.begin(); }
  halt() { for (const r of this.rooms) if (r.live) r.halt(); }
  get up() { return this.rooms.some(r => r.up); }

  // ---- what the game shows
  list() { return this.rooms.filter(r => r.d).map(r => ({ id: r.d.me.id, name: r.d.name, mine: r.host, open: r.host && r.d.open !== false, in: r.host || !!r.d.host, on: r.names(true), off: r.names(false).filter(n => !r.names(true).includes(n)), asking: r === this.cur ? 0 : r.asking.length + r.asks.length, who: r.asking[0]?.name || '', cur: r === this.cur })); }
  // floors of mine that are not on show, where two people see each other only through this office: the page keeps passing on their picture and where they walk
  relay() { return this.rooms.filter(r => r.host && r !== this.cur && r.P.size > 1).map(r => { const P = [...r.P.values()], up = P.filter(p => p.up), on = P.filter(p => p.screen).sort((a, b) => (b.screen.turn || 0) - (a.screen.turn || 0) || (b.id > a.id ? 1 : -1))[0]; return { from: on?.id || null, people: P.map(p => ({ id: p.id, old: !!p.q.old, sees: p.up ? [...p.sees] : null })), some: up.some(p => up.some(q => q !== p && !p.sees.has(q.id))) }; }).filter(g => g.some); }
  state() { const relay = this.relay(); return { ...this.cur.state(), floors: this.list(), ...(relay.length ? { relay } : {}) }; }
  told(r) {
    if (!this.cur) return; if (!r.d && this.rooms.includes(r)) this.gone(r); const k = JSON.stringify([this.list(), this.relay()]); if (r === this.cur || k !== this.lk) { this.lk = k; this.o.tell(this.state()); } this.friends?.tick();
  }
  // a floor you have left, or were taken off. If you were on it, the lift takes you home first, and only then is another one ready
  gone(r) { this.rooms = this.rooms.filter(x => x !== r); if (/-[0-9a-f]{16}$/.test(r.tmp)) fs.rmSync(r.tmp, { recursive: true, force: true }); if (r === this.cur) { clearTimeout(this.nx); this.nx = setTimeout(() => { if (this.cur === r && !r.d && this.latest()) this.go(this.latest().d.me.id); }, 2500); } else if (r.why) this.o.say?.(r.why); }
  go(key) {
    const r = this.rooms.find(x => x.d?.me.id === key), was = this.cur; if (!r) return { ok: false, why: 'That floor is no longer there.' }; if (r === was) return { ok: true, state: this.state() };
    if (was?.d && was.shown?.on) { this.o.screen('off'); was.show({ on: null }); } this.show(r); r.d.last = Date.now(); r.later(); this.o.changed?.(); this.lk = JSON.stringify([this.list(), this.relay()]); const state = this.state(); this.o.tell(state); for (const p of r.P.values()) if (p.screen) this.o.screen('peer', p.screen, p.id); return { ok: true, state };
  }
  // is this folder already part of a floor, or a floor's folder part of it?
  taken(dir) { return dir && this.rooms.find(r => r.d?.dir && (within(dir, r.d.dir) || within(r.d.dir, dir))); }
  async add(f) { if (this.rooms.length >= MAX) return { ok: false, why: `You can be on ${MAX} shared floors. Leave one first.` }; const r = this.cur.d ? this.blank() : this.cur, x = await f(r); if (!x.ok) return x; if (!this.rooms.includes(r)) this.rooms.push(r); if (r === this.cur) this.show(r); this.go(r.d.me.id); r.d.last = Date.now(); r.save(); this.o.changed?.(); this.o.tell(this.state()); this.friends?.tick(); return { ...x, key: r.d.me.id }; }
  create(x) { const t = this.taken(x?.dir); return t ? Promise.resolve({ ok: false, why: `This folder already belongs to your floor “${t.d.name}”. Pick another one, or take the lift there.` }) : this.add(async r => { const a = await r.create(x); if (a.ok) r.d.open = x.open !== false; return a; }); }
  join(x) { return this.inFloor(x?.dir) || this.add(r => r.join(x)); }
  inFloor(dir) { const t = dir && this.rooms.find(r => r.d?.dir && within(dir, r.d.dir)); return t ? Promise.resolve({ ok: false, why: `This folder belongs to your floor “${t.d.name}”. Pick another one.` }) : null; }

  // ---- friends (friends.js) who walk in without a code
  // the floors of mine that this friend can walk into
  offers(friend) { return this.rooms.filter(r => r.opens(friend)).map(r => { const n = Object.values(r.d.people).filter(q => !q.gone).length + 1; return { id: r.d.fid, name: r.d.name, n, full: n >= 6 }; }); }
  enter(x) { const r = this.rooms.find(r => r.host && r.d.fid === x.floor), a = r ? r.enter(x) : { ok: false, why: 'That floor is no longer there.' }; if (a.ok) this.o.say?.(`${a.you} is coming to your floor “${r.d.name}”.`); return a; }
  at(fid) { return this.rooms.find(r => r.d?.fid === fid); }
  home() { return path.join(this.o.home || this.dir, 'Agent Office'); }
  async visit({ friend, floor, dir, name }) {
    const was = this.at(floor); if (was) return { ...this.go(was.d.me.id), key: was.d.me.id }; if (!String(name || '').trim()) return { ok: false, why: 'Type your name first, so your friends know who is there.' }; if (this.rooms.length >= MAX) return { ok: false, why: `You can be on ${MAX} shared floors. Leave one first.` }; dir ||= this.home(); const t = this.inFloor(dir); if (t) return t; try { fs.mkdirSync(dir, { recursive: true }); await git(dir, ['--version']); } catch (e) { return { ok: false, why: e.message }; }
    const me = id8(), r = await this.friends.come(friend, floor, me); if (!r.ok) return r; return this.add(async x => x.arrive({ me, name, dir, r }));
  }

  // ---- agents, whichever floor they work on
  floorOf(a, all) { return this.rooms.find(r => r.d && r.floorOf(a, all)) || null; }
  first(f) { for (const r of this.rooms) { const x = r.d && f(r); if (x) return x; } return null; }
  toolsFor(k) { return this.first(r => r.toolsFor(k)); }
  argsFor(k) { return this.first(r => r.argsFor(k)); }
  tick() { for (const r of this.rooms) if (r.d) r.tick(); }

  // ---- the lines: every person on every floor has an id of their own, so it says which floor is meant
  of(id) { return this.rooms.find(r => r.P.has(id)); }
  got(id, t) { this.of(id)?.got(id, t); }
  signal(m) { for (const r of this.rooms) for (const p of [...r.P.values()]) if (!m.id || m.id === p.id) p.link?.signal(m); }
  chunk(who, id, b) { this.of(who)?.chunk(who, id, b); }
  read(id, at) { return this.rooms.find(r => r.outFile?.id === id)?.read(id, at) ?? null; }
  sent(id) { this.rooms.find(r => r.outFile?.id === id)?.sent(id); }
}
module.exports = { House };
