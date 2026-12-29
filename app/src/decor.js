'use strict';
// What the shared floor can be furnished with. Used by the designer's tools (room.js) and by the game (game/floor.js), so both agree.
// Places are in metres on the floor plan: x from the west wall (0) to the east (35), y from the south wall (0) to the north windows (24).
const KINDS = {
  sofa: { w: 2.1, d: .95, what: 'a soft sofa for two or three' }, armchair: { w: .85, d: .85, what: 'a wooden lounge chair' }, coffee_table: { w: 1.25, d: .75, what: 'a low coffee table' }, shelf: { w: 1.1, d: .5, what: 'a wooden display shelf' },
  plant_big: { w: .6, d: .6, what: 'a potted plant, 1.4 m tall' }, plant_mid: { w: .6, d: .6, what: 'a potted plant, 0.8 m tall' }, plant_low: { w: 2.7, d: 1.7, what: 'a wide bed of low plants', flat: false }, vase: { w: .22, d: .22, what: 'a small ceramic vase, for a table or shelf (give height)' },
  rug: { w: 3, d: 2, what: 'a rug; give wide and deep in metres, and a color', flat: true, color: '#6b6f78', sized: true }, beanbag: { w: .95, d: .95, what: 'a bean bag; give a color', color: '#c96f4a' }, floor_lamp: { w: .4, d: .4, what: 'a standing lamp with a glowing shade; the color is the color of its light', color: '#ffd9a0' },
  arcade: { w: .72, d: .8, what: 'an arcade machine; give a color', color: '#3a4bd0' }, light_tube: { w: 1.4, d: .06, what: 'a glowing tube that hangs in the air or leans on a wall; give color, height and wide', flat: true, color: '#e0457b', hang: true, sized: true },
  neon: { w: 1, d: .06, what: 'a neon sign; give text, color, size (letter height in metres) and height', flat: true, color: '#ff8a5c', hang: true, text: true },
};
const LOOK = { walls: 'color', wood: 'color', carpet: 'color', ceiling: 'color', lamps: 'color', lamp_strength: 'number', light: 'word' }, LIGHTS = ['auto', 'day', 'evening', 'night'];
const num = (v, lo, hi, d) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }, hex = v => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : null), r2 = v => Math.round(v * 100) / 100;
// anything that comes from an agent or from the other office goes through these two
function look(name, v) { const k = LOOK[name]; if (!k) return null; if (k === 'color') return hex(v); if (k === 'number') { const n = num(v, .1, 2, null); return n == null ? null : r2(n); } return LIGHTS.includes(v) ? v : null; }
function item(v) {
  const k = v && Object.hasOwn(KINDS, String(v.kind)) && KINDS[v.kind]; if (!k) return null; const o = { kind: v.kind, x: r2(num(v.x, .1, 34.9, 17)), y: r2(num(v.y, .05, 23.9, 12)), turn: Math.round(num(v.turn, -3600, 3600, 0)) % 360 };
  if (k.color) o.color = hex(v.color) || k.color; if (k.hang || v.kind === 'vase') o.height = r2(num(v.height, 0, 3.6, k.hang ? 2.2 : 0)); if (k.sized) { o.wide = r2(num(v.wide, .2, 9, k.w)); o.deep = r2(num(v.deep, .2, 9, k.d)); } if (k.text) { o.text = String(v.text || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 40); o.size = r2(num(v.size, .08, 1, .3)); if (!o.text) return null; } return o;
}
const START = name => ({
  item: { rug: { kind: 'rug', x: 4.9, y: 15.9, turn: 0, wide: 4.6, deep: 3.4, color: '#7b8391' }, sofa: { kind: 'sofa', x: 6.55, y: 15.9, turn: 90 }, chair1: { kind: 'armchair', x: 5.4, y: 13.9, turn: 115 }, chair2: { kind: 'armchair', x: 5.4, y: 17.9, turn: 65 }, table: { kind: 'coffee_table', x: 5.15, y: 15.9, turn: 90 }, plant1: { kind: 'plant_big', x: .75, y: 11.35, turn: 40 }, plant2: { kind: 'plant_big', x: .75, y: 20.45, turn: 200 }, sign: { kind: 'neon', x: .16, y: 15.9, turn: 270, height: 3.43, size: .26, color: '#ff8a5c', text: name } },
  look: {},
});
module.exports = { KINDS, LOOK, LIGHTS, look, item, START };
