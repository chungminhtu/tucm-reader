// Releases the build in dist/ after the tests passed: links the zip on the download server
// publishes the public GitHub release (fixed links: releases/latest/download/tucm-reader.zip
// and x-masonry.user.js), and writes dist/ready.json, which makes the extensions loaded from
// dist/ update themselves; then sends the build to the Air's copy.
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
const released = run('gh', 'release', 'list', '-R', repo, '--json', 'tagName', '-q', '.[].tagName').split('\n').includes(tag);
if (released) console.log(tag, 'is already on GitHub');
else {
  const head = run('git', 'rev-parse', 'HEAD');
  run('git', 'fetch', '-q', 'origin', 'main');
  run('git', 'merge-base', '--is-ancestor', head, 'origin/main'); // throws when not pushed
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-release-')), asset = path.join(tmp, 'tucm-reader.zip');
  fs.copyFileSync(zip, asset);
  console.log(run('gh', 'release', 'create', tag, asset, path.join(root, 'userscript/dist/x-masonry.user.js'), '-R', repo, '--target', head, '--latest', '--title', `TUCM Reader ${version}`, '--notes', run('git', 'log', '-1', '--format=%s', '--', 'package.json')));
  fs.rmSync(tmp, { recursive: true });
}
// Installed userscripts update from this link (userscript/build.py): a release without the file, or not the latest
// one, would leave every phone on its old version with no sign of it.
const link = `https://github.com/${repo}/releases/latest/download/x-masonry.user.js`;
const scriptVersion = (text) => /@version\s+(\S+)/.exec(text)?.[1];
const built = scriptVersion(fs.readFileSync(path.join(root, 'userscript/dist/x-masonry.user.js'), 'utf8'));
for (let tries = 1; ; tries++) {
  const r = await fetch(link, { cache: 'no-store' }), live = r.ok ? scriptVersion(await r.text()) : `HTTP ${r.status}`;
  // run again after a rebuild, the release keeps the file it was made with: its build time is another
  if (live === built || (released && r.ok && live)) { console.log('userscript update live on GitHub', live); break; }
  if (tries === 10) throw new Error(`${link} gives ${live}, not ${built}`);
  await new Promise((done) => setTimeout(done, 3000));
}
fs.writeFileSync(path.join(root, 'dist/ready.json'), JSON.stringify({ version }));
console.log('released', version);

// The Air's Chrome loads its own copy of dist/: send it the build, ready.json last, so its
// updater never sees half a build. The release stands when the Air is off.
const air = 'air-nb', airDir = '/Volumes/DATA/TUCM/tucm-reader', ssh = ['-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes'];
try {
  run('ssh', ...ssh, air, `test -f ${airDir}/manifest.json && rm -f ${airDir}/ready.json`);
  run('rsync', '-a', '--delete', '--exclude=/ready.json', '--exclude=/_metadata', '-e', ['ssh', ...ssh].join(' '), 'dist/', `${air}:${airDir}/`);
  run('rsync', '-a', '-e', ['ssh', ...ssh].join(' '), 'dist/ready.json', `${air}:${airDir}/ready.json`);
  console.log('sent to the Air', version);
} catch (e) { console.error('NOT sent to the Air, run deploy again when it is on:', e.message); }
