// How fast a post opens in the dialog, frame by frame, and that no blank frame is ever seen.
// X is SIMULATED: a framed page takes DOC ms to arrive, BOOT ms to start and API ms to fetch
// a post. The numbers compare builds under equal conditions; they are not x.com's numbers.
// USERSCRIPT=<file> runs another build (1.2.65 fails: blank dialog, everything loaded anew).
import path from 'node:path';
import { launch, open, root } from './grid-harness.mjs';

const DOC = 300, BOOT = 1200, API = 400;
const out = path.join(root, 'artifacts/videos-dialog-speed');
const browser = await launch();
const result = {}, videos = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(name, fn, o = {}) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) return; // ONLY=quiet,back
  const lag = { boot: BOOT, api: API, doc: DOC, ...o.lag };
  const t = await open(browser, out, { viewport: o.viewport || { width: 1440, height: 900 } }, `window.__lag = ${JSON.stringify(lag)}; ${o.init || ''}`, async (r, answer) => {
    if (!r.request().frame().parentFrame()) return answer();
    await sleep(lag.doc);
    return o.deny ? r.fulfill({ contentType: 'text/html', headers: { 'x-frame-options': 'DENY' }, body: 'no' }).catch(() => {}) : answer();
  });
  if (o.deny) t.page.removeAllListeners('console'); // Chrome reports the refusal
  await t.page.evaluate(() => {
    // After each press, every animation frame: what does the reader see in the dialog?
    window.addEventListener('pointerup', (e) => { // the dialog swallows the click itself
      const post = e.target.closest('article'), link = [...post?.querySelectorAll('a[href*="/status/"]') || []][0];
      if (!e.isTrusted || !link || document.querySelector('#fc-dialog[open]')) return;
      const m = window.__m = { id: link.href.split('/').pop(), first: null, full: null, blank: 0, wrong: 0, frames: 0 }, t0 = e.timeStamp;
      requestAnimationFrame(function f(now) {
        if (window.__m !== m) return;
        requestAnimationFrame(f);
        const d = document.querySelector('#fc-dialog[open]'); if (!d) return;
        m.frames++;
        const pv = d.querySelector('#fc-pv'), fr = d.querySelector('iframe'); let th = null;
        try { th = getComputedStyle(fr).opacity === '1' && fr.contentDocument.getElementById('thread'); } catch { /* refused */ }
        if (th && !th.dataset.path.endsWith(m.id)) m.wrong++;
        const seen = th || (pv && pv.textContent.includes('User ' + m.id));
        if (!seen) m.blank++; else m.first ??= Math.round(performance.now() - t0);
        if (th) m.full ??= Math.round(performance.now() - t0);
      });
    }, true);
  });
  try { result[name] = await fn(t.page); } catch (e) { result[name] = { pass: false, error: String(e.message).split('\n')[0] }; }
  if (t.errors.length) { result[name].errors = t.errors; result[name].pass = false; }
  videos[name] = await t.close();
}
const click = async (page, id) => {
  const p = await page.evaluate((id) => {
    const cell = [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].find((c) => c.__it.id === id);
    const r = cell.querySelector('[data-testid="article-cover-image"], [data-testid="tweetText"]').getBoundingClientRect(); return [r.left + 6, r.top + 6];
  }, id);
  await page.mouse.click(...p);
};
const m = async (page, ms = 3500) => { await page.waitForFunction(() => window.__m.full !== null, null, { timeout: ms }).catch(() => {}); await page.waitForTimeout(250); return page.evaluate(() => window.__m); };
const shut = async (page) => { await page.click('#fc-dialog-close'); await page.waitForTimeout(150); };
const opened = (page) => page.evaluate(() => !!document.querySelector('#fc-dialog[open]'));
const good = (r, full = 3000) => r.first !== null && r.first <= 100 && !r.blank && !r.wrong && r.full !== null && r.full <= full;
const WARM = DOC + BOOT + API + 2500; // the frame gets ready while the reader reads the feed

// The feed was on screen for a while: first post, the next ones, the same one again, an X Article.
await run('opens', async (page) => {
  await page.waitForTimeout(WARM); const r = {};
  for (const [k, id] of [['first', '1001'], ['second', '1002'], ['photo', '1006'], ['again', '1006'], ['article', '1003']]) { await click(page, id); r[k] = await m(page); await shut(page); }
  return { ...r, pass: good(r.first, API + 250) && good(r.second, API + 250) && good(r.photo, API + 250) && good(r.again, 100) && good(r.article, API + 250) };
});
// Clicked at once, before any frame is ready.
await run('early', async (page) => { await click(page, '1001'); const r = await m(page); return { r, pass: good(r) }; });
// Clicked while the frame is still starting with another post.
await run('whileStarting', async (page) => {
  await page.waitForSelector('#fc-dialog-frame', { state: 'attached', timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500);
  await click(page, '1002'); const r = await m(page); return { r, pass: good(r) };
});
// Two posts in quick succession, the first one not drawn yet. Post 1002 is also a reply on 1001's page.
await run('quickSwitch', async (page) => {
  await page.waitForTimeout(WARM); await click(page, '1001'); await page.waitForTimeout(80); await shut(page);
  await click(page, '1002'); const b = await m(page); await shut(page);
  await click(page, '1001'); const a = await m(page); await shut(page);
  await click(page, '1002'); const c = await m(page);
  return { b, a, c, pass: good(b) && good(a) && good(c) };
});
// Slow network: the reader reads the post meanwhile, and X's own page still comes.
await run('slowNetwork', async (page) => { await click(page, '1001'); const r = await m(page, 20000); return { r, pass: good(r, 14000) }; }, { lag: { doc: 3000, boot: 3000, api: 5000 } });
// X's router ignores us: the frame loads the post's page itself, the next time at once.
await run('noRouter', async (page) => { await page.waitForTimeout(WARM); await click(page, '1002'); const r = await m(page, 8000); await shut(page); await click(page, '1001'); const next = await m(page, 8000); return { r, next, pass: good(r, 5000) && good(next, DOC + BOOT + API + 300) }; }, { init: 'if (window.top !== window) window.__noRouter = 1;' });
// X's router keeps the thread busy for 300ms (SIMULATED): the dialog is on screen before that. 1.2.82 fails.
await run('busyRouter', async (page) => { await page.waitForTimeout(WARM); await click(page, '1002'); const r = await m(page); return { r, pass: good(r) }; }, { lag: { block: 300 } });
// The page behind is not inert: the dark layer takes the clicks there, and Tab never reaches a control of the page (BODY = past the last one).
await run('covered', async (page) => {
  await page.waitForTimeout(WARM); await click(page, '1002'); await m(page);
  const r = { top: await page.evaluate(() => [[20, 450], [1420, 20], [20, 880]].map(([x, y]) => document.elementFromPoint(x, y).id).join()), focus: [] };
  for (let i = 0; i < 12; i++) { await page.keyboard.press(i < 6 ? 'Tab' : 'Shift+Tab'); r.focus.push(await page.evaluate(() => document.activeElement.id || document.activeElement.tagName)); }
  await page.mouse.click(20, 450); await page.waitForTimeout(150);
  r.closed = !(await opened(page)); r.free = await page.evaluate(() => document.elementFromPoint(20, 450).id !== 'fc-dialog-back');
  return { ...r, pass: r.top === 'fc-dialog-back,fc-dialog-back,fc-dialog-back' && r.focus.every((f) => /^(fc-dialog-(frame|close)|BODY)$/.test(f)) && r.closed && r.free };
});
// X refuses every frame (userscript, logged in): never a blank dialog.
const inPage = (page) => page.evaluate(() => ({ path: location.pathname, post: !!document.getElementById('thread'), dialog: !!document.querySelector('#fc-dialog[open]'), m: window.__m }));
await run('deniedEarly', async (page) => { await click(page, '1001'); await page.waitForTimeout(2500); const s = await inPage(page); return { ...s, pass: s.path === '/u/status/1001' && s.post && !s.dialog && !s.m.blank }; }, { deny: true });
await run('deniedKnown', async (page) => { await page.waitForTimeout(WARM); await page.click('[data-fc-host] article time >> nth=1'); await page.waitForTimeout(100); const s = await inPage(page); return { ...s, pass: s.post && !s.dialog && !s.m.frames }; }, { deny: true });
// The kept frame is silent, takes no focus, and sees the same size as when open.
await run('quiet', async (page) => {
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'typing'; i.style.cssText = 'position:fixed;left:0;top:0'; document.body.append(i); i.focus(); });
  await page.waitForTimeout(WARM); await page.keyboard.type('abc');
  const typed = await page.evaluate(() => { const i = document.getElementById('typing'), v = i.value; i.remove(); return v; });
  const st = () => page.evaluate(() => { const f = document.getElementById('fc-dialog-frame'), w = f?.contentWindow; return { w: w?.innerWidth, h: w?.innerHeight, playing: w ? [...w.document.querySelectorAll('video')].filter((v) => !v.paused).length : -1, videos: w?.document.querySelectorAll('video').length, focus: document.activeElement.tagName, seen: !!f && f.getBoundingClientRect().right > 0 && getComputedStyle(f).visibility !== 'hidden' }; });
  const warm = await st(); await click(page, '1002'); await m(page); await page.waitForTimeout(300); const open = await st(); await shut(page); const closed = await st();
  return { typed, warm, open, closed, pass: typed === 'abc' && warm.videos === 1 && !warm.playing && warm.focus === 'BODY' && !warm.seen && open.playing === 1 && open.w === warm.w && open.h === warm.h && open.seen && !closed.playing && !closed.seen };
}, { init: 'if (window.top !== window) { window.__video = 1; window.__focus = 1; }' });
// Back closes the dialog every time, also after the reader followed a link inside it.
await run('back', async (page) => {
  await page.waitForTimeout(WARM); const r = {};
  const inner = () => page.frames().find((f) => f.parentFrame());
  for (const k of ['one', 'two']) { await click(page, '1001'); await m(page); await page.goBack(); await page.waitForTimeout(300); r[k] = !(await opened(page)) && page.url().endsWith('/home'); }
  await click(page, '1001'); await m(page); await inner().click('.reply a'); await page.waitForTimeout(API + 200); r.inside = inner().url().endsWith('/1002'); await shut(page);
  await click(page, '1001'); r.after = await m(page); await page.goBack(); await page.waitForTimeout(300); r.three = !(await opened(page)) && page.url().endsWith('/home');
  return { ...r, pass: r.one && r.two && r.inside && r.three && good(r.after) };
});
// The text must not move when X's page takes the place of the preview (second post on).
await run('noJump', async (page) => {
  await page.waitForTimeout(WARM); await click(page, '1001'); await m(page); await shut(page); await click(page, '1006');
  const at = (sel, inFrame) => page.evaluate(([sel, inFrame]) => { const f = document.getElementById('fc-dialog-frame'), e = (inFrame ? f.contentDocument : document).querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(), o = inFrame ? f.getBoundingClientRect() : { left: 0, top: 0 }; return [r.left + o.left, r.top + o.top, r.height].map(Math.round); }, [sel, inFrame]);
  const before = await at('#fc-pv .fc-pv-text'); await page.screenshot({ path: path.join(root, 'artifacts/dialog-preview.png') }); await m(page);
  const after = await at('#thread [data-testid="tweetText"]', true); await page.screenshot({ path: path.join(root, 'artifacts/dialog-full.png') });
  return { before, after, pass: !!before && before.every((v, i) => Math.abs(v - after[i]) <= 1) };
}, { lag: { api: 900 } });
// No frame in the background in a small window or on a device with little memory.
await run('smallWindow', async (page) => { await page.waitForTimeout(3500); const n = await page.evaluate(() => document.querySelectorAll('iframe').length); return { n, pass: n === 0 }; }, { viewport: { width: 680, height: 900 } });
await run('weakDevice', async (page) => {
  await page.waitForTimeout(3500); const n = () => page.evaluate(() => document.querySelectorAll('iframe').length), before = await n();
  await click(page, '1001'); const r = await m(page); await shut(page); const after = await n();
  return { before, r, after, pass: before === 0 && after === 0 && good(r) };
}, { init: "Object.defineProperty(navigator, 'deviceMemory', { get: () => 2 });" });

await browser.close();
for (const [k, r] of Object.entries(result)) console.log(r.pass ? 'ok  ' : 'FAIL', k, JSON.stringify(r));
console.log('Videos:', videos);
const ok = Object.values(result).every((r) => r.pass); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
