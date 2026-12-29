const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('office', {
  mac: process.platform === 'darwin',
  all: () => ipcRenderer.invoke('agents:all'), onAgents: f => ipcRenderer.on('agents', (e, m) => f(m)),
  getPrefs: () => ipcRenderer.invoke('prefs:get'), setPrefs: p => ipcRenderer.invoke('prefs:set', p),
  open: url => ipcRenderer.invoke('open', url), test: process.argv.includes('--office-test'), window: a => ipcRenderer.invoke('window', a),
  project: { options: () => ipcRenderer.invoke('project:options'), pick: from => ipcRenderer.invoke('project:pick', from), look: dir => ipcRenderer.invoke('project:look', dir), start: p => ipcRenderer.invoke('project:start', p) },
  friends: { get: () => ipcRenderer.invoke('friends:get'), on: f => ipcRenderer.on('friends', (e, s) => f(s)) },
  room: { onSay: f => ipcRenderer.on('room:say', (e, t) => f(t)), get: () => ipcRenderer.invoke('room:get'), do: (what, x) => ipcRenderer.invoke('room:do', what, x), on: f => ipcRenderer.on('room', (e, s) => f(s)), onLine: f => ipcRenderer.on('room:line', (e, m) => f(m)), onOut: f => ipcRenderer.on('room:out', (e, id, t) => f(id, t)), onAsk: f => ipcRenderer.on('room:ask', (e, q) => f(q)), onScreen: f => ipcRenderer.on('room:screen', (e, s) => f(s)),
    signal: m => ipcRenderer.send('room:signal', m), got: (id, t) => ipcRenderer.send('room:in', id, t), read: (id, at) => ipcRenderer.invoke('room:read', id, at), sent: id => ipcRenderer.send('room:sent', id), chunk: (who, id, b) => ipcRenderer.send('room:chunk', who, id, b) },
  board: { all: () => ipcRenderer.invoke('board:all'), open: (id, address) => ipcRenderer.invoke('board:open', id, address), do: (sid, what, x) => ipcRenderer.send('board:do', sid, what, x), onState: f => ipcRenderer.on('board', (e, s) => f(s)), onFrame: f => ipcRenderer.on('board:frame', (e, sid, r, b) => f(sid, r, b)) },
  talk: { open: id => ipcRenderer.invoke('talk:open', id), close: () => ipcRenderer.invoke('talk:close'), send: (id, text) => ipcRenderer.invoke('talk:send', id, text), stop: id => ipcRenderer.invoke('talk:stop', id), release: id => ipcRenderer.invoke('talk:release', id), onChat: f => ipcRenderer.on('chat', (e, m) => f(m)), onState: f => ipcRenderer.on('talk', (e, m) => f(m)) },
});
