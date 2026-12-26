// Gaps of the grid on phone, foldable and tablet (touch: 4px both ways, slim padding) and on
// desktop (10px, as X pads it); no overlap and no hole while flinging down and back up.
// USERSCRIPT=<file> runs another build, SHOTS=<tag> names the screenshots.
import path from 'node:path';
import { launch, lookPainted, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos-gaps'), tag = process.env.SHOTS || 'after';
const touch = (width, height) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const SIZES = { phone2: [touch(390, 844), 2], foldClosed: [touch(344, 882), 2], fold2: [touch(847, 920), 2], fold3: [touch(847, 920), 3], tablet: [touch(1280, 800)], desktop: [{ viewport: { width: 1440, height: 900 } }], lateFont: [{ viewport: { width: 1440, height: 900 } }] };
// lateFont: the reading font arrives while the first cards are scrolled away.
const LATE = 'const g = window.GM_xmlhttpRequest; window.GM_xmlhttpRequest = (d) => setTimeout(() => g(d), d.responseType === "text" ? 2000 : 0);';
const measure = () => {
  const h = document.querySelector('[data-fc-host]'), H = h.getBoundingClientRect(), by = {}, vert = new Set();
  const v = [...h.children].filter((c) => c.querySelector('article') && !c.hasAttribute('data-xab-hidden')).map((c) => ({ c, r: c.firstElementChild.getBoundingClientRect() })).filter((o) => o.r.height > 2);
  v.forEach((o) => (by[Math.round(o.r.left)] ??= []).push(o));
  const xs = Object.keys(by).map(Number).sort((a, b) => a - b), w = v[0].r.width;
  for (const x of xs) by[x].sort((a, b) => a.r.top - b.r.top).forEach((o, i) => { const n = by[x][i + 1]; if (n && !n.c.hasAttribute('data-joined')) vert.add(Math.round(n.r.top - o.r.bottom)); });
  const s = getComputedStyle(v[0].c.querySelector('article')), like = v[0].c.querySelector('[data-testid="like"]').getBoundingClientRect(), t = getComputedStyle(v[0].c.querySelector('[data-testid="tweetText"]'));
  return { cols: xs.length, across: [...new Set(xs.slice(1).map((x, i) => Math.round(x - xs[i] - w)))], down: [...vert], edge: [Math.round(xs[0] - H.left), Math.round(H.right - xs.at(-1) - w)], side: s.paddingLeft, under: Math.round(v[0].r.bottom - like.bottom), like: Math.round(like.height), font: t.fontSize };
};
const browser = await launch(); let ok = true;
for (const [name, [device, cols]] of Object.entries(SIZES)) {
  const t = await open(browser, out, device, cols ? `localStorage.setItem('xab-chrome-store-v1', JSON.stringify({ xColsMobile: ${cols}, xColsTablet: ${cols} }));` : name === 'lateFont' ? LATE : ''), p = t.page;
  const r = { start: await p.evaluate(measure) }, gap = device.hasTouch ? 4 : 10;
  await p.screenshot({ path: path.join(root, `artifacts/gaps-${name}-${tag}.png`) });
  r.hole = r.overlaps = 0;
  for (const dir of [1, -1]) for (let i = 0; i < 20; i++) { // about 14000px a second
    await p.evaluate((d) => scrollBy(0, d), dir * 700); await p.waitForTimeout(50);
    const s = await lookPainted(p); r.overlaps += s.overlaps;
    if (s.gap > r.hole) { r.hole = s.gap; r.at = `${dir > 0 ? 'down' : 'up'} ${i}`; }
  }
  await p.waitForTimeout(1300); r.end = await p.evaluate(measure);
  const fits = (m) => m.across.join() === String(gap) && m.down.join() === String(gap) && m.edge.every((e) => e <= 1) && m.side === (gap === 4 ? '8px' : '16px') && m.under <= (gap === 4 ? 8 : 14) && m.like >= 20 && m.font === '16px';
  r.pass = fits(r.start) && fits(r.end) && r.overlaps === 0 && r.hole <= gap + 4 && !t.errors.length; // lookPainted() steps by 4px
  r.video = await t.close(); ok &&= r.pass; console.log(r.pass ? 'ok  ' : 'FAIL', name, JSON.stringify(r));
}
await browser.close(); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1);
