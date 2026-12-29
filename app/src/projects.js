'use strict';
// New project: a folder, what you want, and a new Claude session that starts on it.
// The ones started here are kept in a small list, because a session the Claude app does not know can only be seen while it runs.
const { spawn } = require('child_process'), { randomUUID } = require('crypto'), fs = require('fs'), path = require('path'), os = require('os'), { OFFICE } = require('./collector.js'), { yourDefault, claudeExe, env } = require('./talk.js'), { here } = require('./places.js');
const HOME = os.homedir(), DAY = 864e5, there = p => { try { return fs.existsSync(p); } catch { return false; } }, isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const norm = p => path.resolve(p).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase(), nameOf = d => path.basename(d) || d;
const titleOf = text => { const s = (text.split('\n').find(l => l.trim()) || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); const t = s.length > 60 ? s.slice(0, 60).replace(/\s+\S*$/, '') + '…' : s; return !t || t === OFFICE ? 'New project' : t; };
// a folder can bring hooks and tools that run as soon as Claude starts there. Claude asks about that in a window, but not for sessions started from another program, so the office asks
const SETUP = ['.mcp.json', '.claude/settings.json', '.claude/settings.local.json', '.claude/skills'];

// how an orchestrator works; it is told so when it starts
const LEAD = 'You are an orchestrator: you lead the work instead of doing all of it yourself. First look at the project and make a short plan. Split the work into parts that do not get in each other’s way, and give each part to a helper with the Agent tool: a clear, complete brief that says what to do, which files belong to it and how to tell that it is done. Let independent parts run at the same time, at most four at once, and never let two helpers change the same files. Check what comes back yourself, by running or looking at it, before you call it finished, and send it back if it is not right. Do small things yourself. Tell your user in a few plain sentences who does what, what is finished, and what you need from them.';

class Projects {
  constructor(file) { this.file = file; }
  list() { try { const l = JSON.parse(fs.readFileSync(this.file, 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } }
  save(l) { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file + '.new', JSON.stringify(l, null, 1)); fs.renameSync(this.file + '.new', this.file); }
  note(sid, what) { const l = this.list(), p = l.find(x => x.sid === sid); if (!p || Object.entries(what).every(([k, v]) => (p[k] ?? null) === (v ?? null))) return; Object.assign(p, what); try { this.save(l); } catch (e) { console.error('projects:', e.message); } }
  options(agents) {   // folders your agents have worked in, latest first
    const seen = new Set([norm(HOME)]), out = []; for (const a of agents.filter(a => a.cwd).sort((x, y) => (y.lastActivityAt || 0) - (x.lastActivityAt || 0))) { const d = path.resolve(String(a.cwd).replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '')), k = norm(d); if (seen.has(k) || here.inner(k)) continue; seen.add(k); if (isDir(d)) out.push({ dir: d, name: nameOf(d) }); if (out.length === 6) break; }
    return { recent: out, free: yourDefault() === 'bypassPermissions' };
  }
  look(dir) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir) || !isDir(dir)) return { ok: false, why: 'That folder could not be opened.' }; dir = path.resolve(dir); let known = {}; try { known = JSON.parse(fs.readFileSync(path.join(HOME, '.claude.json'), 'utf8')).projects || {}; } catch { }
    const yes = new Set(Object.keys(known).filter(k => known[k]?.hasTrustDialogAccepted).map(norm)); for (const p of this.list()) if (p.trusted) yes.add(norm(p.cwd));
    let setup = false; if (!yes.has(norm(dir))) for (let d = dir; norm(d) !== norm(HOME); d = path.dirname(d)) { if (!yes.has(norm(d)) && SETUP.some(f => there(path.join(d, f)))) { setup = true; break; } if (path.dirname(d) === d) break; }
    return { ok: true, dir, name: nameOf(dir), setup };
  }
  async start(talk, { dir, text, trusted, kind }) {
    text = String(text || '').replace(/\r\n/g, '\n').trim(); if (!text) return { ok: false, why: 'Type what you want first.' }; const l = this.look(dir); if (!l.ok) return l; if (l.setup && !trusted) return { ok: false, why: 'Say that you trust this folder first.' };
    const p = { sid: randomUUID(), cwd: l.dir, title: titleOf(text), ask: text.slice(0, 1200), t: Date.now(), mode: yourDefault(), trusted: !!(l.setup && trusted) || undefined, kind: kind === 'lead' ? 'lead' : undefined }, id = 'session:' + p.sid, old = this.list(); this.save([...old.filter(x => Date.now() - x.t < 90 * DAY), p]);
    const r = await talk.send({ id, talk: { via: 'claude', sid: p.sid, cwd: p.cwd, mode: p.mode, own: true, title: p.title } }, text); if (!r.ok) { this.save(old); return r; } return { ok: true, id, title: p.title };
  }
  // hand the conversation to the Claude app; Claude has a command for that
  desktop(sid) {
    const p = this.list().find(x => x.sid === sid), exe = claudeExe(); if (!p || !exe) return false;
    return new Promise(done => { const c = spawn(exe, ['--desktop', '--resume', sid], { cwd: isDir(p.cwd) ? p.cwd : HOME, env: env(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let said = ''; const t = setTimeout(() => { c.kill(); done(false); }, 30000); for (const s of [c.stdout, c.stderr]) s.on('data', b => { said += b; }); c.on('error', () => { clearTimeout(t); done(false); }); c.on('exit', code => { clearTimeout(t); if (code) console.error('open in Claude:', said.slice(0, 300)); done(code === 0); }); });
  }
}
module.exports = { Projects, LEAD, titleOf };
