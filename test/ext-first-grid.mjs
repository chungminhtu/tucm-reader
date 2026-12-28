// First grid of the built extension on the fixture (local HTTPS server as x.com), CPU x4:
//   node test/ext-first-grid.mjs old=<dist folder> new=dist     RUNS=5
// ms from navigation to the end of the first frame with posts, and the first with the grid.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromePath, root } from './grid-harness.mjs';

const RUNS = +process.env.RUNS || 5, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-first-'));
const key = path.join(tmp, 'k.pem'), cert = path.join(tmp, 'c.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=x.com'], { stdio: 'ignore' });
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'));
const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, s) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); s.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const [name, dist] of process.argv.slice(2).map((a) => a.split('='))) {
  const ctx = await chromium.launchPersistentContext(path.join(tmp, name), {
    headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 },
    args: ['--enable-unsafe-extension-debugging', '--ignore-certificate-errors', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
  });
  const page = await ctx.newPage(), cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(page);
  await cdp.send('Extensions.loadUnpacked', { path: path.resolve(dist) }); await page.waitForTimeout(1000);
  await ctx.addInitScript(() => {
    if (window.top !== window) return;
    const after = (f) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => f(performance.now()); c.port2.postMessage(0); });
    (function look() {
      const cell = document.querySelector('[data-testid="cellInnerDiv"] article')?.closest('[data-testid="cellInnerDiv"]');
      if (cell && !window.__posts) { window.__posts = 1; after((t) => { window.__posts = t; }); }
      if (cell && cell.style.getPropertyValue('--fc-x')) return after((t) => { window.__grid = t; });
      requestAnimationFrame(look);
    })();
  });
  const thr = await ctx.newCDPSession(page); await thr.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const posts = [], grid = []; let inherits;
  for (let i = 0; i <= RUNS; i++) {
    await page.goto('https://x.com/home'); await page.waitForFunction(() => window.__grid > 0);
    const r = await page.evaluate(() => [window.__posts, window.__grid, getComputedStyle(document.querySelector('[data-fc-host] article')).getPropertyValue('--fc-y') !== '']);
    if (i) { posts.push(r[0]); grid.push(r[1]); } inherits = r[2]; // the first load warms the caches
    await page.waitForTimeout(500);
  }
  console.log(name, `runs=${RUNS} posts ${med(posts).toFixed(0)} grid ${med(grid).toFixed(0)}`, 'grid:', grid.map((x) => x.toFixed(0)).join(','), 'variables inherited:', inherits);
  await ctx.close();
}
server.close(); fs.rmSync(tmp, { recursive: true, force: true });
