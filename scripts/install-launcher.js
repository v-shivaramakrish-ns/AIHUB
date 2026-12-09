'use strict';
// One-time setup so the "Start Stratos" button on the sign-in page can start Stratos without a terminal.
//   npm run setup                    registers the stratos:// link for the current Windows user (no admin needed)
//   npm run setup -- --autostart     also starts Stratos quietly each time you sign in to Windows
//   npm run setup -- --origin <url>  the Stratos website that may talk to it (default https://stratos-scc.vercel.app)
//   npm run setup -- --remove        undo all of the above
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const value = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const origin = value('origin', 'https://stratos-scc.vercel.app').replace(/\/+$/, '');

if (process.platform !== 'win32') {
  console.log('The one-click launcher is available on Windows only.');
  console.log('On this computer start Stratos with:  npm run serve');
  process.exit(0);
}

const reg = (...a) => execFileSync('reg', a, { stdio: 'pipe' });
const KEY = 'HKCU\\Software\\Classes\\stratos';
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const vbs = path.join(ROOT, 'scripts', 'launch.vbs');
const command = `wscript.exe //B "${vbs}" "${process.execPath}" "%1"`;
const tryReg = (...a) => { try { reg(...a); } catch { /* not there */ } };

if (flag('remove')) {
  tryReg('delete', KEY, '/f');
  tryReg('delete', RUN, '/v', 'Stratos', '/f');
  console.log('Removed the Start Stratos launcher.');
  process.exit(0);
}

const DATA = process.env.STRATOS_DATA_DIR ? path.resolve(process.env.STRATOS_DATA_DIR) : path.join(ROOT, 'data');
fs.mkdirSync(path.join(DATA, 'system'), { recursive: true });
fs.writeFileSync(path.join(DATA, 'system', 'launcher.json'), JSON.stringify({ origins: [origin] }, null, 2));

reg('add', KEY, '/ve', '/d', 'URL:Stratos', '/f');
reg('add', KEY, '/v', 'URL Protocol', '/d', '', '/f');
reg('add', `${KEY}\\shell\\open\\command`, '/ve', '/d', command, '/f');
if (flag('autostart')) reg('add', RUN, '/v', 'Stratos', '/d', `wscript.exe //B "${vbs}" "${process.execPath}"`, '/f');

console.log('Done. The Start Stratos button on the sign-in page now works on this computer.');
console.log(`  Website allowed to use it: ${origin}`);
console.log(`  Starts at Windows sign-in: ${flag('autostart') ? 'yes' : 'no (add --autostart to turn it on)'}`);
console.log('  To undo:  npm run setup -- --remove');
