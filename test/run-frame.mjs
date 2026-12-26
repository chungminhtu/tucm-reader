// The built extension (dist/) against a local HTTPS server that plays x.com and answers
// every page with "X-Frame-Options: deny", as X does when logged in. The dialog must show
// the post whatever X's service worker does with the request (none, passes it on, builds a
// new one, preload, its own cache), and another site still cannot frame X.
// Usage: npm run build && node test/run-frame.mjs
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromePath, root } from './grid-harness.mjs';

const DIST = process.env.DIST || path.join(root, 'dist');
const nav = (body) => `onfetch = (e) => { if (e.request.mode === 'navigate') e.respondWith((async () => ${body})()); };`;
const WORKERS = {
  none: '',
  pass: nav('fetch(e.request)'),
  newRequest: nav("fetch(e.request.url, { credentials: 'include' })"),
  preload: 'onactivate = (e) => e.waitUntil(registration.navigationPreload.enable());' + nav('(await e.preloadResponse) || fetch(e.request)'),
  // Stored before the extension was there: the header in the cache is still "deny".
  staleCache: "oninstall = (e) => { skipWaiting(); e.waitUntil(caches.open('shell').then((c) => c.add('/home'))); };" + nav("caches.match('/home')"),
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-frame-'));
const key = path.join(tmp, 'k.pem'), cert = path.join(tmp, 'c.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=x.com'], { stdio: 'ignore' });
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'));
const out = path.join(root, 'artifacts/videos-frame');
fs.mkdirSync(out, { recursive: true });

async function run(name, worker) {
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, s) => {
    if (q.url === '/sw.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); s.end('oninstall = () => skipWaiting();' + worker); return; }
    const x = q.headers.host.startsWith('x.com');
    s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(x ? { 'x-frame-options': 'deny' } : {}) });
    s.end(x ? html : '<iframe src="https://x.com/u/status/1003"></iframe>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(path.join(tmp, name), {
    headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], ignoreHTTPSErrors: true,
    args: ['--enable-unsafe-extension-debugging', '--ignore-certificate-errors', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
    viewport: { width: 1600, height: 950 }, recordVideo: { dir: out, size: { width: 1600, height: 950 } },
  });
  const res = {};
  const page = await ctx.newPage();
  try {
    await page.goto('https://x.com/home');
    if (worker) { await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; }); await page.waitForTimeout(500); }
    const cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(page);
    await cdp.send('Extensions.loadUnpacked', { path: DIST }); await page.waitForTimeout(1000);
    await page.goto('https://x.com/home'); await page.waitForSelector('[data-fc-host] article', { timeout: 10000 }); await page.waitForTimeout(1200);
    res.worker = await page.evaluate(() => !!navigator.serviceWorker.controller);
    await page.evaluate(() => { window.__same = 1; });
    await page.click('#card [data-testid="article-cover-image"]'); await page.waitForTimeout(2500);
    res.dialog = await page.evaluate(() => { const d = document.querySelector('#fc-dialog[open]'); return d && d.offsetWidth; });
    res.shown = await page.evaluate(() => { const f = document.getElementById('fc-dialog-frame'); return !!f && getComputedStyle(f).opacity === '1'; });
    res.page = await page.evaluate(() => location.pathname + (window.__same ? '' : ' reloaded'));
    res.text = await page.frames().find((x) => x.parentFrame())?.evaluate(() => document.querySelector('[data-testid="twitterArticleRichTextView"]')?.offsetWidth);
    // The next post: same frame, moved by X's own router, no new page load.
    await page.frames().find((x) => x.parentFrame()).evaluate(() => { window.__kept = 1; });
    await page.click('#fc-dialog-close'); await page.waitForTimeout(200);
    const p = await page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].find((x) => x.__it.id === '1002'), r = c.querySelector('[data-testid="tweetText"]').getBoundingClientRect(); return [r.left + 5, r.top + 5]; });
    await page.mouse.click(...p); await page.waitForTimeout(500);
    res.next = await page.evaluate(() => { const f = document.getElementById('fc-dialog-frame'), w = f.contentWindow; return [w.location.pathname, w.document.getElementById('thread')?.dataset.path, w.__kept === 1, getComputedStyle(f).opacity === '1', !document.getElementById('fc-pv')].join(' '); });
    if (name === 'pass') await page.screenshot({ path: path.join(root, 'artifacts/frame-extension.png') });
    await page.goto('https://other.test/'); await page.waitForTimeout(1000);
    res.otherSite = page.frames().filter((x) => x.parentFrame()).map((x) => x.url());
  } catch (e) { res.error = e.message.split('\n')[0]; }
  const v = page.video(); await ctx.close(); server.close(); res.video = await v.path();
  res.pass = !res.error && res.worker === !!worker && res.dialog === 900 && res.shown && res.page === '/home' && res.text > 850 && res.next === '/u/status/1002 /u/status/1002 true true true' && !res.otherSite.some((u) => /x\.com/.test(u));
  return res;
}

let ok = true;
for (const [name, worker] of Object.entries(WORKERS)) { const r = await run(name, worker); ok &&= r.pass; console.log(r.pass ? 'ok  ' : 'FAIL', name, JSON.stringify(r)); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
