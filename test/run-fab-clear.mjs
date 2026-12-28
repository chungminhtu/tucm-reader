// Our button column and Aa panel must never cover X's own floating buttons (Grok, Chat, an
// expanded Chat box, BottomBar). X's boxes below are injected (position/size taken from the
// owner's screenshot, NOT measured on real x.com). Headless, real-time video.
import path from 'node:path';
import { launch, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos');
const browser = await launch();
const { page, errors, close } = await open(browser, out, { viewport: { width: 1280, height: 800 } });
await page.waitForSelector('#xab-fab');

const sizes = [[390, 844], [847, 700], [1280, 800], [1600, 900], [1900, 1000], [1280, 420]];
const rows = [];
for (const [w, h] of sizes) for (const bottomBar of [0, 1]) for (const chatOpen of [0, 1]) for (const panel of [0, 1]) {
  await page.setViewportSize({ width: w, height: h });
  await page.evaluate(({ bottomBar, chatOpen, panel }) => {
    document.querySelectorAll('[data-xobs]').forEach((e) => e.remove());
    const add = (id, css) => { const d = document.createElement('div'); d.dataset.xobs = id; d.style.cssText = 'position:fixed;z-index:10000;background:#1d9bf0;' + css; document.body.appendChild(d); };
    const lift = bottomBar ? 53 : 0;
    if (bottomBar) { const d = document.createElement('div'); d.dataset.xobs = 'BottomBar'; d.dataset.testid = 'BottomBar'; d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:53px;z-index:10000;background:#111'; document.body.appendChild(d); }
    if (chatOpen) add('chat', 'right:16px;bottom:' + lift + 'px;width:min(400px,calc(100vw - 32px));height:min(500px,calc(100vh - 16px - ' + lift + 'px))');
    else { add('grok', 'right:17px;bottom:' + (68 + lift) + 'px;width:46px;height:46px;border-radius:50%'); add('chat', 'right:17px;bottom:' + (10 + lift) + 'px;width:46px;height:46px;border-radius:50%'); }
    const p = document.getElementById('xab-panel'), open = p.style.display !== 'none';
    if (!!panel !== open) document.getElementById('xab-fab').click();
  }, { bottomBar, chatOpen, panel });
  await page.waitForFunction((want) => (document.getElementById('xab-panel').style.display !== 'none') === want, !!panel);
  await page.waitForTimeout(700);
  const r = await page.evaluate(() => {
    const rect = (e) => e.getBoundingClientRect();
    const ours = [...document.querySelectorAll('#fc-fabbar button')].map((e) => ({ id: e.id, r: rect(e) }));
    const p = document.getElementById('xab-panel');
    if (getComputedStyle(p).display !== 'none') ours.push({ id: 'panel', r: rect(p) }); const dbg = Math.round(rect(p).top) + '-' + Math.round(rect(p).bottom) + ' ' + getComputedStyle(p).display;
    const theirs = [...document.querySelectorAll('[data-xobs]')].map((e) => ({ id: e.dataset.xobs, e, r: rect(e) }));
    const bad = [];
    for (const o of ours) {
      if (o.r.left < -0.5 || o.r.top < -0.5 || o.r.right > innerWidth + 0.5 || o.r.bottom > innerHeight + 0.5) bad.push(o.id + ' outside viewport');
      for (const t of theirs) {
        const w = Math.min(o.r.right, t.r.right) - Math.max(o.r.left, t.r.left), hh = Math.min(o.r.bottom, t.r.bottom) - Math.max(o.r.top, t.r.top);
        if (w > 0.5 && hh > 0.5) bad.push(o.id + ' x ' + t.id + ' ' + Math.round(w * hh) + 'px2');
      }
    }
    // The centre of every X box must still hit that X box (BottomBar: a point left of our column).
    for (const t of theirs) {
      const x = t.id === 'BottomBar' ? 20 : t.r.left + t.r.width / 2, y = t.r.top + t.r.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (!(hit && t.e.contains(hit))) bad.push('hit ' + t.id + ' -> ' + (hit && (hit.id || hit.tagName)));
    }
    if (bad.length) bad.push('dbg ' + dbg + ' vh ' + innerHeight);
    return bad;
  });
  rows.push({ case: `${w}x${h} bb=${bottomBar} chat=${chatOpen} panel=${panel}`, bad: r });
}
// Cost of the measuring: median ms of one placement pass on the real page.
const cost = await page.evaluate(() => { const f = window.__fcClear; if (!f) return -1; const t = []; for (let i = 0; i < 20; i++) { const a = performance.now(); f(40, 224, 8, 8); t.push(performance.now() - a); } t.sort((a, b) => a - b); return +t[10].toFixed(2); });
const video = await close(); await browser.close();
const failed = rows.filter((r) => r.bad.length);
failed.forEach((r) => console.log('FAIL', r.case, r.bad.join('; ')));
console.log(`cases ${rows.length}, failed ${failed.length}, placement ms (median of 20) ${cost}, errors ${errors.length}`);
console.log('Video:', video);
const pass = failed.length === 0 && errors.length === 0;
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
