// Auto update, for real: the built extension runs from a temp folder, a newer version is
// written into that folder, and nothing is stubbed. Takes about 5 minutes (one-minute alarm).
// Must not reload: before ready.json exists, while the dialog is open. Must reload after.
// Usage: npm run build && node test/run-autoupdate.mjs
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath, root } from './grid-harness.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-auto-')), ext = path.join(tmp, 'ext'), out = path.join(root, 'artifacts/videos-autoupdate');
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'dist'), ext, { recursive: true });
const write = (f, v) => fs.writeFileSync(path.join(ext, f), JSON.stringify(v)), read = (f) => JSON.parse(fs.readFileSync(path.join(ext, f), 'utf8'));
const old = read('manifest.json').version;
write('ready.json', { version: old });
const ctx = await chromium.launchPersistentContext(path.join(tmp, 'p'), {
  headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'],
  viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } },
});
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8').replace('Chuyen gi dang xay ra?', '');
await ctx.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
const page = await ctx.newPage();
const cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(page);
// Developer mode on, as in a browser that loads an extension from a folder: with it off,
// Chrome disables such an extension when it reloads.
await page.goto('chrome://extensions'); await page.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
const id = (await cdp.send('Extensions.loadUnpacked', { path: ext })).id;
await page.waitForTimeout(1000);
let loads = 0; page.on('load', () => loads++);
await page.goto('https://x.com/home'); await page.waitForSelector('[data-fc-host] article'); await page.waitForTimeout(1500);
const state = async () => {
  const p = await ctx.newPage(); await p.goto(`chrome-extension://${id}/update.html`);
  const v = await p.evaluate(async () => ({ version: chrome.runtime.getManifest().version, ...(await chrome.storage.local.get(['updateTried', 'updateReloadTabs'])) }));
  await p.close(); await page.bringToFront(); return { ...v, loads };
};
const res = { start: await state() };
await page.click('[data-fc-host] article time'); await page.waitForTimeout(1500);
write('manifest.json', { ...read('manifest.json'), version: '99.0.0' }); write('update.json', { ...read('update.json'), version: '99.0.0' });
fs.rmSync(path.join(ext, 'ready.json')); await page.waitForTimeout(65000); res.notReady = await state();
write('ready.json', { version: '99.0.0' }); await page.waitForTimeout(65000); res.dialogOpen = await state();
res.dialog = await page.evaluate(() => !!document.querySelector('#fc-dialog[open]'));
await page.click('#fc-dialog-close'); const t0 = Date.now();
while (loads < 2 && Date.now() - t0 < 200000) await page.waitForTimeout(500);
res.secondsAfterClose = Math.round((Date.now() - t0) / 1000);
await page.waitForTimeout(3000); res.updated = await state();
await page.waitForTimeout(65000); res.settled = await state();
res.grid = await page.evaluate(() => !!document.querySelector('[data-fc-host] article') && !!document.getElementById('xab-fab'));
const v = page.video(); await ctx.close(); fs.rmSync(tmp, { recursive: true, force: true });
const is = (s, version, n) => s.version === version && s.loads === n;
const ok = is(res.start, old, 1) && is(res.notReady, old, 1) && is(res.dialogOpen, old, 1) && res.dialog && is(res.updated, '99.0.0', 2) && !res.updated.updateReloadTabs && is(res.settled, '99.0.0', 2) && res.grid;
console.log(JSON.stringify(res, null, 1)); console.log('Video:', await v.path()); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
