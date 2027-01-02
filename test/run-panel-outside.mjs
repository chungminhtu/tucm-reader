// Aa panel closes on a click outside; stays open for clicks/drags inside and the menu command.
import fs from 'node:fs';
import path from 'node:path';
import { launch, open, root, tapFab } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos');
const checks = {};
const browser = await launch();
const { page, close } = await open(browser, out, { viewport: { width: 1440, height: 900 } }, "window.GM_registerMenuCommand = (n, fn) => { window.__gmFn = fn; };");
await page.waitForSelector('#xab-fab', { state: 'attached' });
const shown = () => page.evaluate(() => getComputedStyle(document.getElementById('xab-panel')).display !== 'none');
const openIt = async () => { if (!(await shown())) { await tapFab(page, 'xab-fab'); await page.waitForTimeout(300); } };
await openIt();
await page.click('#xab-font', { force: true }).catch(() => {}); await page.waitForTimeout(200);
checks.insideStaysOpen = await shown();
const sb = await page.locator('#xab-size').boundingBox();
await page.mouse.move(sb.x + 5, sb.y + sb.height / 2); await page.mouse.down(); await page.mouse.move(5, 5); await page.mouse.up(); await page.waitForTimeout(300);
checks.dragReleaseOutsideStaysOpen = await shown();
await page.mouse.click(5, 5); await page.waitForTimeout(300);
checks.outsideCloses = !(await shown());
await page.mouse.click(5, 5); await page.waitForTimeout(300);
checks.closedClickNoReopen = !(await shown());
await tapFab(page, 'xab-fab'); await page.waitForTimeout(300);
await tapFab(page, 'xab-fab'); await page.waitForTimeout(600);
checks.fabToggleCloses = !(await shown());
await page.evaluate(() => window.__gmFn()); await page.waitForTimeout(600);
checks.menuCommandOpensAndStays = await shown();
await page.mouse.click(5, 5); await page.waitForTimeout(300);
checks.outsideClosesAgain = !(await shown());
await close();
// The last row: the running version and the link that installs the newest script, whole and tappable on every
// screen, also when the browser gives the script no GM_ function; the link opens the GitHub release's file.
const want = 'v' + JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const LINK = 'https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js';
const noGM = "for (const k of ['GM_xmlhttpRequest', 'GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM']) { try { delete window[k]; } catch (_) {} Object.defineProperty(window, k, { get: () => undefined, set() {} }); }";
for (const [name, viewport, locale] of [['phone', { width: 360, height: 740 }, 'vi-VN'], ['tablet', { width: 1280, height: 800 }, 'vi-VN'], ['landscape', { width: 740, height: 360 }, 'en-US']]) {
  const t = await open(browser, out, { viewport, locale, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, noGM);
  await t.page.context().route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/plain', body: 'script' }));
  await t.page.waitForSelector('#xab-fab', { state: 'attached' }); await tapFab(t.page, 'xab-fab'); await t.page.waitForTimeout(400);
  await t.page.locator('#xab-update').scrollIntoViewIfNeeded();
  const row = await t.page.evaluate(() => { const p = document.getElementById('xab-panel').getBoundingClientRect(), u = document.getElementById('xab-update'), b = u.getBoundingClientRect(), v = document.getElementById('xab-version'), c = v.getBoundingClientRect(); return { text: v.textContent, href: u.href, inside: b.left >= p.left && b.right <= p.right && c.left >= p.left && b.bottom <= p.bottom, oneRow: Math.abs((b.top + b.bottom) - (c.top + c.bottom)) < 6, hit: document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === u }; });
  await t.page.screenshot({ path: path.join(root, 'artifacts', `panel-version-${name}.png`) });
  const [popup] = await Promise.all([t.page.context().waitForEvent('page', { timeout: 5000 }), t.page.tap('#xab-update')]).catch(() => [null]);
  if (popup) await popup.waitForLoadState().catch(() => {});
  checks['version_' + name] = row.text === want && row.href === LINK && row.inside && row.oneRow && row.hit && popup?.url() === LINK;
  if (!checks['version_' + name]) console.log(name, row, popup?.url());
  await t.close();
}
await browser.close();
console.log(checks);
const pass = Object.values(checks).every(Boolean);
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
