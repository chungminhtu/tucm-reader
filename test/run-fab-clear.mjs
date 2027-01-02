// One button + dropdown menu + Aa panel vs X's own floating buttons (Grok, Chat, open Chat box, BottomBar).
// Placement is pure CSS: closed Chat => zero overlap; open Chat => X is on top and its centre
// is clickable (elementFromPoint, in the TEST only). The dropdown menu (owner 2027-01-02)
// opens above the button: every item inside the window, clear of X's boxes, tappable, and a
// click outside closes it. Idle 5 s => the extension calls
// elementFromPoint 0 times and registers no timer for the strip/panel. Aa open/close timed at
// CPU x4. X's boxes are INJECTED (sizes read off the owner's screenshot, NOT measured on real x.com).
// Zero-overlap is asserted with BottomBar only at width <= 500 (X's phone layout; assumed, not checked on real x.com); at wider widths the BottomBar cases keep the hit test.
// Headless, real-time video.
import path from 'node:path';
import { launch, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos');
const browser = await launch();
const init = () => {
  window.__efp = 0; window.__timers = [];
  const efp = document.elementFromPoint.bind(document);
  document.elementFromPoint = function (x, y) { if (!window.__test) window.__efp++; return efp(x, y); };
  const si = window.setInterval;
  window.setInterval = function (f, ...a) { if (/fc-fabbar|xab-panel|xab-fab|placeFabBar|placePanel/.test(String(f))) window.__timers.push(String(f).slice(0, 80)); return si.call(window, f, ...a); };
};
const { page, errors, close } = await open(browser, out, { viewport: { width: 1280, height: 800 } }, init);
await page.waitForSelector('#xab-fab', { state: 'attached' });

const sizes = [[390, 844], [847, 700], [1280, 800], [1600, 943], [1900, 1000], [1280, 420]];
const rows = [];
for (const [w, h] of sizes) for (const bottomBar of [0, 1]) for (const chatOpen of [0, 1]) for (const panel of [0, 1]) {
  await page.setViewportSize({ width: w, height: h });
  await page.evaluate(({ bottomBar, chatOpen, panel }) => {
    window.__test = 1;
    document.querySelectorAll('[data-xobs]').forEach((e) => e.remove());
    const add = (id, css) => { const d = document.createElement('div'); d.dataset.xobs = id; d.style.cssText = 'position:fixed;z-index:10000;background:#1d9bf0;' + css; document.body.appendChild(d); };
    const lift = bottomBar ? 53 : 0;
    if (bottomBar) { const d = document.createElement('div'); d.dataset.xobs = 'BottomBar'; d.dataset.testid = 'BottomBar'; d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:53px;z-index:10000;background:#111'; document.body.appendChild(d); }
    if (chatOpen) add('chat', 'right:16px;bottom:' + lift + 'px;width:min(400px,calc(100vw - 32px));height:min(500px,calc(100vh - 16px - ' + lift + 'px))');
    else { add('grok', 'right:17px;bottom:' + (68 + lift) + 'px;width:46px;height:46px;border-radius:50%'); add('chat', 'right:17px;bottom:' + (10 + lift) + 'px;width:46px;height:46px;border-radius:50%'); }
    const p = document.getElementById('xab-panel'), open = p.style.display !== 'none';
    if (!!panel !== open) document.getElementById('xab-fab').click();
  }, { bottomBar, chatOpen, panel });
  await page.waitForTimeout(60);
  const r = await page.evaluate(({ bottomBar, chatOpen }) => {
    const rect = (e) => e.getBoundingClientRect();
    const ours = [...document.querySelectorAll('#fc-fabbar button')].filter((e) => e.checkVisibility()).map((e) => ({ id: e.id, r: rect(e) }));
    const p = document.getElementById('xab-panel');
    if (getComputedStyle(p).display !== 'none') ours.push({ id: 'panel', r: rect(p) });
    const theirs = [...document.querySelectorAll('[data-xobs]')].map((e) => ({ id: e.dataset.xobs, e, r: rect(e) }));
    const bad = [];
    for (const o of ours) {
      if (o.r.left < -0.5 || o.r.top < -0.5 || o.r.right > innerWidth + 0.5 || o.r.bottom > innerHeight + 0.5) bad.push(o.id + ' outside viewport');
      if (!chatOpen && (!bottomBar || innerWidth <= 500)) for (const t of theirs) {
        const w = Math.min(o.r.right, t.r.right) - Math.max(o.r.left, t.r.left), hh = Math.min(o.r.bottom, t.r.bottom) - Math.max(o.r.top, t.r.top);
        if (w > 0.5 && hh > 0.5) bad.push(o.id + ' x ' + t.id + ' ' + Math.round(w * hh) + 'px2');
      }
    }
    // X box centre must hit X (BottomBar: a point left of our column), also with the Chat box open.
    for (const t of theirs) {
      const x = t.id === 'BottomBar' ? 20 : t.r.left + t.r.width / 2, y = t.r.top + t.r.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (!(hit && t.e.contains(hit))) bad.push('hit ' + t.id + ' -> ' + (hit && (hit.id || hit.tagName)));
    }
    return bad;
  }, { bottomBar, chatOpen });
  rows.push({ case: `${w}x${h} bb=${bottomBar} chat=${chatOpen} panel=${panel}`, bad: r });
}

// The one button and its dropdown menu (owner 2027-01-02): the menu opens above the button,
// every item inside the window, clear of X's boxes (chat closed), tappable; a click outside
// closes it and is swallowed so it does not open a post.
const menuRows = [];
for (const [w, h] of sizes) for (const bottomBar of [0, 1]) {
  await page.setViewportSize({ width: w, height: h });
  await page.evaluate(({ bottomBar }) => {
    document.querySelectorAll('[data-xobs]').forEach((e) => e.remove());
    const add = (id, css) => { const d = document.createElement('div'); d.dataset.xobs = id; d.style.cssText = 'position:fixed;z-index:10000;background:#1d9bf0;' + css; document.body.appendChild(d); };
    const lift = bottomBar ? 53 : 0;
    if (bottomBar) { const d = document.createElement('div'); d.dataset.xobs = 'BottomBar'; d.dataset.testid = 'BottomBar'; d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:53px;z-index:10000;background:#111'; document.body.appendChild(d); }
    add('grok', 'right:17px;bottom:' + (68 + lift) + 'px;width:46px;height:46px;border-radius:50%');
    add('chat', 'right:17px;bottom:' + (10 + lift) + 'px;width:46px;height:46px;border-radius:50%');
    const p = document.getElementById('xab-panel');
    if (p.style.display !== 'none') document.getElementById('xab-fab').click();
    if (document.getElementById('fc-fabbar').classList.contains('fc-menu-open')) document.getElementById('fc-menu').click();
  }, { bottomBar });
  // Real pointer flow only where the strip above promises zero overlap with X's boxes
  // (BottomBar only at width <= 500, the phone layout): at wider widths bb=1 is hypothetical
  // and X's boxes stay on top, so the menu is opened and closed with DOM clicks there.
  const clickable = !bottomBar || w <= 500;
  if (clickable) await page.click('#fc-menu');
  else await page.evaluate(() => document.getElementById('fc-menu').click());
  await page.waitForTimeout(60);
  const r = await page.evaluate(({ bottomBar, w }) => {
    const rect = (e) => e.getBoundingClientRect();
    const ours = [...document.querySelectorAll('#fc-fabbar button')].filter((e) => e.checkVisibility()).map((e) => ({ id: e.id, e, r: rect(e) }));
    const pop = document.getElementById('fc-menu-pop');
    const theirs = [...document.querySelectorAll('[data-xobs]')].map((e) => ({ id: e.dataset.xobs, e, r: rect(e) }));
    const bad = [];
    if (getComputedStyle(pop).display === 'none') bad.push('menu did not open');
    for (const o of ours) {
      if (o.r.left < -0.5 || o.r.top < -0.5 || o.r.right > innerWidth + 0.5 || o.r.bottom > innerHeight + 0.5) bad.push(o.id + ' outside viewport');
      // Same tolerance as the strip above: zero overlap with BottomBar only at width <= 500.
      if (!bottomBar || w <= 500) for (const t of theirs) {
        const ww = Math.min(o.r.right, t.r.right) - Math.max(o.r.left, t.r.left), hh = Math.min(o.r.bottom, t.r.bottom) - Math.max(o.r.top, t.r.top);
        if (ww > 0.5 && hh > 0.5) bad.push(o.id + ' x ' + t.id + ' ' + Math.round(ww * hh) + 'px2');
      }
      if (!bottomBar || w <= 500) {
        const hit = document.elementFromPoint(o.r.left + o.r.width / 2, o.r.top + o.r.height / 2);
        if (!(hit && o.e.contains(hit))) bad.push('hit ' + o.id);
      }
    }
    return bad;
  }, { bottomBar, w });
  if (clickable) {
    await page.mouse.click(Math.round(w / 2), 60);
    await page.waitForTimeout(80);
    const closed = await page.evaluate(() => getComputedStyle(document.getElementById('fc-menu-pop')).display === 'none');
    if (!closed) r.push('menu did not close on outside click');
  } else {
    await page.evaluate(() => document.getElementById('fc-menu').click());
    await page.waitForTimeout(30);
    const closed = await page.evaluate(() => getComputedStyle(document.getElementById('fc-menu-pop')).display === 'none');
    if (!closed) r.push('menu did not close');
  }
  menuRows.push({ case: `menu ${w}x${h} bb=${bottomBar}`, bad: r });
}

// Idle 5 s: no elementFromPoint from the extension, no timer for strip/panel.
await page.setViewportSize({ width: 1280, height: 800 });
await page.evaluate(() => { document.querySelectorAll('[data-xobs]').forEach((e) => e.remove()); const p = document.getElementById('xab-panel'); if (p.style.display !== 'none') document.getElementById('xab-fab').click(); window.__test = 0; window.__efp = 0; });
await page.waitForTimeout(5000);
const idle = await page.evaluate(() => ({ efp: window.__efp, timers: window.__timers }));

// Aa open/close at CPU x4: click -> display flipped, then forced style/layout.
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const t = await page.evaluate(async () => {
  const fab = document.getElementById('xab-fab'), p = document.getElementById('xab-panel'), o = [], c = [];
  for (let i = 0; i < 20; i++) {
    let a = performance.now(); fab.click(); p.getBoundingClientRect(); o.push(performance.now() - a);
    await new Promise((r) => setTimeout(r, 30));
    a = performance.now(); fab.click(); document.body.getBoundingClientRect(); c.push(performance.now() - a);
    await new Promise((r) => setTimeout(r, 30));
  }
  const m = (x) => +x.sort((a, b) => a - b)[10].toFixed(2);
  return { openMs: m(o), closeMs: m(c) };
});
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const video = await close(); await browser.close();
const failed = rows.concat(menuRows).filter((r) => r.bad.length);
failed.forEach((r) => console.log('FAIL', r.case, r.bad.join('; ')));
if (idle.efp) console.log('FAIL idle elementFromPoint calls', idle.efp);
if (idle.timers.length) console.log('FAIL timers', idle.timers.join(' | '));
console.log(`cases ${rows.length + menuRows.length}, failed ${failed.length}, idle efp ${idle.efp}, strip/panel timers ${idle.timers.length}, Aa open ${t.openMs} ms, close ${t.closeMs} ms (median of 20, CPU x4), errors ${errors.length}`);
console.log('Video:', video);
const pass = failed.length === 0 && errors.length === 0 && idle.efp === 0 && idle.timers.length === 0;
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
