'use strict';
// Runs inside the page on the big screen, before the game starts. A page that is drawn into a picture cannot capture the mouse, which games need for looking around,
// so the office does it: the game asks as usual, your own window captures the mouse, and its movements arrive here. Nothing else of the page is touched.
const { webFrame, ipcRenderer } = require('electron');
webFrame.executeJavaScript(`(() => {
  let el = null; const tell = () => { document.dispatchEvent(new Event('pointerlockchange')); document.dispatchEvent(new CustomEvent('office-lock', { detail: !!el })); };
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => el });
  Element.prototype.requestPointerLock = function () { el = this; setTimeout(tell); return Promise.resolve(); }; Document.prototype.exitPointerLock = function () { if (el) { el = null; setTimeout(tell); } };
  document.addEventListener('office-move', e => { const [x, y, kind] = e.detail || []; if (kind === 'out') return document.exitPointerLock(); if (!el) return; const o = { bubbles: true, cancelable: true, view: window, movementX: x, movementY: y, clientX: innerWidth / 2, clientY: innerHeight / 2 }; el.dispatchEvent(new PointerEvent('pointermove', { ...o, pointerType: 'mouse', pointerId: 1, isPrimary: true })); el.dispatchEvent(new MouseEvent('mousemove', o)); });
})()`);
document.addEventListener('office-lock', e => ipcRenderer.send('game:lock', !!e.detail));
ipcRenderer.on('game:move', (e, x, y, kind) => document.dispatchEvent(new CustomEvent('office-move', { detail: [x, y, kind] })));
