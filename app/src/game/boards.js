// smart boards: a big screen on wheels next to the desk of whoever you talk to. It shows a real browser that you and the agent both use (src/board.js)
import * as THREE from 'three';
import { W, ambAt } from './world.js';
import { lit } from './materials.js';
import { scrU, wrap } from './screens.js';
import { MAC } from './status.js';
const SW = 1.66, SH = SW * 9 / 16, CY = 1.41, TURN = .38, DIST = 1.1, BAR = 54, PAD = 24, S = 1.5, SANS = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';
const el = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.filter(x => x != null && x !== '')); return e; }, host = u => { try { const x = new URL(u); return x.protocol === 'file:' ? decodeURIComponent(x.pathname.split('/').pop()) : x.host.replace(/^www\./, ''); } catch { return ''; } };
export const cardWidth = w => Math.min(460, w * .42) + 24;
function rounded(w, h, r, d) { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return new THREE.ExtrudeGeometry(s, { depth: d - .008, bevelEnabled: true, bevelThickness: .004, bevelSize: .004, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -d + .004); }

class Stand {
  constructor(scene, screens) {
    const g = this.g = new THREE.Group(), amb = this.amb = Array.from({ length: 6 }, () => new THREE.Vector3()), U = { uAmb: { value: amb }, uScreenC: { value: new THREE.Vector3() }, uScreenP: { value: new THREE.Vector3() } }, mat = p => lit(p, { L: 'AMB', uniforms: U });
    const dark = mat({ color: 0x17191b, roughness: .42 }), pale = mat({ color: 0xb9bdc0, roughness: .38, metalness: .55 }), rub = mat({ color: 0x1a1a1a, roughness: .8 }), add = (geo, m, x, y, z, rx = 0, rz = 0) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); q.rotation.set(rx, 0, rz); g.add(q); return q; };
    add(rounded(SW + .07, SH + .1, .018, .055), dark, 0, CY - .012, 0); add(new THREE.BoxGeometry(.9, .42, .05), dark, 0, CY - .02, -.075); add(new THREE.CylinderGeometry(.004, .004, .002, 12), pale, SW / 2 - .03, CY - SH / 2 - .036, .0045, Math.PI / 2);
    for (const s of [-1, 1]) { add(new THREE.CylinderGeometry(.024, .024, 1.36, 20), pale, s * .3, .78, -.115); add(rounded(.07, .66, .03, .045), pale, s * .44, .115, -.06, -Math.PI / 2); for (const z of [-.33, .21]) { add(new THREE.CylinderGeometry(.036, .036, .024, 18), rub, s * .44 - .014, .036, z, 0, Math.PI / 2); add(new THREE.CylinderGeometry(.036, .036, .012, 18), rub, s * .44 + .012, .036, z, 0, Math.PI / 2); } }
    add(new THREE.BoxGeometry(.9, .04, .07), pale, 0, .105, -.115); add(new THREE.BoxGeometry(.62, .03, .03), pale, 0, .62, -.115); add(rounded(.58, .2, .02, .014), dark, 0, .80, .0, -Math.PI / 2);
    const page = this.canvas = document.createElement('canvas'); page.width = 1923; page.height = 1083; page.tabIndex = 0; page.setAttribute('role', 'application'); page.setAttribute('aria-label', 'Page on the smart board'); this.x = page.getContext('2d', { alpha: false }); this.x.fillStyle = '#fff'; this.x.fillRect(0, 0, 1923, 1083); const msg = this.msg = document.createElement('canvas'); msg.width = 1923; msg.height = 1083; this.mx = msg.getContext('2d', { alpha: false });
    const t = this.tex = new THREE.CanvasTexture(msg); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = lit({ color: 0x040405, roughness: .3 }, { L: 'AMB', uniforms: U, patch: screens.patch(t, false) }); m.customProgramCacheKey = () => 'board-screen'; this.glass = add(new THREE.PlaneGeometry(SW, SH), m, 0, CY, .0052);
    const hc = document.createElement('canvas'); hc.width = hc.height = 64; const h = hc.getContext('2d'); h.fillStyle = 'rgba(224,138,106,.45)'; h.beginPath(); h.arc(32, 32, 30, 0, 7); h.fill(); h.fillStyle = '#e08a6a'; h.beginPath(); h.arc(32, 32, 15, 0, 7); h.fill(); h.lineWidth = 4; h.strokeStyle = '#fff'; h.stroke(); this.hm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(hc), transparent: true, depthWrite: false }); this.hand = add(new THREE.PlaneGeometry(.075, .075), this.hm, 0, CY, .009); this.hand.visible = false;
    const sc = document.createElement('canvas'); sc.width = 128; sc.height = 64; const q = sc.getContext('2d'); q.setTransform(1, 0, 0, .5, 0, 0); const r = q.createRadialGradient(64, 64, 6, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.42)'); r.addColorStop(.55, 'rgba(0,0,0,.2)'); r.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = r; q.fillRect(0, 0, 128, 128); add(new THREE.PlaneGeometry(1.9, 1.05), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }), 0, .004, -.06, -Math.PI / 2);
    g.visible = false; scene.add(g); this.sid = null; this.id = null; this.page = false; this.st = {}; this.level = 'off'; this.home = new THREE.Vector3(); this.n = new THREE.Vector3(); this.slide = 1; this.mk = '';
  }
  // where it stands: in the aisle behind the person, on whichever side has room, turned a little towards you
  put(d, player, others, from) {
    const spot = (s, x, z) => { const p = new THREE.Vector3(-s * x, 0, z).applyMatrix4(d.m), n = new THREE.Vector3(s * Math.sin(TURN), 0, -Math.cos(TURN)).transformDirection(d.m); return { s, p, n }; }, room = q => { for (const k of [-.85, -.45, 0, .45, .85]) for (const b of player.floor) { const X = q.p.x + q.n.z * k, Z = q.p.z - q.n.x * k; if (X > b[0] - .16 && X < b[2] + .16 && Z > b[1] - .16 && Z < b[3] + .16) return false; } return others.every(o => o === this || !o.g.visible || o.home.distanceTo(q.p) > 1.95); };
    const all = []; for (const z of [1.96, 1.84, 2.08]) for (const x of [.8, .95, .65, 1.1]) for (const s of [from, -from]) all.push(spot(s, x, z)); const free = all.find(room), q = free || all[0]; this.ok = !!free; this.s = q.s; this.d = d; this.home.copy(q.p); this.n.copy(q.n); this.g.rotation.y = Math.atan2(q.n.x, q.n.z); this.side = new THREE.Vector3(-q.s, 0, 0).transformDirection(d.m); ambAt(q.p.x, q.p.z, this.amb); this.g.position.copy(q.p); this.g.updateMatrixWorld(true);
    const ex = Math.abs(q.n.z) * .87 + Math.abs(q.n.x) * .33, ez = Math.abs(q.n.x) * .87 + Math.abs(q.n.z) * .33; this.box = [q.p.x - ex, q.p.z - ez, q.p.x + ex, q.p.z + ez];
  }
  center(out) { return out.copy(this.g.position).setY(CY); }
  source(c) { if (this.tex.image !== c) { this.tex.image = c; this.tex.dispose(); } this.tex.needsUpdate = true; }
  // what it says when no page is up
  text(big, small, warn) {
    const k = big + small; if (k === this.mk) return; this.mk = k; const c = this.mx; c.setTransform(1.0015, 0, 0, 1.0027, 0, 0); c.fillStyle = '#12171c'; c.fillRect(0, 0, 1920, 1080); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = warn ? '#fbb315' : '#f0efec'; c.font = `600 84px ${SANS}`; const L = wrap(c, big, 1500, 2); let y = 500 - (L.length - 1) * 50; for (const l of L) { c.fillText(l, 960, y); y += 100; } c.fillStyle = '#b3bac1'; c.font = `400 46px ${SANS}`; for (const l of wrap(c, small, 1360, 4)) { c.fillText(l, 960, y); y += 64; } if (this.shown === 'msg') this.source(this.msg);
  }
}

export class SmartBoards {
  constructor(scene, screens, roster, player, root, api) {
    Object.assign(this, { scene, screens, roster, player, api }); player.floor = player.boxes.slice(); this.list = []; this.cur = null; this.using = false; this.v = new THREE.Vector3(); this.v2 = new THREE.Vector3(); this.sph = new THREE.Sphere(new THREE.Vector3(), 1.1); this.build(root);
    roster.narrow = (x, z) => this.list.some(o => o.g.visible && Math.abs(o.home.z - z) < .6 && Math.abs(o.home.x - x) < 9);
    office.board.onState(s => this.state(s)); office.board.onFrame((sid, r, b) => this.frame(sid, r, b));
  }
  start() { office.board.all().then(l => l.forEach(s => this.state(s))); }
  // you changed floors: the boards of the other floor stay there
  move(roster) { this.close(); this.roster = roster; for (const o of this.list) { const was = o.g.visible; o.g.visible = !!o.id && roster.agents.has(o.id) && o.d === roster.deskOf(o.id); if (was && !o.g.visible && o.page) { o.level = 'off'; office.board.do(o.sid, 'watch', 'off'); } } this.walls(); this.start(); }
  of(id) { return this.list.find(o => o.id === id) || null; }
  can(a) { return a?.talk?.via === 'claude' && !a.noBoard && this.roster.deskOf(a.id) != null; }
  // a board next to this agent's desk, wheeled in if there is none yet
  bring(a, see) {
    let o = this.of(a.id); const d = this.roster.deskOf(a.id); if (!d) return null; if (o && o.d === d) return o;
    if (!o) { o = this.list.find(o => !o.page && o !== this.cur && (o.g.visible || !this.api.name(o.id))) || null; if (!o) { o = new Stand(this.scene, this.screens); this.list.push(o); } Object.assign(o, { id: a.id, sid: a.talk.sid, page: false, st: {}, level: 'off', mk: '', shown: null }); o.hand.visible = false; }
    const L = this.v.set(0, 0, .6).applyMatrix4(d.m), side = Math.sign(this.v2.set(1, 0, 0).transformDirection(d.m).dot(L.sub(this.player.cam.position).negate())) || 1; o.put(d, this.player, this.list, side); o.g.visible = true; o.slide = see ? 0 : 1; this.walls(); return o;
  }
  walls() { this.player.boxes = [...this.player.floor, ...this.list.filter(o => o.g.visible).map(o => o.box)]; }
  open(a) { this.cur = this.can(a) ? this.bring(a, true) : null; this.show(); return this.cur; }
  close() { this.use(false); this.cur = null; }
  // you, the person and the board in one view
  viewOf(o) { const L = (x, y, z) => new THREE.Vector3(o.s * x, y, z).applyMatrix4(o.d.m); return { pos: L(1.36, 1.47, .02), at: L(-.42, 1.25, 1.12) }; }
  // right in front of it, so that it fills the space next to the conversation
  close_up(o, w, h) { const fw = w - cardWidth(w) - PAD * 2, fh = h - PAD * 2 - BAR, px = Math.min(fw, fh * 16 / 9), k = px / SW, y = CY + BAR / 2 / k, p = o.home.clone().setY(y); return { pos: p.clone().addScaledVector(o.n, DIST), at: p, fov: 2 * Math.atan(h / (2 * k * DIST)) * 180 / Math.PI }; }

  // ---- what the browser tells us
  state(s) {
    if (s.sid === 'game') return this.api.game.board(s);
    let o = this.list.find(o => o.sid === s.sid); if (s.closed) { if (o) { o.page = false; o.st = {}; o.level = 'off'; o.hand.visible = false; this.x0(o); this.show(); } return; }
    if (!o) { const a = [...this.roster.agents.values()].find(a => a.talk?.via === 'claude' && a.talk.sid === s.sid); o = a && this.bring(a, true); if (!o) { office.board.do(s.sid, 'ack'); return; } }
    if (s.opened) { if (o === this.cur) this.err(''); if (!o.page) this.x0(o); o.page = true; if (s.opened === 'agent' && this.cur !== o) this.api.say(`“${this.title(o)}” put a page on its smart board.`); } else if (s.url && !o.page) o.page = true;
    if (s.hand) { o.at = { ...(o.at || { x: 640, y: 360 }), ...s.hand }; o.handT = 2.6; } if (s.say) this.api.say(s.say); Object.assign(o.st, s); if (o === this.cur) this.show(); this.words(o);
  }
  x0(o) { o.x.fillStyle = '#fff'; o.x.fillRect(0, 0, o.canvas.width, o.canvas.height); o.fresh = false; }
  title(o) { return this.api.name(o.id) || 'An agent'; }
  frame(sid, r, b) {
    if (sid === 'game') return this.api.game.frame(r, b);
    const o = this.list.find(o => o.sid === sid); try { if (!o) return; if (o.canvas.width !== r.W || o.canvas.height !== r.H) { o.canvas.width = r.W; o.canvas.height = r.H; if (o.shown === 'page') o.tex.dispose(); } const f = new VideoFrame(b, { format: 'BGRX', codedWidth: r.w, codedHeight: r.h, timestamp: 0 }); o.x.drawImage(f, r.x, r.y); f.close(); o.dirty = true; if (!o.fresh) { o.fresh = true; this.words(o); if (o === this.cur) this.show(); } } catch (e) { console.warn('board picture', e.message); } finally { office.board.do(sid, 'ack'); }
  }
  words(o) { const s = o.st, a = this.roster.agents.get(o.id); if (s.error) o.text('This page did not open', s.error, true); else if (o.page) o.text('Opening the page…', host(s.url) || ''); else if (this.api.away(a)) o.text('Smart board', 'This agent is open in the Claude app, so it cannot use the board from there. You can: click here to open a website.'); else o.text('Smart board ready', 'Ask to see a website here, or click to open one yourself.'); const w = o.page && o.fresh && !s.error ? 'page' : 'msg'; if (w !== o.shown) { o.shown = w; o.source(w === 'page' ? o.canvas : o.msg); } }

  // ---- your view of it: the page itself laid exactly over the board, with a bar like any browser has
  build(root) {
    const b = (label, tip, f) => { const e = el('button', 'quiet', label); e.type = 'button'; e.title = tip; e.setAttribute('aria-label', tip); e.addEventListener('click', () => { f(); if (this.page()) this.cur.canvas.focus({ preventScroll: true }); }); return e; }, go = w => office.board.do(this.cur.sid, 'go', w);
    this.back = b('←', 'Back', () => go('back')); this.fwd = b('→', 'Forward', () => go('forward')); this.re = b('↻', 'Reload', () => go(this.cur.st.loading ? 'stop' : 'reload')); this.addr = el('input'); this.addr.type = 'text'; this.addr.spellcheck = false; this.addr.placeholder = 'Type a web address, for example example.com'; this.addr.setAttribute('aria-label', 'Web address'); this.addr.addEventListener('focus', () => this.addr.select());
    this.clear = b('Clear board', 'Take the page off the board', () => office.board.do(this.cur.sid, 'close')); this.out = el('button', '', 'Step back'); this.out.type = 'button'; this.out.title = 'Step back (Esc)'; this.out.addEventListener('click', () => this.api.stepBack());
    this.bar = el('form', 'bar', this.back, this.fwd, this.re, this.addr, this.clear, this.out); this.bar.addEventListener('submit', async e => { e.preventDefault(); const o = this.cur, u = this.addr.value.trim(); if (!o || !u) return; this.err(''); const r = await office.board.open(o.id, u); if (this.cur !== o || !this.using) return; if (!r?.ok) { if (r?.why !== o.st.error) this.err(r?.why || 'It could not be opened.'); if (document.activeElement === this.addr) this.addr.select(); return; } if (document.activeElement === this.addr) { this.addr.blur(); this.toPage = true; this.show(); } });
    this.no = el('p', 'berr'); this.no.setAttribute('role', 'alert'); this.dot = el('i', 'hand'); this.load = el('i', 'loading'); this.screen = el('div', 'glass'); this.box = el('section', 'sboard', this.bar, this.screen, this.no); this.box.setAttribute('aria-label', 'Smart board'); root.append(this.box);
  }
  err(t) { this.no.textContent = t; }
  page() { return !!(this.cur?.page && this.cur.fresh && !this.cur.st.error); }
  show() {
    const o = this.cur; this.api.row(o && { page: o.page, error: o.st.error, host: host(o.st.url), title: o.st.title, using: this.using }); if (!o) return; this.words(o); if (!this.using) return; const s = o.st; this.back.disabled = !s.back; this.fwd.disabled = !s.forward; this.re.disabled = this.clear.disabled = !o.page; this.re.textContent = s.loading ? '×' : '↻'; this.re.title = s.loading ? 'Stop loading' : 'Reload'; this.re.setAttribute('aria-label', this.re.title); if (document.activeElement !== this.addr) this.addr.value = o.page ? s.show || s.url || '' : ''; this.box.classList.toggle('busy', !!(o.page && s.loading));
    const want = this.page() ? [o.canvas, this.dot, this.load] : [this.load]; if (this.screen.childNodes.length !== want.length || this.screen.firstChild !== want[0]) { this.screen.replaceChildren(...want); this.wire(o.canvas); } if (this.toPage && this.page()) { this.toPage = false; if (document.activeElement === document.body) o.canvas.focus({ preventScroll: true }); } o.canvas.style.cursor = CURSOR[s.cursor] || (/^(pointer|text|wait|help|crosshair|move|grab|grabbing|progress|copy|cell|none|not-allowed|zoom-in|zoom-out)$/.test(s.cursor) ? (s.cursor === 'pointer' ? 'default' : s.cursor) : 'default');
  }
  use(on) {
    if (on === this.using || (on && !this.cur)) return; this.using = on; this.err(''); if (on) { this.show(); this.box.classList.add('on'); (this.page() ? this.cur.canvas : this.addr).focus({ preventScroll: true }); /* at once, so nothing you type on the way there lands in the chat */ } else { this.box.classList.remove('on', 'there'); this.screen.replaceChildren(); if (this.cur) { office.board.do(this.cur.sid, 'input', { t: 'leave' }); this.cur.dirty = true; } if (this.box.contains(document.activeElement)) document.activeElement.blur(); this.show(); }
  }
  wire(c) {
    if (c.wired) return; c.wired = true; const send = e => this.cur && office.board.do(this.cur.sid, 'input', e), at = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * c.width / S, y: (e.clientY - r.top) / r.height * c.height / S }; }, mods = e => [e.shiftKey && 'shift', e.ctrlKey && 'control', e.altKey && 'alt', e.buttons & 1 && 'leftButtonDown', e.buttons & 2 && 'rightButtonDown', e.buttons & 4 && 'middleButtonDown'].filter(Boolean); let mv = null, down = 0;
    const move = e => { if (!mv) requestAnimationFrame(() => { const m = mv; mv = null; if (m) send(m); }); mv = { t: 'move', ...at(e), mods: mods(e) }; }, flush = () => { if (mv) { send(mv); mv = null; } };
    c.addEventListener('mousemove', e => { if (!down) move(e); }); addEventListener('mousemove', e => { if (down) move(e); }); c.addEventListener('mouseleave', () => { if (!down) { mv = null; send({ t: 'leave' }); } });
    c.addEventListener('mousedown', e => { e.preventDefault(); c.focus({ preventScroll: true }); flush(); down |= 1 << e.button; send({ t: 'down', ...at(e), button: e.button, n: e.detail, mods: mods(e) }); }); addEventListener('mouseup', e => { if (!(down & 1 << e.button)) return; down &= ~(1 << e.button); flush(); send({ t: 'up', ...at(e), button: e.button, n: e.detail, mods: mods(e) }); });
    c.addEventListener('contextmenu', e => e.preventDefault()); c.addEventListener('wheel', e => { e.preventDefault(); const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 600 : 1; send({ t: 'wheel', ...at(e), dx: -e.deltaX * k, dy: -e.deltaY * k, mods: mods(e) }); }, { passive: false });
    c.addEventListener('keydown', e => {
      const k = e.key.toLowerCase(), ctl = MAC ? e.metaKey : e.ctrlKey && !e.altKey; if ((/^F\d+$/.test(e.key) && e.key !== 'F5') || (MAC && ctl && !/^[acvxzyrl[\]]$/.test(k))) return; /* the rest of the Cmd keys belong to the menu bar */ e.stopPropagation(); e.preventDefault(); if (MAC && ctl && e.shiftKey && k === 'z') return send({ t: 'edit', k: 'y' }); if (e.key === 'Escape') return this.api.stepBack(); if (ctl && !e.shiftKey && 'acvxzy'.includes(k)) return send({ t: 'edit', k }); if ((ctl && k === 'r') || e.key === 'F5') return office.board.do(this.cur.sid, 'go', 'reload'); if (ctl && k === 'l') return this.addr.focus(); if (MAC ? ctl && (k === '[' || k === ']') : e.altKey && !e.ctrlKey && (k === 'arrowleft' || k === 'arrowright')) return office.board.do(this.cur.sid, 'go', k === 'arrowleft' || k === '[' ? 'back' : 'forward'); if (MAC && ctl) return;
      if (NAMED[e.key]) return send({ t: 'key', k: NAMED[e.key], mods: mods(e) }); if (e.key.length === 1) send(/^[\x21-\x7e]$/.test(e.key) && !(e.altKey && (MAC || e.ctrlKey)) ? { t: 'key', k: e.key, mods: mods(e) } : { t: 'text', text: e.key }); });
  }

  // ---- every frame
  hit(ray) { const h = ray.intersectObjects(this.list.filter(o => o.g.visible).map(o => o.glass), false)[0]; return h && this.list.find(o => o.glass === h.object); }
  aim(eye, fwd) { let b = null, bl = 3.2; for (const o of this.list) { if (!o.g.visible || !this.roster.agents.get(o.id)) continue; const v = o.center(this.v).sub(eye), L = v.length(); if (L > bl || v.dot(o.n) > -.2 * L) continue; const t = v.dot(o.n) / fwd.dot(o.n); if (!(t > 0)) continue; const p = this.v2.copy(fwd).multiplyScalar(t).sub(v); if (Math.abs(p.y) > SH / 2 + .05 || Math.hypot(p.x, p.z) > SW / 2 + .05) continue; b = o; bl = L; } return b; }
  update(dt, eye, fr, cam, w, h, arrived) {
    for (const o of this.list) {
      if (!o.g.visible) continue; const a = this.roster.agents.get(o.id); if (!a) { if (o.page && o.st.sid) office.board.do(o.sid, 'close'); if (o !== this.cur) { o.g.visible = false; o.id = o.sid = null; o.page = false; this.walls(); } continue; }
      if (o.slide < 1) { o.slide = Math.min(1, o.slide + dt / 1.5); const k = 1 - (1 - o.slide) ** 3; o.g.position.copy(o.home).addScaledVector(o.side, (1 - k) * 2.6); }
      this.sph.center.copy(o.center(this.v)); const near = this.sph.center.distanceTo(eye) < 10 && fr.intersectsSphere(this.sph), lv = !o.page ? 'off' : o === this.cur && this.using ? 'use' : near ? 'look' : 'off'; if (lv !== o.level) { o.level = lv; if (o.page) office.board.do(o.sid, 'watch', lv); }
      if (o.dirty && o.shown === 'page' && !(o === this.cur && this.using && arrived)) { o.dirty = false; o.tex.needsUpdate = true; }
      if (o.handT > 0) { o.handT -= dt; const u = o.at.x / 1280 - .5, v = .5 - o.at.y / 720, k = 1 - Math.exp(-dt * 12), p = o.hand.position; if (!o.hand.visible) p.set(u * SW, CY + v * SH, .009); else { p.x += (u * SW - p.x) * k; p.y += (CY + v * SH - p.y) * k; } o.hand.visible = o.handT > 0; o.hm.opacity = Math.min(1, o.handT * 2); o.hm.color.setScalar(scrU.uSK.value * .8); }
    }
    const o = this.cur; if (!this.using || !o) return; const c = [this.at2(o, -1, 1, cam, w, h), this.at2(o, 1, -1, cam, w, h)];
    const key = c.flat().map(v => v.toFixed(1)).join(); if (arrived && key !== this.rk) { this.rk = key; const st = this.screen.style, [x0, y0] = c[0], [x1, y1] = c[1]; st.left = x0 + 'px'; st.top = y0 + 'px'; st.width = x1 - x0 + 'px'; st.height = y1 - y0 + 'px'; this.bar.style.left = x0 + 'px'; this.bar.style.width = x1 - x0 + 'px'; this.bar.style.top = y0 - BAR - 6 + 'px'; this.no.style.left = x0 + 'px'; this.no.style.top = y0 + 12 + 'px'; this.no.style.maxWidth = x1 - x0 - 24 + 'px'; }
    this.box.classList.toggle('there', arrived); this.dot.classList.toggle('on', o.handT > 0); if (o.at) { this.dot.style.left = o.at.x / 12.8 + '%'; this.dot.style.top = o.at.y / 7.2 + '%'; }
  }
  at2(o, x, y, cam, w, h) { const p = this.v.set(x * SW / 2, CY + y * SH / 2, .0052).applyMatrix4(o.g.matrixWorld).project(cam); return [(p.x + 1) / 2 * w, (1 - p.y) / 2 * h]; }
  relight() { for (const o of this.list) if (o.g.visible) ambAt(o.home.x, o.home.z, o.amb); }
}
const NAMED = { Enter: 'Return', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab', ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown' };
const CURSOR = { hand: 'pointer', 'ns-resize': 'ns-resize', 'ew-resize': 'ew-resize', 'nesw-resize': 'nesw-resize', 'nwse-resize': 'nwse-resize', 'col-resize': 'col-resize', 'row-resize': 'row-resize', 'nodrop': 'no-drop' };
