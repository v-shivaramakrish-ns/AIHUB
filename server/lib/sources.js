// Keeps the code of a deployment package with the run it was made for, so a failed component's line can be
// shown highlighted later. Only source code is kept (Apex, Visualforce, Lightning and Aura text), not binaries.
const fs = require('fs');
const path = require('path');

const CODE = /\.(cls|trigger|page|component|js|html|cmp|app|evt|css|xml)$/i;
const dirOf = (store, runId) => {
  if (!/^[\w-]+$/.test(String(runId || ''))) throw Object.assign(new Error('Invalid run id'), { status: 400 });
  return path.join(store.userPath('sources'), String(runId));
};

/** Saves the code files of a package: [{ name, data }] where data is a Buffer. Anything that is not code is skipped. */
function keep(store, runId, files) {
  const base = dirOf(store, runId);
  for (const f of files) {
    const name = String(f.name || '').replace(/\\/g, '/');
    if (!CODE.test(name) || name.split('/').includes('..')) continue;
    const target = path.join(base, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.data);
  }
}

/** The code of one file of a run, as text. */
function read(store, runId, file) {
  const base = path.resolve(dirOf(store, runId));
  const name = String(file || '');
  const target = path.resolve(base, name);
  if (!name || !target.startsWith(base + path.sep) || !fs.existsSync(target)) {
    throw Object.assign(new Error('The code of this file was not kept for this run. Runs made before this version do not keep it.'), { status: 404 });
  }
  return { file: name, content: fs.readFileSync(target, 'utf8') };
}

module.exports = { keep, read };
