// Userscript on a phone: one column (X's own layout), 2 columns, taps, fonts, ads.
import { devices } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { launch, look, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos-masonry');
const browser = await launch();
const { page, errors, close } = await open(browser, out, { ...devices['Pixel 7'], viewport: { width: 412, height: 839 } });
const res = {};
const text = () => page.evaluate(() => {
  const t = document.querySelector('[data-fc-host] [data-testid="tweetText"]'), c = getComputedStyle(t), cell = t.closest('[data-testid="cellInnerDiv"]').getBoundingClientRect();
  return { fam: c.fontFamily.split(',')[0].replace(/['"]/g, ''), size: c.fontSize, indent: Math.round(t.getBoundingClientRect().left - cell.left), stack: c.fontFamily };
});
await page.waitForFunction(() => document.fonts.check('16px "Lexend Deca"', 'Được ẩn ơ ư ế ộ ữ'), null, { timeout: 25000 }).catch(() => {});
res.one = { ...(await look(page)), ...(await text()), multi: await page.evaluate(() => document.documentElement.classList.contains('fc-multi')) };
await page.screenshot({ path: path.join(out, 'masonry-1.png') });
await page.tap('#xab-fab'); await page.fill('#xab-size', '20'); await page.locator('#xab-size').dispatchEvent('input'); await page.waitForTimeout(600);
res.size = (await text()).size;
await page.selectOption('#xab-cols-mobile', '2'); await page.selectOption('#xab-cols-tablet', '4'); await page.waitForTimeout(800);
await page.selectOption('#xab-font', 'Bookerly');
await page.waitForFunction(() => [...document.fonts].some((f) => f.family === 'Literata' && f.status === 'loaded'), null, { timeout: 20000 }).catch(() => {});
res.bookerly = { stack: (await text()).stack, loaded: await page.evaluate(() => [...document.fonts].some((f) => f.family === 'Literata' && f.status === 'loaded')), status: await page.evaluate(() => (document.getElementById('xab-font-status') || {}).textContent || '') };
await page.tap('#xab-fab'); await page.waitForTimeout(500);
res.two = await look(page);
await page.evaluate(() => { window.__hits.length = 0; });
await page.tap('[data-fc-host] [data-testid="like"] >> nth=1'); await page.waitForTimeout(150);
res.tap = await page.evaluate(() => [...window.__hits]);
await page.screenshot({ path: path.join(out, 'masonry-2.png') });
// Real captured post with a condensed-media quote, and a quoted X Article: both rows must stack.
res.quotes = await page.evaluate(async (html) => {
  const cell = [...document.querySelectorAll('[data-fc-host] > *')].find((c) => c.querySelector('article')), box = document.createElement('div');
  box.innerHTML = html; const art = box.querySelector('article');
  cell.firstElementChild.replaceChildren(art);
  const wrap = document.createElement('div');
  wrap.innerHTML = '<article><time>1h</time><div role="link" id="qa" style="padding:12px"><div data-testid="User-Name">Author</div><div id="qa-row" style="display:flex;flex-direction:row"><div style="flex:0 0 auto;width:100%"><div data-testid="article-cover-image" style="height:140px"></div></div><div style="flex:8 1 0%;min-width:0"><div data-testid="tweetText">Long quoted article text that used to wrap one character per line at zero width.</div></div></div></div></article>';
  const other = [...document.querySelectorAll('[data-fc-host] > *')].filter((c) => c.querySelector('article'))[1];
  other.firstElementChild.replaceChildren(wrap.firstChild);
  await new Promise((r) => setTimeout(r, 500));
  const m = document.querySelector('[data-testid="testCondensedMedia"]'), t = document.querySelector('#qa-row [data-testid="tweetText"]').getBoundingClientRect();
  return { condensed: getComputedStyle(m.parentElement).flexDirection, article: getComputedStyle(document.getElementById('qa-row')).flexDirection, tW: Math.round(t.width), quoteBg: getComputedStyle(document.getElementById('qa')).backgroundColor, quotePad: getComputedStyle(document.getElementById('qa')).paddingLeft };
}, fs.readFileSync(path.join(root, 'test/fixtures/live-quote-compact-card.html'), 'utf8'));
res.navToggle = await page.evaluate(() => { const b = document.getElementById('fc-navtoggle'); return b ? getComputedStyle(b).display : 'absent'; });
// Phone buttons: one vertical strip on the right side, padding to the bottom, not
// covering X's bottom nav/floating buttons.
res.fabbar = await page.evaluate(async () => {
  const bar = document.getElementById('fc-fabbar'), b = bar.getBoundingClientRect();
  const btns = [...bar.querySelectorAll('button')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.id, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((b) => b.w > 0 && b.h > 0).sort((a, b) => a.y - b.y);
  const bb = document.createElement('div'); bb.dataset.testid = 'BottomBar';
  bb.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:56px;background:#111';
  document.body.appendChild(bb);
  await new Promise((r) => setTimeout(r, 500));
  const lifted = bar.getBoundingClientRect();
  bb.remove();
  await new Promise((r) => setTimeout(r, 500));
  return { bottom: Math.round(innerHeight - b.bottom), liftedBottom: Math.round(innerHeight - lifted.bottom), dir: getComputedStyle(bar).flexDirection, btns };
});
res.errors = errors;
const video = await close(); await browser.close();
console.log(JSON.stringify(res, null, 1)); console.log('Video:', video);
const checks = {
  oneColumn: res.one.on && res.one.cols === 1 && !res.one.multi && res.one.ads === 0 && res.one.miss === 0 && res.one.overlaps === 0,
  fullWidthText: res.one.indent <= 24,
  font: res.one.fam === 'Lexend Deca' && res.one.size === '16px' && res.size === '20px',
  twoColumns: res.two.cols === 2 && res.two.lefts === 2 && res.two.overlaps === 0 && res.two.gap <= 24 && res.two.miss === 0 && res.two.clones === 0,
  tap: res.tap.length === 1 && res.tap[0].act === 'like' && res.tap[0].trusted,
  bookerly: /^"?Bookerly"?, "?Literata/.test(res.bookerly.stack) && res.bookerly.loaded && /Literata/.test(res.bookerly.status),
  quotes: res.quotes.condensed === 'column' && res.quotes.article === 'column' && res.quotes.tW >= 120 && res.quotes.quoteBg === 'rgba(128, 128, 128, 0.12)' && res.quotes.quotePad === '6px',
  navToggleAbsent: res.navToggle === 'none' || res.navToggle === 'absent',
  fabbarStrip: res.fabbar.dir === 'column' && res.fabbar.bottom >= 60 && res.fabbar.liftedBottom >= 60 && res.fabbar.btns.length >= 2 &&
    res.fabbar.btns.every((b) => Math.abs(b.x + b.w - (res.fabbar.btns[0].x + res.fabbar.btns[0].w)) <= 2) &&
    res.fabbar.btns.every((b, i, a) => i === 0 || b.y >= a[i - 1].y + a[i - 1].h),
  noErrors: errors.length === 0,
};
console.log(checks); const pass = Object.values(checks).every(Boolean);
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
