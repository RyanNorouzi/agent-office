'use strict';
// The shared project: everybody has their own full copy (a git folder), and finished work travels between them as small git bundles.
// - What a friend has done arrives beside your work first (refs/office/from/<friend>). It only goes into your files when that is safe: nothing unsaved, nobody busy, no clash.
// - Changes to the set-up of agents (.claude, .mcp.json and the like) can make programs run, so they wait until you accept them.
// - Hooks of the project are never run by these commands.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const FROM = 'refs/office/from/', OUT = 'refs/office/out', NOHOOKS = path.join(os.tmpdir(), 'agent-office-no-hooks');
const SECRET = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|keystore|jks)|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|service-?account.*\.json|\.npmrc|\.netrc|secrets?\.(json|ya?ml|toml))$/i, HARMLESS = /\.env\.(example|sample|template|defaults?)$/i;
const SETUP = /^(\.mcp\.json|\.claude\/|\.husky\/|\.vscode\/(tasks|launch|settings)\.json|\.devcontainer\/|\.gitmodules$)/;
const LEAVE_OUT = ['node_modules/', '.env', '.env.*', '!.env.example', '*.pem', '*.key', '*.p12', '*.pfx', '.DS_Store', 'Thumbs.db', '*.rbxl.lock', '*.rbxlx.lock', '.claude/settings.local.json', '.claude/worktrees/'];
const there = p => { try { return fs.existsSync(p); } catch { return false; } };

function git(cwd, args, { input, limit = 120e3, max = 40e6 } = {}) {
  return new Promise((done, fail) => {
    fs.mkdirSync(NOHOOKS, { recursive: true });
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }; for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];
    const p = spawn('git', ['-c', 'core.hooksPath=' + NOHOOKS.replace(/\\/g, '/'), '-c', 'core.fsmonitor=false', '-c', 'gc.auto=0', '-c', 'core.quotePath=false', ...args], { cwd, env, windowsHide: true }), out = []; let err = '', n = 0;
    const t = setTimeout(() => { p.kill(); fail(new Error('git took too long')); }, limit); p.stdout.on('data', b => { n += b.length; if (n < max) out.push(b); }); p.stderr.on('data', b => { err = (err + b).slice(-4000); }); p.stdin.on('error', () => { }); p.stdin.end(input || '');
    p.on('error', e => { clearTimeout(t); fail(e.code === 'ENOENT' ? Object.assign(new Error('Git is not installed on this computer. Get it from git-scm.com, then try again.'), { nogit: true }) : e); });
    let over = false; const end = code => { if (over) return; over = true; clearTimeout(t); const s = Buffer.concat(out).toString('utf8'); if (code && /xcode-select|developer tools/i.test(err)) return fail(Object.assign(new Error('This Mac needs Apple’s command line developer tools first; Git is part of them. Click Install in the window that has just opened, wait until it is done, then try again.'), { nogit: true })); code ? fail(Object.assign(new Error(err.trim().split('\n').slice(-3).join(' ').slice(0, 400) || 'git stopped with code ' + code), { code, out: s })) : done(s); };
    p.on('close', end); p.on('exit', code => setTimeout(end, 3000, code));   // all of the answer first; but do not wait for something git left running
  });
}
const ok = p => p.then(v => (v === '' ? true : v), () => null), lines = s => String(s || '').split('\n').filter(Boolean), sha = s => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(String(s || '')), ID = /^[0-9a-f]{16}$/;

// a whole drive, your home folder or a folder like Documents is never "the project": everything in it would go to the other side
function tooWide(dir) {
  const os = require('os'), low = p => path.resolve(p).toLowerCase().replace(/[\\/]+$/, ''), d = low(dir), home = low(os.homedir()), up = low(path.dirname(path.resolve(dir))), name = path.basename(path.resolve(dir)); let real = d; try { real = low(fs.realpathSync.native(dir)); } catch { }
  const own = p => p === home || home.startsWith(p + path.sep) || p === low(path.parse(p + path.sep).root) || (path.dirname(p) === home && /^(\.|(desktop|documents|downloads|pictures|music|movies|videos|library|appdata|applications|public|favorites|contacts|saved games|onedrive.*|dropbox|icloud.*|google drive)$)/.test(path.basename(p))) || /^[a-z]:\\(windows|program files.*|programdata|users)$/.test(p) || /^\/(system|usr|etc|var|users|volumes|library|applications)$/.test(p) || /[\\/](\.claude|\.ssh|\.aws)([\\/]|$)/.test(p);
  return own(d) || own(real) ? `“${name || dir}” holds much more than one project, and your friends would get all of it. Pick the folder of the game itself, or make a new folder for it.` : null;
}
// how much a folder without history holds, without the parts that stay out anyway
function measure(dir) { let files = 0, bytes = 0; const todo = [dir], skip = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv']); while (todo.length) { let L = []; const d = todo.pop(); try { L = fs.readdirSync(d, { withFileTypes: true }); } catch { } for (const e of L) { if (e.isDirectory()) { if (!skip.has(e.name)) todo.push(path.join(d, e.name)); } else if (e.isFile()) { files++; try { bytes += fs.statSync(path.join(d, e.name)).size; } catch { } if (files > 30000) return { many: true }; } } } return { files, bytes }; }

class Share {
  constructor(dir) { this.dir = dir; this.chain = Promise.resolve(); }
  one(f) { const r = this.chain.then(f, f); this.chain = r.catch(() => { }); return r; }   // one git job at a time
  g(args, o) { return git(this.dir, args, o); }
  async who() { return (this.named ??= !!(await ok(this.g(['config', 'user.email'])))) ? [] : ['-c', 'user.name=Agent Office', '-c', 'user.email=office@localhost']; }

  // what a friend would get from this folder
  static async look(dir) {
    const wide = tooWide(dir); if (wide) return { ok: false, why: wide };
    const s = new Share(dir), top = await ok(s.g(['rev-parse', '--show-toplevel'])); if (top === null) { try { await git(dir, ['--version']); } catch (e) { return { ok: false, why: e.message }; } }
    const own = top && path.resolve(top.trim()).toLowerCase() === path.resolve(fs.realpathSync.native(dir)).toLowerCase(); if (top && !own) return { ok: false, why: 'This folder is a part of a bigger project. Pick the project’s main folder: ' + path.resolve(top.trim()) };
    const has = own && await ok(s.g(['rev-parse', '--verify', 'HEAD'])), files = has ? lines(await s.g(['ls-files'])) : null, dirty = has ? lines(await s.g(['status', '--porcelain'])).length : 0;
    const all = has ? new Set([...files, ...lines(await ok(s.g(['log', '--all', '--pretty=format:', '--name-only', '--diff-filter=A'], { limit: 30e3 })))]) : new Set(), secrets = [...all].filter(f => SECRET.test(f) && !HARMLESS.test(f)); let kb = 0; if (has) for (const l of lines(await s.g(['count-objects', '-v']))) { const m = /^(size|size-pack): (\d+)/.exec(l); if (m) kb += +m[2]; }
    const m = has ? null : measure(dir); if (m?.many) return { ok: false, why: 'There are more than 30,000 files in this folder, so it does not look like one project. Pick the project’s own folder.' };
    return { ok: true, dir, name: path.basename(dir), saved: !!has, files: m ? m.files : files?.length || 0, mb: Math.round(m ? m.bytes / 1048576 : kb / 1024), dirty, secrets: secrets.slice(0, 12), branch: has ? (await ok(s.g(['symbolic-ref', '--short', 'HEAD'])) || '').trim() || null : null };
  }
  leaveOut() { const f = path.join(this.dir, '.git', 'info', 'exclude'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, '\n# left out by Agent Office\n' + LEAVE_OUT.join('\n') + '\n'); }
  // a folder without history gets one; secrets and downloaded packages stay out
  async begin() { return this.one(async () => { if (!there(path.join(this.dir, '.git'))) await this.g(['init', '-q', '-b', 'main']); if (await ok(this.g(['rev-parse', '--verify', 'HEAD']))) return; this.leaveOut(); await this.g(['add', '-A']); await this.g([...await this.who(), 'commit', '-q', '--allow-empty', '-m', 'Start of the shared project']); }); }
  async commitAll(text) { return this.one(async () => {
    if (there(path.join(this.dir, '.git', 'MERGE_HEAD'))) { const open = lines(await ok(this.g(['diff', '--name-only', '--diff-filter=U']))).filter(f => { try { return /^<{7} [\s\S]*^>{7} /m.test(fs.readFileSync(path.join(this.dir, f), 'utf8')); } catch { return false; } }); if (open.length) throw new Error('Both versions are still in ' + open.slice(0, 4).join(', ') + '. Put them together first.'); }
    await this.g(['add', '-A']); const bad = lines(await this.g(['diff', '--cached', '--name-only', '--diff-filter=A'])).filter(f => SECRET.test(f) && !HARMLESS.test(f)); if (bad.length) { await this.g(['reset', '-q']); throw new Error('These look like passwords or keys, so nothing was saved: ' + bad.slice(0, 4).join(', ')); } if (!(await this.g(['diff', '--cached', '--name-only'])).trim()) return false; await this.g([...await this.who(), 'commit', '-q', '-m', text || 'Save the work so far']); return true; }); }

  // where everybody is. from: for each friend their latest work, how much of it is not in your files yet, and which of it could run programs
  state(accepted = []) {
    return this.one(async () => {
      const [{ head, refs }, st] = await Promise.all([this.same(), this.g(['status', '--porcelain'])]), o = { head, dirty: 0, clash: false, behind: 0, from: {} }; if (!head) return o; o.dirty = lines(st).length; o.clash = there(path.join(this.dir, '.git', 'MERGE_HEAD')); const look = [];
      for (const [id, t] of refs) { const r = await this.rel(head, t); o.from[id] = { sha: t, behind: r.behind, ahead: r.ahead, files: r.files, setup: accepted.includes(t) ? [] : r.setup }; if (r.behind) look.push(t); }
      if (look.length) o.behind = +(await this.g(['rev-list', '--count', ...look, '^HEAD'])).trim(); return o;
    });
  }
  // my own version and the latest of everybody else, with one command
  async at() {
    const L = lines(await this.g(['for-each-ref', '--format=%(HEAD) %(objectname) %(refname)', 'refs/heads/', FROM]).catch(() => '')).map(l => [l[0] === '*', ...l.slice(2).split(' ')]); let head = L.find(l => l[0])?.[1] || (await ok(this.g(['rev-parse', '--verify', 'HEAD'])) || '').toString().trim(); if (!sha(head)) head = '';
    return { head, refs: L.filter(l => l[2].startsWith(FROM)).map(l => [l[2].slice(FROM.length), l[1]]).filter(([id, t]) => sha(t) && ID.test(id)) };
  }
  // how somebody's version relates to mine; the answer for two versions never changes, so it is remembered
  async rel(head, t) { const k = head + t; let r = (this.known ||= new Map()).get(k); if (!r) { r = await this.compare(head, t); if (this.known.size > 200) this.known.clear(); this.known.set(k, r); } return r; }
  // two people who brought the same work together at the same moment have the same files under two names (twin). Nobody has to merge that: everybody takes the one that comes first in the alphabet
  async compare(head, t) {
    const r = { behind: 0, files: [], setup: [] }; if (t === head) return r; const [a, b] = (await this.g(['rev-list', '--left-right', '--count', `${head}...${t}`])).trim().split(/\s+/).map(Number); if (!b) return r;
    if (a) { const tree = async x => (await this.g(['rev-parse', x + '^{tree}'])).trim(); if (await tree(head) === await tree(t) && (await this.g(['rev-list', '--count', '--no-merges', `${head}...${t}`])).trim() === '0') return { ...r, twin: true }; }
    const names = lines(await ok(this.g(['diff', '--name-only', `${head}...${t}`]))); return { behind: b, ahead: a, files: names.slice(0, 200), setup: names.filter(f => SETUP.test(f)).slice(0, 12) };
  }
  async same() { const a = await this.at(); if (!a.head || there(path.join(this.dir, '.git', 'MERGE_HEAD'))) return a; for (const [, t] of a.refs) if (t < a.head && (await this.rel(a.head, t)).twin) { await this.g(['update-ref', '-m', 'same work, same name', 'HEAD', t, a.head]); a.head = t; } return a; }
  forget(id) { return this.one(() => ID.test(id) && ok(this.g(['update-ref', '-d', FROM + id]))); }
  // a floor from before there could be more than two people: the friend's work moves to its new place
  adopt(id) { return this.one(async () => { const t = (await ok(this.g(['rev-parse', '--verify', 'refs/remotes/friend/work'])) || '').trim(); if (sha(t) && !(await this.at()).refs.some(r => r[0] === id)) await this.g(['update-ref', FROM + id, t]); }); }
  // everything somebody does not have yet, as one file. null when there is nothing new
  pack(has, file) {
    return this.one(async () => {
      const ask = [...new Set((has || []).filter(sha))], know = ask.length ? lines(await this.g(['cat-file', '--batch-check=%(objectname) %(objecttype)'], { input: ask.join('\n') + '\n' })).filter(l => l.endsWith(' commit')).map(l => l.split(' ')[0]) : [], n = +(await this.g(['rev-list', '--count', 'HEAD', ...know.map(h => '^' + h)])).trim(); if (!n) return null;
      await this.g(['update-ref', OUT, 'HEAD']); await this.g(['bundle', 'create', '-q', file, OUT, ...know.map(h => '^' + h)], { limit: 900e3 }); return { n, size: fs.statSync(file).size, head: (await this.g(['rev-parse', OUT])).trim() };
    });
  }
  unpack(file, id) { if (!ID.test(id)) throw new Error('unknown friend'); return this.one(async () => { await this.g(['bundle', 'verify', '-q', file]); await this.g(['-c', 'fetch.fsckObjects=true', 'fetch', '-q', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', file, `+${OUT}:${FROM}${id}`], { limit: 900e3 }); }); }
  // the friend's first copy
  static async first(dir, file, branch, id) {
    if (there(dir) && fs.readdirSync(dir).length) throw new Error('That folder is not empty: ' + dir); fs.mkdirSync(dir, { recursive: true }); const s = new Share(dir), b = /^[\w][\w./-]{0,80}$/.test(branch || '') && !/\.\.|\.lock$|\/$/.test(branch) ? branch : 'main';
    await s.g(['init', '-q', '-b', b]); s.leaveOut(); await s.unpack(file, id); await s.g(['-c', 'core.symlinks=false', 'reset', '-q', '--hard', FROM + id], { limit: 600e3 }); return s;
  }
  // bring a friend's work into the files. soft: only when nothing clashes; otherwise the clashes stay in the files for an agent to solve
  merge(id, name, soft) {
    return this.one(async () => {
      if (there(path.join(this.dir, '.git', 'MERGE_HEAD'))) return { ok: false, clash: lines(await this.g(['diff', '--name-only', '--diff-filter=U'])), why: 'An earlier merge is not finished yet.' };
      if (lines(await this.g(['status', '--porcelain', '--untracked-files=no'])).length) return { ok: false, why: 'There are changes that are not committed yet. Commit them first.' }; const before = (await this.g(['rev-parse', 'HEAD'])).trim(), t = FROM + id;
      try { await this.g([...await this.who(), 'merge', '--no-edit', '--no-verify', '-m', 'Bring in the work of ' + name.replace(/[\r\n"]/g, ' '), t], { limit: 300e3 }); return { ok: true, files: lines(await this.g(['diff', '--name-only', before, 'HEAD'])) }; }
      catch (e) { const clash = lines(await ok(this.g(['diff', '--name-only', '--diff-filter=U']))); if (soft || !clash.length) { await ok(this.g(['merge', '--abort'])); return { ok: false, clash, why: clash.length ? 'Both sides changed the same lines.' : e.message }; } return { ok: false, clash, whole: await this.beside(clash, name), left: true, why: 'Both sides changed the same lines.' }; }
    });
  }
  // a file that is not text (a Roblox place, a picture, a sound) cannot hold both versions at once: yours stays, and theirs is put beside it under their name
  async beside(clash, name) {
    const out = []; for (const f of clash) { const [ours, theirs] = [2, 3].map(n => this.blob(f, n)), A = await ours, B = await theirs; if (!A || !B || !(A.includes(0) || B.includes(0))) continue; const e = path.extname(f), n = `${f.slice(0, f.length - e.length)} (from ${name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').trim() || 'a friend'})${e}`; try { fs.writeFileSync(path.join(this.dir, f), A); fs.writeFileSync(path.join(this.dir, n), B); out.push([f, n]); } catch { } } return out;
  }
  blob(f, n) { return new Promise(done => { const p = spawn('git', ['-c', 'core.hooksPath=' + NOHOOKS.replace(/\\/g, '/'), 'cat-file', 'blob', `:${n}:${f}`], { cwd: this.dir, windowsHide: true }), L = []; p.stdout.on('data', b => L.push(b)); p.on('error', () => done(null)); p.on('close', c => done(c ? null : Buffer.concat(L))); }); }
  log(n = 6) { return this.one(async () => lines(await ok(this.g(['log', `-${n}`, '--no-merges', '--pretty=format:%h%x09%an%x09%ct%x09%s']))).map(l => { const [h, by, t, s] = l.split('\t'); return { h, by, t: +t * 1000, s: String(s).slice(0, 120) }; })); }
}
module.exports = { Share, git, SETUP };
