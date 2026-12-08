'use strict';
// Builds the Stratos web page on its own, for hosting anywhere that serves static files (Vercel, Netlify, Azure Static Web Apps,
// a web server). The page talks to the Stratos running on the visitor's own computer.
//   npm run build:web                       helper at http://127.0.0.1:4317 (the normal case)
//   npm run build:web -- http://127.0.0.1:4400
// The result is client/dist: upload that folder, or zip it, to the host.
const { spawnSync } = require('child_process');
const path = require('path');

const helper = process.argv[2] || process.env.VITE_HELPER_URL || 'http://127.0.0.1:4317';
const root = path.join(__dirname, '..');

function run(args) {
  const r = spawnSync('npm', args, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, VITE_HELPER_URL: helper } });
  if (r.status !== 0) process.exit(r.status || 1);
}

console.log(`Building the web page. It will talk to Stratos at ${helper}\n`);
run(['--prefix', 'client', 'install']);
run(['--prefix', 'client', 'run', 'build']);
console.log(`\nDone. Upload or zip this folder: ${path.join(root, 'client', 'dist')}`);
console.log(`Start Stratos on each computer with STRATOS_ALLOWED_ORIGINS set to the address of the hosted page.`);
