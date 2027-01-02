// Long posts open by themselves (public/x-mo-het.js): the REAL built userscript on test/x-fixture.html, headless, real-time
// video, on a phone, a tablet and a PC. NOT the real x.com. The extension's copy is checked in run-dich.mjs.
import path from 'node:path';
import { launch, lookPainted, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos'), browser = await launch(), checks = {};
const ok = (k, v, seen) => { checks[k] = !!v; if (!v) console.log('FAIL', k, JSON.stringify(seen)?.slice(0, 900)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// The cards X holds now; `cut` are those still waiting for a press, ads aside.
const state = (page) => page.evaluate(() => {
  const posts = [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].filter((c) => c.__full && !c.__it.ad);
  return { posts: posts.map((c) => c.__it.id), cut: posts.filter((c) => c.querySelector('[data-act="more"]') || !/THE-END/.test(c.textContent)).map((c) => c.__it.id),
    hits: window.__hits.map((h) => h.act), ads: window.__hits.filter((h) => (+h.id - 1000) % 13 === 7).length, path: location.pathname, dialog: !!document.querySelector('#fc-dialog[open]'), flash: window.__flash };
});
// A cut post that was painted on screen is counted in __flash.
const watch = `window.__long = 4; window.__flash = 0; (function f() { requestAnimationFrame(f); const c = new MessageChannel(); c.port1.onmessage = () => { document.querySelectorAll('[data-act="more"]').forEach((b) => { const r = b.getBoundingClientRect(), cell = b.closest('[data-testid="cellInnerDiv"]'); if (r.height && r.bottom > 0 && r.top < innerHeight && !cell.__it.ad) window.__flash++; }); }; c.port2.postMessage(0); })();`;
for (const [name, device] of Object.entries({
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  pc: { viewport: { width: 1600, height: 900 } },
})) {
  const { page, errors, close } = await open(browser, out, device, watch), seen = new Set(); let cut = [], overlaps = 0;
  const step = async () => { const s = await state(page); s.posts.forEach((p) => seen.add(p)); cut = cut.concat(s.cut); overlaps += (await lookPainted(page)).overlaps; return s; };
  await step(); await page.screenshot({ path: path.join(out, `mo-het-${name}.png`) });
  const scroll = async (dy) => { await page.evaluate((dy) => scrollBy(0, dy), dy); await wait(120); };
  for (let i = 0; i < 25; i++) { await scroll(500); await step(); }
  const top = () => page.evaluate(() => { const c = [...document.querySelectorAll('[data-fc-host] > *')].find((c) => c.querySelector('article') && c.firstElementChild.getBoundingClientRect().top > 60); return [c.__it.id, Math.round(c.firstElementChild.getBoundingClientRect().top)]; });
  await wait(1200); const a = await top(); await wait(1500); const b = await top(); // at rest nothing moves
  for (let i = 0; i < 30; i++) { await scroll(-500); await step(); } // X draws them cut again on the way back
  await wait(1200); const s = await step(), v = await close();
  ok(name + 'AllOpen', seen.size > 12 && !cut.length, [seen.size, cut.slice(0, 9)]);
  ok(name + 'NeverSeenCut', s.flash === 0, s.flash);
  ok(name + 'OnlyThatButton', s.hits.length > 12 && s.hits.every((h) => h === 'more') && !s.ads && s.path === '/home' && !s.dialog, s);
  ok(name + 'Still', String(a) === String(b) && !overlaps, [a, b, overlaps]);
  ok(name + 'NoErrors', !errors.length, errors); console.log(name, 'long posts', seen.size, 'presses', s.hits.length, v);
}
{ // X is not ready for the first presses: they are made again
  const { page, close } = await open(browser, out, { viewport: { width: 1600, height: 900 } }, 'window.__long = 4; window.__deaf = 5;'); await wait(6000);
  const s = await state(page); ok('triedAgain', s.posts.length && !s.cut.length, s); await close();
}
{ // X makes the button open a page: back at once, and no second press
  const { page, close } = await open(browser, out, { viewport: { width: 1600, height: 900 } }, 'window.__long = 4; window.__opens = true;'); await wait(4000);
  const s = await state(page); ok('stopsWhenItNavigates', s.path === '/home' && s.hits.length === 1, s); await close();
}
await browser.close(); console.log(checks);
const pass = Object.values(checks).every(Boolean); console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
