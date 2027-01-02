// Every post in Vietnamese (public/x-dich.js) in the REAL built dist, headless, real-time video, made-up posts at https://x.com/home.
// NOT the real x.com. The model is a mock that fails at times; LIVE=1 asks the owner's model (dang-xem.local).
// One post left untranslated fails the suite.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath, launch, look, open } from './grid-harness.mjs';
import { addModel } from '../scripts/own.mjs';
import { html, root } from './dang-xem-posts.mjs';

const dist = path.join(root, 'dist'), out = path.join(root, 'artifacts/videos'), LIVE = !!process.env.LIVE;
const OWN = LIVE && JSON.parse(fs.readFileSync(path.join(root, 'dang-xem.local'), 'utf8')), MODEL = LIVE ? new URL(OWN.url).host : 'model.test:8000';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), checks = {}, ok = (k, v, seen) => { checks[k] = !!v; if (!v) console.log('FAIL', k, JSON.stringify(seen)?.slice(0, 1500)); };
const SAY = [
  (i) => `We made our engine ${i} times faster.\n\nIt runs on a normal laptop, no GPU needed. <a href="https://t.co/a${i}"><span>https://</span>github.com/mau/engine${i}</a>`,
  (i) => `这个开源项目太厉害了，${i} 分钟就能装好，完全免费。`,
  (i) => `8.88GBまで圧縮した${i}BのLLMが、高い性能を維持。`,
  (i) => `이 모델은 ${i}배 더 빠릅니다. 꼭 써 보세요.`,
  (i) => `Новая модель работает в ${i} раза быстрее на ноутбуке.`,
  (i) => `Este modelo es ${i} veces más rápido y funciona sin conexión.`,
  (i) => `@ban_mau量化卷到这份上，本地党有福了，速度快了${i}倍`,
  (i) => `Thanks @ban_mau for test ${i} #opensource`,
];
const POSTS = Array.from({ length: 70 }, (_, i) => i % 10 === 9
  ? ['Lan Phạm', 'lanpham_mau', `Sáng nay trời Đà Lạt đẹp quá, cả nhà đi dạo ${i} vòng quanh hồ.`]
  : ['Người mẫu ' + i, 'mau_' + i, SAY[i % SAY.length](i + 2), { ...(i % 6 === 1 ? { quote: `The quoted post number ${i} says it is ready today.` } : {}), ...(i % 8 === 2 ? { card: `Read the full report number ${i} here` } : {}) }]);
const body = html(POSTS), model = { asked: 0, failed: 0 };
const vi = (t) => t.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu, ' đã dịch ').replace(/\S+/g, (w) => /[@#/\d]/.test(w) ? w.replace(/\p{Script=Hangul}+/gu, ' lần') : w.replace(/\p{L}+/gu, 'được'));
async function start(config, video) {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'dich-ext-')), size = { width: 1440, height: 900 }; fs.cpSync(dist, ext, { recursive: true });
  for (const f of ['dang-xem.json', 'ready.json']) fs.rmSync(path.join(ext, f), { force: true });
  if (config) addModel(ext, LIVE ? OWN : { url: `http://${MODEL}/v1/chat/completions`, model: 'mau', gu: 'mẫu' });
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dich-profile-')), { headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'], viewport: size, ...(video ? { recordVideo: { dir: out, size } } : {}) });
  await ctx.addInitScript(() => { window.__long = 5; }); // every fifth post comes cut (public/x-mo-het.js)
  const errors = [], outside = [];
  await ctx.route(/^https?:\/\//, async (r) => {
    const u = new URL(r.request().url());
    if (u.host === MODEL) {
      model.asked++;
      if (LIVE) return r.continue();
      if (model.asked % 7 === 3) { model.failed++; return r.fulfill({ status: 503, body: '' }); } // it must ask again
      await wait(150); const t = /<bai>\n([\s\S]*)\n<\/bai>/.exec(r.request().postDataJSON().messages[0].content)[1];
      return r.fulfill({ json: { choices: [{ message: { content: vi(t) }, finish_reason: 'stop' }] } });
    }
    if (u.host === 'x.com' && r.request().resourceType() === 'document') return r.fulfill({ contentType: 'text/html; charset=utf-8', body });
    if (r.request().serviceWorker() && !/fonts\.g/.test(u.host)) outside.push(u.href);
    return r.abort();
  });
  const page = await ctx.newPage(), cdp = (await ctx.browser()?.newBrowserCDPSession()) ?? await ctx.newCDPSession(page);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('chrome://extensions'); await page.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  await cdp.send('Extensions.loadUnpacked', { path: ext }); await wait(1000);
  await page.goto('https://x.com/home'); await page.waitForSelector('[data-fc-host] article'); await wait(800);
  return { ctx, page, errors, outside };
}
// Every made-up post that X holds now: what the reader sees of each text in it.
const mounted = (page) => page.evaluate((n) => [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].filter((c) => +c.__it.id - 1000 < n && !c.querySelector('[data-xab-hidden]')).flatMap((c) =>
  [...c.querySelectorAll('[data-testid="tweetText"], [data-testid="card.wrapper"] > div:not([data-fc-vi])')].filter((e) => !e.closest('[data-fc-vi]')).map((e, k) => { const box = e.nextElementSibling; return { id: +c.__it.id - 1000, k, raw: e.textContent, hidden: getComputedStyle(e).display === 'none', vi: box?.matches('[data-fc-vi]:not([data-fc-vi="late"])') && box.getBoundingClientRect().height > 0 ? box.querySelector('span').textContent : null, links: [...(box?.querySelectorAll('a') || [])].map((a) => a.href) }; })), POSTS.length);
const own = (i) => i % 10 === 9;
const digits = (s) => (s.match(/\d+/g) || []).sort().join();

{ // 1) the whole feed
  const t = await start(true, true), { page } = t, all = new Map(); let late = [];
  for (let i = 0; i < 60 && ![...Array(POSTS.length).keys()].every((n) => all.has(n + '.0')); i++) {
    let left = [];
    for (let k = 0; k < (LIVE ? 120 : 60); k++) { const m = await mounted(page); m.forEach((x) => all.set(x.id + '.' + x.k, x)); left = m.filter((x) => !own(x.id) && !(x.vi && x.hidden)); if (!left.length) break; await wait(250); }
    late = late.concat(left);
    if (i === 0) await page.screenshot({ path: path.join(out, 'dich-bang-tin.png') });
    for (let k = 0; k < 6; k++) { await page.mouse.wheel(0, 150); await wait(50); }
  }
  const list = [...all.values()], need = list.filter((x) => !own(x.id)), done = need.filter((x) => x.vi && x.hidden);
  console.log(`posts ${new Set(list.map((x) => x.id)).size}/${POSTS.length}, texts to translate ${need.length}, translated ${done.length}, model asked ${model.asked}, failed on purpose ${model.failed}`);
  ok('everyPostSeen', new Set(list.map((x) => x.id)).size === POSTS.length, list.length);
  ok('hundredPercent', need.length > 70 && done.length === need.length && !late.length, late.slice(0, 5));
  ok('noForeignLetters', !done.some((x) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u.test(x.vi)), done.filter((x) => /[\p{Script=Han}\p{Script=Hangul}\p{Script=Cyrillic}]/u.test(x.vi)).slice(0, 4));
  ok('cutPostsWhole', list.filter((x) => x.k === 0 && x.id % 5 === 0).every((x) => /THE-END/.test(x.raw)), list.filter((x) => x.k === 0 && x.id % 5 === 0).slice(0, 3));
  ok('numbersKept', done.every((x) => digits(x.raw) === digits(x.vi)), done.filter((x) => digits(x.raw) !== digits(x.vi)).slice(0, 4));
  ok('linksKept', done.filter((x) => /github/.test(x.raw)).every((x) => x.links.some((l) => /t\.co\/a\d+$/.test(l))), done.filter((x) => /github/.test(x.raw)).slice(0, 2));
  ok('vietnameseLeftAlone', list.filter((x) => own(x.id)).every((x) => !x.vi && !x.hidden), list.filter((x) => own(x.id)).slice(0, 2));
  if (!LIVE) ok('failuresHappened', model.failed > 5, model.failed);
  await wait(1200); const g = await look(page); console.log('grid', JSON.stringify(g).slice(0, 300));
  ok('noOverlap', !(g.overlaps?.length ?? g.overlaps), g);
  // back to the top: from memory, the model is not asked again
  const n = model.asked; await page.evaluate(() => scrollTo(0, 0)); await wait(2500);
  const top = (await mounted(page)).filter((x) => !own(x.id)); ok('againAtOnce', top.length && top.every((x) => x.vi) && model.asked === n, [model.asked - n, top.filter((x) => !x.vi).length]);
  // the original on request, and back; X gets no click
  const b = page.locator('[data-fc-vi="post"] > button').first(); await b.click(); await wait(200);
  ok('original', await b.textContent() === 'Hiện bản dịch' && await page.evaluate(() => { const e = document.querySelector('[data-fc-src="goc"]'); return !!e && e.getBoundingClientRect().height > 0 && e.nextElementSibling.querySelector('span').getBoundingClientRect().height === 0; }));
  await b.click(); ok('noClickToX', await page.evaluate(() => window.__hits.every((h) => h.act === 'more') && location.pathname === '/home' && !document.querySelector('#fc-dialog[open]')));
  // "Show more": X puts the whole text in place of the first part
  await page.evaluate(() => { document.querySelector('[data-testid="cellInnerDiv"] [data-testid="tweetText"]').innerHTML = '<span>The whole text after Show more, with 777 facts to read.</span>'; });
  await page.waitForFunction(() => /777/.test(document.querySelector('[data-testid="cellInnerDiv"] [data-fc-vi] span')?.textContent), null, { timeout: 20000 }).then(() => ok('showMore', true), () => ok('showMore', false));
  // a post opened in the dialog (X's own page in a frame)
  await page.mouse.click(5, 5); await page.evaluate(() => [...document.querySelectorAll('[data-testid="cellInnerDiv"]')][2].querySelector('[data-fc-vi] span').click()); await wait(2500);
  const fr = page.frames().find((f) => f !== page.mainFrame() && /\/status\//.test(f.url()));
  if (fr) await fr.evaluate(() => { document.querySelector('[data-testid="tweetText"]').textContent = 'This is the opened post number 555 in the dialog.'; });
  ok('dialog', fr && await fr.waitForFunction(() => /555/.test(document.querySelector('[data-fc-vi] span')?.textContent), null, { timeout: 20000 }).then(() => true, () => false), page.frames().map((f) => f.url()));
  await page.screenshot({ path: path.join(out, 'dich-bai-mo.png') });
  ok('nothingOutside', !t.outside.length, t.outside); ok('noErrors', !t.errors.length, t.errors);
  const v = page.video(); await t.ctx.close(); fs.renameSync(await v.path(), path.join(out, 'dich-test.webm'));
}
// Cost while scrolling, CPU x4: main-thread work per second and the slowest frames.
async function cost(page) {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable'); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const task = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
  await page.mouse.move(700, 450); await page.evaluate(() => { window.__f = []; let l = performance.now(); (function f(n) { window.__f.push(n - l); l = n; requestAnimationFrame(f); })(l); });
  const a = await task(), t0 = Date.now(); for (let i = 0; i < 80; i++) { await page.mouse.wheel(0, i < 40 ? 150 : -150); await wait(50); }
  const r = { busy: Math.round((await task() - a) / (Date.now() - t0) * 1e6), p95: await page.evaluate(() => +window.__f.sort((x, y) => x - y)[Math.floor(window.__f.length * 0.95)].toFixed(1)) };
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); return r;
}
if (!LIVE) { // 2) scrolling with and without the translations
  const a = await start(false), off = await cost(a.page); await a.ctx.close();
  const b = await start(true), on = await cost(b.page); await b.ctx.close();
  console.log('scroll, ms of work per second and p95 frame: off', JSON.stringify(off), 'on', JSON.stringify(on));
  ok('scrollStaysSmooth', on.p95 < 34, [off, on]);
}
if (!LIVE) { // 3) the public build has no model: X stays as it is
  model.asked = 0; const t = await start(false); await wait(3000);
  ok('noModelNoChange', !model.asked && !await t.page.locator('[data-fc-vi], [data-fc-src]').count(), model.asked); await t.ctx.close();
}
if (!LIVE) { // 4) the userscript: its "no model" comes back at once
  const b = await launch(), t = await open(b, out, { viewport: { width: 390, height: 844 } }); await wait(3000);
  ok('userscriptQuiet', !t.errors.length && !await t.page.locator('[data-fc-vi], [data-fc-src]').count(), t.errors); await t.close(); await b.close();
}
console.log(checks); console.log('Video:', path.join(out, 'dich-test.webm'));
const pass = Object.values(checks).every(Boolean); console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
