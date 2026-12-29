// makes app/ui/game.js from app/src/game. Only needed when you change the game itself: npm install, then npm run build
import { build } from 'esbuild';
await build({ entryPoints: ['app/src/game/game.js'], bundle: true, format: 'esm', outfile: 'app/ui/game.js', minify: process.argv[2] === 'min', target: 'chrome130', logLevel: 'info', legalComments: 'none' });
