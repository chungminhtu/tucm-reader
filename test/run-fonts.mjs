// Fonts, on both targets: real weights (not faked), Latin and Vietnamese glyphs for
// every font, "X default", and a late answer for an old font must not win.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath, launch, open, root, tapFab } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos-fonts');
const FONTS = ['Lexend Deca', 'Plus Jakarta Sans', 'Manrope', 'Tilt Neon', 'Alata', 'Zalando Sans', 'Geologica', 'Readex Pro', 'Literata'];
const ONE_WEIGHT = ['Tilt Neon', 'Alata'];
const checks = {}, info = {};

// 1) Userscript, through the Aa panel.
{
  const browser = await launch();
  const { page, errors, close } = await open(browser, out, { viewport: { width: 1440, height: 900 } }, "window.GM_registerMenuCommand = (n, fn) => { window.__gmCalls = (window.__gmCalls || 0) + 1; window.__gmFn = fn; };");
  await tapFab(page, 'xab-fab');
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


// 1a) A browser that gives the script no GM_ function at all, and no way to Google: every font still loads.
{
  const browser = await launch();
  const { page, close } = await open(browser, out, { viewport: { width: 1280, height: 900 } }, "for (const k of ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM']) { try { delete window[k]; } catch (_) {} Object.defineProperty(window, k, { get: () => undefined, set() {} }); }");
  const asked = []; await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => { asked.push(r.request().url()); return r.abort(); });
  await tapFab(page, 'xab-fab');
  const bad = [];
  for (const f of [...FONTS, 'Bookerly']) {
    const real = f === 'Bookerly' ? 'Literata' : f;
    await page.selectOption('#xab-font', f);
    await page.waitForFunction((f) => [...document.fonts].filter((x) => x.family.replace(/["']/g, '') === f && x.status === 'loaded').length === 3, real, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(100);
    const s = await page.evaluate(() => ({ text: document.getElementById('xab-font-status').textContent, gm: typeof GM_xmlhttpRequest, fam: getComputedStyle(document.querySelector('[data-testid="tweetText"]')).fontFamily }));
    if (/Lỗi|error/i.test(s.text) || s.gm !== 'undefined' || !s.fam.includes(f)) bad.push([f, s]);
  }
  info.noGM = bad; checks.fontsWithoutGM = bad.length === 0 && asked.length === 0;
  info.videoNoGM = await close(); await browser.close();
}

// 1b) Userscript panel builds once: open/close 3 times, one menu command, one fab/panel,
//     and a value changed in storage while closed shows on reopen.
{
  const browser = await launch();
  const { page, close } = await open(browser, out, { viewport: { width: 1440, height: 900 } }, "window.GM_registerMenuCommand = (n, fn) => { window.__gmCalls = (window.__gmCalls || 0) + 1; window.__gmFn = fn; };");
  await page.waitForSelector('#xab-fab', { state: 'attached' });
  for (let i = 0; i < 3; i++) { await tapFab(page, 'xab-fab'); await page.waitForTimeout(300); await tapFab(page, 'xab-fab'); await page.waitForTimeout(300); }
  await page.evaluate(() => localStorage.setItem('xab-chrome-store-v1', JSON.stringify({ fontSize: 24 })));
  await page.waitForTimeout(300);
  await tapFab(page, 'xab-fab'); await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ calls: window.__gmCalls, fabs: document.querySelectorAll('#xab-fab').length, panels: document.querySelectorAll('#xab-panel').length, size: document.getElementById('xab-size').value }));
  info.panelBuildOnce = r;
  checks.panelBuildOnce = r.calls === 1 && r.fabs === 1 && r.panels === 1 && r.size === '24';
  info.videoBuildOnce = await close(); await browser.close();
}

// 2) The built extension (dist/): what its background worker puts in the page.
{
  const dist = process.env.DIST || path.join(root, 'dist'); // DIST=<folder>: another build
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-font-')), {
    headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
    viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } },
  });
  await ctx.route('https://x.com/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(root, 'test/x-fixture.html'), 'utf8') }));
  const page = await ctx.newPage();
  // Newer Chrome dropped --load-extension: load the unpacked build through CDP, as run-frame.mjs does.
  const cdp = await ctx.browser()?.newBrowserCDPSession() ?? await ctx.newCDPSession(page);
  await cdp.send('Extensions.loadUnpacked', { path: dist });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await page.goto('https://x.com/home');
  await page.waitForSelector('[data-fc-host] article', { timeout: 10000 });
  const set = (v) => sw.evaluate((v) => chrome.storage.local.set(v), v);
  const css = () => page.evaluate(() => { const t = (document.getElementById('fc-x-font') || {}).textContent || ''; const b = t.match(/@font-face\s*\{[^}]*\}/g) || []; return { fam: (/font-family:\s*'([^']+)/.exec(t) || [])[1], n: b.length, inlined: b.filter((x) => /url\(data:font\/woff2/.test(x)).length, latin: b.some((x) => /U\+0+-0*FF/i.test(x)), viet: b.some((x) => /U\+1EA0-1EF9/i.test(x)) }; });
  // Panel saves only the changed key: store out-of-range weight / letter spacing, change only size.
  await set({ fontWeight: 800, letterSpacing: 3, fontSize: 16 });
  await page.reload(); await page.waitForTimeout(2000);
  await page.waitForSelector('#xab-fab', { timeout: 10000, state: 'attached' });
  await tapFab(page, 'xab-fab'); await page.waitForTimeout(300);
  await page.fill('#xab-size', '20'); await page.locator('#xab-size').dispatchEvent('input'); await page.waitForTimeout(400);
  const stored = await sw.evaluate(() => chrome.storage.local.get(['fontWeight', 'letterSpacing', 'fontSize']));
  info.panelOnlyKey = stored;
  checks.panelOnlyKey = stored.fontWeight === 800 && stored.letterSpacing === 3 && stored.fontSize === 20;
  await tapFab(page, 'xab-fab'); await page.waitForTimeout(300); // close again for the next panel test
  // Aa panel in the extension (real chrome.storage): change every control, check computed style, then reload.
  await page.waitForSelector('#xab-fab', { timeout: 10000, state: 'attached' });
  await tapFab(page, 'xab-fab');
  const computed = () => page.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-testid="tweetText"]')); return { fam: c.fontFamily, size: c.fontSize, weight: c.fontWeight, lh: c.lineHeight, ls: c.letterSpacing }; });
  const panelSet = async (id, v, type) => { if (type === 'select') await page.selectOption(id, v); else { await page.fill(id, String(v)); await page.locator(id).dispatchEvent('input'); } await page.waitForTimeout(300); };
  await panelSet('#xab-font', 'Geologica', 'select');
  for (let i = 0; i < 40; i++) { if ((await css()).fam === 'Geologica') break; await page.waitForTimeout(250); }
  await panelSet('#xab-size', 20); await panelSet('#xab-weight', '700', 'select'); await panelSet('#xab-lh', 1.8); await panelSet('#xab-ls', 1.2);
  const afterPanel = await computed();
  await page.reload(); await page.waitForTimeout(2500);
  const afterReload = await computed();
  info.panel = { afterPanel, afterReload };
  checks.panel = /Geologica/.test(afterPanel.fam) && afterPanel.size === '20px' && afterPanel.weight === '700' && afterPanel.lh === '36px' && afterPanel.ls === '1.2px'
    && /Geologica/.test(afterReload.fam) && afterReload.size === '20px' && afterReload.weight === '700' && afterReload.lh === '36px' && afterReload.ls === '1.2px';

  // The extension updates itself: its panel shows the version and no link to the script.
  const last = await page.evaluate(() => ({ version: document.getElementById('xab-version').textContent, link: !!document.getElementById('xab-update') }));
  info.extVersion = last; checks.extVersion = last.version === 'v' + JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8')).version && !last.link;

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
