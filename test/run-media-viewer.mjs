// The one floating button (owner 2027-01-02) may lie on a post — it is 40px at a screen
// corner — but never on X's own boxes, and never over the photo/video viewer. Touch screens
// (415 and 847px): bottom-left above X's BottomBar, the rest in a dropdown menu; desktop:
// bottom-right above the Grok cluster. Hidden while the viewer is open, reached without a
// page load; the button keeps its place.
// X's top bar, BottomBar, compose button and viewer are STAND-INS (sizes read off screenshots);
// the viewer's address on a phone is assumed. Not checked on real x.com.
// USERSCRIPT=<file> runs another build (1.2.84 and older fail). Headless, real-time video.
import path from 'node:path';
import { launch, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos'), tag = process.env.TAG || 'now';
const browser = await launch();
const touch = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const devices = { phone: touch(415, 890), fold: touch(847, 900), desktop: { viewport: { width: 1280, height: 800 } } };
const bad = [], videos = {};

for (const [name, device] of Object.entries(devices)) {
  const { page, errors, close } = await open(browser, out, device);
  const fail = (what, got) => bad.push(`${name} ${what}: ${JSON.stringify(got)}`);
  const phone = name !== 'desktop';
  // Every button of ours that can be seen, what of X it lies on, and whether a tap reaches it.
  const state = () => page.evaluate(() => {
    const ours = [...document.querySelectorAll('#fc-fabbar button, #xab-panel')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
      .map((e) => ({ e, id: e.id, r: e.getBoundingClientRect() })).filter((o) => o.r.bottom > 0 && o.r.top < innerHeight);
    const theirs = [...document.querySelectorAll('article, [data-stand]')].map((e) => ({ id: e.dataset.stand || 'post', chrome: !!e.dataset.stand, r: e.getBoundingClientRect() }));
    const over = [], posts = [];
    for (const o of ours) for (const t of theirs) {
      if (Math.min(o.r.right, t.r.right) - Math.max(o.r.left, t.r.left) > 0.5 && Math.min(o.r.bottom, t.r.bottom) - Math.max(o.r.top, t.r.top) > 0.5) (t.chrome ? over : posts).push(o.id + ' on ' + t.id);
    }
    const cut = ours.filter((o) => { const h = document.elementFromPoint(o.r.left + o.r.width / 2, o.r.top + o.r.height / 2); return !o.e.contains(h); }).map((o) => o.id);
    const b = document.getElementById('fc-fabbar').getBoundingClientRect();
    return { ids: ours.map((o) => o.id), over: [...new Set(over)], posts: [...new Set(posts)], cut, right: innerWidth - b.right, bottom: innerHeight - b.bottom, wide: document.documentElement.scrollWidth > innerWidth, start: Math.round(document.querySelector('main').getBoundingClientRect().top + scrollY) };
  });
  const shot = (n) => page.screenshot({ path: path.join(out, `media-${tag}-${name}-${n}.png`) });

  for (const at of ['/home', '/u', '/u/status/1001']) {
    await page.goto('https://x.com' + at); await page.waitForSelector('article'); await page.waitForSelector('#xab-fab', { state: 'attached' });
    if (phone) await page.evaluate(() => {
      const add = (id, css, where) => { const d = document.createElement('div'); d.dataset.stand = id; d.style.cssText = css; where.prepend(d); };
      add('top bar', 'position:sticky;top:0;z-index:3;align-self:stretch;height:106px;background:#eee', document.querySelector('main'));
      add('BottomBar', 'position:fixed;left:0;right:0;bottom:0;height:53px;background:#ddd', document.getElementById('layers'));
      add('compose', 'position:fixed;right:20px;bottom:73px;width:56px;height:56px;border-radius:50%;background:#036', document.getElementById('layers'));
    });
    await page.waitForTimeout(1200);
    const top = await state();
    await shot(at.split('/').join('_') + '-top');
    if (!top.ids.includes('fc-menu')) fail(at + ' top, no floating button', top.ids);
    if (top.cut.length) fail(at + ' top, not reachable', top.cut);
    // The button may lie on a post (owner 2027-01-02), never on X's own boxes; the dropdown
    // menu hides the rest of the buttons and opens inside the window.
    if (top.over.length) fail(at + ' top, covers X', top.over);
    const menu = await page.evaluate(() => {
      const pop = document.getElementById('fc-menu-pop');
      document.getElementById('fc-menu').click();
      const r = pop.getBoundingClientRect();
      const items = [...pop.querySelectorAll('button')].filter((e) => e.checkVisibility()).map((e) => e.id);
      document.getElementById('fc-menu').click();
      return { items, inView: r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 };
    });
    if (menu.items.length < 2 || !menu.inView) fail(at + ' top, menu', menu);
    if (phone && top.wide) fail(at + ' sideways scroll', true);
    if (!phone && (top.right !== 8 || top.bottom !== 124)) fail(at + ' desktop strip moved', top);
    // Down the page.
    await page.evaluate(() => { document.querySelector('main').style.minHeight = '3000px'; scrollTo(0, 700); });
    await page.waitForTimeout(700);
    const down = await state();
    await shot(at.split('/').join('_') + '-down');
    if (down.over.length) fail(at + ' scrolled, covers X', down.over);

    // The viewer opens over the page, by address change only; the Aa panel was open.
    for (const kind of ['photo', 'video', 'mediaviewer']) {
      await page.evaluate(() => { if (document.getElementById('xab-panel').style.display === 'none') document.getElementById('xab-fab').click(); });
      const before = await state();
      await page.evaluate((kind) => {
        history.pushState({}, '', '/u/status/1001/' + kind + (kind === 'mediaviewer' ? '' : '/1'));
        const v = document.createElement('div'); v.dataset.stand = 'viewer'; v.style.cssText = 'position:fixed;inset:0;background:#000;color:#fff';
        v.innerHTML = '<div style="position:absolute;inset:25% 0;background:#357"></div><div style="position:absolute;left:12px;right:12px;bottom:60px;text-align:right">CC &nbsp; sound</div><div style="position:absolute;left:12px;right:12px;bottom:16px">reply repost like share</div>';
        document.getElementById('layers').append(v);
      }, kind);
      await page.waitForTimeout(300);
      const open_ = await state();
      if (kind === 'video') await shot(at.split('/').join('_') + '-viewer');
      if (open_.ids.length) fail(`${at} ${kind}, shown over the viewer`, open_.ids);
      if (open_.start !== before.start) fail(`${at} ${kind}, the row gave up its place`, [before.start, open_.start]);
      // Back, without the fixture's router redrawing the page.
      await page.evaluate((at) => { document.querySelector('[data-stand="viewer"]').remove(); history.pushState({}, '', at); }, at);
      await page.waitForTimeout(1300); // the grid buttons follow the address once a second
      const back = await state();
      if (back.ids.join() !== before.ids.join()) fail(`${at} ${kind}, not back after closing`, [before.ids, back.ids]);
      await page.evaluate(() => { document.getElementById('xab-panel').style.display = 'none'; });
    }
  }
  if (errors.length) fail('errors', errors);
  videos[name] = await close();
}
await browser.close();
bad.forEach((b) => console.log('FAIL', b));
console.log('Videos:', videos);
console.log(bad.length ? 'FAIL' : 'PASS'); process.exit(bad.length ? 1 : 0);
