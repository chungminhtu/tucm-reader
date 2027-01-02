// The userscript updates itself (userscript/update.js): the REAL built script, X's real CSP (test/fixtures/x-csp.txt,
// read 2026-12-30), a mock GitHub, headless, real-time video. Four ways a browser runs a userscript:
//   converted  a browser that turns a .user.js into an extension (Manifest V2, no GM_ functions)
//   page       in the page itself, no GM_ functions
//   manager    the real Violentmonkey, installed through its own install page
//   isolated   a Manifest V3 content script: it can run no saved code, so Aa must tell the new version
// Needs in ~/.cache/tucm-browsers: cft-124/ (Chrome for Testing 124, the last that loads these by flag, unzipped from
// https://storage.googleapis.com/chrome-for-testing-public/) and violentmonkey/ (its release zip, unzipped).
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { root, tapFab } from './grid-harness.mjs';

const cache = path.join(os.homedir(), '.cache/tucm-browsers'), VM = path.join(cache, 'violentmonkey');
const chrome = path.join(cache, 'cft-124/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
for (const f of [chrome, VM]) if (!fs.existsSync(f)) throw new Error('missing ' + f + ': see the top of this file');
const csp = fs.readFileSync(path.join(root, 'test/fixtures/x-csp.txt'), 'utf8').trim(), nonce = /'nonce-([^']+)'/.exec(csp)[1];
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8').replace(/<script(?=[\s>])/g, `<script nonce="${nonce}"`);
const built = fs.readFileSync(path.join(root, 'userscript/dist/x-masonry.user.js'), 'utf8');
const N = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, [a, b, c] = N.split('.').map(Number);
const next = (n) => `${a}.${b}.${c + n}`;
const make = (v, change = (t) => t) => change(built.replace(`SCRIPT_VERSION = "${N}"`, `SCRIPT_VERSION = "${v}"`).replace(/(@version\s+)\S+/, '$1' + v));
if (!make(next(1)).includes(`SCRIPT_VERSION = "${next(1)}"`)) throw new Error('build first: python3 userscript/build.py');
const carry = (t) => `document.currentScript.textContent = ${JSON.stringify(t)};`;
const FONTS = ['Lexend Deca', 'Plus Jakarta Sans', 'Manrope', 'Tilt Neon', 'Alata', 'Zalando Sans', 'Geologica', 'Readex Pro', 'Literata', 'Bookerly'];
const LINK = 'https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js';
const out = path.join(root, 'artifacts/videos'), tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-' + n));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const checks = {}, info = {};

async function run(name) {
  const ok = (k, v, seen) => { checks[name + '.' + k] = !!v; if (!v) console.log('FAIL', name, k, JSON.stringify(seen)); };
  const ext = name === 'manager' ? VM : tmp('ext-'), profile = tmp('profile-');
  const install = (code) => {
    fs.writeFileSync(path.join(ext, 'script.js'), code);
    fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ name: 'p', version: '1.0', manifest_version: name === 'converted' ? 2 : 3,
      content_scripts: [{ matches: ['https://x.com/*'], js: ['script.js'], run_at: 'document_start', all_frames: true, ...(name === 'page' ? { world: 'MAIN' } : {}) }] }));
  };
  // The mock GitHub: what the newest release is, and how the network behaves.
  const hub = { v: N, code: make(N), sum: null, net: true, delay: 0, asked: [] };
  const release = (n, change, sum) => { hub.v = next(n); hub.code = make(hub.v, change); hub.sum = sum || null; };
  let ctx, page, homes = 0;
  const open = async () => {
    ctx = await chromium.launchPersistentContext(profile, { headless: false, executablePath: chrome, ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--headless=new', '--disable-extensions-except=' + ext, '--load-extension=' + ext], viewport: { width: 1280, height: 800 }, recordVideo: { dir: out, size: { width: 1280, height: 800 } } });
    await ctx.route('https://x.com/**', (r) => { if (r.request().isNavigationRequest() && r.request().frame() === page?.mainFrame()) homes++; return r.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': csp }, body: html }); });
    await ctx.route(/^https:\/\/(api\.)?github\.com\//, async (r) => {
      const url = r.request().url(); hub.asked.push(url); const { v, code, sum } = hub;
      if (hub.delay) await wait(hub.delay);
      if (!hub.net) return r.abort().catch(() => {});
      const body = /^https:\/\/api/.test(url) ? JSON.stringify({ tag_name: 'v' + v })
        : /\/latest\/download\/latest\.js$/.test(url) ? carry(JSON.stringify({ v, sha256: sum || createHash('sha256').update(code).digest('hex') }))
        : url.endsWith(`/download/v${v}/x-masonry.update.js`) ? carry(code) : url === LINK ? 'the script' : null;
      return r.fulfill(body === null ? { status: 404 } : { contentType: url === LINK ? 'text/plain' : 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body }).catch(() => {});
    });
    if (name === 'manager') await wait(1500);
    page = await ctx.newPage();
  };
  const viaManager = async (code) => {
    const web = http.createServer((q, s) => { s.setHeader('content-type', 'text/javascript'); s.end(code); }); await new Promise((done) => web.listen(0, '127.0.0.1', done));
    const p = await ctx.newPage(); await p.goto(`http://127.0.0.1:${web.address().port}/x-masonry.user.js`).catch(() => {});
    let q; for (let i = 0; i < 40 && !(q = ctx.pages().find((x) => /confirm/.test(x.url()))); i++) await wait(250);
    await q.locator('#confirm, button:has-text("Install"), button:has-text("Reinstall"), button:has-text("Update")').first().click(); await wait(1200);
    for (const x of ctx.pages()) if (x !== page) await x.close().catch(() => {});
    web.close();
  };
  const version = () => page.evaluate(() => document.getElementById('xab-version')?.textContent.slice(1) || null).catch(() => null);
  // Opens X and answers what runs once all is quiet: { v, loads: page loads it took, got: files asked from GitHub }.
  const visit = async (ms = 2500, during) => {
    const h = homes, g = hub.asked.length; await page.goto('https://x.com/home').catch(() => {});
    if (during) await during(); await wait(ms);
    return { v: await version(), loads: homes - h, got: hub.asked.slice(g).map((u) => u.split('/').pop()) };
  };
  const fresh = (s) => s.got.includes('x-masonry.update.js');

  if (name !== 'manager') install(make(N));
  await open(); if (name === 'manager') await viaManager(make(N));
  let s = await visit(); ok('start', s.v === N && s.loads === 1 && !fresh(s), s);

  if (name === 'isolated') {
    release(1); await page.evaluate(() => localStorage.clear());
    s = await visit(); const dot = await page.locator('#xab-update-dot').isVisible().catch(() => false);
    await tapFab(page, 'xab-fab'); await wait(400); await page.screenshot({ path: path.join(root, 'artifacts/update-notice.png') });
    const text = await page.locator('#xab-update').textContent();
    await page.click('#xab-update'); await wait(1000); const opened = hub.asked.includes(LINK); // Chrome takes a .user.js as a download, the new tab stays blank
    ok('tells', s.v === N && s.loads === 1 && !fresh(s) && dot && text.endsWith(' ' + next(1)) && opened, { s, dot, text, opened });
    for (const x of ctx.pages()) if (x !== page) await x.close().catch(() => {});
    s = await visit(); ok('tellsAgainWithoutAsking', !s.got.includes('latest') && await page.locator('#xab-update-dot').isVisible(), s);
  } else {
    // A setting made in the installed version is still there in every later one.
    await tapFab(page, 'xab-fab'); await page.fill('#xab-size', '23'); await page.locator('#xab-size').dispatchEvent('input'); await wait(300);
    const size = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="tweetText"]')).fontSize);
    release(1); s = await visit(); ok('oneRefresh', s.v === next(1) && s.loads === 2, s);
    s = await visit(); ok('noLoop', s.v === next(1) && s.loads === 1 && !fresh(s), s);
    ok('settingsKept', await size() === '23px', await size());
    ok('oneOfEach', await page.evaluate(() => document.querySelectorAll('#xab-fab').length === 1 && document.querySelectorAll('#xab-panel').length === 1 && !!document.querySelector('[data-fc-host] article')), null);
    // In use: no reload under the reader's hands, the next refresh has it.
    release(2); hub.delay = 700; s = await visit(3500, async () => { await wait(300); await page.mouse.wheel(0, 200); }); hub.delay = 0; ok('inUseNoReload', s.v === next(1) && s.loads === 1 && fresh(s), s);
    s = await visit(); ok('inUseNextRefresh', s.v === next(2) && s.loads === 1, s);
    // Damaged on the way, and broken code.
    release(3, undefined, '0'.repeat(64)); s = await visit(); ok('wrongHash', s.v === next(2) && s.loads === 1, s);
    release(4, (t) => t + '\n)('); s = await visit(); ok('brokenCode', s.v === next(2) && s.loads === 1 && fresh(s), s);
    s = await visit(); ok('brokenCodeOnce', s.v === next(2) && !fresh(s), s);
    // No network, then a slow GitHub: the saved version shows just as fast.
    const shown = async () => { const t = Date.now(); await page.goto('https://x.com/home'); await page.waitForSelector('#xab-fab', { state: 'attached' }); return Date.now() - t; };
    hub.net = false; s = await visit(); ok('offline', s.v === next(2) && s.loads === 1, s);
    if (name !== 'manager') {
      await tapFab(page, 'xab-fab'); const bad = [];
      for (const f of FONTS) {
        await page.selectOption('#xab-font', f); await wait(400);
        const t = await page.evaluate(() => [document.getElementById('xab-font-status').textContent, getComputedStyle(document.querySelector('[data-testid="tweetText"]')).fontFamily]);
        if (/Lỗi|error/i.test(t[0]) || !t[0] || !t[1].includes(f)) bad.push([f, t]);
      }
      ok('fontsOffline', !bad.length, bad);
    }
    hub.net = true; const fast = [await shown(), await shown(), await shown()]; hub.delay = 5000; const slow = [await shown(), await shown(), await shown()]; hub.delay = 0;
    info[name + ' ms to Aa'] = { fast, slow }; ok('slowGitHub', Math.min(...slow) < Math.min(...fast) + 150, { fast, slow });
    // A version that never shows Aa: leaving early costs nothing, two full visits in a row take it out for good.
    release(5, (t) => t.replace('function app() {', 'function app() { return;')); s = await visit(); ok('deadTaken', s.v === null && s.loads === 2, s);
    for (let i = 0; i < 3; i++) await visit(300);
    s = await visit(16500); ok('deadOnce', s.v === null, s); s = await visit(16500); ok('deadTwice', s.v === null, s);
    s = await visit(); ok('backToInstalled', s.v === N && s.loads === 1 && !fresh(s), s);
    release(6); s = await visit(); ok('nextGoodOne', s.v === next(6) && s.loads === 2, s);
    // The owner installs a higher one by hand: that one runs, not the saved one.
    release(7);
    if (name === 'manager') await viaManager(make(next(7))); else { await ctx.close(); install(make(next(7))); await open(); }
    s = await visit(); ok('handInstallWins', s.v === next(7) && s.loads === 1 && !fresh(s), s);
    ok('settingsStillKept', await size() === '23px', await size());
  }
  const v = page.video(); await ctx.close(); info[name + ' video'] = await v.path();
}
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['converted', 'page', 'manager', 'isolated'];
await Promise.all(names.map((n) => run(n).catch((e) => { checks[n + '.finished'] = false; console.log(n, e); })));
console.log(JSON.stringify(info, null, 1)); console.log(checks);
const pass = Object.values(checks).every(Boolean);
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
