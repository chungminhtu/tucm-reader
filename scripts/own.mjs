// Puts the owner's model for Vietnamese translation (src/shared/ai.ts) into a build folder: dang-xem.json and the permission for its
// address. Both are private: they come from dang-xem.local, which git ignores. Never run it before the public zip is made.
// Usage: node scripts/own.mjs [folder, dist by default]
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
export function addModel(dir, config) {
  const file = path.join(dir, 'manifest.json'), m = JSON.parse(fs.readFileSync(file, 'utf8')), host = `${new URL(config.url).protocol}//${new URL(config.url).hostname}/*`;
  if (!m.host_permissions.includes(host)) { m.host_permissions.push(host); fs.writeFileSync(file, JSON.stringify(m, null, 2)); }
  fs.writeFileSync(path.join(dir, 'dang-xem.json'), JSON.stringify(config));
}
export function addOwn(dir = path.join(root, 'dist')) {
  const own = path.join(root, 'dang-xem.local');
  if (!fs.existsSync(own)) { console.error('NO dang-xem.local: this build has no model for Vietnamese translation'); return; }
  addModel(dir, JSON.parse(fs.readFileSync(own, 'utf8')));
}
if (process.argv[1] === import.meta.filename) addOwn(process.argv[2]);
