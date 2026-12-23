// The built extension (dist/) against a local HTTPS server that plays x.com and answers
// every frame with "X-Frame-Options: deny", as X does when logged in. Proves the header
// rule: the dialog shows the post, and another site still cannot frame X.
// Usage: npm run build && node test/run-frame.mjs
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromePath, root } from './grid-harness.mjs';

const DIST = process.env.DIST || path.join(root, 'dist');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-frame-'));
const key = path.join(tmp, 'k.pem'), cert = path.join(tmp, 'c.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=x.com'], { stdio: 'ignore' });
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'));
const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, s) => {
  const x = q.headers.host.startsWith('x.com');
  s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...(x ? { 'x-frame-options': 'deny' } : {}) });
  s.end(x ? html : '<iframe src="https://x.com/u/status/1003"></iframe>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const out = path.join(root, 'artifacts/videos-frame');
fs.mkdirSync(out, { recursive: true });
const ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], ignoreHTTPSErrors: true,
  args: ['--enable-unsafe-extension-debugging', '--ignore-certificate-errors', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
  viewport: { width: 2056, height: 1000 }, recordVideo: { dir: out, size: { width: 2056, height: 1000 } },
});
const res = {};
let video;
try {
  const cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(ctx.pages()[0]);
  res.id = (await cdp.send('Extensions.loadUnpacked', { path: DIST })).id;
  await new Promise((r) => setTimeout(r, 1000));
  const page = await ctx.newPage(); video = page.video();
  await page.goto('https://x.com/home'); await page.waitForSelector('[data-fc-host] article', { timeout: 10000 }); await page.waitForTimeout(1200);
  await page.click('#card [data-testid="article-cover-image"]'); await page.waitForTimeout(2500);
  const f = page.frames().find((x) => x.parentFrame());
  res.dialog = await page.evaluate(() => { const d = document.querySelector('#fc-dialog[open]'); return d && { w: d.offsetWidth, path: location.pathname }; });
  res.frame = f && await f.evaluate(() => ({ url: location.href, text: document.querySelector('[data-testid="twitterArticleRichTextView"]')?.offsetWidth }));
  await page.screenshot({ path: path.join(root, 'artifacts/frame-extension.png') });
  await page.goto('https://other.test/'); await page.waitForTimeout(1500);
  res.otherSite = page.frames().filter((x) => x.parentFrame()).map((x) => x.url());
} catch (e) { res.error = e.message; }
await ctx.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
const ok = !res.error && res.dialog?.path === '/home' && res.dialog.w === 1856 && /status\/1003$/.test(res.frame?.url) && res.frame.text >= 1800 && !res.otherSite.some((u) => /x\.com/.test(u));
console.log(JSON.stringify(res, null, 1)); console.log('Video:', video && await video.path()); console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
