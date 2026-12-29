// real time of day: how high the sun is right now where this PC is, and what that does to the light
import * as THREE from 'three';
export function sunHeight(date) {
  const lat = 40.7, off = -date.getTimezoneOffset() / 60, jan = -new Date(date.getFullYear(), 0, 1).getTimezoneOffset() / 60, lon = Math.min(off, jan) * 15 + (Math.min(off, jan) === -5 ? 1 : 0);
  const start = Date.UTC(date.getUTCFullYear(), 0, 0), n = (date - start) / 864e5, dec = -23.44 * Math.cos(2 * Math.PI / 365 * (n + 10)) * Math.PI / 180, ut = date.getUTCHours() + date.getUTCMinutes() / 60, b = 2 * Math.PI * (n - 81) / 364, eot = (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60, ha = (ut + lon / 15 + eot - 12) * 15 * Math.PI / 180, la = lat * Math.PI / 180;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) * 180 / Math.PI;
}
const c = (r, g, b) => new THREE.Color(r, g, b);
// height of the sun -> colours. day: strength of daylight, lamp: strength of the office lights
const K = [
  { h: -12, day: c(.002, .003, .007), sky: c(.004, .006, .014), haze: c(.010, .012, .020), glow: c(.030, .020, .014), lamp: 1, night: 1 },
  { h: -5, day: c(.03, .04, .075), sky: c(.03, .045, .10), haze: c(.07, .07, .11), glow: c(.14, .07, .05), lamp: 1, night: 1 },
  { h: 0, day: c(.24, .20, .22), sky: c(.20, .19, .27), haze: c(.38, .27, .25), glow: c(.42, .17, .07), lamp: .95, night: .75 },
  { h: 6, day: c(1.05, .80, .58), sky: c(.62, .60, .66), haze: c(.78, .62, .50), glow: c(.35, .16, .05), lamp: .8, night: .2 },
  { h: 16, day: c(1.9, 1.75, 1.55), sky: c(1.15, 1.15, 1.18), haze: c(.95, .98, 1.02), glow: c(.05, .03, .01), lamp: .62, night: 0 },
  { h: 40, day: c(2.35, 2.25, 2.1), sky: c(1.4, 1.4, 1.42), haze: c(1.05, 1.12, 1.2), glow: c(0, 0, 0), lamp: .55, night: 0 },
];
export function lightFor(h) {
  h = Math.max(-12, Math.min(40, h)); let i = 0; while (i < K.length - 2 && h > K[i + 1].h) i++; const a = K[i], b = K[i + 1], t = (h - a.h) / (b.h - a.h), s = t * t * (3 - 2 * t), o = {};
  for (const k of ['day', 'sky', 'haze', 'glow']) o[k] = a[k].clone().lerp(b[k], s); o.lamp = a.lamp + (b.lamp - a.lamp) * s; o.night = a.night + (b.night - a.night) * s; return o;
}
