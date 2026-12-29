'use strict';
// background thread: re-reads the agents every couple of seconds and passes on only what changed
const { parentPort, workerData } = require('worker_threads'), { Collector } = require('./collector.js');
const c = new Collector({ cloudFile: workerData.cloudFile, extra: workerData.extra, projects: workerData.projects }), seen = new Map(), agents = new Map(); let slow = false, first = true, timer, focus = null, chatRev = null;
// the conversation you have open is followed more closely than the rest
function chat() { if (!focus) return; try { const m = c.chat(agents.get(focus)); if (!m) return; const rev = focus + m.rev + m.asking; if (rev !== chatRev) { chatRev = rev; parentPort.postMessage({ chat: { id: focus, items: m.items, asking: !!m.asking } }); } } catch (e) { console.error('chat reader:', e.message); } }
setInterval(chat, 600);
function tick() {
  const t0 = performance.now(); let took = 0;
  try {
    const r = c.collect(), changed = [], order = [], alive = new Set(); agents.clear(); for (const a of r.agents) agents.set(a.id, a);
    for (const a of r.agents) { order.push(a.id); alive.add(a.id); const s = JSON.stringify(a); if (seen.get(a.id) !== s) { seen.set(a.id, s); changed.push(a); } }
    const removed = [...seen.keys()].filter(id => !alive.has(id)); removed.forEach(id => seen.delete(id));
    parentPort.postMessage({ at: r.at, totals: r.totals, order, changed, removed, full: first, inApp: r.inApp }); first = false;
  } catch (e) { console.error('agent reader:', e.stack || e.message); }
  took = performance.now() - t0; clearTimeout(timer); timer = setTimeout(tick, slow ? 15000 : Math.max(2000, took * 4));   // never use more than about a fifth of one processor core
}
parentPort.on('message', m => { if (m.now) { clearTimeout(timer); tick(); return; } if ('focus' in m) { focus = m.focus; chatRev = null; chat(); return; } const was = slow; slow = !!m.slow; if (was && !slow) { clearTimeout(timer); tick(); } });
tick();
