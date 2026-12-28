// A/B of builds on the fixture, CPU x4, taking turns so a busy machine hits all alike:
//   node test/ab-speed.mjs old=<file.user.js> new=<file.user.js>     RUNS=5 PAD=200 LINES=1
// grid = ms from navigation to the end of the first frame that shows the grid.
// ours = ms per second in our script while scrolling, native calls and layout it forces included.
// SETTLE=1: the page lays out its own padding first, as X does with its posts; else the first
// read of ours is billed for it. For telling whose cost it is, not the official number.
// main = ms per second of ALL main-thread work: shows cost that only moved out of our script.
import fs from 'node:fs';
import { launch } from './grid-harness.mjs';
import path from 'node:path';
import { root } from './grid-harness.mjs';

const PAD = +process.env.PAD || 200, RUNS = +process.env.RUNS || 5;
const builds = process.argv.slice(2).map((a) => { const i = a.indexOf('='); return { name: a.slice(0, i), src: fs.readFileSync(a.slice(i + 1), 'utf8'), rows: [] }; });
const html = fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8');
const pad = `window.__lag = { boot: 300, api: 100 };
if (window.top === window) { new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
  if (n.nodeType !== 1 || !n.matches('[data-testid="cellInnerDiv"]')) return;
  const c = n.querySelector('.content'); if (!c) return;
  const box = document.createElement('div'); box.style.cssText = 'height:20px;overflow:hidden';
  box.innerHTML = '<div><span><i></i></span></div>'.repeat(${PAD} / 3 | 0); c.append(box);${process.env.SETTLE ? ' n.offsetHeight;' : ''}
}))).observe(document, { childList: true, subtree: true });
const after = (f) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => f(performance.now()); c.port2.postMessage(0); });
(function look() {
  const html = document.documentElement, card = document.querySelector('[data-testid="cellInnerDiv"] article');
  if (card && !window.__posts) { window.__posts = 1; after((t) => { window.__posts = t; }); }
  if (card && html.classList.contains('fc-multi') && card.closest('[data-testid="cellInnerDiv"]').style.getPropertyValue('--fc-x')) return after((t) => { window.__grid = t; });
  requestAnimationFrame(look);
})(); }`;
const browser = await launch();
async function run(b) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { window.GM_xmlhttpRequest = (d) => setTimeout(() => d.onerror && d.onerror(), 50); });
  await ctx.addInitScript(pad); await ctx.addInitScript(b.src);
  await ctx.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page), scripts = [];
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto('https://x.com/home'); await page.waitForFunction(() => window.__grid > 0);
  const r = await page.evaluate(() => ({ grid: window.__grid, posts: window.__posts }));
  await page.waitForTimeout(3500);
  cdp.on('Debugger.scriptParsed', (s) => scripts.push(s)); await cdp.send('Debugger.enable');
  const ours = new Set();
  for (const s of scripts) if (s.length > 40000 && (await cdp.send('Debugger.getScriptSource', { scriptId: s.scriptId })).scriptSource.includes('fc-dialog-frame')) ours.add(s.scriptId);
  await cdp.send('Debugger.disable'); await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  const met = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  await page.mouse.move(700, 450);
  const m0 = await met(); await cdp.send('Profiler.start'); const t0 = Date.now();
  for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(30); }
  const wall = Date.now() - t0, { profile } = await cdp.send('Profiler.stop'), m1 = await met();
  const by = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map(); let ms = 0; const lines = {};
  profile.nodes.forEach((n) => (n.children || []).forEach((c) => up.set(c, n.id)));
  profile.samples.forEach((s, i) => { for (let k = s; k; k = up.get(k)) if (ours.has(by.get(k).callFrame.scriptId)) { ms += profile.timeDeltas[i] / 1000; break; } });
  if (process.env.LINES) profile.nodes.filter((n) => ours.has(n.callFrame.scriptId)).forEach((n) => (n.positionTicks || []).forEach((p) => { lines[p.line] = (lines[p.line] || 0) + p.ticks; }));
  const per = (k) => (m1[k] - m0[k]) * 1e6 / wall;
  Object.assign(r, { ours: ms / wall * 1000, main: per('TaskDuration'), layout: per('LayoutDuration'), style: per('RecalcStyleDuration'), layouts: per('LayoutCount') / 1000, y: await page.evaluate(() => scrollY) });
  await ctx.close();
  return { r, lines, wall };
}
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (let i = 0; i < RUNS; i++) for (const b of i % 2 ? [...builds].reverse() : builds) { const x = await run(b); b.rows.push(x.r); b.lines = x.lines; }
await browser.close();
for (const b of builds) {
  console.log(b.name, `PAD=${PAD} runs=${RUNS}`, Object.keys(b.rows[0]).map((k) => `${k} ${med(b.rows.map((r) => r[k])).toFixed(1)}`).join('  '), ' ours:', b.rows.map((r) => r.ours.toFixed(0)).join(','), ' grid:', b.rows.map((r) => r.grid.toFixed(0)).join(','));
  if (process.env.LINES) { const src = b.src.split('\n'); Object.entries(b.lines).sort((a, c) => c[1] - a[1]).slice(0, 22).forEach(([l, n]) => console.log(`   ${n} ${l}: ${(src[l - 2] || '').trim().slice(0, 130)}`)); }
}
