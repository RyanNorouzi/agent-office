'use strict';
// node start: gets what is missing, opens Agent Office and lets go of it, so you can close the terminal.
const { spawn, spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const WIN = process.platform === 'win32', here = (...p) => path.join(__dirname, ...p), json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const stop = why => { console.error('\n' + why); process.exit(1); };

if (!WIN && process.platform !== 'darwin') stop('Agent Office runs on Windows and on a Mac.');
if (+process.versions.node.split('.')[0] < 22) stop(`Agent Office needs Node.js 22 or newer; this is ${process.versions.node}. Get it from https://nodejs.org and try again.`);
if (!fs.existsSync(here('app', 'assets', 'office.json'))) stop('The 3D files are missing. Copy the project again with git clone.');

// the program that runs the office is Electron. It is fetched once, and again when a newer one is needed
const want = json(here('package.json')).dependencies.electron, dir = here('node_modules', 'electron');
const exe = () => { try { const f = path.join(dir, 'dist', fs.readFileSync(path.join(dir, 'path.txt'), 'utf8').trim()); return fs.existsSync(f) ? f : null; } catch { return null; } };
if (json(path.join(dir, 'package.json'))?.version !== want || !exe()) {
  console.log('Getting what Agent Office needs. This happens once and takes a minute or two…');
  const npm = spawnSync('npm ci --omit=dev --no-audit --no-fund', { cwd: __dirname, stdio: 'inherit', shell: true });
  if (npm.status) stop('That did not work. Check your internet connection and type node start again.');
  if (!exe()) spawnSync(process.execPath, [path.join(dir, 'install.js')], { cwd: __dirname, stdio: 'inherit' });   // npm may leave this step out
  if (!exe()) stop('Electron could not be fetched. Check your internet connection and type node start again.');
}

// everybody on a shared floor needs the same version, so say when there is a newer one. Nothing is changed without you
const git = (...a) => { const r = spawnSync('git', a, { cwd: __dirname, encoding: 'utf8', timeout: 6000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); return r.status === 0 ? r.stdout.trim() : null; };
if (git('fetch', '--quiet') !== null && +git('rev-list', '--count', 'HEAD..@{upstream}') > 0) console.log('\nThere is a newer Agent Office. To get it: close the office, type git pull, then node start.');

const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(exe(), [here('app'), ...process.argv.slice(2)], { cwd: __dirname, detached: true, stdio: 'ignore', env });
app.on('error', e => stop('Agent Office could not be opened: ' + e.message)); app.on('spawn', () => { app.unref(); console.log('\nAgent Office is opening. You can close this window.'); });
