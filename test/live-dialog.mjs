// Diagnostic: click a post's text on real x.com, report why dialog did / did not open.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromePath } from './grid-harness.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = process.env.X_PROFILE || path.join(os.homedir(), '.cache/tucm-x-profile');
const ctx = await chromium.launchPersistentContext(PROFILE, {
  headless: true, executablePath: chromePath(),
  ignoreDefaultArgs: ['--use-mock-keychain', '--disable-extensions'],
  args: ['--disable-extensions-except=' + path.join(root, 'dist'), '--load-extension=' + path.join(root, 'dist')],
  viewport: { width: 1440, height: 900 },
});
const page = ctx.pages()[0] || await ctx.newPage();
await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="tweetText"]', { timeout: 40000 }).catch(() => {});
await page.waitForTimeout(2500);
const diag = await page.evaluate(() => {
  const el = [...document.querySelectorAll('[data-testid="tweetText"]')].find(x => { const y = x.getBoundingClientRect().top; return y > 100 && y < 700; });
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  const a = el.closest('a[href]');
  const post = el.closest('[data-testid="cellInnerDiv"] article');
  const time = post?.querySelector('a[href*="/status/"] time');
  return {
    found: true, x: r.left + 4, y: r.top + 4, width: innerWidth, fcRead: document.documentElement.classList.contains('fc-read'),
    closestA: a ? a.href : null, timeHref: time?.closest('a')?.href ?? null,
    own: el.closest('button, [role="button"], [role="group"], [role="link"], [role="menuitem"], input, video, [data-testid="tweetPhoto"], [data-testid="videoPlayer"]')?.getAttribute('data-testid') ?? el.closest('button, [role="button"], [role="group"], [role="link"], [role="menuitem"], input, video, [data-testid="tweetPhoto"], [data-testid="videoPlayer"]')?.tagName ?? null,
    articleTestid: post?.getAttribute('data-testid') ?? null,
    allAInPost: post ? [...post.querySelectorAll('a[href]')].map(x => x.getAttribute('href')).slice(0, 6) : [],
  };
});
console.log('diag', JSON.stringify(diag, null, 1));
if (diag.found) {
  await page.mouse.click(diag.x, diag.y);
  await page.waitForTimeout(2000);
  console.log('after', await page.evaluate(() => JSON.stringify({ path: location.pathname, dialog: !!document.querySelector('#fc-dialog[open]'), frames: [...document.querySelectorAll('iframe')].map(f => f.src) })));
}
await ctx.close();
