// Shared by the grid suites: loads the REAL built userscript on test/x-fixture.html
// at https://x.com/home with X's CSP, headless, with a real-time video.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8');
const script = fs.readFileSync(process.env.USERSCRIPT || path.join(root, 'userscript/dist/x-masonry.user.js'), 'utf8');
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://*.twimg.com; " +
  "font-src 'self' https://*.twimg.com; connect-src 'self' https://*.twimg.com https://*.x.com; img-src 'self' data: blob: https://*.twimg.com";

// Own folder first: other projects' Playwright installs clean the shared one. Fill it with
//   PLAYWRIGHT_BROWSERS_PATH=~/.cache/tucm-browsers node <playwright>/cli.js install chromium ffmpeg
export function chromePath() {
  if (process.env.XAB_CHROME) return process.env.XAB_CHROME;
  for (const base of ['.cache/tucm-browsers', 'Library/Caches/ms-playwright'].map((d) => path.join(os.homedir(), d))) {
    if (!fs.existsSync(base)) continue;
    const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.slice(9) - a.slice(9));
    for (const d of dirs) {
      const p = path.join(base, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('no Chrome for Testing: see the comment above, or set XAB_CHROME');
}
export const launch = () => chromium.launch({ headless: true, executablePath: chromePath() });

export async function open(browser, out, device, extraInit, onRoute = (r, answer) => answer()) {
  fs.mkdirSync(out, { recursive: true });
  const ctx = await browser.newContext({ ...device, recordVideo: { dir: out, size: device.viewport } });
  await ctx.exposeBinding('__gmFetch', async (_s, url, type) => {
    if (!['fonts.googleapis.com', 'fonts.gstatic.com'].includes(new URL(url).hostname)) throw new Error('host not allowed: ' + url);
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0' } });
    const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, text: type === 'text' ? buf.toString('utf8') : null, b64: type === 'text' ? null : buf.toString('base64') };
  });
  await ctx.addInitScript(() => {
    window.GM_xmlhttpRequest = (d) => {
      window.__gmFetch(d.url, d.responseType).then((r) => {
        let resp = r.text;
        if (r.b64 != null) { const bin = atob(r.b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); resp = a.buffer; }
        d.onload({ status: r.status, response: resp });
      }).catch(() => d.onerror && d.onerror());
    };
  });
  if (extraInit) await ctx.addInitScript(extraInit);
  await ctx.addInitScript(script);
  await ctx.route('https://x.com/**', (r) => onRoute(r, () => r.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body: html }).catch(() => {})));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
  await page.goto('https://x.com/home');
  await page.waitForSelector('[data-fc-host] article', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const close = async () => { const v = page.video(); await ctx.close(); return v.path(); };
  return { page, errors, close };
}

// What is on screen: columns, overlaps, the largest empty run in a column, hit test
// of every button, and X's offsets against the grid.
export const look = (page) => page.evaluate(state);
// The floating button (#fc-menu) opens the dropdown menu (#fc-menu-pop) with the rest of
// the buttons hidden inside (owner 2027-01-02). Tests click the menu items for real.
export async function openFabMenu(page) {
  const isOpen = await page.evaluate(() => { const b = document.getElementById('fc-fabbar'); return !!b && b.classList.contains('fc-menu-open'); });
  if (!isOpen) await page.click('#fc-menu');
}
export async function tapFab(page, id) { await openFabMenu(page); await page.click('#' + id); }
// The same, as the next frame is really painted: after the grid's own ResizeObserver. look()
// can fall between X's change to a card and that observer, a state nobody sees.
export const lookPainted = (page) => page.evaluate(`new Promise((done) => requestAnimationFrame(() => { const o = new ResizeObserver(() => { o.disconnect(); done((${state})()); }); o.observe(document.body); }))`);
function state() {
  const host = document.querySelector('[data-fc-host]');
  if (!host) return { on: false };
  const all = [...host.children].filter((c) => c.firstElementChild && c.firstElementChild.getBoundingClientRect().height > 1)
    .map((c) => ({ c, r: c.firstElementChild.getBoundingClientRect() }));
  // A card still filling is drawn (::before) at the height kept for it.
  const end = (o) => { const b = getComputedStyle(o.c, '::before'); return b.content === 'none' ? o.r.bottom : Math.max(o.r.bottom, o.r.top + parseFloat(b.height)); };
  const v = all.filter((o) => end(o) > 0 && o.r.top < innerHeight);
  let overlaps = 0, gap = 0, hit = 0, miss = 0;
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) {
    const a = v[i].r, b = v[j].r;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
  }
  const n = +document.documentElement.dataset.fcCols, h = host.getBoundingClientRect();
  for (let c = 0; c < n; c++) {
    const x = h.left + h.width / n * (c + 0.5); let run = 0;
    for (let y = Math.max(0, h.top + 2); y < innerHeight; y += 4) { run = v.some((o) => o.r.left < x && o.r.right > x && o.r.top <= y && end(o) >= y) ? 0 : run + 4; gap = Math.max(gap, run); }
  }
  const bar = document.getElementById('fc-fabbar').getBoundingClientRect();
  v.forEach((o) => o.c.querySelectorAll('button').forEach((b) => {
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (y < 1 || y > innerHeight - 1 || (x > bar.left - 4 && x < bar.right + 4 && y > bar.top - 4 && y < bar.bottom + 4)) return;
    document.elementFromPoint(x, y) === b ? hit++ : miss++;
  }));
  return { on: true, cols: n, lefts: new Set(v.map((o) => Math.round(o.r.left))).size, cards: v.length, overlaps, gap, hit, miss,
    ads: v.filter((o) => /Được quảng bá/.test(o.c.textContent)).length, clones: document.querySelectorAll('.fc-card, #fc-masonry').length };
}
