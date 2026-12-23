// Fonts, on both targets: real weights (not faked), Latin and Vietnamese glyphs for
// every font, "X default", and a late answer for an old font must not win.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath, launch, open, root } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos-fonts');
const FONTS = ['Lexend Deca', 'Plus Jakarta Sans', 'Manrope', 'Tilt Neon', 'Alata', 'Zalando Sans', 'Geologica', 'Readex Pro', 'Literata'];
const ONE_WEIGHT = ['Tilt Neon', 'Alata'];
const checks = {}, info = {};

// 1) Userscript, through the Aa panel.
{
  const browser = await launch();
  const { page, errors, close } = await open(browser, out, { viewport: { width: 1440, height: 900 } });
  await page.click('#xab-fab');
  const state = () => page.evaluate(() => ({
    faces: [...document.fonts].map((f) => f.family.replace(/["']/g, '') + ' ' + f.weight + ' ' + f.status),
    fam: getComputedStyle(document.querySelector('[data-testid="tweetText"]')).fontFamily,
    status: document.getElementById('xab-font-status').textContent,
  }));
  const bad = [];
  for (const f of FONTS) {
    await page.selectOption('#xab-font', f);
    await page.waitForFunction((f) => document.getElementById('xab-font-status').textContent.includes(': ' + f), f, { timeout: 20000 }).catch(() => {});
    const s = await state(), mine = s.faces.filter((x) => x.startsWith(f + ' '));
    if (mine.length !== 3 || !mine.every((x) => x.endsWith('loaded')) || (!ONE_WEIGHT.includes(f) && !mine.every((x) => /\d+ \d+ loaded$/.test(x)))) bad.push([f, mine, s.status]);
  }
  info.userscript = bad; checks.userscriptWeights = bad.length === 0;
  await page.selectOption('#xab-font', '', { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400);
  const s = await state(); info.xDefault = s.fam;
  checks.xDefault = !FONTS.some((f) => s.fam.includes(f)) && s.status === '';
  await page.fill('#xab-size', '22'); await page.locator('#xab-size').dispatchEvent('input'); await page.waitForTimeout(300);
  checks.sizeWithXDefault = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="tweetText"]')).fontSize) === '22px';
  checks.noErrors = errors.length === 0; info.errors = errors;
  info.video = await close(); await browser.close();
}

// 2) The built extension (dist/): what its background worker puts in the page.
{
  const dist = process.env.DIST || path.join(root, 'dist'); // DIST=<folder>: another build
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-font-')), {
    headless: false, executablePath: chromePath(),
    args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } },
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await ctx.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8') }));
  const page = await ctx.newPage(); await page.goto('https://x.com/home');
  await page.waitForSelector('[data-fc-host] article', { timeout: 10000 });
  const set = (v) => sw.evaluate((v) => chrome.storage.local.set(v), v);
  const css = () => page.evaluate(() => { const t = (document.getElementById('fc-x-font') || {}).textContent || ''; const b = t.match(/@font-face\s*\{[^}]*\}/g) || []; return { fam: (/font-family:\s*'([^']+)/.exec(t) || [])[1], n: b.length, inlined: b.filter((x) => /url\(data:font\/woff2/.test(x)).length, latin: b.some((x) => /U\+0+-0*FF/i.test(x)), viet: b.some((x) => /U\+1EA0-1EF9/i.test(x)) }; });
  const bad = [];
  for (const f of FONTS) {
    await set({ fontFamily: f });
    let c; for (let i = 0; i < 60; i++) { c = await css(); if (c.fam === f) break; await page.waitForTimeout(250); }
    if (c.fam !== f || c.n !== 3 || c.inlined !== 3 || !c.latin || !c.viet) bad.push([f, c]);
  }
  info.extension = bad; checks.extensionGlyphs = bad.length === 0;
  // Real weights change the text width; a faked bold of these fonts does not come from the file.
  const width = async (w) => { await set({ fontFamily: 'Geologica', fontWeight: w }); await page.waitForTimeout(900); return page.evaluate(async (w) => { await document.fonts.load(w + ' 16px Geologica', 'Tiếng Việt'); const e = document.createElement('span'); e.textContent = 'Tiếng Việt ẩn quảng cáo'; e.style.cssText = 'position:absolute;white-space:nowrap;font-size:40px;font-weight:' + w; document.body.append(e); const r = e.getBoundingClientRect().width; e.remove(); return Math.round(r); }, w); };
  info.widths = [await width(300), await width(400), await width(700)];
  checks.realWeights = info.widths[0] < info.widths[1] && info.widths[1] < info.widths[2];
  await set({ fontFamily: 'Literata' }); await set({ fontFamily: 'Alata' }); await page.waitForTimeout(3000);
  info.last = (await css()).fam; checks.lastChoiceWins = info.last === 'Alata';
  const v = page.video(); await ctx.close(); info.extVideo = await v.path();
}
console.log(JSON.stringify(info, null, 1)); console.log(checks);
const pass = Object.values(checks).every(Boolean);
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
