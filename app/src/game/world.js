// the office itself: building, desks, furniture, plants and everything on the desks
import * as THREE from 'three';
import { glb, tx, bin, json } from './assets.js';
import { lit, G, NP, envSize } from './materials.js';
export const W = { J: null, probes: [null, null], amb: new Float32Array(NP * 18), desks: [], inst: [], occ: null };
const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1), Ci = C.clone().invert();
export const b3 = p => new THREE.Vector3(p[0], p[2], -p[1]);
export const fromBl = m => new THREE.Matrix4().fromArray(m).premultiply(C).multiply(Ci);
const hex = h => new THREE.Color(h);
// one model, many copies; only the copies in view are drawn
export class Inst {
  constructor(parts, items, o = {}) {
    this.items = items; this.o = o; this.sig = ''; this.meshes = []; this.dirty = false; const n = Math.max(1, items.length); this.n = n; this.keys = Object.keys(items[0]?.a || {});
    this.bufs = {}; for (const k of this.keys) { const v = items[0].a[k]; this.bufs[k] = new THREE.InstancedBufferAttribute(new Float32Array(n * (v.length || 1)), v.length || 1); this.bufs[k].setUsage(THREE.DynamicDrawUsage); }
    this.im = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16); this.im.setUsage(THREE.DynamicDrawUsage);
    for (const p of parts) { const g = p.geometry.clone(); for (const k of this.keys) g.setAttribute(k, this.bufs[k]); const m = new THREE.InstancedMesh(g, p.material, n); m.instanceMatrix = this.im; m.frustumCulled = false; m.matrixAutoUpdate = false; m.count = 0; this.meshes.push(m); }
    let r = 0; const s = new THREE.Sphere(); for (const p of parts) { p.geometry.computeBoundingSphere(); s.copy(p.geometry.boundingSphere); r = Math.max(r, s.center.length() + s.radius); } this.r = r;
    for (const it of items) { it.p = new THREE.Vector3().setFromMatrixPosition(it.m); it.s = this.r * it.m.getMaxScaleOnAxis(); }
  }
  add(scene) { this.meshes.forEach(m => scene.add(m)); return this; }
  update(fr, eye) {
    const S = Inst.S, D = this.o.far ? this.o.far ** 2 : Infinity; let sig = '', vis = []; for (let i = 0; i < this.items.length; i++) { const it = this.items[i]; if (it.hide) continue; const d = eye ? it.p.distanceToSquared(eye) : 0; if (d > D) continue; if (fr) { S.center.copy(it.p); S.radius = it.s; if (!fr.intersectsSphere(S)) continue; } vis.push(i); }
    sig = vis.join(); if (sig === this.sig && !this.dirty) return; this.sig = sig; this.dirty = false;
    vis.forEach((i, j) => { const it = this.items[i]; it.m.toArray(this.im.array, j * 16); for (const k of this.keys) { const v = it.a[k], b = this.bufs[k]; if (v.length) b.array.set(v, j * b.itemSize); else b.array[j] = v; } });
    this.im.needsUpdate = true; for (const k of this.keys) this.bufs[k].needsUpdate = true; for (const m of this.meshes) m.count = vis.length;
  }
}
Inst.S = new THREE.Sphere();
export async function buildWorld(scene) {
  const J = W.J = await json('office.json'), PH = await json('ph_mats.json'), crop = await json('lm/crop.json');
  const smudge = await tx('tex/smudge_r.tx'), LM = {}; for (const a of ['arch', 'desks', 'other']) LM[a] = Promise.all(['day', 'lamp'].map(s => tx(`lm/${a}_${s}.tx`, { clamp: true, aniso: 4 })));
  const pb = new Float32Array(await bin('lm/probes.bin')); W.probes = [pb.subarray(0, NP * 18), pb.subarray(NP * 18)];
  W.probeTex = new THREE.DataTexture(new Float32Array(NP * 6 * 4), 6, NP, THREE.RGBAFormat, THREE.FloatType); G.uProbe.value = W.probeTex;
  const cache = new Map();
  async function mat(name, L, atlas) {
    name = name.replace(/\.\d+$/, ''); const k = name + '|' + L + '|' + (atlas || ''); if (cache.has(k)) return cache.get(k);
    const pr = (async () => {
      const lo = L === 'MAP' ? { L: 'MAP', lm: await LM[atlas], cell: atlas === 'desks', crop: crop[atlas] || 0 } : { L: 'PROBE', instProbe: L === 'INST' }; const p = {}, o = { ...lo };
      if (name.startsWith('ph_')) {
        const d = PH[name]; if (!d) { console.warn('material', name); return lit({ color: 0x888888 }, o); }
        p.color = d.color ? new THREE.Color(...d.color.slice(0, 3)) : new THREE.Color(1, 1, 1); p.metalness = 0; p.roughness = .8; const j = [];
        if (d.map) j.push(tx(`tex/${d.map}.tx`, { srgb: true }).then(t => { p.map = t; })); if (d.n) j.push(tx(`tex/${d.n}.tx`).then(t => { p.normalMap = t; }));
        if (d.arm) j.push(tx(`tex/${d.arm}.tx`).then(t => { p.roughnessMap = t; p.roughness = 1; if (/_arm/.test(d.arm)) { p.metalnessMap = t; p.metalness = 1; o.arm = true; } }));
        await Promise.all(j); p.side = d.double && /leav|plant|botany|calathea|anthurium/i.test(name) ? THREE.DoubleSide : THREE.FrontSide; if (d.alpha) { p.alphaTest = .5; p.alphaToCoverage = true; p.side = THREE.DoubleSide; }
        if (/leav|calathea|anthurium/i.test(name)) o.transl = .02; if (/glass/.test(name)) { p.transparent = true; p.opacity = .18; p.roughness = .05; delete p.map; }
        return lit(p, o);
      }
      const d = J.mats[name]; if (!d) { console.warn('material', name); return lit({ color: 0x888888 }, o); }
      p.color = hex(d.color); p.metalness = d.metal; p.roughness = d.rough; const j = [];
      if (d.tex === 'smudge_only') o.smudge = smudge;
      else if (d.tex) { j.push(tx(`tex/${d.ctex || d.tex}_c.tx`, { srgb: true }).then(t => { p.map = t; })); j.push(tx(`tex/${d.tex}_n.tx`).then(t => { p.normalMap = t; const n = name === 'concrete_floor' ? .12 : d.n; p.normalScale = new THREE.Vector2(n, n); })); if (d.tex !== 'mesh') j.push(tx(`tex/${d.tex}_r.tx`).then(t => { p.roughnessMap = t; p.roughness = name === 'concrete_floor' ? .42 : d.rs; if (name === 'concrete_floor') p.normalScale?.set(.12, .12); })); }
      if (d.emit) { o.emit = d.emit; } if (name === 'blind') { p.side = THREE.DoubleSide; o.transl = .05; } if (d.metal > .5) o.occ = .55;
      if (name === 'gypsum') p.side = THREE.DoubleSide; const flat = { art_ink: 1, art_sand: 2, art_rust: 3 }[name]; if (flat) { p.polygonOffset = true; p.polygonOffsetFactor = -flat; p.polygonOffsetUnits = -4 * flat; } await Promise.all(j); return lit(p, o);
    })(); cache.set(k, pr); return pr;
  }
  W.mat = mat;
  const meshes = g => { const o = []; g.updateMatrixWorld(true); g.traverse(m => { if (m.isMesh) o.push(m); }); return o; };
  const [arch, other, thin, glow, glass, units, props] = await Promise.all(['arch', 'other', 'thin', 'glow', 'glass', 'units', 'props'].map(n => glb(`geo/${n}.glb`)));
  const jobs = [], stat = (g, L, atlas) => { for (const m of meshes(g.scene)) jobs.push(mat(m.material.name, L, atlas).then(x => { const q = new THREE.Mesh(m.geometry, x); q.matrixAutoUpdate = false; q.name = m.material.name; scene.add(q); })); };
  stat(arch, 'MAP', 'arch'); stat(other, 'MAP', 'other'); stat(thin, 'VERT'); stat(glow, 'VERT');
  // window and partition glass: nearly invisible, picks up reflections at shallow angles
  W.glassU = { value: 1 }; const gm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: G, vertexShader: 'varying vec3 p,n; void main(){ p=(modelMatrix*vec4(position,1.)).xyz; n=normal; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }', fragmentShader: `#define ENVMAP_TYPE_CUBE_UV\n#define CUBEUV_TEXEL_WIDTH ${1 / (3 * envSize)}\n#define CUBEUV_TEXEL_HEIGHT ${1 / (4 * envSize)}\n#define CUBEUV_MAX_MIP ${Math.log2(4 * envSize) - 2}.0\n#include <common>\n#include <cube_uv_reflection_fragment>\nuniform sampler2D uEnv0,uEnv1,uEnv2; uniform float uEnvOn; varying vec3 p,n; void main(){ vec3 v=normalize(p-cameraPosition),N=normalize(n); if(dot(v,N)>0.) N=-N; float c=max(0.,-dot(v,N)); float f=.04+.96*pow(1.-c,5.); f=min(f*1.8,.85); vec3 r=reflect(v,N); vec3 e=p.z>-7.?textureCubeUV(uEnv2,r,.03).rgb:p.x<17.?textureCubeUV(uEnv0,r,.03).rgb:textureCubeUV(uEnv1,r,.03).rgb; gl_FragColor=vec4(e*f*uEnvOn,f*.6+.03); }` });
  W.glass = []; for (const m of meshes(glass.scene)) { const q = new THREE.Mesh(m.geometry, gm); q.renderOrder = 5; W.glass.push(q); scene.add(q); }
  // desks
  J.desks.forEach((d, i) => { const m = new THREE.Matrix4().makeRotationY(d.yaw * Math.PI / 180).setPosition(d.x, 0, -d.y); W.desks.push({ i, m, x: d.x, z: -d.y, yaw: d.yaw * Math.PI / 180, v: d.v, pod: d.pod, k: d.k, seat: new THREE.Vector3(0, 0, .62).applyMatrix4(m), units: J.units[d.v] }); });
  const split = g => { const o = {}; for (const m of meshes(g.scene)) { let q = m; while (q.parent && q.parent !== g.scene) q = q.parent; (o[q.name] ||= []).push(m); } return o; };
  const us = split(units), ps = split(props);
  for (let v = 0; v < 4; v++) { const it = W.desks.filter(d => d.v === v).map(d => ({ m: d.m.clone(), a: { aCell: [d.i % 10, d.i / 10 | 0] } })); jobs.push(Promise.all(us['unit' + v].map(async m => ({ geometry: m.geometry, material: await mat(m.material.name, 'MAP', 'desks') }))).then(parts => { W.inst.push(new Inst(parts, it).add(scene)); })); }
  // things on desks, plants, small wall items
  const by = {}; for (const p of J.place) (by[p.n] ||= []).push(p); const FAR = { keyboard: 15, mouse: 12, pen: 6, coffee: 8, phone: 12, sticky: 9, pens: 13, mug: 16, busylight: 12, notebook: 16, pad: 16, sheet: 14, headphones: 15, photo: 16, tissues: 18, bottle: 18, plant_desk: 20, tray: 20 };
  W.place = by; const TINT = { mug: 'ceramic', bottle: 'white_metal', backpack: 'weave' };
  for (const [n, list] of Object.entries(by)) {
    const parts = ps['prop_' + n]; if (!parts) { console.warn('prop', n); continue; } if (n === 'busylight') continue;
    const it = list.map(p => ({ m: fromBl(p.m), a: { aProbe: p.probe, ...(TINT[n] ? { aTint: hex(p.tint || '#ececea').toArray() } : {}) }, desk: p.desk }));
    jobs.push(Promise.all(parts.map(async m => { let x = await mat(m.material.name, 'INST'); if (TINT[n]) { const base = x.userData.o, tinted = m.material.name === TINT[n]; const key = 'T' + n + m.material.name; if (!cache.has(key)) { const c = lit({ color: tinted && !x.map ? 0xffffff : x.color, roughness: x.roughness, metalness: x.metalness, map: x.map, normalMap: x.normalMap, roughnessMap: x.roughnessMap }, { ...base, tint: tinted }); cache.set(key, c); } x = cache.get(key); } return { geometry: m.geometry, material: x }; })).then(parts => { const I = new Inst(parts, it, { far: FAR[n] }).add(scene); I.name = n; W.inst.push(I); }));
  }
  W.propGeo = ps; await Promise.all(jobs); return W;
}
// daylight and lamp strengths -> light probes
export function applyLight() {
  const a = G.uKDay.value, b = G.uKLamp.value, t = W.probeTex.image.data, [p, q] = W.probes, o = W.amb;
  for (let i = 0, k = 0; i < NP * 6; i++, k += 3) { o[k] = p[k] * a.r + q[k] * b.r; o[k + 1] = p[k + 1] * a.g + q[k + 1] * b.g; o[k + 2] = p[k + 2] * a.b + q[k + 2] * b.b; t[i * 4] = o[k]; t[i * 4 + 1] = o[k + 1]; t[i * 4 + 2] = o[k + 2]; t[i * 4 + 3] = 1; }
  W.probeTex.needsUpdate = true;
}
// light at any point where a person can stand (between the calculated points)
export function ambAt(x, z, out) {
  const g = W.J.probeGrid, u = Math.min(g.nx - 1.001, Math.max(0, (x - g.x0) / (g.x1 - g.x0) * (g.nx - 1))), v = Math.min(g.ny - 1.001, Math.max(0, (-z - g.y0) / (g.y1 - g.y0) * (g.ny - 1))), i = u | 0, j = v | 0, a = u - i, b = v - j, s = g.start;
  const w = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b], id = [s + j * g.nx + i, s + j * g.nx + i + 1, s + (j + 1) * g.nx + i, s + (j + 1) * g.nx + i + 1];
  for (let f = 0; f < 6; f++) { let r = 0, G_ = 0, B = 0; for (let k = 0; k < 4; k++) { const o = (id[k] * 6 + f) * 3; r += W.amb[o] * w[k]; G_ += W.amb[o + 1] * w[k]; B += W.amb[o + 2] * w[k]; } out[f].set(r, G_, B); } return out;
}
export function ambOf(i, out) { for (let f = 0; f < 6; f++) out[f].fromArray(W.amb, (i * 6 + f) * 3); return out; }
