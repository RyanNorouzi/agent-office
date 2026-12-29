'use strict';
// Reads what every agent on this computer is doing. Read-only: it never writes to the agents' files. Sending what you type is talk.js.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { here } = require('./places.js');

const HOME = os.homedir();
const CLAUDE = path.join(HOME, '.claude');
const PROJECTS = path.join(CLAUDE, 'projects');
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const HELPER_STALE = 25 * MIN;   // a helper that has written nothing for this long is no longer counted as working
const HELPER_LINGER = 6 * MIN;   // a finished helper stays at the desk this long, then leaves
const long = p => (process.platform === 'win32' && !p.startsWith('\\\\?\\') ? '\\\\?\\' + path.resolve(p) : p);
const ls = d => { try { return fs.readdirSync(long(d), { withFileTypes: true }); } catch { return []; } };
const stat = p => { try { return fs.statSync(long(p)); } catch { return null; } };
const json = p => { try { return JSON.parse(fs.readFileSync(long(p), 'utf8')); } catch { return null; } };

const SECRET = /\b(sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[\w-]{10,}|gsk_\w{20,}|eyJ[\w-]{20,}\.[\w-]{10,}(\.[\w-]+)?)|((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"']{6,}/gi;
const clean = (s, n = 400) => {
  if (s == null) return '';
  s = String(s).replace(SECRET, (m, a, b, pre) => (pre || '') + '[hidden]').replace(/\u001b\[[0-9;]*m/g, '').replace(/\r/g, '');
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const LEADS = p => (p.kind === 'lead' ? { role: 'Orchestrator' } : {});   // started from the office to lead others
const one = (s, n = 140) => clean(String(s ?? '').replace(/\s+/g, ' ').trim(), n);
// chat text without its formatting marks
const words = s => String(s ?? '').replace(/^\s*```.*$/gm, '').replace(/\*\*(.+?)\*\*/gs, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/^#{1,6}\s+/gm, '').replace(/\[([^\]\n]+)\]\((?:[^)\s]+)\)/g, '$1');
// a tool's input as readable lines, not as code
const flat = (v, d = 0) => v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : d > 3 ? '' : (Array.isArray(v) ? v : Object.values(v)).map(x => flat(x, d + 1)).filter(Boolean).join('\n');
const OFFICE = 'Agent Office';   // the name this app's own messenger goes by
const base = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();

// ---------- turning a tool call into plain words ----------
function describeTool(name, input = {}) {
  const f = base(input.file_path || input.path || input.notebook_path);
  switch (name) {
    case 'Bash': case 'PowerShell': return [input.description || 'Running a command', input.command];
    case 'Read': return ['Reading ' + (f || 'a file'), input.file_path];
    case 'Edit': case 'MultiEdit': return ['Editing ' + (f || 'a file'), input.new_string || input.file_path];
    case 'Write': return ['Writing ' + (f || 'a file'), input.content || input.file_path];
    case 'NotebookEdit': return ['Editing notebook ' + f, input.new_source];
    case 'Grep': return [`Searching the code for “${one(input.pattern, 50)}”`, input.path];
    case 'Glob': return [`Looking for files: ${one(input.pattern, 50)}`, input.path];
    case 'Agent': case 'Task': return ['Handing work to a helper: ' + one(input.description, 70), input.prompt];
    case 'WebSearch': return [`Searching the web for “${one(input.query, 70)}”`, ''];
    case 'WebFetch': return ['Reading ' + one(input.url, 80), input.prompt];
    case 'Skill': return ['Using the ' + input.skill + ' skill', input.args];
    case 'Workflow': return ['Running a team workflow', input.script];
    case 'SendMessage': return ['Messaging ' + one(input.to, 40), typeof input.message === 'string' ? input.message : ''];
    case 'AskUserQuestion': return ['Asking you a question', (input.questions || []).map(q => q.question).join('\n')];
    case 'SubagentHandback': return ['Handing its results back', ''];
    case 'ToolSearch': return ['Finding the right tool', String(input.query ?? '').replace(/^select:/, '').replace(/mcp__.+?__(?=[a-zA-Z])/g, '').replace(/_/g, ' ').replace(/,\s*/g, ', ')];
    case 'TaskCreate': return ['Adding to its to-do list: ' + one(input.subject, 70), input.description];
    case 'TaskUpdate': case 'TodoWrite': case 'TaskList': return ['Updating its to-do list', ''];
    case 'SendUserFile': return ['Sending you a file', (input.files || []).join('\n')];
    case 'Monitor': return ['Watching a job: ' + one(input.description, 60), input.command];
    case 'ScheduleWakeup': return ['Setting a time to check back', input.reason];
  }
  const sb = /^mcp__smart-board__board_(\w+)$/.exec(name || ''); if (sb) return [{ open: 'Putting a page on the smart board', look: 'Looking at the smart board', read: 'Reading the page on the smart board', click: 'Clicking on the smart board', type: 'Typing on the smart board', key: 'Pressing a key on the smart board', scroll: 'Scrolling on the smart board', go: 'Changing the page on the smart board', close: 'Clearing the smart board' }[sb[1]] || 'Using the smart board', String(input?.address || input?.text || input?.key || '')];
  if (name && name.startsWith('mcp__')) {
    const p = name.split('__'), tool = p.slice(2).join(' ').replace(/[_-]+/g, ' ');
    if (tool === 'update plan') return ['Updating its plan', '']; if (tool === 'wrap up') return ['Wrapping up', words(input.recap || input.ask || '')];
    if (/playwright|chrome|browser/i.test(p[1])) return ['Using a browser: ' + tool.replace(/^browser /, ''), words(flat(input))];
    const server = /^[0-9a-f-]{30,}$/.test(p[1]) ? '' : ' (' + p[1].replace(/[_-]+/g, ' ') + ')';
    return ['Using ' + tool + server, words(flat(input))];
  }
  return ['Using ' + (name || 'a tool'), words(flat(input))];
}

// ---------- one transcript, read from the end and then followed ----------
class Transcript {
  constructor(file) { this.file = file; this.pos = -1; this.rest = ''; this.events = []; this.plan = null; this.tasks = new Map(); this.last = null; this.model = null; this.context = 0; this.mtime = 0; this.lastText = ''; this.ask = ''; this.open = new Set(); this.size = 0; this.chat = []; this.chatRev = 0; this.mode = null; this.cwd = null; }
  poll() {
    const st = stat(this.file); if (!st) return false;
    if (st.size === this.size && st.mtimeMs === this.mtime) return false;
    this.mtime = st.mtimeMs;
    if (this.pos < 0 || st.size < this.pos) {
      for (const back of [768e3, 6e6]) {            // the end is enough; go further back only if it holds too little
        this.reset(); this.pos = Math.max(0, st.size - back); this.read(st.size, this.pos > 0);
        if (this.events.length >= 6 || this.pos0 === 0) break;
      }
    } else this.read(st.size, false);
    this.size = st.size;
    return true;
  }
  reset() { this.events = []; this.rest = ''; this.last = null; this.open.clear(); this.chat = []; this.chatRev++; }
  deepen() { if (this.deep || !this.pos0) return; this.deep = true; this.reset(); this.pos = Math.max(0, this.size - 14e6); this.read(this.size, this.pos > 0); }   // long stretches of work hold few words: look further back once
  // the conversation in full, for the talk view: who said what, with the work in between folded into one line
  talk(c) {
    const p = this.chat[this.chat.length - 1]; this.chatRev++;
    if (c.k === 'step' && p && p.k === 'step') { p.text = c.text; p.n++; p.t = c.t; return; }
    this.chat.push(c.k === 'step' ? { ...c, n: 1 } : { ...c, text: clean(words(c.text).trim(), 8000) }); if (this.chat.length > 90) this.chat = this.chat.slice(-60);
  }
  heard(t, origin, text) {
    if (origin && origin.kind === 'peer') { if (origin.name && origin.body) { const me = origin.name === OFFICE; this.talk({ t, k: me ? 'you' : 'other', who: origin.name, text: origin.body }); if (me) { this.ask = clean(words(origin.body), 1200); this.push({ t, k: 'ask', a: one(words(origin.body), 220) }); } } return; }
    this.ask = clean(words(text), 1200); this.push({ t, k: 'ask', a: one(words(text), 220) }); this.talk({ t, k: 'you', text });
  }
  read(end, dropFirst) {
    this.pos0 = this.pos;
    let fd; try { fd = fs.openSync(long(this.file), 'r'); } catch { return; }
    try {
      const CH = 2e6; let first = dropFirst;
      while (this.pos < end) {
        const n = Math.min(CH, end - this.pos), b = Buffer.allocUnsafe(n), got = fs.readSync(fd, b, 0, n, this.pos);
        if (!got) break; this.pos += got;
        const parts = (this.rest + b.toString('latin1', 0, got)).split('\n'); this.rest = parts.pop();
        for (const l of parts) { if (first) { first = false; continue; } this.line(l); }
        if (this.rest.length > 24e6) this.rest = '';
      }
    } finally { fs.closeSync(fd); }
    if (this.events.length > 60) this.events = this.events.slice(-60);
  }
  line(l) {
    if (l.length < 20) return;
    const head = l.slice(0, 60);
    if (head.includes('"type":"api-request') || head.includes('"type":"data-flow') || head.includes('"type":"file-history')) return;
    if (!l.includes('"type":"assistant"') && !l.includes('"type":"user"') && !l.includes('"queued_command"')) return;
    let d; try { d = JSON.parse(Buffer.from(l, 'latin1').toString('utf8')); } catch { return; }
    const t = Date.parse(d.timestamp) || 0;
    if (d.type === 'attachment') {   // said while it was working, read between two steps
      const q = d.attachment; if (q?.type !== 'queued_command' || q.commandMode !== 'prompt' || (q.origin && !/^(human|peer)$/.test(q.origin.kind))) return;
      const s = typeof q.prompt === 'string' ? q.prompt : (q.prompt || []).map(x => x.text || '').join('\n').trim(); if (s || q.origin?.body) this.heard(t, q.origin, s); return;
    }
    if (d.type !== 'assistant' && d.type !== 'user') return;
    const m = d.message; if (!m) return;
    if (d.cwd) this.cwd = d.cwd; if (d.permissionMode) this.mode = d.permissionMode;
    if (d.type === 'assistant') {
      if (m.model && !m.model.startsWith('<')) this.model = m.model;
      const u = m.usage; if (u) this.context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c.type === 'text' && c.text && c.text.trim()) { this.lastText = clean(words(c.text), 2400); this.push({ t, k: 'say', a: one(words(c.text), 220) }); this.talk({ t, k: 'it', text: c.text }); }
        else if (c.type === 'tool_use') { const [a, b] = describeTool(c.name, c.input || {}); this.push({ t, k: 'do', a: one(a, 160), b: clean(b, 700), id: c.id, tool: c.name }); this.open.add(c.id); this.planFrom(c); const i = c.input || {};
          if (c.name === 'AskUserQuestion') this.talk({ t, k: 'it', text: (i.questions || []).map(q => [q.question, ...(q.options || []).map(o => '• ' + o.label)].join('\n')).join('\n\n') });
          else if (c.name === 'SendMessage' && i.to === OFFICE && typeof i.message === 'string') this.talk({ t, k: 'it', text: i.message }); else this.talk({ t, k: 'step', text: one(a, 120) }); }
        else if (c.type === 'thinking') this.push({ t, k: 'think', a: 'Thinking' });
      }
      this.last = { role: 'assistant', stop: m.stop_reason, t };
    } else {
      if (d.isCompactSummary) return; if (d.origin?.kind === 'peer') { this.heard(t, d.origin); this.last = { role: 'user', t }; return; }
      const parts = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content || [];
      for (const c of parts) {
        if (c.type === 'tool_result') { this.open.delete(c.tool_use_id); const e = this.events.find(x => x.id === c.tool_use_id); if (e) { e.done = true; if (c.is_error) e.err = true; e.r = clean(typeof c.content === 'string' ? c.content : (c.content || []).map(x => x.text || '').join('\n'), 500); } }
        else if (c.type === 'text' && c.text && !d.isMeta && !/^\s*<(system-reminder|command-|local-command|task-notification|side-sessions|ci-monitor)/.test(c.text)) {
          const s = c.text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
          if (s && !/^\[Request interrupted/.test(s)) this.heard(t, null, s);
        }
      }
      this.last = { role: 'user', t };
    }
  }
  push(e) { const p = this.events[this.events.length - 1]; if (e.k === 'think' && p && p.k === 'think') { p.t = e.t; return; } this.events.push(e); }
  asking() { return this.events.some(e => e.tool === 'AskUserQuestion' && this.open.has(e.id)); }
  planFrom(c) {
    const i = c.input || {};
    if (/update_plan$/.test(c.name)) {
      if (Array.isArray(i.items)) this.plan = i.items.map(x => ({ s: one(x.content, 120), st: x.status }));
      else if (this.plan) {
        if (i.advance) { const k = this.plan.findIndex(x => x.st === 'in_progress'); if (k >= 0) this.plan[k].st = 'completed'; const n = this.plan.findIndex(x => x.st === 'pending'); if (n >= 0) this.plan[n].st = 'in_progress'; }
        for (const n of i.done || []) if (this.plan[n - 1]) this.plan[n - 1].st = 'completed';
        if (i.start && this.plan[i.start - 1]) this.plan[i.start - 1].st = 'in_progress';
      }
    } else if (c.name === 'TodoWrite' && Array.isArray(i.todos)) this.plan = i.todos.map(x => ({ s: one(x.content, 120), st: x.status }));
  }
  // what is on the go right now, in one line
  now() {
    for (let i = this.events.length - 1; i >= 0; i--) { const e = this.events[i]; if (e.k === 'do' && this.open.has(e.id)) return e.a; if (e.k !== 'ask') return e.k === 'think' ? 'Thinking' : e.a; }
    return '';
  }
}

// ---------- when a schedule runs next ----------
function nextCron(expr, from = Date.now()) {
  if (!expr) return null;
  let tz = null; const m = /^CRON_TZ=(\S+)\s+(.*)$/.exec(expr); if (m) { tz = m[1]; expr = m[2]; }
  const f = expr.trim().split(/\s+/); if (f.length !== 5) return null;
  const set = (s, lo, hi) => { const o = new Set(); for (const p of s.split(',')) { const [r, st] = p.split('/'); let [a, b] = r === '*' ? [lo, hi] : r.split('-').map(Number); if (b === undefined) b = st ? hi : a; for (let i = a; i <= b; i += +(st || 1)) o.add(i); } return o; };
  let M, H, D, Mo, W; try { M = set(f[0], 0, 59); H = set(f[1], 0, 23); D = set(f[2], 1, 31); Mo = set(f[3], 1, 12); W = set(f[4], 0, 7); } catch { return null; }
  if (W.has(7)) W.add(0);
  const fmt = tz && new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' });
  let t = Math.ceil((from + 1000) / MIN) * MIN;
  for (let i = 0; i < 60 * 24 * 40; i++, t += MIN) {
    const d = new Date(t); if (![...M].includes(d.getMinutes()) && !tz) continue;
    let mi = d.getMinutes(), h = d.getHours(), dd = d.getDate(), mo = d.getMonth() + 1, w = d.getDay();
    if (tz) { if (!M.has(d.getUTCMinutes())) continue; const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value])); mi = +p.minute; h = +p.hour % 24; dd = +p.day; mo = +p.month; w = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday); }
    if (!M.has(mi) || !H.has(h) || !Mo.has(mo)) continue;
    const dOK = D.has(dd), wOK = W.has(w); if (f[2] === '*' || f[4] === '*' ? dOK && wOK : dOK || wOK) return t;
  }
  return null;
}

// how your own projects are spelled, by the start of their folder's name. A private file like cloud-tasks.json: it never goes into a copy for somebody else
const OWN = (() => { try { return Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'own-names.json'), 'utf8'))); } catch { return []; } })();
const pretty = s => OWN.reduce((t, [k, v]) => t.replace(new RegExp(k, 'gi'), v), String(s || '').replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase())).trim();
function projectOf(cwd, title) {
  const c = String(cwd || '').replace(/\\/g, '/');
  if (/\/scratch-workspaces\//.test(c)) return title;
  const wt = /^(.*?)\/\.claude\/worktrees\//.exec(c); const b = base(wt ? wt[1] : c);
  const own = OWN.find(([k]) => b.toLowerCase().startsWith(k)); if (own) return own[1];
  return /\./.test(b) ? b : pretty(b);
}
const isUp = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

class Collector {
  constructor(opts = {}) { this.tr = new Map(); this.meta = new Map(); this.files = new Map(); this.filesAt = 0; this.cloudFile = opts.cloudFile; this.extra = opts.extra || []; this.projects = opts.projects; this.planners = new Map(); this.subs = new Map(); this.sqlite = null; try { this.sqlite = require('node:sqlite'); } catch { } }

  desktopDirs() {
    const out = [];
    for (const r of here.claudeApp(ls)) for (const a of ls(path.join(r, 'claude-code-sessions'))) if (a.isDirectory())
      for (const b of ls(path.join(r, 'claude-code-sessions', a.name))) if (b.isDirectory()) out.push(path.join(r, 'claude-code-sessions', a.name, b.name));
    return out;
  }
  record(file) {
    const st = stat(file); if (!st) return null; const c = this.meta.get(file);
    if (c && c.m === st.mtimeMs) return c.d;
    const d = json(file); if (!d) return c ? c.d : null;
    const k = {}; for (const f of ['sessionId', 'cliSessionId', 'cwd', 'title', 'model', 'effort', 'branch', 'isArchived', 'lastActivityAt', 'createdAt', 'lastFocusedAt', 'completedTurns', 'postTurnSummary', 'prs', 'scheduledTaskId', 'spawnedFrom', 'error', 'errorAt', 'priorCliSessionIds', 'permissionMode']) k[f] = d[f];
    this.meta.set(file, { m: st.mtimeMs, d: k }); return k;
  }
  index() {
    if (Date.now() - this.filesAt < 20e3) return; this.filesAt = Date.now(); this.files.clear();
    for (const d of ls(PROJECTS)) if (d.isDirectory()) for (const f of ls(path.join(PROJECTS, d.name))) if (f.isFile() && f.name.endsWith('.jsonl')) this.files.set(f.name.slice(0, -6), path.join(PROJECTS, d.name, f.name));
  }
  transcript(file) { let t = this.tr.get(file); if (!t) this.tr.set(file, t = new Transcript(file)); t.used = Date.now(); t.poll(); return t; }

  helpers(parent, file, live) {
    const dir = path.join(file.slice(0, -6), 'subagents'), out = [], now = Date.now();
    const walk = (d, depth) => { for (const e of ls(d)) { if (e.isDirectory() && depth < 3) walk(path.join(d, e.name), depth + 1); else if (/^agent-.*\.jsonl$/.test(e.name)) take(path.join(d, e.name), e.name); } };
    const take = (f, name) => {
      const st = stat(f); if (!st || now - st.mtimeMs > HELPER_STALE) return;
      const meta = this.subs.get(f) || json(f.slice(0, -6) + '.meta.json') || {}; this.subs.set(f, meta);
      const t = this.transcript(f), lastDo = t.events.findLast(e => e.k === 'do'), ended = (lastDo && lastDo.tool === 'SubagentHandback') || (t.last && t.last.role === 'assistant' && /^(end_turn|stop_sequence)$/.test(t.last.stop || '') && !t.open.size);
      const age = now - st.mtimeMs; if (ended && age > HELPER_LINGER) return; if (!ended && !live) return;
      out.push(this.fill({
        id: 'helper:' + name.slice(6, -6), kind: 'helper', title: one(meta.description || 'Helper', 90), role: 'Helper for “' + parent.title + '”', parentId: parent.id, team: parent.team,
        status: ended ? 'done' : 'working', startedAt: st.birthtimeMs, lastActivityAt: st.mtimeMs, model: meta.model, goal: t.ask,
      }, t));
    };
    walk(dir, 0); return out;
  }
  fill(a, t) {
    if (!t) return a;
    a.model = t.model || a.model; a.context = t.context; a.plan = t.plan; a.lastText = t.lastText; a.now = a.status === 'working' ? t.now() : '';
    a.events = t.events.slice(-26).map(({ id, ...e }) => ({ ...e, open: !e.done && t.open.has(id) || undefined }));
    return a;
  }

  collect() {
    const now = Date.now(), out = [], live = new Map();
    for (const f of ls(path.join(CLAUDE, 'sessions'))) if (f.name.endsWith('.json')) { const d = json(path.join(CLAUDE, 'sessions', f.name)); if (d && d.pid && isUp(d.pid) && d.name !== OFFICE) live.set(d.sessionId, d); }
    this.names = new Map(); for (const l of live.values()) this.names.set(l.name, (this.names.get(l.name) || 0) + 1);
    const own = new Map(((this.projects && json(this.projects)) || []).map(p => [p.sid, p])), known = new Set();   // projects started from the office
    if ([...live.keys(), ...[...own.values()].filter(p => now - p.t < 2 * MIN).map(p => p.sid)].some(id => !this.files.has(id)) && now - this.filesAt > 4000) this.filesAt = 0; this.index();   // someone new: look for their conversation right away
    const seen = new Set(), tasks = new Map(), waiting = new Set();
    for (const dir of this.desktopDirs()) {
      for (const f of ls(path.join(dir, 'waiting-input'))) waiting.add(f.name.replace(/\.\w+$/, ''));
      const sched = json(path.join(dir, 'scheduled-tasks.json'));
      for (const s of sched?.scheduledTasks || []) tasks.set(s.id, { ...s, runs: [] });
      const recs = ls(dir).filter(f => /^local_.*\.json$/.test(f.name)).map(f => this.record(path.join(dir, f.name))).filter(Boolean);
      for (const r of recs) {
        known.add(r.cliSessionId); for (const id of r.priorCliSessionIds || []) known.add(id);
        if (r.scheduledTaskId) { if (!tasks.has(r.scheduledTaskId)) continue; tasks.get(r.scheduledTaskId).runs.push(r); continue; }
        if (r.isArchived) continue;
        seen.add(r.cliSessionId); this.session(r, live.get(r.cliSessionId), waiting, out, now, own.has(r.cliSessionId) ? { id: 'session:' + r.cliSessionId, ...LEADS(own.get(r.cliSessionId)) } : {});
      }
      for (const t of tasks.values()) for (const r of t.runs) seen.add(r.cliSessionId);
    }
    for (const p of own.values()) {   // once the Claude app has it, the app decides whether it is still around
      if (known.has(p.sid) || p.app) continue; const l = live.get(p.sid), f = this.files.get(p.sid), at = Math.max(p.t, (f && stat(f)?.mtimeMs) || 0), fresh = !l && !f && !p.error; if (!l && (now - at > 14 * DAY || (fresh && now - p.t > 2 * MIN))) continue;
      seen.add(p.sid); const a = this.session({ sessionId: null, cliSessionId: p.sid, cwd: p.cwd, title: p.title, createdAt: p.t, lastActivityAt: at, permissionMode: p.mode, error: p.error }, l, waiting, out, now, { link: 'desk:' + p.sid, ...LEADS(p) });
      a.talk = { ...this.way(p.sid, p.cwd, l, f && this.transcript(f), p.mode), own: true, title: p.title }; a.goal ||= p.ask; if (fresh) { a.status = 'working'; a.now = 'Getting started'; } else if (a.status === 'idle' && now - at < DAY && (p.seen || 0) < at - 5000) a.status = 'done';
    }
    for (const r of this.extra) { seen.add(r.cliSessionId); this.session(r, live.get(r.cliSessionId), waiting, out, now); }   // tests only
    const lead = this.fleetLead(); if (lead) seen.add(lead.sid);
    // sessions started in a terminal, which the desktop app has no record of
    for (const [id, l] of live) if (!seen.has(id)) this.session({ sessionId: null, cliSessionId: id, cwd: l.cwd, title: l.name || pretty(base(l.cwd)) || 'Terminal session', lastActivityAt: l.updatedAt || l.startedAt, createdAt: l.startedAt }, l, waiting, out, now);
    this.scheduled(tasks, live, waiting, out, now); this.cloud(out, now); this.local(out, now, lead, live);
    for (const [k, t] of this.tr) if (now - t.used > 10 * MIN) this.tr.delete(k);
    return { at: now, agents: out, totals: this.totals(out), inApp: [...own.values()].filter(p => known.has(p.sid) && !p.app).map(p => p.sid) };
  }

  session(r, l, waiting, out, now, extra = {}) {
    const file = this.files.get(r.cliSessionId), t = file ? this.transcript(file) : null, s = r.postTurnSummary || {};
    const a = {
      id: 'session:' + (r.sessionId || r.cliSessionId), kind: 'session', title: one(r.title || 'Untitled session', 90), role: 'Claude session', cwd: r.cwd, branch: r.branch, live: !!l,
      startedAt: r.createdAt, lastActivityAt: Math.max(r.lastActivityAt || 0, l && t && t.last ? t.last.t : 0), turns: r.completedTurns, model: r.model, effort: r.effort, goal: t?.ask,
      summary: one(words(s.status_detail), 240), needs: one(words(s.needs_action), 300), prs: (r.prs || []).slice(-4).map(p => ({ n: p.prNumber, repo: p.repo, state: p.state || p.prState, url: p.url || (p.repo && p.prNumber ? `https://${p.host || 'github.com'}/${p.repo}/pull/${p.prNumber}` : null) })),
      link: r.sessionId ? 'claude://claude.ai/epitaxy/' + r.sessionId : null, ...extra,
    };
    a.team = extra.team || projectOf(r.cwd, a.title);
    const kids = file ? this.helpers(a, file, !!l) : [], busy = kids.filter(k => k.status === 'working').length;
    const age = now - a.lastActivityAt, blocked = !!s.needs_action || s.status_category === 'blocked' || waiting.has(r.sessionId);
    a.helpers = busy;
    a.status = l && l.status === 'busy' ? 'working' : busy ? 'working' : waiting.has(r.sessionId) || (blocked && age < 7 * DAY) ? 'needs' : r.error && age < 7 * DAY ? 'error' : l ? (age < DAY && r.lastFocusedAt < r.lastActivityAt - 5000 ? 'done' : 'idle') : age < 3 * DAY ? 'idle' : 'away';
    if (r.error) a.error = one(r.error, 240);
    if (t || l) a.talk = this.way(r.cliSessionId, r.cwd || t?.cwd, l, t, r.permissionMode, r.model, r.effort);
    this.fill(a, t);
    if (l && l.status !== 'busy' && busy) a.now = `Waiting for ${busy} helper${busy > 1 ? 's' : ''} to finish`;
    out.push(a, ...kids); return a;
  }
  // how a message can reach a Claude session; talk.js checks again at the moment of sending
  way(sid, cwd, l, t, mode, model, effort) { return { via: 'claude', sid, cwd, name: l?.name, running: !!l, busy: l?.status === 'busy' || undefined, twins: l && this.names.get(l.name) > 1 || undefined, asking: t?.asking() || undefined, mode: mode || t?.mode || undefined, model, effort }; }
  scheduled(tasks, live, waiting, out, now) {
    for (const t of tasks.values()) {
      t.runs.sort((x, y) => (y.lastActivityAt || 0) - (x.lastActivityAt || 0)); const r = t.runs[0], team = projectOf(t.cwd, t.displayName || t.id), next = t.enabled ? (t.fireAt ? Date.parse(t.fireAt) : nextCron(t.cronExpression, now)) : null;
      const extra = { id: 'task:' + t.id, kind: 'scheduled', title: one(t.displayName || pretty(t.id), 90), role: 'Scheduled agent on this ' + here.pc, team, nextRunAt: next, lastRunAt: Date.parse(t.lastRunAt) || null, paused: !t.enabled, runs: t.runs.slice(0, 8).map(x => ({ t: x.lastActivityAt, s: one(x.postTurnSummary?.status_detail || '', 140), need: one(x.postTurnSummary?.needs_action || '', 140), pr: x.prs?.at(-1)?.prNumber })), runCount: t.runs.length };
      if (r) this.session(r, live.get(r.cliSessionId), waiting, out, now, extra);
      else out.push({ status: 'idle', lastActivityAt: extra.lastRunAt || 0, ...extra });
    }
  }
  // Cloud tasks need your Claude sign-in to read live, so these come from a saved list; the times are worked out from each schedule.
  cloud(out, now) {
    const c = this.cloudFile && json(this.cloudFile); if (!c) return;
    for (const t of c.tasks || []) {
      if (!t.enabled) continue; const next = t.cron ? nextCron(t.cron, now) : Date.parse(t.nextRunAt); if (!t.cron && next < now) continue;
      out.push({ id: 'cloud:' + t.id, kind: 'cloud', title: one(t.name, 90), role: 'Runs in the Claude cloud', team: 'Cloud', status: 'idle', nextRunAt: next, lastRunAt: Date.parse(t.lastRunAt) || null, lastActivityAt: Date.parse(t.lastRunAt) || 0, summary: t.lastStatus ? 'Last known run: ' + t.lastStatus : '', note: 'Read on ' + new Date(c.capturedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + '. The app cannot see cloud runs live.', link: 'https://claude.ai/code/scheduled/' + t.id });
    }
  }
  // Claude Fleet's orchestrator is the planner that split the goal: a saved conversation from the minutes before the plan was written
  fleetLead() {
    const root = path.join(HOME, 'local-ai', 'fleet-runs'), run = ls(root).filter(d => d.isDirectory() && ls(path.join(root, d.name)).some(f => /^agent\d+\.md$/.test(f.name))).map(d => d.name).sort().pop(); if (!run) return null;
    const a = stat(path.join(root, run)), b = stat(path.join(root, run, 'run.md')); if (!a || !b) return null; const key = run + b.mtimeMs; if (this.planners.has(key)) return this.planners.get(key);
    let best = null; for (const [sid, file] of this.files) { const s = stat(file); if (!s || s.birthtimeMs < a.birthtimeMs - 5000 || s.birthtimeMs > b.mtimeMs + 5000 || (best && best.at > s.birthtimeMs)) continue; let fd; try { fd = fs.openSync(long(file), 'r'); const h = Buffer.alloc(8000), n = fs.readSync(fd, h, 0, 8000, 0); if (h.toString('utf8', 0, n).includes('You are the PLANNER and lead of')) best = { sid, file, at: s.birthtimeMs }; } catch { } finally { if (fd) fs.closeSync(fd); } }
    this.planners.set(key, best); return best;
  }
  // the whole conversation of one agent, for the talk view
  chat(a) {
    const k = a?.talk; if (!k) return null;
    if (k.via === 'claude') { const f = this.files.get(k.sid); if (!f) return { rev: k.sid, items: [] }; const t = this.transcript(f); if (t.chat.filter(x => x.k !== 'step').length < 14) t.deepen(); return { rev: k.sid + t.chatRev, items: t.chat.slice(-60), asking: t.asking() }; }
    return this.openChat(k.sid || (k.via === 'queen' && this.queen()?.id));
  }
  local(out, now, lead, live) {
    if (lead) {
      const t = this.transcript(lead.file), l = live.get(lead.sid), at = stat(lead.file)?.mtimeMs || lead.at, age = now - at;
      out.push(this.fill({ id: 'fleet:planner', kind: 'local', title: 'Fleet planner', role: 'Orchestrator of Claude Fleet', team: 'Local AI fleet', cwd: t.cwd, live: !!l, startedAt: lead.at, lastActivityAt: at, status: l?.status === 'busy' ? 'working' : age < 3 * DAY ? 'idle' : 'away', goal: one((/USER GOAL:\s*<<<\s*([\s\S]*?)>>>/.exec(t.ask) || [, t.ask])[1], 300), talk: this.way(lead.sid, t.cwd, l, t) }, t));
    }
    const root = path.join(HOME, 'local-ai', 'fleet-runs'), runs = ls(root).filter(d => d.isDirectory()).map(d => d.name).sort();
    for (let i = runs.length - 1, tried = 0; i >= 0 && tried < 5; i--, tried++) {
      const dir = path.join(root, runs[i]), ag = ls(dir).filter(f => /^agent\d+\.md$/.test(f.name)); if (!ag.length) continue;
      let plan = [], goal = ''; try { const s = fs.readFileSync(path.join(dir, 'run.md'), 'utf8'); goal = one((/## Goal\s+([\s\S]*?)\n## /.exec(s) || [])[1], 200); plan = s.split('\n').filter(l => /^\d+\. \[/.test(l)); } catch { }
      for (const f of ag) {
        const n = +/\d+/.exec(f.name)[0], st = stat(path.join(dir, f.name)), brief = (plan[n - 1] || '').replace(/^\d+\. \[(\w+)\]\s*(SCOPE:)?\s*/, ''), tail = this.tail(path.join(dir, f.name)), age = now - st.mtimeMs;
        out.push({ id: `fleet:${n}`, parentId: lead ? 'fleet:planner' : undefined, kind: 'local', title: 'Fleet agent ' + n, role: 'Claude Fleet (local-ai)', team: 'Local AI fleet', status: age < 3 * MIN ? 'working' : age < 3 * DAY ? 'idle' : 'away', lastActivityAt: st.mtimeMs, goal: goal && 'Goal: ' + goal, summary: one(brief, 240), lastText: tail, now: age < 3 * MIN ? one(brief, 120) : '' });
      }
      break;
    }
    const db = path.join(HOME, 'local-ai', 'hive-data', 'hive.db');
    if (this.sqlite && stat(db)) try {
      const c = new this.sqlite.DatabaseSync(db, { readOnly: true }), q = this.queen();   // carry on with the queen's latest conversation, in the folder it belongs to
      for (const r of c.prepare('select name,role,status,summary,updated from agents order by updated desc limit 12').all()) {
        const t = r.updated * 1000, age = now - t, posts = c.prepare('select text,ts from posts where agent=? order by id desc limit 10').all(r.name).reverse();
        out.push({ id: 'hive:' + r.name, kind: 'local', title: 'Hive ' + r.name, role: 'Hive ' + (r.role || 'agent') + ' (OpenCode)', team: 'Local AI fleet', talk: { via: 'queen', sid: q?.id, cwd: q?.directory }, status: age < 10 * MIN && r.status === 'working' ? 'working' : age < 3 * DAY ? 'idle' : 'away', lastActivityAt: t, summary: one(r.summary, 240), events: posts.map(p => ({ t: p.ts * 1000, k: 'say', a: one(p.text, 200), done: true })) });
      }
      c.close();
    } catch { }
    this.opencode(out, now);
  }
  opencode(out, now) {
    const db = path.join(HOME, '.local', 'share', 'opencode', 'opencode.db'); if (!this.sqlite || !stat(db)) return;
    try {
      const c = new this.sqlite.DatabaseSync(db, { readOnly: true });
      for (const r of c.prepare('select id,title,directory,time_updated,time_created from session where parent_id is null order by time_updated desc limit 6').all()) {
        const age = now - r.time_updated; if (age > 45 * DAY || /^New session/.test(r.title)) continue;
        out.push({ id: 'opencode:' + r.id, kind: 'local', title: one(r.title, 90), role: 'OpenCode session', team: 'Local AI fleet', talk: { via: 'opencode', sid: r.id, cwd: r.directory }, cwd: r.directory, status: age < 3 * MIN ? 'working' : age < 3 * DAY ? 'idle' : 'away', startedAt: r.time_created, lastActivityAt: r.time_updated });
      }
      c.close();
    } catch { }
  }
  db(f) { const p = path.join(HOME, '.local', 'share', 'opencode', 'opencode.db'); if (!this.sqlite || !stat(p)) return null; let c; try { c = new this.sqlite.DatabaseSync(p, { readOnly: true }); return f(c); } catch { return null; } finally { c?.close(); } }
  queen() { return this.db(c => c.prepare("select id, directory from session where agent = 'queen' and parent_id is null order by time_updated desc limit 1").get()) || null; }
  openChat(sid) {
    if (!sid) return { rev: 'none', items: [] };
    return this.db(c => {
      const items = []; for (const m of c.prepare('select id, data, time_created from message where session_id = ? order by time_created desc limit 40').all(sid).reverse()) {
        const d = JSON.parse(m.data), parts = c.prepare('select data from part where message_id = ? order by time_created').all(m.id).map(p => JSON.parse(p.data));
        for (const p of parts) { if (p.type === 'text' && p.text?.trim() && !p.synthetic) items.push({ t: m.time_created, k: d.role === 'user' ? 'you' : 'it', text: clean(words(p.text).trim(), 8000) }); else if (p.type === 'tool') { const q = items[items.length - 1], text = 'Using ' + String(p.tool || 'a tool').replace(/_/g, ' '); if (q?.k === 'step') { q.text = text; q.n++; } else items.push({ t: m.time_created, k: 'step', text, n: 1 }); } }
        if (d.error) items.push({ t: m.time_created, k: 'it', text: 'It stopped with an error: ' + one(d.error.data?.message || d.error.name, 400) });
      }
      return { rev: sid + JSON.stringify(items).length + ':' + items.length, items };
    });
  }
  tail(f, n = 1800) { try { const s = fs.readFileSync(long(f), 'utf8'); return clean(s.slice(-n), n); } catch { return ''; } }
  totals(a) { const o = { all: a.length }; for (const x of a) o[x.status] = (o[x.status] || 0) + 1; return o; }
}
// is this Claude session running right now, and under which name?
const liveSession = sid => { const all = ls(path.join(CLAUDE, 'sessions')).filter(f => f.name.endsWith('.json')).map(f => json(path.join(CLAUDE, 'sessions', f.name))).filter(d => d && d.pid && isUp(d.pid)), l = all.find(d => d.sessionId === sid); return l ? { ...l, twins: all.filter(d => d.name === l.name).length > 1 } : null; };
const hasTalk = sid => ls(PROJECTS).some(d => d.isDirectory() && stat(path.join(PROJECTS, d.name, sid + '.jsonl')));   // has this conversation begun?
module.exports = { hasTalk, Collector, nextCron, describeTool, Transcript, clean, liveSession, OFFICE };

if (require.main === module) {
  const c = new Collector({ cloudFile: process.argv[2] }); let t = performance.now(); let r = c.collect(); const t1 = performance.now() - t; t = performance.now(); r = c.collect();
  console.log('first', t1 | 0, 'ms, then', performance.now() - t | 0, 'ms', r.totals);
  for (const x of r.agents) console.log([x.status.padEnd(7), x.kind.padEnd(9), (x.team || '').slice(0, 24).padEnd(24), x.title.slice(0, 44).padEnd(44), (x.now || x.needs || x.summary || '').slice(0, 80)].join(' | '), x.nextRunAt ? new Date(x.nextRunAt).toLocaleString() : '');
}
