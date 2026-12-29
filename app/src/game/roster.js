// who sits where, and the people coming and going
import * as THREE from 'three';
import { Person, CAST, clip, hash } from './people.js';
import { W } from './world.js';
const V = (x, z) => new THREE.Vector3(x, 0, z), LIFTS = [17.0, 19.2], AISLES = [9.45, 17.65, 25.85];
export class Roster {
  // o: which groups of desks may be used, desks left to others while there is room elsewhere (shut), and desks nobody new may take (never)
  constructor(scene, saved, o = {}) { this.scene = new THREE.Group(); scene.add(this.scene); this.o = o; this.live = true; this.at = { ...(saved || {}) }; this.agents = new Map(); this.desk = Array(W.desks.length).fill(null); this.people = new Map(); this.walkers = []; this.busy = 0; this.pending = []; this.started = false; this.totals = {}; for (const [id, i] of Object.entries(this.at)) if (this.desk[i] == null && i < this.desk.length) this.desk[i] = id; else delete this.at[id]; }
  agentAt = i => this.agents.get(this.desk[i]) || null;
  deskOf(id) { const i = this.at[id]; return i == null ? null : W.desks[i]; }
  // you left this floor, or came to it
  show(on) { this.live = on; this.scene.visible = on; for (const s of this.walkers) if (s.state === 'in' || s.state === 'turn' || s.state === 'sitting') this.sit(s, W.desks[s.desk]); else { s.state = 'gone'; s.person?.dispose(); } this.walkers = []; if (!on) this.started2 = false; }
  apply(m) {
    if (m.full) { const keep = new Set(m.changed.map(a => a.id)); for (const id of [...this.agents.keys()]) if (!keep.has(id)) this.gone(id); }
    for (const a of m.changed) { const old = this.agents.get(a.id); if (old && a.desk != null && this.at[a.id] !== a.desk && this.at[a.id] != null) this.gone(a.id); a.rev = (old?.rev || 0) + 1; this.agents.set(a.id, a); } for (const id of m.removed || []) this.gone(id); this.order = m.order; this.totals = m.totals;
    const live = [...this.agents.values()].sort((a, b) => (a.status === 'away') - (b.status === 'away') || (a.team || '').localeCompare(b.team || '') || a.id.localeCompare(b.id)); for (const a of live) if (this.at[a.id] == null) this.seat(a);
    for (const a of this.agents.values()) this.sync(a); this.started = true; this.changed = true;
  }
  // everybody leaves at once and others are there: another shared floor. seats: who sat where last time
  swap(seats) { const live = this.live, was = { ...this.at }; this.live = false; for (const id of [...this.agents.keys()]) this.gone(id); this.live = live; for (const s of this.walkers) { s.state = 'gone'; s.person?.dispose(); } this.walkers = []; this.desk.fill(null); this.at = {}; for (const [id, i] of Object.entries(seats || {})) if (this.desk[i] == null) { this.desk[i] = id; this.at[id] = i; } this.started = this.started2 = false; return was; }
  gone(id) { this.agents.delete(id); const p = this.people.get(id); if (p) this.leave(id, p); const i = this.at[id]; if (i != null) { this.desk[i] = null; delete this.at[id]; } }
  seat(a, any) {
    if (a.desk != null) { const i = a.desk, was = this.desk[i]; if (was && was !== a.id) { delete this.at[was]; const p = this.people.get(was); if (p) { this.people.delete(was); p.person?.dispose(); p.state = 'gone'; } } this.desk[i] = a.id; this.at[a.id] = i; return; }
    // next to teammates if there is room, otherwise the emptiest group of desks
    const pods = Array.from({ length: 12 }, () => ({ free: [], mates: 0, n: 0 })); this.desk.forEach((id, i) => { const p = pods[W.desks[i].pod]; if (this.o.never?.has(i) || (!id && !any && this.o.shut?.has(i))) return; if (!id) p.free.push(i); else { p.n++; if (this.agents.get(id)?.team === a.team) p.mates++; } });
    let best = null, bs = -1e9; pods.forEach((p, k) => { if (!p.free.length || (this.o.pods && !this.o.pods.includes(k))) return; const s = this.o.pods ? p.n * 3 - this.o.pods.indexOf(k) * 10 : p.mates * 10 - p.n * (p.mates ? 0 : 2) - Math.abs(k % 4 - 1.5) * .3 - (k / 4 | 0) * .2; if (s > bs) { bs = s; best = p; } }); let i = best?.free[0];
    if (i == null && !any && this.o.shut?.size) return this.seat(a, true); if (i == null) { if (a.status === 'away') return; let old = null; for (const [id, k] of Object.entries(this.at)) { const b = this.agents.get(id); if (b?.desk == null && (!b || b.status === 'away') && (!old || (b?.lastActivityAt || 0) < old[0])) old = [b?.lastActivityAt || 0, id, k]; } if (!old) return; delete this.at[old[1]]; i = old[2]; }
    this.desk[i] = a.id; this.at[a.id] = i; this.moved = true;
  }
  face(a, i) { if (a.cast && CAST.includes(a.cast)) return a.cast; const near = new Set(); for (const d of W.desks) if (Math.hypot(d.x - W.desks[i].x, d.z - W.desks[i].z) < 5.2) { const p = this.people.get(this.desk[d.i]); if (p) near.add(p.cast); } let k = Math.floor(hash(a.id + 'face') * CAST.length); for (let n = 0; n < CAST.length && near.has(CAST[k]); n++) k = (k + 5) % CAST.length; return CAST[k]; }
  sync(a) {
    const i = this.at[a.id]; if (i == null) return; const p = this.people.get(a.id), here = a.status !== 'away';
    if (here && !p) { const slot = { cast: this.face(a, i), desk: i, person: null, state: 'load', id: a.id }; this.people.set(a.id, slot); this.pending.push([slot, this.started]); }
    else if (!here && p) this.leave(a.id, p); else if (p?.state === 'seat') this.mood(p, a);
  }
  async load() { // a few at a time so the picture never stutters
    if (this.busy >= (this.started2 ? 1 : 6) || !this.pending.length) return; const [s, walkIn] = this.pending.shift(); this.busy++;
    try { const p = await Person.make(s.cast, s.id); if (this.people.get(s.id) !== s) { p.dispose(); return; } s.person = p; p.slot = s; const d = W.desks[s.desk]; p.hands = { m: d.m }; if (walkIn && this.started2) this.arrive(s, d); else this.sit(s, d, 0); this.scene.add(p.group); } catch (e) { console.error('person', s.cast, e); } finally { this.busy--; }
  }
  sit(s, d, fade) { const p = s.person; s.state = 'seat'; p.seated = true; p.noRoot = true; p.place(d.seat.x, d.seat.z, d.yaw + Math.PI); p.probe = d.i; p.setAmb(d.i); s.mood = null; p.cur = null; const a = this.agents.get(s.id); if (a) this.mood(s, a); p.t0 = Math.random(); if (p.cur) p.cur.t = clip(p.cur.c).len * p.t0; }
  mood(s, a) {
    const p = s.person; if (!p || s.mood === a.status) return; s.mood = a.status; p.typing = a.status === 'working'; p.notice = a.status === 'needs' ? 7 : a.status === 'working' ? 1.5 : 3; p.smile = a.status === 'needs' || a.status === 'done' ? .55 : a.status === 'error' ? 0 : .3; p.brow = a.status === 'error' ? .5 : 0; s.next = 4 + Math.random() * 14;
    p.play(a.status === 'working' ? (p.rnd < .5 ? 'sit_table_idle_neutral_01' : 'sit_table_idle_neutral_02') : a.status === 'error' ? 'sit_table_gestic_thoughtful' : a.status === 'needs' ? 'sit_chair_idle_waiting_01' : 'sit_chair_idle_relaxed_01', { fade: 1.1 });
  }
  route(d) { // lift -> main aisle -> between the desk groups -> beside the chair
    const py = -W.J.pods.y[d.pod / 4 | 0], side = d.k < 4 ? 1 : -1, lane = py + side * (this.narrow?.(d.x, py + side * 2.35) ? 1.7 : 2.05), ax = AISLES.reduce((b, x) => Math.abs(x - d.x) + Math.abs(x - 18.1) * .3 < Math.abs(b - d.x) + Math.abs(b - 18.1) * .3 ? x : b), lift = LIFTS[hash(d.i + 'l') * 2 | 0], rot = d.yaw + Math.PI + Math.PI / 2, st = V(d.seat.x - Math.sin(rot) * .65, d.seat.z - Math.cos(rot) * .65);
    return { rot, st, pts: [V(lift, -.75), V((lift + 18.1) / 2, -2.6), V(18.1, -7), V(ax + (18.1 - ax) * .1, -8.75), V(ax, lane + (lane > -8.75 ? 0 : .6)), V(st.x, lane), st] };
  }
  arrive(s, d) { const p = s.person, r = this.route(d); s.state = 'in'; p.seated = false; p.noRoot = true; p.typing = false; p.notice = 2.2; p.probe = -1; p.place(r.pts[0].x, r.pts[0].z, Math.PI); p.play(p.rnd < .5 ? 'walk_neutral' : 'walk_neutral_01', { fade: 0 }); s.path = r.pts.slice(1); s.then = () => { s.state = 'turn'; s.want = r.rot; p.play('idle_neutral_01', { fade: .35 }); s.then = () => { s.state = 'sitting'; p.seated = false; p.noRoot = false; p.place(r.st.x, r.st.z, r.rot); p.play('sit_down_table_left', { fade: .25, once: true, done: () => this.sit(s, d) }); }; }; this.walkers.push(s); }
  leave(id, s) {
    this.people.delete(id); this.pending = this.pending.filter(x => x[0] !== s); const p = s.person; if (!p) return; if (s.state !== 'seat' || !this.live) { s.state = 'gone'; p.dispose(); this.walkers = this.walkers.filter(x => x !== s); return; }
    const d = W.desks[s.desk], r = this.route(d); s.state = 'rising'; p.typing = false; p.noRoot = false; p.seated = false; this.walkers.push(s); p.play('sit_stand_up_table_left', { fade: .4, once: true, done: () => { const c = clip(p.cur.c), e = p.rootAt({ c: p.cur.c, t: c.len }, new THREE.Vector3()), cs = Math.cos(p.yaw), sn = Math.sin(p.yaw); const x = p.pos.x + e.x * cs + e.z * sn, z = p.pos.z - e.x * sn + e.z * cs; p.noRoot = true; p.probe = -1; p.place(x, z, p.yaw); p.play('walk_neutral', { fade: .3 }); s.state = 'out'; s.path = r.pts.slice(0, -1).reverse(); s.then = () => { s.state = 'gone'; p.dispose(); this.walkers = this.walkers.filter(x => x !== s); }; } });
  }
  walk(dt) {
    for (const s of [...this.walkers]) { const p = s.person; if (!p) continue;
      if (s.state === 'in' || s.state === 'out') { const t = s.path[0]; if (!t) { s.then(); continue; } const dx = t.x - p.pos.x, dz = t.z - p.pos.z, L = Math.hypot(dx, dz); if (L < (s.path.length > 1 ? .38 : .06)) { s.path.shift(); if (!s.path.length) s.then(); continue; } const c = clip(p.cur.c), v = p.rootLen ??= p.rootAt({ c: p.cur.c, t: c.len }, new THREE.Vector3()).z / c.len; let da = Math.atan2(dx, dz) - p.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); p.yaw += da * Math.min(1, dt * 4.2); const step = Math.min(L, v * dt * Math.max(.35, 1 - Math.abs(da) * .5)); p.pos.x += Math.sin(p.yaw) * step * .55 + dx / L * step * .45; p.pos.z += Math.cos(p.yaw) * step * .55 + dz / L * step * .45; p.setAmb(-1); }
      else if (s.state === 'turn') { let da = s.want - p.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); p.yaw += Math.sign(da) * Math.min(Math.abs(da), dt * 3.2); if (Math.abs(da) < .02) s.then(); }
      if (s.state === 'gone') this.walkers = this.walkers.filter(x => x !== s);
    }
  }
  // small natural changes: look around, scratch, stretch, think
  fidget(s, dt) { if (s.state !== 'seat' || !s.person) return; s.next -= dt; if (s.next > 0) return; const p = s.person, m = s.mood; if (s.extra) { s.extra = false; s.next = 14 + Math.random() * 30; s.mood = null; const a = this.agents.get(s.id); if (a) this.mood(s, a); s.next = 14 + Math.random() * 30; return; } const L = m === 'working' ? ['sit_table_idle_look_around', 'sit_table_idle_touch_face', 'sit_table_gestic_thoughtful', 'sit_table_idle_stretch_arms'] : ['sit_table_idle_look_around', 'sit_table_idle_scratch_head', 'sit_table_breathe_01', 'sit_table_idle_stretch_arms'], n = p.clipName(L[Math.random() * L.length | 0]); s.extra = true; p.typing = false; p.play(n.slice(2), { fade: .8 }); s.next = Math.min(9, clip(n).len - .9); }
  update(dt, eye, fr, frame) {   // people keep to the clock even when the picture is slow, in steps small enough not to cut corners
    this.load(); for (let r = dt; r > 1e-4; r -= .05) this.walk(Math.min(r, .05)); const S = Roster.S; let drawn = 0; const each = (s, seated) => { const p = s.person; if (!p || s.state === 'gone') return; p.tick(dt); this.fidget(s, dt); S.center.set(p.pos.x, .9, p.pos.z); S.radius = 1.15; const vis = fr.intersectsSphere(S), d = S.center.distanceTo(eye); p.group.visible = vis; if (!vis) return; drawn++; const every = d < 4.5 ? 1 : d < 9 ? 2 : d < 16 ? 4 : 7; if (!p.posed || (frame + (p.ph * 7 | 0)) % every === 0) { p.pose(eye); p.posed = true; } else p.fresh = false; };
    for (const s of this.people.values()) each(s, true); for (const s of this.walkers) if (!this.people.has(s.id) || this.people.get(s.id) !== s) each(s); if (!this.pending.length && !this.busy && this.started) this.started2 = true; return drawn;
  }
  relight() { for (const s of [...this.people.values(), ...this.walkers]) if (s.person) s.person.setAmb(s.person.probe ?? -1); }
}
Roster.S = new THREE.Sphere();
