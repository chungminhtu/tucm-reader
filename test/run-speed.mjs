// Speed of what the reader feels, at CPU x4 on posts as heavy as X's (PAD extra nodes each):
// open and close the post dialog, layout switch, leave and come back, and our own script time
// while the page is quiet or while X changes something 20 times a second.
// Fixture numbers, NOT x.com's. USERSCRIPT=<file> measures another build. PROFILE=1 lists functions.
import path from 'node:path';
import { launch, open, root } from './grid-harness.mjs';

const PAD = +process.env.PAD || 200, N = 20; // PAD=1000: about 45,000 nodes
const browser = await launch();
const init = `window.__lag = { boot: 300, api: 100 };
if (window.top === window) new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
  if (n.nodeType !== 1 || !n.matches('[data-testid="cellInnerDiv"]')) return;
  const c = n.querySelector('.content'); if (!c) return;
  const box = document.createElement('div'); box.style.cssText = 'height:20px;overflow:hidden';
  box.innerHTML = '<div><span><i></i></span></div>'.repeat(${PAD} / 3 | 0); c.append(box);
}))).observe(document, { childList: true, subtree: true });`;
const { page, errors, close } = await open(browser, path.join(root, 'artifacts/videos'), { viewport: { width: 1440, height: 900 } }, init);
await page.waitForTimeout(3500); // the frame gets ready
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await page.evaluate(() => {
  // From the press to the end of the frame that shows its result.
  window.__paint = 0;
  window.addEventListener('pointerup', (e) => { const t0 = e.timeStamp; window.__paint = 0; requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => { window.__paint = performance.now() - t0; }; c.port2.postMessage(0); }); }, true);
});
const stat = (a) => { a = [...a].sort((x, y) => x - y); return { median: +a[a.length >> 1].toFixed(1), p95: +a[Math.min(a.length - 1, Math.floor(a.length * 0.95))].toFixed(1) }; };
// Milliseconds spent in OUR code (the injected userscript, page and kept frame), native calls it makes included.
async function profiled(fn) {
  await cdp.send('Profiler.start'); const t0 = Date.now(); await fn(); const wall = Date.now() - t0;
  const { profile } = await cdp.send('Profiler.stop');
  const by = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map(), self = new Map();
  profile.nodes.forEach((n) => (n.children || []).forEach((c) => up.set(c, n.id)));
  profile.samples.forEach((s, i) => self.set(s, (self.get(s) || 0) + profile.timeDeltas[i] / 1000));
  let ms = 0; const total = {};
  for (const [id, t] of self) {
    const seen = new Set(); let ours = false;
    for (let k = id; k; k = up.get(k)) { const f = by.get(k).callFrame; if (ourIds.has(f.scriptId)) { ours = true; seen.add(f.functionName + ':' + (f.lineNumber + 1)); } }
    if (ours) { ms += t; seen.forEach((f) => { total[f] = (total[f] || 0) + t; }); }
  }
  if (process.env.PROFILE) console.log(Object.entries(total).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([f, t]) => `    ${f} ${t.toFixed(1)}`).join('\n'));
  return +(ms / wall * 1000).toFixed(1); // per second
}
// The userscript is the script that holds x-dialog's own code.
const ourIds = new Set(), scripts = [];
cdp.on('Debugger.scriptParsed', (s) => scripts.push(s));
await cdp.send('Debugger.enable');
for (const s of scripts) if (s.length > 40000 && (await cdp.send('Debugger.getScriptSource', { scriptId: s.scriptId })).scriptSource.includes('fc-dialog-frame')) ourIds.add(s.scriptId);
await cdp.send('Debugger.disable');

const res = {};
const press = async (x, y) => { await page.mouse.click(x, y); await page.waitForFunction(() => window.__paint > 0); return page.evaluate(() => window.__paint); };
const spot = (id) => page.evaluate((id) => { const c = [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].find((c) => c.__it.id === id), r = c.querySelector('[data-testid="tweetText"]').getBoundingClientRect(); return [r.left + 6, r.top + 6]; }, id);
const o = [], c = [], again = [];
const cycle = async (id, to) => { to.push(await press(...await spot(id))); await page.waitForTimeout(500); const r = await page.evaluate(() => { const r = document.getElementById('fc-dialog-close').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); c.push(await press(...r)); await page.waitForTimeout(150); };
if (process.env.PROFILE) console.log('  dialog');
await profiled(async () => { for (let i = 0; i < N; i++) { await cycle(i % 2 ? '1001' : '1002', o); } });
for (let i = 0; i < N / 2; i++) await cycle('1002', again);
res.dialogOpen = stat(o); res.dialogOpenAgain = stat(again.slice(1)); res.dialogClose = stat(c);
if (process.env.PROFILE) console.log('  layout');
const lay = []; await profiled(async () => { for (let i = 0; i < N; i++) { lay.push(await page.evaluate(() => { const b = document.getElementById('fc-layout'), t = performance.now(); b.click(); document.body.getBoundingClientRect(); return performance.now() - t; })); await page.waitForTimeout(40); } });
res.layoutSwitch = stat(lay);
if (process.env.PROFILE) console.log('  idle');
res.idleMsPerSec = await profiled(() => page.waitForTimeout(5000));
if (process.env.PROFILE) console.log('  busy');
await page.evaluate(() => { const d = document.createElement('div'); document.getElementById('layers').append(d); window.__busy = setInterval(() => { d.replaceChildren(document.createElement('b')); }, 50); });
res.busyMsPerSec = await profiled(() => page.waitForTimeout(5000));
await page.evaluate(() => clearInterval(window.__busy));
if (process.env.PROFILE) console.log('  scroll');
res.scrollMsPerSec = await profiled(async () => { await page.mouse.move(700, 450); for (let i = 0; i < 60; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(30); } });
res.nodes = await page.evaluate(() => document.querySelectorAll('*').length);
const video = await close(); await browser.close();
for (const [k, v] of Object.entries(res)) console.log(k, JSON.stringify(v));
console.log('errors', errors.length, errors.slice(0, 2).join(' | ')); console.log('our scripts', ourIds.size); console.log('Video:', video);
// Limits with room for a busy machine; 1.2.81 (645) and 1.2.83 (333) fail the scroll one, 1.2.84 is near 85.
const bad = [['dialogOpen', res.dialogOpen.median, 50], ['dialogOpenAgain', res.dialogOpenAgain.median, 50], ['dialogClose', res.dialogClose.median, 50], ['layoutSwitch', res.layoutSwitch.median, 30], ['idleMsPerSec', res.idleMsPerSec, 20], ['busyMsPerSec', res.busyMsPerSec, 20], ['scrollMsPerSec', res.scrollMsPerSec, PAD > 200 ? 500 : 250]].filter(([, v, max]) => !(v <= max));
bad.forEach(([k, v, max]) => console.log('FAIL', k, v, '>', max));
const pass = !bad.length && !errors.length && ourIds.size > 0;
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
