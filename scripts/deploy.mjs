// Releases the build in dist/ after the tests passed: links the zip on the download server
// publishes the public GitHub release (fixed links: releases/latest/download/tucm-reader.zip
// and x-masonry.user.js; latest.js and x-masonry.update.js feed userscript/update.js), and
// writes dist/ready.json, which makes the extensions loaded from dist/ update themselves; then sends the build to the Air's copy.
// Usage, after commit and push: node scripts/deploy.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addOwn } from './own.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).version;
const version = read('package.json');
for (const f of ['dist/manifest.json', 'dist/update.json']) if (read(f) !== version) throw new Error(`${f} is ${read(f)}, not ${version}: npm run build`);
const zip = path.join(root, `release/crx-tucm-reader-${version}.zip`), served = '/Volumes/DATA/TOOLS/x-adblock-edge/dist';
fs.accessSync(zip);
for (const n of [version, 'latest']) { const l = path.join(served, `tucm-reader-${n}.zip`); fs.rmSync(l, { force: true }); fs.symlinkSync(zip, l); }

const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
const tag = 'v' + version, repo = 'chungminhtu/tucm-reader';
const sha256 = (text) => createHash('sha256').update(text).digest('hex'), carry = (text) => `document.currentScript.textContent = ${JSON.stringify(text)};\n`;
const released = run('gh', 'release', 'list', '-R', repo, '--json', 'tagName', '-q', '.[].tagName').split('\n').includes(tag);
if (released) console.log(tag, 'is already on GitHub');
else {
  const head = run('git', 'rev-parse', 'HEAD');
  run('git', 'fetch', '-q', 'origin', 'main');
  run('git', 'merge-base', '--is-ancestor', head, 'origin/main'); // throws when not pushed
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-release-')), asset = path.join(tmp, 'tucm-reader.zip');
  fs.copyFileSync(zip, asset);
  // For userscript/update.js, made from the very file that is uploaded.
  const userscript = path.join(root, 'userscript/dist/x-masonry.user.js'), text = fs.readFileSync(userscript, 'utf8');
  if (!text.includes(`SCRIPT_VERSION = "${version}"`)) throw new Error(`the userscript is not ${version}: python3 userscript/build.py`);
  const latest = path.join(tmp, 'latest.js'), update = path.join(tmp, 'x-masonry.update.js');
  fs.writeFileSync(latest, carry(JSON.stringify({ v: version, sha256: sha256(text) }))); fs.writeFileSync(update, carry(text));
  console.log(run('gh', 'release', 'create', tag, asset, userscript, latest, update, '-R', repo, '--target', head, '--latest', '--title', `TUCM Reader ${version}`, '--notes', run('git', 'log', '-1', '--format=%s', '--', 'package.json')));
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
// The same for browsers with no script manager: the two files must give exactly that script.
const files = await Promise.all(['latest.js', 'x-masonry.update.js', 'x-masonry.user.js'].map(async (f) => { const r = await fetch(link.replace('x-masonry.user.js', f), { cache: 'no-store' }); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.text(); }));
const [info, saved] = files.slice(0, 2).map((t) => { const document = { currentScript: {} }; new Function('document', t)(document); return document.currentScript.textContent; });
const { v, sha256: sum } = JSON.parse(info);
if (v !== version || saved !== files[2] || sum !== sha256(saved)) throw new Error(`latest.js is ${v} ${sum}, x-masonry.update.js ${sha256(saved)}, x-masonry.user.js ${sha256(files[2])}`);
console.log('self-update live on GitHub', v);
// The owner's model for Vietnamese translation (src/shared/ai.ts), private, so after the public zip was made. Kept in
// dang-xem.local, which git ignores; only the owner's own copies (this dist/ and the Air's) get it.
addOwn();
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
