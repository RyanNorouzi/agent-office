import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export const BASE = 'office://app/assets/';
export const progress = { done: 0, total: 0, on: null };
const step = p => { progress.total++; return p.finally(() => { progress.done++; progress.on?.(progress.done / progress.total); }); };
const FORMATS = { 1: THREE.RGB_S3TC_DXT1_Format, 3: THREE.RGBA_S3TC_DXT5_Format, 5: THREE.RED_GREEN_RGTC2_Format, 6: THREE.RGB_BPTC_UNSIGNED_Format };
export const bin = async url => { const r = await fetch(BASE + url); if (!r.ok) throw new Error('missing ' + url); return r.arrayBuffer(); };
export const json = async url => (await fetch(BASE + url)).json();
const texCache = new Map();
// .tx: compressed texture with all its sizes. {srgb, clamp, skip}: skip drops the largest sizes to save graphics memory
export function tx(url, o = {}) {
  const key = url + '|' + (o.skip || 0) + (o.clamp ? 'c' : '');
  if (texCache.has(key)) return texCache.get(key);
  const p = step((async () => {
    const b = await bin(url), d = new DataView(b), fmt = d.getUint32(4, true); let w = d.getUint32(8, true), h = d.getUint32(12, true); const n = d.getUint32(16, true); let off = 20, mips = [];
    for (let i = 0; i < n; i++) { const s = d.getUint32(off, true); mips.push({ data: new Uint8Array(b, off + 4, s), width: Math.max(1, w >> i), height: Math.max(1, h >> i) }); off += 4 + s; }
    const skip = Math.min(o.skip || 0, mips.length - 1); if (skip) { mips = mips.slice(skip).map(m => ({ ...m, data: m.data.slice() })); w = mips[0].width; h = mips[0].height; }
    const t = new THREE.CompressedTexture(mips, w, h, FORMATS[fmt], fmt === 6 ? THREE.HalfFloatType : THREE.UnsignedByteType);
    t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = mips.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.anisotropy = o.aniso ?? 8; if (o.srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  })());
  texCache.set(key, p); return p;
}
const gl = new GLTFLoader();
export const glb = url => step(bin(url).then(b => gl.parseAsync(b, '')));
