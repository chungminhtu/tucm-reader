// "Đáng xem" in the REAL built dist, headless, real-time video, made-up posts (test/dang-xem-posts.mjs) at https://x.com/home.
// NOT the real x.com. The model and the public replies are mocks on this machine; LIVE=1 asks the owner's model (dang-xem.local).
// upgrade: UPGRADE=<folder of an older build> replaces it under a running Chrome, as the auto update does.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromePath } from './grid-harness.mjs';
import { addModel } from '../scripts/own.mjs';
import { BAI, html, root } from './dang-xem-posts.mjs';

const dist = path.join(root, 'dist'), out = path.join(root, 'artifacts/videos'), body = html(), LIVE = !!process.env.LIVE;
const OWN = LIVE && JSON.parse(fs.readFileSync(path.join(root, 'dang-xem.local'), 'utf8')), MODEL = LIVE ? new URL(OWN.url).host : 'model.test:8000';
const temp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'dx-' + n)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = {}, ok = (k, v, seen) => { checks[k] = !!v; if (!v) console.log('FAIL', k, JSON.stringify(seen)); };
const GOOD = ['kiln_mau', 'studiosen_mau', 'agentlab_mau', 'pixeltho_mau'];
const LONG = Array.from({ length: 14 }, (_, i) => `Step ${i + 1}: the part X hides behind Show more, with a fact to keep.`).join('\n') + '\nEND-OF-POST https://example.com/a/very/long/address/that/must/wrap/on/a/small/phone/screen/without/pushing/the/page';
const model = { on: true, asked: [], dich: [] }; // dich: translations, which public/x-dich.js asks for with the list off too
function answer(prompt) { // grades what the made-up good posts hold; a deep read gives the three lines; a translation is marked
  if (/^Viết lại dòng/.test(prompt)) return /<bai>\n([\s\S]*)\n<\/bai>/.exec(prompt)[1];
  if (/^Dịch TRỌN VẸN/.test(prompt)) return 'Bản dịch mẫu: ' + /<bai>\n([\s\S]*)\n<\/bai>/.exec(prompt)[1];
  if (!/Chấm từng bài/.test(prompt)) return '{"noi_gi":"Bài mẫu.","dung_cho":"DGX Spark.","dang_ngo":"Người trả lời chỉ đo được 60."}';
  return [...prompt.matchAll(/<bai so="(\d+)">\n([\s\S]*?)<\/bai>/g)].map(([, n, t]) => `{"so":${n},"diem":${/open source|open-weight|ComfyUI/.test(t) && !/RTX 5090 now/.test(t) ? 90 : 10}}`).join('\n');
}
async function start(from, { config = true, video = false } = {}) {
  const ext = temp('ext-'), size = { width: 1440, height: 900 }; fs.cpSync(from, ext, { recursive: true });
  fs.rmSync(path.join(ext, 'dang-xem.json'), { force: true }); fs.rmSync(path.join(ext, 'ready.json'), { force: true });
  const conf = () => addModel(ext, LIVE ? OWN : { url: 'http://model.test:8000/v1/chat/completions', model: 'mau', gu: 'Thích công cụ mã mở.' });
  if (config) conf();
  const ctx = await chromium.launchPersistentContext(temp('profile-'), { headless: true, executablePath: chromePath(), ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'], viewport: size, ...(video ? { recordVideo: { dir: out, size } } : {}) });
  const asked = [], errors = [];
  await ctx.route(/^https?:\/\//, async (r) => {
    const u = new URL(r.request().url());
    if (r.request().serviceWorker()) {
      if (u.host === MODEL) {
        if (!model.on) return r.abort();
        const prompt = r.request().postDataJSON().messages[0].content; (/^(Dịch TRỌN VẸN|Viết lại dòng)/.test(prompt) ? model.dich : model.asked).push(prompt);
        return LIVE ? r.continue() : r.fulfill({ json: { choices: [{ message: { content: answer(prompt) } }] } });
      }
      if (u.host === 'api.fxtwitter.com') { const i = +u.pathname.split('/').pop() - 1000; return r.fulfill({ json: { status: { id: String(1000 + i), text: (BAI[i]?.[2].replace(/<[^>]+>/g, '') || 'x') + '\n\n' + LONG }, thread: [], replies: [{ id: '1', text: 'Chạy thử chỉ được 60 tok/s, không phải 149.', author: { screen_name: 'nguoithu_mau' } }] } }); }
      return r.abort();
    }
    if (u.host === 'x.com' && r.request().resourceType() === 'document') return r.fulfill({ contentType: 'text/html; charset=utf-8', body });
    asked.push(u.href); return r.abort();
  });
  const page = await ctx.newPage(), cdp = (await ctx.browser()?.newBrowserCDPSession()) ?? await ctx.newCDPSession(page);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('chrome://extensions'); await page.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: ext }); await wait(1000);
  await page.goto('https://x.com/home'); await page.waitForSelector('[data-fc-host] article'); await wait(1500);
  const popup = async () => { const p = await ctx.newPage(); await p.goto(`chrome-extension://${id}/src/popup/popup.html`); await p.waitForSelector('#dang-xem-toggle'); await wait(300); return p; };
  return { ctx, page, asked, errors, ext, id, conf, popup };
}
const count = (page) => page.evaluate(() => { const b = document.getElementById('dx-open'); return b && !b.hidden ? b.textContent : null; });
const cards = (page) => page.$$eval('#dx-panel .dx-card', (a) => a.map((e) => e.innerText));
const by = (list, h) => list.some((c) => c.includes('@' + h));
const filled = (page, n = 4) => page.waitForFunction((n) => +document.getElementById('dx-open')?.textContent === n, n, { timeout: LIVE ? 40000 : 15000 }).catch(() => {});

{ // 1) off, on from the popup, read, off
  const t = await start(dist, { video: true }), { page } = t;
  await wait(2000);
  ok('offAtFirst', await count(page) === null && !model.asked.length, [await count(page), model.asked.length]);
  let pop = await t.popup();
  ok('popupOff', !await pop.isChecked('#dang-xem-toggle'));
  await pop.click('#dang-xem-toggle'); await pop.screenshot({ path: path.join(out, 'dang-xem-popup.png') });
  await pop.close(); await page.bringToFront(); await filled(page); await wait(LIVE ? 20000 : 5000);
  ok('onWithoutReload', +await count(page) === 4, await count(page));
  const cells = () => page.evaluate(() => [...document.querySelectorAll('[data-fc-host] > *')].map((c) => c.innerHTML.length).join()), before = [await cells(), t.asked.length];
  await page.click('#dx-open'); await page.waitForSelector('#dx-panel');
  await page.waitForFunction(() => document.querySelectorAll('.dx-viet .dx-text').length >= 4 && document.querySelectorAll('.dx-xet .dx-note').length === 12, null, { timeout: LIVE ? 180000 : 15000 }).catch(() => {});
  const list = await cards(page);
  if (LIVE) console.log(list.join('\n---\n'));
  ok('goodPosts', list.length === 4 && GOOD.every((h) => by(list, h) || (h === 'kiln_mau' && by(list, 'tinnhanh_mau'))), list);
  ok('gradedAndRead', list.every((c) => /AI chấm \d/.test(c) && /Nói gì/.test(c) && /Đáng ngờ/.test(c)), list);
  ok('noAdSent', !model.asked.concat(model.dich).some((p) => /RTX 5090 now available/.test(p)), 'an ad was sent to the model');
  // the whole original, its whole translation and the analysis, each on its own, at every width
  const parts = await page.$$eval('.dx-card', (l) => l.map((c) => ['.dx-goc', '.dx-viet', '.dx-xet'].map((q) => c.querySelector(q)?.innerText || '')));
  if (LIVE) console.log(parts.map((p) => p.join('\n   ====\n')).join('\n---------\n'));
  ok('wholeOriginal', parts.length === 4 && parts.every(([g]) => g.includes('END-OF-POST')), parts);
  ok('wholeTranslation', parts.every(([, v]) => v.includes('END-OF-POST') && (LIVE || v.includes('Bản dịch mẫu'))), parts);
  ok('wholePicture', await page.$$eval('.dx-pics img', (l) => l.length === 1 && l.every((i) => Math.abs(i.clientWidth / i.clientHeight - i.naturalWidth / i.naturalHeight) < 0.05)), 'picture missing or cropped');
  ok('analysisApart', parts.every(([g, v, x]) => /Nói gì/.test(x) && !/Nói gì/.test(g + v)), parts);
  for (const [w, h, cols] of [[320, 640, 1], [390, 844, 1], [820, 1180, 2], [1440, 900, 3], [2560, 1300, 3]]) {
    await page.setViewportSize({ width: w, height: h }); await wait(500);
    const g = await page.evaluate(() => {
      const P = document.getElementById('dx-panel'), c = P.querySelector('.dx-card'), r = (q) => c.querySelector(q).getBoundingClientRect();
      const lefts = new Set(['.dx-goc', '.dx-viet', '.dx-xet'].map((q) => Math.round(r(q).left)));
      const cut = [...P.querySelectorAll('p')].filter((e) => e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflow === 'hidden').length;
      const small = [...P.querySelectorAll('.dx-go, .dx-close')].filter((e) => e.getBoundingClientRect().height < 44).length;
      return { side: P.scrollWidth - P.clientWidth, cols: lefts.size, wide: c.getBoundingClientRect().width / P.clientWidth, cut, small };
    });
    ok('width' + w, g.side <= 0 && g.cols === cols && g.wide > 0.93 && !g.cut && !g.small, g);
    await page.screenshot({ path: path.join(out, `dang-xem-${w}.png`) });
  }
  await page.setViewportSize({ width: 390, height: 844 }); await wait(300);
  await page.evaluate(() => { document.getElementById('dx-panel').scrollTop = 600; }); await wait(300); await page.screenshot({ path: path.join(out, 'dang-xem-390b.png') });
  await page.evaluate(() => { document.getElementById('dx-panel').scrollTop = 0; });
  await page.setViewportSize({ width: 1440, height: 900 }); await wait(500);
  await page.screenshot({ path: path.join(out, 'dang-xem.png') });
  await page.keyboard.press('l'); for (let i = 0; i < 4; i++) { await page.evaluate((i) => document.querySelectorAll('.dx-card')[i]?.scrollIntoView({ block: 'center' }), i); await wait(1400); } // read one after the other
  await page.keyboard.press('Escape'); await wait(700);
  ok('xUntouched', await cells() === before[0] && await page.evaluate(() => scrollY === 0 && window.__hits.length === 0) && !await page.locator('#dx-panel').count());
  ok('pageAsksNothing', t.asked.length === before[1], t.asked.slice(before[1]));
  ok('seenGone', +await count(page) === 0, await count(page));
  // off and on again from the Aa panel
  await page.click('#xab-fab'); await wait(400);
  ok('panelShowsOn', await page.isChecked('#xab-dang-xem')); await page.screenshot({ path: path.join(out, 'dang-xem-aa.png') });
  await page.click('#xab-dang-xem'); await wait(800); const n = model.asked.length; await page.click('#xab-fab');
  await page.mouse.move(700, 450); for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 300); await wait(60); } await wait(2000);
  ok('offAgain', await count(page) === null && model.asked.length === n && !await page.locator('#dx-open').count(), [await count(page), model.asked.length - n]);
  pop = await t.popup(); ok('popupFollows', !await pop.isChecked('#dang-xem-toggle')); await pop.close();
  await page.bringToFront(); await page.reload(); await wait(3000); ok('staysOff', await count(page) === null);
  ok('noErrors', !t.errors.length, t.errors);
  const v = page.video(); await t.ctx.close(); fs.renameSync(await v.path(), path.join(out, 'dang-xem-test.webm'));
}
{ // 2) the public build: no dang-xem.json, so no model is asked; the word rules pick
  model.asked = []; const t = await start(dist, { config: false }), pop = await t.popup(); await pop.click('#dang-xem-toggle'); await pop.close(); await t.page.bringToFront(); await filled(t.page);
  await t.page.click('#dx-open'); const list = await cards(t.page);
  ok('publicBuildRules', list.length === 4 && !model.asked.length && !list.some((c) => /Đang dịch|Đang phân tích/.test(c)) && /chấm bằng từ khóa/.test(await t.page.textContent('.dx-count')) && !fs.existsSync(path.join(dist, 'dang-xem.json')) === !fs.existsSync(path.join(dist, 'ready.json')), [list, model.asked.length]);
  await t.ctx.close();
}
{ // 3) the model is off
  model.on = false; const t = await start(dist), pop = await t.popup(); await pop.click('#dang-xem-toggle'); await pop.close(); await t.page.bringToFront(); await filled(t.page);
  ok('modelOffRules', +await count(t.page) === 4, await count(t.page));
  await t.page.click('#dx-open'); await wait(500); ok('modelOffList', await t.page.$$eval('.dx-card', (l) => l.length === 4 && l.every((c) => c.dataset.parts === '1' && c.querySelector('.dx-text'))) && /chưa dịch/.test(await t.page.textContent('.dx-count')), await t.page.textContent('.dx-count'));
  await t.page.screenshot({ path: path.join(out, 'dang-xem-tat-ai.png') }); await t.ctx.close(); model.on = true;
}
if (process.env.UPGRADE) { // 4) an older build, replaced while Chrome runs, then reload(): still enabled, switch works
  const t = await start(process.env.UPGRADE, { config: false }), was = JSON.parse(fs.readFileSync(path.join(t.ext, 'manifest.json'))).version;
  fs.cpSync(dist, t.ext, { recursive: true }); fs.rmSync(path.join(t.ext, 'ready.json'), { force: true }); t.conf();
  const sw = t.ctx.serviceWorkers()[0]; await sw.evaluate(() => chrome.runtime.reload()).catch(() => {}); await wait(4000);
  const pop = await t.popup(), now = await pop.textContent('.extension-version'); await pop.click('#dang-xem-toggle'); await pop.close(); await t.page.bringToFront(); await t.page.reload(); await filled(t.page);
  console.log('upgrade', was, '->', now); ok('upgrade', +await count(t.page) === 4, await count(t.page)); await t.ctx.close();
}
console.log(checks); console.log('Video:', path.join(out, 'dang-xem-test.webm'));
const pass = Object.values(checks).every(Boolean); console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
