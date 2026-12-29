// the people: loading, clothes and skin, motion clips, typing hands, eye contact, walking
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { glb, tx, bin, json } from './assets.js';
import { lit } from './materials.js';
import { W, ambAt, ambOf } from './world.js';
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion(), pad = n => String(n).padStart(2, '0');
export const CAST = [...[1, 2, 3, 4].map(n => 'Business_Female_' + pad(n)), ...[1, 2, 3, 4, 5, 6, 7].map(n => 'Business_Male_' + pad(n)), ...[1, 3, 5, 8, 11, 14].flatMap(n => ['Female_Adult_' + pad(n), 'Male_Adult_' + pad(n)])];
let CL, POS = {}, ROT = {}, NB;
export async function loadClips() {
  CL = await json('anim/clips.json'); const b = await bin('anim/clips.bin'); NB = CL.bones.length;
  for (const [k, c] of Object.entries(CL.clips)) { POS[k] = new Float32Array(b, c.pos, c.n * 6); ROT[k] = new Int16Array(b, c.rot, c.n * NB * 4); c.len = (c.n - 1) / c.fps; }
}
export const clip = n => CL.clips[n];
const kits = new Map(), BALD = new Set(['Business_Male_04', 'Business_Male_05', 'Business_Male_06', 'Business_Male_07', 'Male_Adult_11', 'Male_Adult_14']);   // these have no separate hair or lash layer
export const kit = name => { if (!kits.has(name)) kits.set(name, (async () => { const g = await glb(`people/${name}.glb`), t = {}; await Promise.all([['bc', `${name}_body_c`, 1], ['bn', `${name}_body_n`], ['hc', `${name}_head_c`, 1], ['hn', `${name}_head_n`], ...(BALD.has(name) ? [] : [['o', `${name}_opacity`, 1]])].map(async ([k, f, s]) => { t[k] = await tx(`people/${f}.tx`, { srgb: !!s }); })); return { g: g.scene, t }; })()); return kits.get(name); };
// scratch
const q0 = Q(), q1 = Q(), q2 = Q(), v0 = V(), v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), m0 = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const mr = new THREE.Matrix4(), turnOf = (b, q) => q.setFromRotationMatrix(mr.extractRotation(b.matrixWorld));   // world turn of a bone whose matrices are up to date
const smooth = x => x * x * (3 - 2 * x);
export class Person {
  static async make(name, seed) { const k = await kit(name), p = new Person(); p.build(k, name, seed); return p; }
  build(k, name, seed) {
    this.name = name; this.sex = /Female/.test(name) ? 'f' : 'm'; this.rnd = hash(seed); this.group = SkeletonUtils.clone(k.g); this.amb = Array.from({ length: 6 }, V); this.screenC = V(); this.screenP = V();
    const u = { uAmb: { value: this.amb }, uScreenC: { value: this.screenC }, uScreenP: { value: this.screenP } }, t = k.t, L = (p, o) => lit(p, { L: 'AMB', uniforms: u, occ: .9, ...o }), ns = new THREE.Vector2(1, 1);
    const M = { body: L({ map: t.bc, normalMap: t.bn, normalScale: ns, roughness: .74 }), head: L({ map: t.hc, normalMap: t.hn, normalScale: ns, roughness: .5 }, { skin: true }), opacity: L({ map: t.o || t.hc, roughness: .55, alphaTest: .42, alphaToCoverage: true, side: THREE.DoubleSide }, {}) };
    this.meshes = []; this.group.traverse(o => { if (o.isMesh) { o.material = M[o.material.name] || M.body; o.frustumCulled = false; this.meshes.push(o); } });
    this.mats = M; this.bones = {}; this.group.traverse(o => { if (o.isBone || /^Bip01/.test(o.name)) this.bones[o.name] = o; }); this.list = CL.bones.map(n => this.bones[n]); this.root = this.bones.Bip01; this.root.scale.setScalar(.01); this.hip = this.root.position.y; this.rest = this.list.map(b => b.quaternion.clone());
    this.sk = this.meshes[0].skeleton; const seen = new Set(); this.meshes.forEach(m => seen.add(m.skeleton)); this.sks = [...seen]; for (const s of this.sks) { s._up = s.update.bind(s); s.update = () => { if (this.fresh) s._up(); }; }
    this.group.matrixAutoUpdate = false; for (const m of this.meshes) this.group.add(m); const sib = this.root.parent.children; sib.splice(sib.indexOf(this.root), 1);   // the skeleton is worked out in pose(), so the picture need not walk through it every frame
    this.pos = V(); this.yaw = 0; this.t = this.rnd * 40; this.cur = null; this.prev = null; this.fade = 1; this.queue = []; this.blinkAt = 1 + this.rnd * 3; this.look = V(); this.lookW = 0; this.type = 0; this.typeT = 0; this.mouse = 0; this.ph = this.rnd * 100; this.acc = 0; this.seated = true;
    const h = this.meshes.find(m => m.morphTargetDictionary); this.morph = h ? h.morphTargetDictionary : {};
  }
  clipName(n) { return CL.clips[this.sex + '_' + n] ? this.sex + '_' + n : CL.clips['m_' + n] ? 'm_' + n : CL.clips['f_' + n] ? 'f_' + n : null; }
  play(n, o = {}) { const c = this.clipName(n); if (!c || (this.cur?.c === c && !o.restart)) return; this.prev = this.cur; this.fade = this.prev && o.fade !== 0 ? 0 : 1; this.fadeT = o.fade || .6; this.cur = { c, t: o.at ?? 0, once: !!o.once, done: o.done, rate: o.rate || 1 }; }
  place(x, z, yaw) { this.pos.set(x, 0, z); this.yaw = yaw; }
  sample(s, i, out) { const c = CL.clips[s.c], f = Math.min(c.n - 1.0001, Math.max(0, s.t * c.fps)), a = f | 0, k = (f - a), r = ROT[s.c], o = (a * NB + i) * 4, p = o + NB * 4, w = 1 - k; return out.set(r[o] * w + r[p] * k, r[o + 1] * w + r[p + 1] * k, r[o + 2] * w + r[p + 2] * k, r[o + 3] * w + r[p + 3] * k).normalize(); }
  rootAt(s, out) { const c = CL.clips[s.c], f = Math.min(c.n - 1.0001, Math.max(0, s.t * c.fps)), a = f | 0, k = f - a, p = POS[s.c]; return out.set(p[a * 6] * (1 - k) + p[a * 6 + 6] * k, p[a * 6 + 1] * (1 - k) + p[a * 6 + 7] * k, p[a * 6 + 2] * (1 - k) + p[a * 6 + 8] * k); }
  setAmb(probe) { if (probe >= 0) ambOf(probe, this.amb); else ambAt(this.pos.x, this.pos.z, this.amb); }
  // advance the motion clocks (cheap, every frame)
  tick(dt) {
    this.acc += dt; for (const s of [this.cur, this.prev]) { if (!s) continue; const c = CL.clips[s.c]; s.t += dt * s.rate; if (s.t >= c.len) { if (s.once) { s.t = c.len; if (s === this.cur && s.done) { const d = s.done; s.done = null; d(); } } else s.t %= c.len; } }
    if (this.fade < 1) { this.fade = Math.min(1, this.fade + dt / this.fadeT); if (this.fade >= 1) this.prev = null; }
  }
  // work out the pose (dearer; far-away people are updated less often)
  pose(eye) {
    const dt = this.acc; this.acc = 0; if (!this.cur) return; const f = smooth(this.fade), P = this.fade < 1 ? this.prev : null;
    for (let i = 0; i < NB; i++) { const b = this.list[i]; if (!b) continue; this.sample(this.cur, i, q0); if (P) { this.sample(P, i, q1); q1.slerp(q0, f); b.quaternion.copy(q1); } else b.quaternion.copy(q0); }
    this.rootAt(this.cur, v0); if (P) { this.rootAt(P, v1); v0.lerpVectors(v1, v0, f); } const s = this.hip / (this.sex === 'f' ? .9233 : .8952); if (this.noRoot) { v0.x = 0; v0.z = 0; } this.root.position.set(v0.x, v0.y * (this.seated ? 1 : s) + (this.lift || 0), v0.z);
    this.group.matrix.makeRotationY(this.yaw).setPosition(this.pos.x, this.pos.y, this.pos.z); this.group.matrixWorldNeedsUpdate = true; this.group.updateMatrixWorld(true); this.root.updateMatrixWorld(true);
    this.typeT += dt; const want = this.typing ? 1 : 0; this.type += (want - this.type) * Math.min(1, dt * 3.2); if (this.type > .01 && this.hands) this.typeHands(this.type, this.typeT);
    this.head(eye, dt); this.face(dt); this.fresh = true;
  }
  world(b, out) { return out.setFromMatrixPosition(b.matrixWorld); }
  turnWorld(b, q) { // rotate a bone by a world-space turn
    turnOf(b.parent, q1); q2.copy(q1).invert().multiply(q).multiply(q1); b.quaternion.premultiply(q2); b.updateMatrixWorld(true);
  }
  reach(side, target, w, elbowOut) {
    const B = this.bones, S = B[`Bip01_${side}_UpperArm`], E = B[`Bip01_${side}_Forearm`], H = B[`Bip01_${side}_Hand`]; turnOf(H, Person.hq); const hq = Person.hq.clone();
    const s = this.world(S, v0), e = this.world(E, v1), h = this.world(H, v2), T = v3.copy(h).lerp(target, w); const a = s.distanceTo(e), b = e.distanceTo(h); let d = Math.min(a + b - .004, Math.max(Math.abs(a - b) + .02, s.distanceTo(T)));
    // bend the elbow to the right amount
    const u = v4.copy(s).sub(e).normalize(), v = v5.copy(h).sub(e).normalize(); const now = Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1)), wantA = Math.acos(THREE.MathUtils.clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1)); const ax = V().crossVectors(u, v); if (ax.lengthSq() < 1e-6) ax.set(1, 0, 0); ax.normalize(); this.turnWorld(E, q0.setFromAxisAngle(ax, wantA - now));
    this.world(H, v2); const c = v4.copy(v2).sub(s).normalize(), t = v5.copy(T).sub(s).normalize(); this.turnWorld(S, q0.setFromUnitVectors(c, t));
    // let the elbow hang naturally: swing about the shoulder-hand line
    if (elbowOut) { this.world(E, v1); this.world(H, v2); const l = V().copy(v2).sub(s).normalize(), k = V().copy(v1).sub(s); k.addScaledVector(l, -k.dot(l)).normalize(); const g = elbowOut.clone(); g.addScaledVector(l, -g.dot(l)).normalize(); let an = Math.acos(THREE.MathUtils.clamp(k.dot(g), -1, 1)); if (V().crossVectors(k, g).dot(l) < 0) an = -an; this.turnWorld(S, q0.setFromAxisAngle(l, an * w)); }
    // keep the hand flat as in the clip
    turnOf(H.parent, q1); H.quaternion.copy(q1.invert().multiply(hq)); H.updateMatrixWorld(true);
  }
  typeHands(w, t) {
    const hd = this.hands, p = this.ph, burst = .5 + .5 * Math.sin(t * .37 + p) + .35 * Math.sin(t * .91 + p * 2), go = THREE.MathUtils.clamp(burst * 1.6, 0, 1); const mv = (this.mouseW = (this.mouseW || 0) + ((Math.sin(t * .13 + p * 3) > .72 ? 1 : 0) - (this.mouseW || 0)) * .05);
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? -1 : 1, H = this.bones[`Bip01_${side}_Hand`], tgt = Person.t1.set(sg * .115 + Math.sin(t * 1.3 + p + sg) * .018 * go, .792 + .004 * Math.sin(t * 7.1 + sg) * go, .305 + Math.sin(t * 1.9 + sg * 2 + p) * .010 * go); if (side === 'R' && mv > .01) tgt.lerp(Person.t2.set(.315 + Math.sin(t * .9 + p) * .02, .787, .305 + Math.cos(t * 1.1) * .015), mv);
      tgt.applyMatrix4(hd.m); const out = Person.t3.set(sg * .75, -.8, .25).transformDirection(hd.m); this.reach(side, tgt, w, out);
      const busy = side === 'R' ? go * (1 - mv) : go; for (let f = 1; f < 5; f++) { const b = this.bones[`Bip01_${side}_Finger${f}`], ph = p * 3 + f * 1.9 + sg * 1.3, k = Math.max(0, Math.sin(t * (9.5 + f * .8 + sg) + ph)) * Math.max(0, Math.sin(t * 2.3 + ph * 1.7)); b.quaternion.multiply(q0.setFromAxisAngle(Person.Z, -(.05 + k * .30 * busy) * w)); const b2 = this.bones[`Bip01_${side}_Finger${f}1`]; b2.quaternion.multiply(q0.setFromAxisAngle(Person.Z, -(.10 + k * .16 * busy) * w)); }
      H.updateMatrixWorld(true);
    }
  }
  head(eye, dt) {
    const N = this.bones.Bip01_Neck, H = this.bones.Bip01_Head; if (!H) return; let want = 0; this.world(H, v0); const base = this.yaw + (this.bodyYaw || 0);
    let tx_ = this.lookAt || null; if (!tx_ && eye && this.notice) { const d = eye.distanceTo(v0); if (d < this.notice) tx_ = eye; }
    if (tx_) { v1.copy(tx_).sub(v0); const a = Math.atan2(v1.x, v1.z) - base, an = Math.atan2(Math.sin(a), Math.cos(a)), pi = Math.atan2(v1.y + .02, Math.hypot(v1.x, v1.z)); if (Math.abs(an) < 1.75) { want = 1; this.la = THREE.MathUtils.clamp(an, -1.15, 1.15); this.lp = THREE.MathUtils.clamp(pi, -.45, .5); } }
    this.lookW += (want - this.lookW) * Math.min(1, dt * 2.6); if (this.lookW < .01) { this.ca = 0; this.cp = 0; return; } this.ca = (this.ca || 0) + (this.la - (this.ca || 0)) * Math.min(1, dt * 5); this.cp = (this.cp || 0) + (this.lp - (this.cp || 0)) * Math.min(1, dt * 5);
    // where the face points now, then turn neck and head part of the way each
    const fw = v2.set(0, 1, 0).transformDirection(H.matrixWorld); const fwd = Person.face(H, fw), y0 = Math.atan2(fwd.x, fwd.z) - base, cy = Math.atan2(Math.sin(y0), Math.cos(y0)), p0 = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1)); const dy = (this.ca - cy) * smooth(this.lookW), dp = (this.cp - p0) * smooth(this.lookW), right = v3.set(Math.cos(base + this.ca), 0, -Math.sin(base + this.ca));
    this.turnWorld(N, q0.setFromAxisAngle(UP, dy * .45)); this.turnWorld(H, q0.setFromAxisAngle(UP, dy * .55)); this.turnWorld(H, q0.setFromAxisAngle(right, -dp * .8));
  }
  face(dt) {
    const D = this.morph; this.blinkAt -= dt; let b = 0; if (this.blinkAt < .16) { b = Math.sin(Math.max(0, Math.min(1, (.16 - this.blinkAt) / .16)) * Math.PI); if (this.blinkAt <= 0) this.blinkAt = 1.6 + Math.random() * 4.2; }
    const set = (n, v) => { if (D[n] != null) for (const m of this.meshes) m.morphTargetInfluences[D[n]] = v; }; set('blinkL', b); set('blinkR', b); const sm = this.lookW * (this.smile ?? .35); set('smileL', sm); set('smileR', sm * .9); set('brow', this.brow || 0);
  }
  after() { this.fresh = false; }
  dispose() { this.group.removeFromParent(); this.root.parent = null; for (const m of Object.values(this.mats)) m.dispose(); for (const s of this.sks) s.dispose(); }
}
Person.Z = new THREE.Vector3(0, 0, 1); Person.hq = Q(); Person.t1 = V(); Person.t2 = V(); Person.t3 = V();
// 3ds Max biped heads: local x runs up the neck, local y points out of the face
Person.face = (H, o) => o.set(0, 1, 0).transformDirection(H.matrixWorld);
export { hash, smooth };
