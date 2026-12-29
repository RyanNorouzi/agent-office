'use strict';
// App shell for Windows and macOS: one window, a background reader for the agents, and talk.js, which sends an agent only what you type to it.
const { app, BrowserWindow, protocol, net, ipcMain, shell, Menu, screen, dialog } = require('electron');
const path = require('path'), fs = require('fs'), { Worker } = require('worker_threads'), { pathToFileURL } = require('url'), { Talk } = require('./talk.js'), { Projects, LEAD } = require('./projects.js'), { Boards } = require('./board.js'), { here, shellPath } = require('./places.js'), { Room } = require('./room.js');
const ROOT = path.join(__dirname, '..'), TEST = process.env.AGENT_OFFICE_TEST || '', MAC = here.mac;
app.setName('Agent Office'); if (process.platform === 'win32') app.setAppUserModelId('local.agent-office');
if (!TEST && !app.requestSingleInstanceLock()) app.quit();
if (MAC) {
  // an app started from the Dock is told little about where programs are; your own shell knows
  const had = process.env.PATH; process.env.PATH = here.join(had); shellPath().then(p => { if (p) process.env.PATH = here.join(p, had); });
  // and nobody sees what it prints, so problems of this start go to ~/Library/Logs/Agent Office/office.log
  try { const f = path.join(app.getPath('logs'), 'office.log'), print = console.error; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `Agent Office ${app.getVersion()}, macOS ${process.getSystemVersion()}, ${process.arch}, ${new Date().toISOString()}\n`); console.error = (...a) => { print(...a); try { fs.appendFileSync(f, require('util').format(...a) + '\n'); } catch { } }; } catch { }
}
// two offices in one home find each other directly: without this only made-up names of the computer would be exchanged
app.commandLine.appendSwitch('disable-features', ['WebRtcHideLocalIpsWithMdns', app.commandLine.getSwitchValue('disable-features')].filter(Boolean).join(','));
app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('force_high_performance_gpu'); app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{ scheme: 'office', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const HOME = 'office://app/ui/index.html'; let win, worker, talk, projects, boards, room, focus = null, last = null; const agent = id => last?.agents[String(id)] || (id && id === room?.designerId() ? room.designer() : null);
// which floor somebody sits on; the page keeps the two apart
const floors = list => { for (const a of list) a.floor = !!room?.floorOf(a, last.agents); return list; }; const prefsFile = () => path.join(app.getPath('userData'), 'office-settings.json');
const readPrefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } };
function startReader() {
  worker = new Worker(path.join(__dirname, 'reader.js'), { stderr: MAC, workerData: { projects: projects.file, cloudFile: path.join(__dirname, 'cloud-tasks.json'), extra: TEST && process.env.AGENT_OFFICE_EXTRA ? JSON.parse(process.env.AGENT_OFFICE_EXTRA) : [] } }); if (focus) worker.postMessage({ focus });
  worker.on('message', m => { if (m.chat) return win?.webContents.send('chat', m.chat); for (const sid of m.inApp || []) projects.note(sid, { app: true }); if (m.full) last = null; last = last || { agents: {}, order: [] }; for (const a of m.changed) last.agents[a.id] = a; for (const id of m.removed) delete last.agents[id]; Object.assign(last, { at: m.at, totals: m.totals, order: m.order }); floors(m.changed); win?.webContents.send('agents', m); room?.tick(); });
  if (MAC) worker.stderr.on('data', b => console.error(String(b).trimEnd()));
  worker.on('error', e => { console.error('reader stopped:', e); setTimeout(startReader, 5000); });
}
function open() {
  const prefs = readPrefs(), area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({ width: Math.min(1600, area.width), height: Math.min(900, area.height), minWidth: 900, minHeight: 560, backgroundColor: '#0c0e10', title: 'Agent Office', ...(MAC ? {} : { icon: path.join(ROOT, 'ui', 'icon.ico') }), show: !TEST, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: !TEST, spellcheck: false, additionalArguments: TEST ? ['--office-test'] : [] } });
  // a Mac needs its menu bar: without it Cmd+C, Cmd+V and Cmd+Q do nothing. Cmd+W is left out, because W is for walking
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'togglefullscreen' }] }, { label: 'Window', role: 'window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] }]) : null);
  if (MAC) win.webContents.on('console-message', e => { if (e.level === 'error') console.error('page:', e.message); });
  if (!TEST) { win.maximize(); if (prefs.fullscreen) win.setFullScreen(true); }
  if (TEST) win.showInactive(); win.loadURL(HOME);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e, url) => { if ((url || e.url) !== HOME) e.preventDefault(); });   // only its own page, so it can reopen itself
  win.webContents.on('before-input-event', (e, k) => { if (k.type !== 'keyDown') return; if (k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } if (k.key === 'F12' && k.control) win.webContents.toggleDevTools(); });
  win.webContents.on('render-process-gone', (e, d) => { console.error('window crashed:', d.reason); if (!TEST && d.reason !== 'clean-exit') win.reload(); });
  const pace = () => worker?.postMessage({ slow: !win || win.isMinimized() }); win.on('minimize', pace); win.on('restore', pace); win.on('closed', () => { win = null; boards?.closeAll(); room?.halt(); });
}
app.on('activate', () => { if (!win && app.isReady()) open(); });   // Mac: a click on the Dock
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('office', req => { const u = new URL(req.url), f = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname))); const ok = ['ui', 'assets'].some(d => f.startsWith(path.join(ROOT, d) + path.sep)); if (!ok) return new Response('not found', { status: 404 }); return net.fetch(pathToFileURL(f).toString()); });
  ipcMain.handle('agents:all', () => last && { ...last, agents: Object.values(last.agents) });
  ipcMain.handle('prefs:get', () => readPrefs()); ipcMain.handle('prefs:set', (e, p) => { try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch (x) { console.error(x.message); } });
  ipcMain.handle('open', (e, url) => { const own = /^desk:([0-9a-f-]{36})$/.exec(String(url)); if (own) return projects.desktop(own[1]); if (/^(claude|https):\/\//i.test(String(url))) return shell.openExternal(String(url)).then(() => true, () => false); return false; });
  projects = new Projects(path.join(app.getPath('userData'), 'projects.json')); const sidOf = id => String(id).replace(/^session:/, '');
  const board = id => { const k = agent(id)?.talk; return k?.via === 'claude' && k.sid ? k : null; }, toWin = (...a) => { if (win && !win.isDestroyed()) win.webContents.send(...a); };
  boards = new Boards({ dir: path.join(app.getPath('userData'), 'talk'), tell: s => toWin('board', s), frame: (sid, r, b) => toWin('board:frame', sid, r, b) });
  ipcMain.handle('board:open', (e, id, address) => { const k = board(id); return k ? boards.open(k.sid, k.cwd, address, 'you') : { ok: false, why: 'This agent cannot have a smart board.' }; });
  ipcMain.handle('board:all', () => boards.states());
  ipcMain.on('board:do', (e, sid, what, x) => { const b = boards.get(sid); if (!b) return; if (what === 'input') b.input(x); else if (what === 'ack') b.ack(); else if (what === 'watch') b.watch(x); else if (what === 'go') { b.userAt = Date.now(); b.go(x); } else if (what === 'close') b.close(); });
  // ---- the shared floor (room.js). The direct line itself runs in the page, because that is where a browser keeps it
  const asks = new Map(); let askN = 0, picked = null; const ask = (q, ms = 4000) => new Promise(done => { if (!win || win.isDestroyed()) return done(null); const n = ++askN; asks.set(n, done); toWin('room:ask', { n, ...q }); setTimeout(() => { if (asks.delete(n)) done(null); }, ms); });
  const held = new Map(), letGo = id => { const h = held.get(id); held.delete(id); if (h) for (const e of h.values()) boards.get('game')?.input(e); };   // what a friend is holding down in the game: let go of it when the friend is gone
  const game = async (what, x, id) => {
    if (what === 'open') { const r = await boards.open('game', room.d.dir || app.getPath('home'), x.address, 'you'); if (r.ok) { room.d.game = String(x.address).slice(0, 400); room.save(); toWin('room:screen', { on: 'board', by: x.by }); } else if (!boards.get('game')?.c.getURL()) boards.get('game')?.close(); return r; }
    if (what === 'off') { boards.get('game')?.close(); return toWin('room:screen', { on: null }); } if (what === 'input') { const e = x.e; if (e && typeof e === 'object' && ['move', 'down', 'up', 'wheel', 'leave', 'kd', 'ku', 'look'].includes(e.t)) { const h = held.get(id) || held.set(id, new Map()).get(id); if (e.t === 'kd' && h.size < 40) h.set('k' + e.k, { t: 'ku', k: e.k }); else if (e.t === 'ku') h.delete('k' + e.k); else if (e.t === 'down') h.set('b' + e.button, { t: 'up', x: e.x, y: e.y, button: e.button, n: 1 }); else if (e.t === 'up') h.delete('b' + e.button); boards.get('game')?.input(e); } else if (e?.t === 'reload') boards.get('game')?.go('reload'); return; } if (what === 'peer') return toWin('room:screen', { id, peer: { on: x.on ? String(x.on).slice(0, 10) : null, title: String(x.title || '').slice(0, 120), lock: !!x.lock, turn: Number.isInteger(x.turn) && x.turn >= 0 && x.turn < 1e9 ? x.turn : null } }); if (what === 'peer-gone') { letGo(id); toWin('room:screen', { id, gone: true }); }
  };
  room = new Room({ dir: app.getPath('userData'), tell: s => toWin('room', s), out: (id, t) => toWin('room:out', id, t), page: m => toWin('room:line', m), ask, agents: () => last?.agents || {}, sendTo: (a, t) => talk.send(a, t), running: a => talk.running(a), screen: game, hooks: () => win?.webContents.setBackgroundThrottling(!TEST && !room.up), changed: () => { if (!last) return; floors(Object.values(last.agents)); toWin('agents', { ...last, changed: Object.values(last.agents), removed: [], full: true }); } });
  const DO = {
    create: x => room.create(x), join: x => room.join(x), leave: () => room.leave(), invite: on => room.invite(!!on), remove: id => room.remove(String(id)), letIn: x => room.letIn(x), sendDown: async x => { for (const id of Array.isArray(x?.ids) ? x.ids : []) await talk.release(agent(id)); return room.sendDown(x); }, sendBack: async id => { const r = room.sendBack(String(id)); talk.release(agent(id)); return r; }, note: x => room.note(x), task: x => (x.add ? room.newTask(x.add, '') : room.d.S.task[x.id]?.v && room.put('task', x.id, x.st ? { ...room.d.S.task[x.id].v, st: x.st, who: x.st === 'open' ? '' : room.d.S.task[x.id].v.who || room.d.me.name } : null)),
    set: x => { for (const k of ['wake', 'auto']) if (k in x) room.d[k] = !!x[k]; room.save(); room.push(); }, accept: () => room.accept(), pass: x => room.pass(x.n, x.yes), write: x => room.write(x.id, x.text), desks: x => { room.desks = x; room.tick(); }, sync: () => room.finished(),
    look: dir => require('./share.js').Share.look(String(dir)), copy: t => require('electron').clipboard.writeText(String(t)), reply: x => { const f = asks.get(x.n); asks.delete(x.n); f?.(x); }, folder: () => shell.openPath(room.d.dir || ''),
    game: x => game('open', x), gameOff: () => game('off'), gameLevel: l => boards.get('game')?.watch(l), tellGame: x => room.show(x), input: x => room.send(x.to, { k: 'input', e: x.e }),
    windows: async () => (await require('electron').desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 288, height: 162 } })).filter(s => s.name && s.name !== 'Agent Office' && !s.thumbnail.isEmpty()).slice(0, 24).map(s => ({ id: s.id, name: s.name, img: s.thumbnail.toDataURL() })), pick: id => { picked = String(id); },
  };
  require('electron').session.defaultSession.setDisplayMediaRequestHandler(async (q, cb) => { const id = picked; picked = null; const s = id && (await require('electron').desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 0, height: 0 } })).find(s => s.id === id); s ? cb({ video: s }) : cb({}); });   // only a window you have just picked yourself
  ipcMain.handle('room:get', () => { if (room.d && !room.live) room.begin(); return room.state(); }); ipcMain.handle('room:do', async (e, what, x) => { try { if (!Object.hasOwn(DO, what)) return null; if (!room.d && !['create', 'join', 'look', 'copy', 'reply'].includes(what)) return null; return await DO[what](x); } catch (err) { console.error('shared floor:', what, err.message); return { ok: false, why: err.message }; } });
  ipcMain.on('room:signal', (e, m) => { for (const p of [...room.P.values()]) if (!m.id || m.id === p.id) p.link?.signal(m); }); ipcMain.on('room:in', (e, id, t) => room.got(id, t)); ipcMain.handle('room:read', (e, id, at) => room.read(id, at)); ipcMain.on('room:sent', (e, id) => room.sent(id)); ipcMain.on('room:chunk', (e, who, id, b) => room.chunk(who, id, b));
  // what an agent gets besides its smart board: an orchestrator its way of working, an agent on the shared floor the tools of the team
  const extras = k => { const t = room.toolsFor(k), lead = projects.list().some(p => p.sid === k.sid && p.kind === 'lead'); return t || lead ? { ...t, about: [lead && LEAD, t?.about].filter(Boolean).join('\n\n') } : undefined; };
  talk = new Talk({ boards, args: k => room.argsFor(k) || boards.args(k.sid, k.cwd, extras(k)), dir: path.join(app.getPath('userData'), 'talk'), tell: s => { if (s.busy || 'error' in s) projects.note(sidOf(s.id), { error: s.error || null }); win?.webContents.send('talk', s); } });
  ipcMain.handle('project:options', () => projects.options(Object.values(last?.agents || {}))); ipcMain.handle('project:look', (e, dir) => projects.look(dir));
  ipcMain.handle('project:pick', async (e, from) => { const r = await dialog.showOpenDialog(win, { title: 'Pick a folder for the new project', message: 'Pick a folder for the new project', buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory'], defaultPath: from ? path.dirname(String(from)) : app.getPath('home') }); return r.canceled || !r.filePaths[0] ? null : projects.look(r.filePaths[0]); });
  ipcMain.handle('project:start', async (e, p) => { try { const r = await projects.start(talk, p || {}); if (r.ok) worker.postMessage({ now: true }); return r; } catch (x) { return { ok: false, why: x.message }; } });
  ipcMain.handle('talk:open', (e, id) => { if (id === room.designerId() && !last?.agents[id]) toWin('chat', { id, items: [] }); focus = agent(id) ? String(id) : null; worker.postMessage({ focus }); projects.note(sidOf(id), { seen: Date.now() }); return talk.open(agent(id)); }); ipcMain.handle('talk:close', () => { if (focus) projects.note(sidOf(focus), { seen: Date.now() }); focus = null; worker.postMessage({ focus }); talk.close(); });
  ipcMain.handle('talk:send', (e, id, text) => { if (id === room.designerId()) { const l = projects.list(), sid = room.d.designer.sid, was = l.find(p => p.sid === sid); if (!was || Date.now() - was.t > 10 * 864e5) projects.save([...l.filter(p => p !== was), { sid, cwd: room.designer().cwd, title: 'Room designer', ask: '', t: Date.now(), mode: 'default' }]); } return talk.send(agent(id), text); }); ipcMain.handle('talk:stop', (e, id) => talk.stop(agent(id))); ipcMain.handle('talk:release', (e, id) => talk.release(agent(id)));
  ipcMain.handle('window', (e, a) => { if (!win) return; if (a === 'full') win.setFullScreen(!win.isFullScreen()); if (a === 'close') win.close(); return win?.isFullScreen(); });
  startReader(); open();
});
app.on('window-all-closed', () => { if (TEST || MAC) { worker?.terminate(); return app.quit(); } app.releaseSingleInstanceLock(); process.kill(process.pid); });   // settings are already on disk; a polite exit holds the graphics memory for 10-20 s more
module.exports = { getWin: () => win, getTalk: () => talk, getBoards: () => boards, getRoom: () => room };
