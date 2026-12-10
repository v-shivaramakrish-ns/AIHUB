'use strict';
// The commit this folder is on right now. A running Stratos reports the commit it started with, and the launcher
// compares the two: when they differ, newer code is on disk than in memory, so Stratos should restart to use it.
const { execFileSync } = require('child_process');

function headCommit(root) {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null;
  } catch {
    return null;
  }
}

module.exports = { headCommit };
