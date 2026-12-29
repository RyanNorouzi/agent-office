'use strict';
// Where Windows and macOS keep things. Everything that differs between the two is decided here, so the rest of the office is the same on both.
// The Mac places, and where they come from:
// - Claude app: ~/Library/Application Support/Claude (or Claude-3p with another provider), as the Claude app itself states. Same folders inside as on Windows.
// - Claude Code: ~/.claude for its data and ~/.local/bin/claude for the program, or Homebrew, npm, or the old ~/.claude/local (code.claude.com/docs/en/troubleshoot-install).
// - OpenCode: ~/.local/share/opencode on every system; the program is in ~/.opencode/bin, or Homebrew or npm.
const fs = require('fs'), os = require('os'), nodePath = require('path'), { spawn } = require('child_process');
const there = p => { try { return fs.existsSync(p); } catch { return false; } };

// o is only given by the tests, which describe another computer
function places(o = {}) {
  const platform = o.platform || process.platform, env = o.env || process.env, home = o.home || os.homedir(), mac = platform === 'darwin', win = platform === 'win32', path = o.path || nodePath, exists = o.there || there, j = (...a) => path.join(...a);
  const local = env.LOCALAPPDATA || j(home, 'AppData', 'Local'), roam = env.APPDATA || j(home, 'AppData', 'Roaming'), support = j(home, 'Library', 'Application Support');
  const npm = (...a) => j(roam, 'npm', 'node_modules', ...a);
  const spots = mac
    ? { claude: [j(home, '.local', 'bin', 'claude')], opencode: [j(home, '.opencode', 'bin', 'opencode')] }
    : { claude: [j(home, '.local', 'bin', 'claude.exe'), npm('@anthropic-ai', 'claude-code', 'bin', 'claude.exe')], opencode: [npm('opencode-ai', 'bin', 'opencode.exe')] };
  // folders where Mac programs live that an app started from the Dock is not told about
  const extra = mac ? [j(home, '.local', 'bin'), '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', j(home, '.opencode', 'bin'), j(home, '.bun', 'bin'), j(home, '.npm-global', 'bin'), j(home, '.volta', 'bin'), j(home, '.claude', 'local')] : [];
  return {
    mac, win, pc: mac ? 'Mac' : 'PC', support,
    // the Claude app's data folders. Windows can have several, one per installed copy
    claudeApp(ls) { return mac ? [j(support, 'Claude'), j(support, 'Claude-3p')] : [...ls(j(local, 'Claude-Data')).filter(d => d.isDirectory()).map(d => j(local, 'Claude-Data', d.name)), j(roam, 'Claude')]; },
    // folders programs keep for themselves: not offered for a new project. Takes a path in small letters with forward slashes
    inner: p => (mac ? /\/library\/(application support|caches|containers)\//.test(p) : /\/appdata\//.test(p)),
    find(name) { const n = mac ? name : name + '.exe', list = [...spots[name], ...String(env.PATH || '').split(mac ? ':' : path.delimiter).filter(d => !mac || d).map(d => j(d.replace(/"/g, ''), n)), ...extra.map(d => j(d, n))]; return list.find(exists) || null; },
    // one Mac PATH out of several: what the first says goes first, nothing twice
    join(...lists) { const out = []; for (const d of [...lists.flatMap(l => String(l || '').split(':')), ...extra]) if (d.startsWith('/') && !out.includes(d)) out.push(d); return out.join(':'); },
  };
}

// A Mac app started from the Dock gets a very short PATH, so agents would not find git, node and the like. Ask your own shell for the PATH your Terminal has.
// Only the PATH is read, and a shell that does not answer in time is left alone.
function shellPath({ shell = process.env.SHELL || '/bin/zsh', wait = 8000, env = process.env } = {}) {
  return new Promise(done => {
    let said = '', over = false, c; const end = v => { if (over) return; over = true; clearTimeout(t); done(v); }, t = setTimeout(() => { try { process.kill(-c.pid, 'SIGKILL'); } catch { } end(null); }, wait);
    try { c = spawn(shell, ['-ilc', 'printf "<office>%s</office>" "$PATH"'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'], cwd: os.homedir(), env: { ...env, DISABLE_AUTO_UPDATE: 'true', ZSH_TMUX_AUTOSTART: 'false', ZSH_TMUX_AUTOSTARTED: 'true' } }); } catch { return end(null); }
    c.stdout.on('data', b => { said += b; const m = /<office>([^<]*)<\/office>/.exec(said); if (m) end(m[1] || null); }); c.on('error', () => end(null)); c.on('exit', () => setTimeout(() => end(null), 200));
  });
}

// stop a program together with whatever it started. On a Mac `opencode` can be a small starter with the real program behind it
function halt(p) { if (process.platform !== 'win32' && p.pid) try { process.kill(-p.pid, 'SIGTERM'); return true; } catch { } return p.kill(); }

module.exports = { places, shellPath, halt, here: places() };
