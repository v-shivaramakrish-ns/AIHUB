'use strict';
// Started by the Stratos server when someone presses "Update now". Waits until that server has stopped, installs the
// latest version, then starts Stratos again. If the update fails, Stratos starts again on the version it had before.
// Arguments: the process id of the server that asked for the update, then the Stratos folder.
// While it works, scripts/update-progress.js answers on the Stratos port so the page can show a progress bar.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const oldPid = Number(process.argv[2]);
const root = process.argv[3] || path.join(__dirname, '..');
const update = require(path.join(root, 'server', 'lib', 'update.js'));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts the progress helper. Returns a function that stops it and waits until the port is free. Never throws. */
function startProgress() {
  let helper = null;
  try {
    helper = spawn(process.execPath, [path.join(__dirname, 'update-progress.js'), root], { stdio: 'ignore', windowsHide: true, env: process.env });
    helper.on('error', () => { helper = null; });
  } catch { helper = null; }
  return () => new Promise((resolve) => {
    if (!helper || helper.exitCode !== null) { resolve(); return; }
    const t = setTimeout(resolve, 3000);
    helper.once('exit', () => { clearTimeout(t); resolve(); });
    try { helper.kill(); } catch { clearTimeout(t); resolve(); }
  });
}

(async () => {
  for (let i = 0; i < 300 && oldPid && alive(oldPid); i++) await sleep(200);
  let outcome;
  let stopProgress = async () => {};
  if (oldPid && alive(oldPid)) {
    outcome = { phase: 'failed', message: 'The Stratos server did not stop, so the update was not installed.' };
  } else {
    stopProgress = startProgress();
    await sleep(300); // let the helper take the port before the update starts
    try {
      const r = update.runUpdate(root);
      outcome = { phase: 'done', to: r.to, message: `Updated to ${r.to}.` };
    } catch (e) {
      outcome = { phase: 'failed', message: `The update did not finish: ${e.message}` };
    }
  }
  // Start Stratos again, on the new version if the update worked, otherwise on the one it had.
  update.record(root, { phase: 'starting', message: outcome.phase === 'done' ? 'Starting the new version of Stratos.' : 'Starting Stratos again on the version it had.' });
  await sleep(1200); // the page reads this last step before the helper stops
  await stopProgress();
  fs.mkdirSync(path.join(root, 'data', 'system'), { recursive: true });
  const log = fs.openSync(path.join(root, 'data', 'system', 'stratos.log'), 'a');
  const child = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log], env: process.env,
  });
  child.unref();
  // The page shows this once as a message after it reloads.
  update.record(root, outcome);
})();
