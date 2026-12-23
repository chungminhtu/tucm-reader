// Releases the build in dist/ after the tests passed: links the zip on the download server
// and writes dist/ready.json, which makes the extensions loaded from dist/ update themselves.
// Usage: node scripts/deploy.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).version;
const version = read('package.json');
for (const f of ['dist/manifest.json', 'dist/update.json']) if (read(f) !== version) throw new Error(`${f} is ${read(f)}, not ${version}: npm run build`);
const zip = path.join(root, `release/crx-tucm-reader-${version}.zip`), served = '/Volumes/DATA/TOOLS/x-adblock-edge/dist';
fs.accessSync(zip);
for (const n of [version, 'latest']) { const l = path.join(served, `tucm-reader-${n}.zip`); fs.rmSync(l, { force: true }); fs.symlinkSync(zip, l); }
fs.writeFileSync(path.join(root, 'dist/ready.json'), JSON.stringify({ version }));
console.log('released', version);
