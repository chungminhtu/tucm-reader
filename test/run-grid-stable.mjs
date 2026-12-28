// The grid only redoes what changed (v1.2.84): does it stay right? CPU x4, heavy posts, real wheel,
// down and back up twice, then posts that grow, shrink, get hidden and get replaced. Every step as painted:
// no overlap, no hole, and no post on screen that moves against the page or changes column.
// USERSCRIPT=<file> runs another build.
import path from 'node:path';
import { launch, lookPainted, open, root } from './grid-harness.mjs';

const PAD = +process.env.PAD || 200;
const init = `if (window.top === window) new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
  if (n.nodeType !== 1 || !n.matches('[data-testid="cellInnerDiv"]')) return;
  const c = n.querySelector('.content'); if (!c) return;
  const box = document.createElement('div'); box.style.cssText = 'height:20px;overflow:hidden';
  box.innerHTML = '<div><span><i></i></span></div>'.repeat(${PAD} / 3 | 0); c.append(box);
}))).observe(document, { childList: true, subtree: true });`;
const browser = await launch(); let ok = true;
for (const [name, device] of Object.entries({ desktop: { viewport: { width: 1440, height: 900 } }, tablet: { viewport: { width: 1000, height: 800 } } })) {
  const t = await open(browser, path.join(root, 'artifacts/videos'), device, init), p = t.page;
  await p.waitForTimeout(1500); // fonts
  const cdp = await p.context().newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Each painted frame: where every post on screen is, on the page and across.
  await p.evaluate(() => {
    window.__jumps = []; window.__frames = 0; let last = new Map();
    const look = () => {
      const now = new Map(), host = document.querySelector('[data-fc-host]'); if (!host) return;
      const H = host.getBoundingClientRect();
      for (const c of host.children) { const b = c.querySelector('article') && c.firstElementChild; if (!b) continue; const r = b.getBoundingClientRect(); if (r.height > 2 && r.bottom > 0 && r.top < innerHeight) now.set(c.__it.id, [Math.round(r.left), r.top - H.top, r.top]); }
      now.forEach((v, id) => { const o = last.get(id); if (o && (o[0] !== v[0] || Math.abs(o[1] - v[1]) > 1.5)) window.__jumps.push([id, v[0] - o[0], Math.round(v[1] - o[1])]); });
      last = now; window.__frames++;
    };
    (function loop() { requestAnimationFrame(() => { const o = new ResizeObserver(() => { o.disconnect(); look(); }); o.observe(document.body); loop(); }); })();
  });
  const r = { hole: 0, overlaps: 0, steps: 0 }, gap = 10;
  const check = async (at) => { const s = await lookPainted(p); r.steps++; r.overlaps += s.overlaps; if (s.gap > r.hole) { r.hole = s.gap; r.at = at; } };
  await p.mouse.move(500, 400);
  for (const [n, d] of [[60, 300], [60, -300], [40, 500], [40, -500]]) for (let i = 0; i < n; i++) { await p.mouse.wheel(0, d); await p.waitForTimeout(30); await check(`${d} ${i}`); }
  r.sideways = await p.evaluate(() => window.__jumps.filter((j) => j[1]).length);
  r.moved = await p.evaluate(() => window.__jumps.filter((j) => !j[1]).length);
  r.frames = await p.evaluate(() => window.__frames);
  // Cards kept at their old height come back filled at different times: none may stay kept.
  await p.evaluate(() => { window.__late = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
    if (n.nodeType !== 1 || !n.matches('[data-testid="cellInnerDiv"]') || !n.querySelector('.content')) return;
    const t = n.querySelector('[data-testid="tweetText"]'), s = t.textContent; t.textContent = s.slice(0, 5); // for good: shorter than before
  }))); window.__late.observe(document.querySelector('[data-fc-host]'), { childList: true }); });
  await p.evaluate(() => scrollTo(0, 9000)); await p.waitForTimeout(1500);
  for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, -600); await p.waitForTimeout(120); }
  r.kept = await p.evaluate(() => document.querySelectorAll('[data-fc-filling]').length);
  await p.waitForTimeout(1500); r.stuck = await p.evaluate(() => document.querySelectorAll('[data-fc-filling]').length);
  await check('after the holds');
  // Width and heights change together, and the layout button while X moves its cells.
  for (const w of [900, device.viewport.width]) { await p.setViewportSize({ width: w, height: device.viewport.height }); await p.waitForTimeout(400); await check('width ' + w); }
  const rows = () => p.evaluate(() => { const c = document.querySelector('[data-fc-host] > *'); c.style.transform = c.style.transform.replace('px', '.0px'); document.getElementById('fc-layout').click(); return [...document.querySelectorAll('[data-fc-host] > *')].map((c) => c.style.getPropertyValue('--fc-y')).join(); });
  const a = await rows(), b = await rows(); r.toggles = a !== b; await p.waitForTimeout(200); await check('layout');
  await p.evaluate(() => window.__late.disconnect());
  // X changes posts in place.
  await p.mouse.wheel(0, 3000); await p.waitForTimeout(1500);
  const acts = {
    grow: (c) => { const d = document.createElement('div'); d.className = 'extra'; d.style.height = '180px'; c.querySelector('.content').append(d); },
    shrink: (c) => c.querySelector('.extra').remove(),
    hide: (c) => c.setAttribute('data-xab-hidden', '1'),
    show: (c) => c.removeAttribute('data-xab-hidden'),
    replace: (c) => { const n = c.firstElementChild.cloneNode(true); n.querySelector('.content').append(Object.assign(document.createElement('p'), { textContent: 'new' })); c.replaceChildren(n); },
    growNew: (c) => { c.querySelector('.content').lastElementChild.style.height = '200px'; }, // its content box is watched again
    style: (c) => { const v = c.style.transform; c.setAttribute('style', 'position: absolute; width: 100%;'); c.style.transform = v; }, // our variables are gone
  };
  for (const [k, f] of Object.entries(acts)) {
    await p.evaluate(`(() => { const c = window.__c ||= [...document.querySelectorAll('[data-fc-host] > *')].find((c) => { const a = c.querySelector('article'); return a && !c.hasAttribute('data-xab-hidden') && a.getBoundingClientRect().top > 100; }); (${f})(c); })()`);
    await check(k); await p.waitForTimeout(150); await check(k);
  }
  r.inherits = await p.evaluate(() => getComputedStyle(window.__c.querySelector('article')).getPropertyValue('--fc-y') !== '');
  r.pass = !r.overlaps && r.hole <= gap + 4 && !r.sideways && !r.inherits && r.kept > 0 && !r.stuck && r.toggles && !t.errors.length;
  r.video = await t.close(); ok &&= r.pass; console.log(r.pass ? 'ok  ' : 'FAIL', name, JSON.stringify(r), t.errors.slice(0, 2).join(' | '));
}
await browser.close(); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
