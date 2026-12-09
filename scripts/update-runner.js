'use strict';
// Started by the Stratos server when someone presses "Update now". Waits until that server has stopped, installs the
// latest version, then starts Stratos again. If the update fails, Stratos starts again on the version it had before.
// Arguments: the process id of the server that asked for the update, then the Stratos folder.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const oldPid = Number(process.argv[2]);
const root = process.argv[3] || path.join(__dirname, '..');
const update = require(path.join(root, 'server', 'lib', 'update.js'));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  for (let i = 0; i < 300 && oldPid && alive(oldPid); i++) await sleep(200);
  if (oldPid && alive(oldPid)) update.record(root, { phase: 'failed', message: 'The Stratos server did not stop, so the update was not installed.' });
  else {
    try {
      const r = update.runUpdate(root);
      update.record(root, { phase: 'done', to: r.to, message: `Updated to ${r.to}.` });
    } catch (e) {
      update.record(root, { phase: 'failed', message: `The update did not finish: ${e.message}` });
    }
  }
  // Start Stratos again, on the new version if the update worked, otherwise on the one it had.
  fs.mkdirSync(path.join(root, 'data', 'system'), { recursive: true });
  const log = fs.openSync(path.join(root, 'data', 'system', 'stratos.log'), 'a');
  const child = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log], env: process.env,
  });
  child.unref();
})();
