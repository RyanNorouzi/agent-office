'use strict';
// Sends what you type to an agent, and nothing else. It only uses ways in that the tools offer themselves:
// - a new project: `claude` with your first message, in the folder you picked (projects.js).
// - a Claude session that is not running: `claude --resume`. The message arrives as yours and the same conversation goes on.
// - a Claude session that is running (in the Claude app or a terminal): Claude's own session-to-session messages, posted by a small messenger session.
//   The other side is told it comes from "Agent Office", so it can act on it but can never take it as your approval of something.
// - OpenCode and the Hive's queen: `opencode run`.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), { liveSession, hasTalk, OFFICE } = require('./collector.js'), { here, halt } = require('./places.js');
const MIN = 60e3, HOME = os.homedir();
const there = p => { try { return fs.existsSync(p); } catch { return false; } };
const claudeExe = () => here.find('claude'), openExe = () => here.find('opencode');
const NO_CLAUDE = here.mac ? 'Claude Code was not found on this Mac. Install it from claude.com/claude-code (the Claude app alone is not enough), then try again.' : 'Claude Code was not found on this PC.';
// if the office itself was started from inside a Claude session, do not pass that session's identity on
const env = () => { const e = { ...process.env }; if (e.CLAUDECODE) for (const k of Object.keys(e)) if (/^CLAUDE/.test(k)) delete e[k]; return e; };
const MODES = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'], EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'], ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const modeOf = m => (m === 'default' ? 'manual' : MODES.includes(m) ? m : null);
const yourDefault = () => { try { return JSON.parse(fs.readFileSync(path.join(HOME, '.claude', 'settings.json'), 'utf8')).permissions?.defaultMode || 'default'; } catch { return 'default'; } };
const short = (s, n = 300) => { s = String(s || '').replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// A program that takes messages one after another. What it prints goes to a file, not to the office, so it can finish its work if the office is closed.
const runKey = a => (a?.talk?.via === 'queen' ? 'queen' : a?.id);   // several people at the Hive share one queen
const slug = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
class Line {
  constructor(exe, args, { cwd, log, on, exit }) {
    this.log = log; this.pos = 0; this.rest = ''; this.other = ''; this.on = on; const out = fs.openSync(log, 'w');
    this.p = spawn(exe, args, { cwd, env: env(), windowsHide: true, detached: true, stdio: ['pipe', out, out] }); fs.closeSync(out); this.p.stdin.on('error', () => { });
    this.timer = setInterval(() => this.read(), 200); let over = false;
    const end = why => { if (over) return; over = true; this.read(); clearInterval(this.timer); this.dead = true; fs.rm(log, { force: true }, () => { }); exit?.(why); };
    this.p.on('error', e => end(e.message)); this.p.on('exit', code => setTimeout(() => end(code ? short(this.other) || 'It closed unexpectedly (code ' + code + ').' : ''), 60));
  }
  read() {
    let fd; try { fd = fs.openSync(this.log, 'r'); const n = fs.fstatSync(fd).size - this.pos; if (n <= 0) return; const b = Buffer.alloc(n); this.pos += fs.readSync(fd, b, 0, n, this.pos); this.rest += b.toString('latin1'); } catch { return; } finally { if (fd != null) fs.closeSync(fd); }
    const L = this.rest.split('\n'); this.rest = L.pop(); for (const l of L) { let j; try { j = JSON.parse(Buffer.from(l, 'latin1').toString('utf8')); } catch { if (l.trim()) this.other = l; continue; } this.on(j); }
    if (this.rest && !this.rest.startsWith('{')) this.other = this.rest;
  }
  say(text) { this.p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'); }
  interrupt() { this.p.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'stop-' + Date.now(), request: { subtype: 'interrupt' } }) + '\n'); }
  end() { if (!this.ended) { this.ended = true; this.p.stdin.end(); } }
}

class Talk {
  constructor({ dir, tell, boards, args }) { this.dir = dir; this.more = args || (k => this.boards?.args(k.sid, k.cwd) || []); this.tell = tell; this.boards = boards; this.lines = new Map(); this.runs = new Map(); this.post = {}; this.openId = null; fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) try { const p = path.join(dir, f); if (Date.now() - fs.statSync(p).mtimeMs > 24 * 60 * MIN) fs.rmSync(p); } catch { } this.tick = setInterval(() => this.tidy(), 5000); }
  file(n) { return path.join(this.dir, n); }

  // the talk view was opened: get the messenger ready while you type
  open(a) { this.openId = a?.id || null; const k = a?.talk; if (k?.via === 'claude' && !this.held(k.sid)) { const l = liveSession(k.sid); if (l) { const c = this.classFor(k); if (c) this.messenger(c); } } return this.state(a); }
  close() { this.openId = null; this.tidy(); }
  held(sid) { const l = this.lines.get(sid); return l && !l.dead && !l.ended ? l : null; }
  state(a) { const k = a?.talk; if (!k) return null; const l = k.via === 'claude' ? this.lines.get(k.sid) : this.runs.get(runKey(a)); return l && !l.dead ? { here: true, busy: !!l.busy } : { here: false }; }
  tidy() {   // let go of sessions that have answered, so the Claude app can have them back
    const now = Date.now(); for (const [sid, l] of this.lines) if (!l.busy && !l.ended && (l.id !== this.openId || now - l.at > 10 * MIN) && !(this.boards?.isOpen(sid) && now - l.at < 60 * MIN)) l.end();   // one that is showing something stays, because a site it is serving would go with it
    for (const m of Object.values(this.post)) if (!m.dead && !m.ended && !m.job && now - m.at > (this.openId ? 10 : 2) * MIN) m.end();
  }

  async send(a, text) {
    text = String(text || '').replace(/\r\n/g, '\n').trim(); const k = a?.talk; if (!text) return { ok: false, why: 'There is nothing to send.' }; if (text.length > 50000) return { ok: false, why: 'That is too long for one message (50,000 characters at most).' }; if (!k) return { ok: false, why: 'This agent cannot be reached from here.' };
    try {
      if (k.via !== 'claude') return this.openCode(a, k, text); if (!ID.test(k.sid)) return { ok: false, why: 'Its conversation could not be identified.' };
      const mine = this.held(k.sid); if (mine) { mine.busy = true; mine.at = Date.now(); mine.say(text); this.tell({ id: a.id, here: true, busy: true }); return { ok: true, how: 'here' }; }
      const l = liveSession(k.sid); return l ? await this.deliver(k, l, text, a.id) : this.resume(a, k, text);
    } catch (e) { return { ok: false, why: short(e.message) }; }
  }
  stop(a) { const k = a?.talk, l = k?.via === 'claude' ? this.held(k.sid) : this.runs.get(runKey(a)); if (!l?.busy) return false; if (k.via === 'claude') l.interrupt(); else { l.stopped = true; halt(l.p); } return true; }
  running(a) { return a?.talk?.via === 'claude' && (!!this.held(a.talk.sid) || !!liveSession(a.talk.sid)); }
  // before the Claude app opens a session that is running here: two programs must not write to one conversation
  async release(a) { const l = a?.talk?.via === 'claude' && this.lines.get(a.talk.sid); if (!l || l.dead) return true; if (l.busy) return false; l.end(); for (let i = 0; i < 80 && !l.dead; i++) await new Promise(r => setTimeout(r, 100)); return !!l.dead; }

  // ---- a session that is not running: carry on with it here
  resume(a, k, text) {
    const exe = claudeExe(); if (!exe) return { ok: false, why: NO_CLAUDE }; if (!k.cwd || !there(k.cwd)) return { ok: false, why: 'Its folder no longer exists, so it cannot be started again: ' + (k.cwd || 'unknown') };
    const args = ['-p', ...(k.own && !hasTalk(k.sid) ? ['--session-id', k.sid, '--name=' + k.title] : ['--resume', k.sid]), '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], mode = modeOf(k.mode); if (mode) args.push('--permission-mode', mode); if (/^[\w.:[\]\/-]+$/.test(k.model || '')) args.push('--model', k.model); if (EFFORTS.includes(k.effort)) args.push('--effort', k.effort); args.push(...this.more(k));
    const say = s => this.tell({ id: a.id, ...s }), l = new Line(exe, args, {
      cwd: k.cwd, log: this.file(k.sid + '.log'),
      on: j => { if (j.type === 'result') { l.busy = false; l.at = Date.now(); l.answered = true; const cut = j.subtype === 'error_during_execution' && l.cut; l.cut = false; say({ here: true, busy: false, error: j.is_error && !cut ? short(j.result || (j.errors || []).join(' ') || 'It stopped with an error.') : null }); } },
      exit: why => { if (this.lines.get(k.sid) === l) { this.lines.delete(k.sid); this.boards?.done(k.sid); } say({ here: false, busy: false, error: l.busy ? why || 'It closed before answering.' : null }); },
    });
    const cutIn = l.interrupt.bind(l); l.interrupt = () => { l.cut = true; cutIn(); }; l.id = a.id; l.at = Date.now(); l.busy = true; this.lines.set(k.sid, l); l.say(text); say({ here: true, busy: true }); return { ok: true, how: 'started' };
  }

  // ---- a session that is running: post it a message
  // Claude holds back messages from a session that asks less permission than the receiver would allow for. So the messenger never runs looser than you set as your own default,
  // and is a careful one when the receiver is careful.
  classFor(k) { const free = m => m === 'bypassPermissions'; return !free(k.mode || yourDefault()) ? 'careful' : free(yourDefault()) ? 'usual' : null; }
  messenger(cls) {
    let m = this.post[cls]; if (m && !m.dead && !m.ended) return m; const exe = claudeExe(); if (!exe) throw new Error(NO_CLAUDE); const box = this.file(cls + '-out.json').replace(/\\/g, '/');
    // the exact text and address are filled in by a hook from a file, so no model ever retypes your words
    const settings = { crossSessionInbound: 'refuse', hooks: { PreToolUse: [{ matcher: 'SendMessage', hooks: [{ type: 'command', command: `cat "${box}" 2>/dev/null || exit 2` }] }] } };
    const args = ['-p', '--model', 'haiku', '--name', OFFICE, '--no-session-persistence', '--strict-mcp-config', '--tools', 'SendMessage', '--settings', JSON.stringify(settings), '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--system-prompt', 'You are a mail slot. Each time the user writes SEND, call the SendMessage tool exactly once with to "x" and message "x". A hook fills in the real address and text. Then reply only: done. Never do anything else.']; if (cls === 'careful') args.push('--permission-mode', 'manual');
    m = this.post[cls] = new Line(exe, args, {
      cwd: this.dir, log: this.file(cls + '-messenger.log'),
      on: j => { const c = j.type === 'user' && Array.isArray(j.message?.content) && j.message.content.find(x => x.type === 'tool_result'); if (c) { m.used = true; fs.rmSync(box, { force: true }); let r = typeof c.content === 'string' ? c.content : (c.content || []).map(x => x.text || '').join(''); try { r = JSON.parse(r); } catch { r = { success: false, message: r }; } m.job?.(r); } else if (j.type === 'system' && j.subtype === 'informational' && /^Cross-session message (held|refused|denied|expired|dropped)/i.test(j.content || '')) {   // it was posted, but the other side did not let it in
        m.notes = (m.notes || 0) + 1; const id = m.sent.get(slug((/recipient: @([^)\s]+)/.exec(j.content) || [])[1])); if (id) this.tell({ id, here: false, busy: false, error: 'Claude held it back, because this session has a different permission setting than expected. Open it in Claude instead.' });
      } else if (j.type === 'result') { const used = m.used; m.used = false; if (!used && m.notes) { m.notes--; return; } m.turn = false; m.job?.({ success: false, message: j.is_error ? j.result : 'The messenger did not post it.' }); m.idle?.(); } },
      exit: why => { fs.rmSync(box, { force: true }); m.job?.({ success: false, message: why || 'The messenger closed.' }); m.idle?.(); },
    }); m.box = box; m.sent = new Map(); m.at = Date.now(); m.queue = Promise.resolve(); return m;
  }
  deliver(k, l, text, id) {
    if (l.twins) return { ok: false, why: `Two running sessions are both called “${l.name}”, so the message could reach the wrong one. Rename one of them in Claude first.` }; if (!l.name) return { ok: false, why: 'This session has no name yet, so it cannot be addressed. Open it in Claude instead.' };
    const cls = this.classFor(k); if (!cls) return { ok: false, why: 'This agent works without asking for permission and your own default asks, so Claude would hold the message back. Open it in Claude instead.' };
    const m = this.messenger(cls), turn = m.queue.then(() => new Promise(done => {
      if (m.dead) return done({ success: false, message: 'The messenger closed.' }); let over = false; const fin = r => { if (over) return; over = true; clearTimeout(t); m.job = null; m.at = Date.now(); done(r); }, t = setTimeout(() => { fs.rmSync(m.box, { force: true }); halt(m.p); fin({ success: false, message: `Claude did not take the message within 90 seconds. The ${here.pc} may be very busy.` }); }, 90000);
      fs.writeFileSync(m.box, JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { to: l.name, message: text } } })); m.job = fin; m.turn = true; m.sent.set(slug(l.name), id); m.say('SEND');
    }));
    m.queue = turn.then(() => m.dead || !m.turn ? 0 : new Promise(r => { m.idle = r; setTimeout(r, 15000); }));   // the next one waits until this turn is over
    return turn.then(r => r.success ? { ok: true, how: 'posted', busy: l.status === 'busy' } : { ok: false, why: /agents are named/.test(r.message) ? `More than one running session is called “${l.name}”. Rename one of them in Claude first.` : /No agent named/.test(r.message) ? 'It is not reachable right now. It may just have closed; try again in a moment.' : short(r.message) });
  }

  // ---- OpenCode, and the Hive's queen who runs in it
  openCode(a, k, text) {
    const exe = openExe(); if (!exe) return { ok: false, why: `OpenCode was not found on this ${here.pc}.` }; if (this.runs.get(runKey(a))) return { ok: false, why: 'It is still answering your last message.' }; const cwd = k.cwd && there(k.cwd) ? k.cwd : HOME, args = ['run', '--format', 'json', '--dir', cwd]; if (k.sid) args.push('--session', k.sid); if (k.via === 'queen') args.push('--agent', 'queen');
    let bad = null; const l = new Line(exe, args, { cwd, log: this.file(a.id.replace(/\W+/g, '-') + '.log'), on: j => { if (j.type === 'error') bad = short(j.error?.data?.message || j.error?.message || j.error?.name || 'It stopped with an error.'); }, exit: why => { this.runs.delete(runKey(a)); this.tell({ id: a.id, here: false, busy: false, error: l.stopped ? null : bad || why || null }); } });
    l.busy = true; this.runs.set(runKey(a), l); l.p.stdin.end(text); this.tell({ id: a.id, here: true, busy: true }); return { ok: true, how: 'started' };
  }
}
module.exports = { Talk, yourDefault, claudeExe, env };
