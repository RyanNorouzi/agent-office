// first-person walking with sliding collisions
import * as THREE from 'three';
import { W } from './world.js';
const EYE = 1.67, RAD = .24;
export class Player {
  constructor(cam) { this.cam = cam; this.p = new THREE.Vector3(18.1, EYE, -4.4); this.yaw = .35; this.pitch = -.03; this.v = new THREE.Vector3(); this.keys = {}; this.step = 0; this.bob = 0; this.boxes = this.build(); this.onStep = null; this.sens = 1; }
  build() {
    const B = [], J = W.J, b = (x0, y0, x1, y1) => B.push([x0, -y1, x1, -y0]), c = (x, y, r) => b(x - r, y - r, x + r, y + r);     // floor plan: x to the east, y to the north
    b(-2, -2, .02, 26); b(-2, -2, 37, .06); b(34.62, -2, 37, 26); b(-2, 23.62, 37, 26); for (const x of J.pods.x) for (const y of J.pods.y) b(x - 3.2, y - .78, x + 3.2, y + .78); for (const d of J.desks) { const a = d.yaw * Math.PI / 180; c(d.x + Math.sin(a) * .66, d.y - Math.cos(a) * .66, .22); }
    for (const x of [8.53, 16.73, 24.93]) for (const y of [11.2, 20.6]) c(x, y, .2); b(0, 11, .5, 20.8); b(1, 0, 6.4, .64); b(0, 0, .84, .74); b(2.28, 3.18, 4.92, 4.02); for (const x of [2.8, 3.6, 4.4]) { c(x, 2.9, .18); c(x, 4.3, .18); }
    b(10.6, 4.95, 12.6, 5.8); b(13.45, 2.4, 14.35, 4.4); c(10.4, 1.85, .42); c(12.2, 1.75, .42); b(11.0, 3.15, 12.2, 3.85); b(8.5, 0, 10.6, .45); b(14.92, 0, 15.04, 2); b(21.24, 0, 21.36, 2); b(22.05, 0, 24.8, .9); b(21.58, 0, 21.93, .55); b(24.2, 3.4, 24.9, 4.6); b(24.2, 1.0, 24.85, 1.7);
    for (const x of [9.2, 17.4, 25.6]) b(x - .5, 23.1, x + .5, 23.6); for (const x of [9.6, 13.4, 23.4]) b(x - .5, 7.52, x + .5, 7.98); for (const [x, y] of [[1, 22.9], [33.9, 8], [34.2, 22.9], [9.2, 8], [24.3, 7.7], [14.6, .9], [15.5, .75], [20.8, .8], [8.2, .9], [34.2, .8], [25.8, .9]]) c(x, y, .24);
    b(24.96, 0, 25.04, 3.98); b(24.96, 5.26, 25.04, 6.64); b(24.96, 6.56, 35, 6.64); b(28.1, 2.67, 32.3, 3.93); b(29, 0, 31.4, .5); for (const [x, y] of J.meet) c(x, y, .25); return B;
  }
  free(x, z) { return this.boxes.every(b => x < b[0] - RAD || x > b[2] + RAD || z < b[1] - RAD || z > b[3] + RAD); }
  push(p) { for (let n = 0; n < 3; n++) for (const b of this.boxes) { const cx = Math.max(b[0], Math.min(b[2], p.x)), cz = Math.max(b[1], Math.min(b[3], p.z)), dx = p.x - cx, dz = p.z - cz, d = dx * dx + dz * dz; if (d >= RAD * RAD) continue; if (d > 1e-9) { const l = Math.sqrt(d), k = (RAD - l) / l; p.x += dx * k; p.z += dz * k; } else { const l = p.x - b[0], r = b[2] - p.x, t = p.z - b[1], o = b[3] - p.z, m = Math.min(l, r, t, o); if (m === l) p.x = b[0] - RAD; else if (m === r) p.x = b[2] + RAD; else if (m === t) p.z = b[1] - RAD; else p.z = b[3] + RAD; } } }
  put(x, z, yaw) { this.p.set(x, EYE, z); this.v.set(0, 0, 0); this.yaw = yaw; this.pitch = -.02; this.cam.position.copy(this.p); this.cam.rotation.set(this.pitch, yaw, 0, 'YXZ'); }
  look(dx, dy) { this.yaw -= dx * .0021 * this.sens; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - dy * .0021 * this.sens)); }
  update(dt, on) {
    const k = this.keys; let f = on ? (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) : 0, s = on ? (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) : 0; const l = Math.hypot(f, s) || 1, sp = (k.ShiftLeft || k.ShiftRight ? 4.6 : 2.25); f /= l; s /= l; const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), tx = (-sn * f + cs * s) * sp, tz = (-cs * f - sn * s) * sp, a = 1 - Math.exp(-dt * 9); this.v.x += (tx - this.v.x) * a; this.v.z += (tz - this.v.z) * a;
    let n = Math.ceil(Math.hypot(this.v.x, this.v.z) * dt / .12) || 1; const ox = this.p.x, oz = this.p.z; for (let i = 0; i < n; i++) { this.p.x += this.v.x * dt / n; this.p.z += this.v.z * dt / n; this.push(this.p); } const mv = Math.hypot(this.p.x - ox, this.p.z - oz), go = mv / Math.max(dt, 1e-4); this.step += mv; if (this.step > (sp > 3 ? 1.05 : .74)) { this.step = 0; this.onStep?.(go, this.p.z < -9); } this.amp = (this.amp || 0) + (Math.min(1, go / 2) - (this.amp || 0)) * Math.min(1, dt * 7); this.bob += mv * 4.25;
    this.p.y = EYE; this.cam.position.set(this.p.x, EYE + Math.sin(this.bob) * .011 * this.amp, this.p.z); this.cam.position.x += Math.cos(this.bob * .5) * .008 * this.amp * cs; this.cam.position.z -= Math.cos(this.bob * .5) * .008 * this.amp * sn; this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
