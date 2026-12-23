// Releases the build in dist/ after the tests passed: links the zip on the download server
// publishes the public GitHub release (fixed links: releases/latest/download/tucm-reader.zip
// and x-masonry.user.js), and writes dist/ready.json, which makes the extensions loaded from
// dist/ update themselves.
// Usage, after commit and push: node scripts/deploy.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).version;
const version = read('package.json');
for (const f of ['dist/manifest.json', 'dist/update.json']) if (read(f) !== version) throw new Error(`${f} is ${read(f)}, not ${version}: npm run build`);
const zip = path.join(root, `release/crx-tucm-reader-${version}.zip`), served = '/Volumes/DATA/TOOLS/x-adblock-edge/dist';
fs.accessSync(zip);
for (const n of [version, 'latest']) { const l = path.join(served, `tucm-reader-${n}.zip`); fs.rmSync(l, { force: true }); fs.symlinkSync(zip, l); }

const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
const tag = 'v' + version, repo = 'chungminhtu/tucm-reader';
if (run('gh', 'release', 'list', '-R', repo, '--json', 'tagName', '-q', '.[].tagName').split('\n').includes(tag)) console.log(tag, 'is already on GitHub');
else {
  const head = run('git', 'rev-parse', 'HEAD');
  run('git', 'fetch', '-q', 'origin', 'main');
  run('git', 'merge-base', '--is-ancestor', head, 'origin/main'); // throws when not pushed
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-release-')), asset = path.join(tmp, 'tucm-reader.zip');
  fs.copyFileSync(zip, asset);
  console.log(run('gh', 'release', 'create', tag, asset, path.join(root, 'userscript/dist/x-masonry.user.js'), '-R', repo, '--target', head, '--latest', '--title', `TUCM Reader ${version}`, '--notes', run('git', 'log', '-1', '--format=%s', '--', 'package.json')));
  fs.rmSync(tmp, { recursive: true });
}
fs.writeFileSync(path.join(root, 'dist/ready.json'), JSON.stringify({ version }));
console.log('released', version);
