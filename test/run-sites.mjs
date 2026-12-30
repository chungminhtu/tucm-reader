// The extension acts only on the sites the owner allowed (src/background.ts, src/content/main.ts, popup).
// REAL built dist in Chrome for Testing 124 (the last that loads an extension by flag), headless, real-time video, routed hosts:
//   plain.test (never allowed), allowed.test, www.reddit.com (a page with Reddit's markers).
// "who" = the extension has a script in the page (CDP: an isolated world of chrome-extension://<id>); "ran" = it did something.
// Chrome asks the owner before it gives a site's permission, and a headless Chrome cannot answer. So:
//   granted : a copy of dist whose manifest already HOLDS the three hosts, which makes permissions.request() answer yes at once;
//             the rest (popup click, storage, registration, open tab, removal from the list) is the real code. Taking the
//             permission back (permissions.remove) cannot be shown there: Chrome keeps a manifest's own permissions.
//   plain   : the real dist, no permission: what a site on the list with no permission looks like (the popup's Grant button).
// Upgrade: the published 1.2.89 (downloaded once into ~/.cache/tucm-browsers/tucm-reader-1.2.89) with a list, replaced by this build in the same folder.
import { chromium } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root } from './grid-harness.mjs';

const cache = path.join(os.homedir(), '.cache/tucm-browsers');
const chrome = path.join(cache, 'cft-124/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const old = path.join(cache, 'tucm-reader-1.2.89');
if (!fs.existsSync(chrome)) throw new Error('missing ' + chrome + ': see tests/run-userscript-update.mjs');
if (!fs.existsSync(old)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-1289-'));
  execFileSync('curl', ['-fsSL', '-o', path.join(tmp, 'z.zip'), 'https://github.com/chungminhtu/tucm-reader/releases/download/v1.2.89/tucm-reader.zip']);
  execFileSync('unzip', ['-q', path.join(tmp, 'z.zip'), '-d', old]);
}
const dist = path.join(root, 'dist'), out = path.join(root, 'artifacts/videos');
const HOSTS = ['plain.test', 'allowed.test', 'www.reddit.com'], URLS = { 'plain.test': 'https://plain.test/', 'allowed.test': 'https://allowed.test/', 'www.reddit.com': 'https://www.reddit.com/r/test/' };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const checks = {}, info = {};
const ok = (k, v, seen) => { checks[k] = !!v; if (!v) console.log('FAIL', k, JSON.stringify(seen)); };
const html = '<!doctype html><title>t</title><body><main id="main-content"><shreddit-comment>c</shreddit-comment><div data-testid="ad-slot">ad</div><p>Tiếng Việt</p></main></body>';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'tucm-' + n));
function folder(from, grant) {
  const to = tmp('ext-'); fs.cpSync(from, to, { recursive: true });
  if (grant) { const f = path.join(to, 'manifest.json'), m = JSON.parse(fs.readFileSync(f, 'utf8')); m.host_permissions.push(...HOSTS.map((h) => `*://${h}/*`)); fs.writeFileSync(f, JSON.stringify(m)); }
  return to;
}
const replace = (to, from, grant) => { fs.rmSync(to, { recursive: true }); fs.cpSync(from, to, { recursive: true }); if (grant) { const f = path.join(to, 'manifest.json'), m = JSON.parse(fs.readFileSync(f, 'utf8')); m.host_permissions.push(...HOSTS.map((h) => `*://${h}/*`)); fs.writeFileSync(f, JSON.stringify(m)); } };

async function launch(ext, profile, name) {
  const ctx = await chromium.launchPersistentContext(profile, { headless: false, executablePath: chrome, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', '--disable-extensions-except=' + ext, '--load-extension=' + ext], viewport: { width: 1000, height: 700 }, recordVideo: { dir: out, size: { width: 1000, height: 700 } } });
  await ctx.route(/^https:\/\/(plain\.test|allowed\.test|www\.reddit\.com)\//, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const listen = (w) => w.on('console', (m) => { if (process.env.DEBUG || m.type() === 'error') console.log('sw', name, m.text()); });
  listen(sw);
  // What the owner's Chrome does after a release (src/background.ts checkUpdate): the running extension reloads itself.
  const reload = async (version) => {
    await sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
    for (let i = 0; i < 60; i++) {
      await wait(250);
      for (const w of ctx.serviceWorkers()) if (await w.evaluate(() => chrome.runtime.getManifest().version).catch(() => '') === version) { sw = w; listen(w); return; }
    }
    throw new Error('the extension did not come back as ' + version);
  };
  // who: how many isolated worlds of this extension a page has
  const worlds = new WeakMap();
  const watch = async (page) => {
    const c = await ctx.newCDPSession(page), seen = new Set(); worlds.set(page, seen);
    c.on('Runtime.executionContextCreated', (e) => { if ((e.context.origin || '').startsWith('chrome-extension://' + id)) seen.add(e.context.id); });
    await c.send('Runtime.enable');
  };
  const visit = async (host) => { const page = await ctx.newPage(); await watch(page); await page.goto(URLS[host]); return page; };
  const state = (page) => page.evaluate(() => ({ ran: !!document.querySelector('[id^="fontchanger-"]'), reddit: !!document.getElementById('fontchanger-reddit-css'), typo: !!document.querySelector('[id^="fontchanger-font-style-"], #fontchanger-typography-style') }));
  const who = (page) => worlds.get(page).size > 0;
  // Opens the popup the way the owner sees it from `page`: only the question "which tab is in front" is replaced.
  const popup = async (host, tabId) => {
    const p = await ctx.newPage();
    await p.addInitScript(([url, tabId]) => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = (o, cb) => (o && o.active ? cb([{ id: tabId, url }]) : q(o, cb)); }, [URLS[host], tabId]);
    await p.goto(`chrome-extension://${id}/src/popup/popup.html`); await p.waitForSelector('#allow-domain-btn');
    return p;
  };
  const tabId = (host) => sw.evaluate(async (u) => (await chrome.tabs.query({ url: u + '*' }))[0]?.id, URLS[host]);
  const registered = () => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).flatMap((s) => s.matches));
  const list = () => sw.evaluate(async () => (await chrome.storage.local.get({ allowedDomains: [] })).allowedDomains);
  const close = async (pages) => { const vs = pages.map((p) => p.video()); await ctx.close(); return Promise.all(vs.map((v) => v && v.path())); };
  return { ctx, get sw() { return sw; }, reload, id, visit, state, who, popup, tabId, registered, list, close, name };
}

// 1) Allow, use, remove: every case on the build with the permission already held.
{
  const ext = folder(dist, true), t = await launch(ext, tmp('profile-'), 'granted');
  const pages = {};
  for (const h of HOSTS) pages[h] = await t.visit(h);
  await wait(2500);
  for (const h of HOSTS) ok('granted.empty.' + h, !t.who(pages[h]) && !(await t.state(pages[h])).ran, [await t.state(pages[h]), t.who(pages[h])]);
  ok('granted.noRegistration', (await t.registered()).length === 0, await t.registered());

  // allow allowed.test: its open tab gets the script, plain.test and Reddit stay as they were
  let pop = await t.popup('allowed.test', await t.tabId('allowed.test'));
  ok('granted.popupAsks', /Allow this site/.test(await pop.textContent('#allow-domain-btn')), await pop.textContent('#allow-domain-btn'));
  await pop.click('#allow-domain-btn'); await pop.waitForLoadState(); await wait(2500);
  const reg = await t.registered();
  ok('granted.listed', (await t.list()).join() === 'allowed.test', await t.list());
  ok('granted.registered', reg.join() === '*://allowed.test/*', reg);
  await pages['allowed.test'].waitForFunction(() => document.querySelector('[id^="fontchanger-"]'), null, { timeout: 25000 }).catch(() => {});
  let s = await t.state(pages['allowed.test']);
  ok('granted.openTabGetsIt', t.who(pages['allowed.test']) && s.ran && !s.reddit, s);
  ok('granted.othersUntouched', !t.who(pages['plain.test']) && !t.who(pages['www.reddit.com']) && !(await t.state(pages['www.reddit.com'])).reddit, null);
  ok('granted.popupNowAllowed', /Site allowed/.test(await pop.textContent('#allow-domain-btn')) && await pop.locator('.grant-domain-btn').count() === 0, await pop.textContent('#allow-domain-btn'));
  const fresh = await t.visit('allowed.test'); await fresh.waitForFunction(() => document.querySelector('[id^="fontchanger-"]'), null, { timeout: 25000 }).catch(() => {});
  ok('granted.freshLoad', t.who(fresh) && (await t.state(fresh)).ran, await t.state(fresh));
  const plainAgain = await t.visit('plain.test'); await wait(2500);
  ok('granted.plainStillNothing', !t.who(plainAgain) && !(await t.state(plainAgain)).ran, null);

  // Reddit: nothing before, its CSS and tasks after
  ok('granted.redditBefore', !t.who(pages['www.reddit.com']) && !(await t.state(pages['www.reddit.com'])).reddit, null);
  const pop2 = await t.popup('www.reddit.com', await t.tabId('www.reddit.com'));
  await pop2.click('#allow-domain-btn'); await wait(2500);
  await pages['www.reddit.com'].waitForFunction(() => document.getElementById('fontchanger-reddit-css'), null, { timeout: 15000 }).catch(() => {});
  s = await t.state(pages['www.reddit.com']);
  ok('granted.redditAfter', t.who(pages['www.reddit.com']) && s.reddit, s);
  ok('granted.listHasBoth', (await t.list()).sort().join() === 'allowed.test,www.reddit.com', await t.list());

  // removal: the open tab is put back at once, nothing is registered, no timer or observer brings it back
  await pages['allowed.test'].evaluate(() => { window.__timers = 0; const si = window.setInterval; });
  const pop3 = await t.popup('allowed.test', await t.tabId('allowed.test'));
  await pop3.click('[data-remove-domain="allowed.test"]'); await wait(2500);
  s = await t.state(pages['allowed.test']);
  ok('granted.removedTabClean', !s.ran, s);
  await pages['allowed.test'].evaluate(() => { const d = document.createElement('div'); d.textContent = 'new'; document.body.append(d); }); await wait(4500);
  ok('granted.removedStaysClean', !(await t.state(pages['allowed.test'])).ran, await t.state(pages['allowed.test']));
  ok('granted.unregistered', (await t.registered()).join() === '*://www.reddit.com/*', await t.registered());
  const after = await t.visit('allowed.test'); await wait(2500);
  ok('granted.removedFreshLoad', !t.who(after) && !(await t.state(after)).ran, null);
  ok('granted.redditKept', (await t.state(pages['www.reddit.com'])).reddit, null);
  // and allowing it again works in the tab that was open
  const pop4 = await t.popup('allowed.test', await t.tabId('allowed.test'));
  await pop4.click('#allow-domain-btn'); await wait(2500);
  await pages['allowed.test'].waitForFunction(() => document.querySelector('[id^="fontchanger-"]'), null, { timeout: 25000 }).catch(() => {});
  ok('granted.allowedAgain', (await t.state(pages['allowed.test'])).ran, await t.state(pages['allowed.test']));
  info.granted = await t.close([...Object.values(pages), pop, pop2, pop3, pop4]);
}

// 2) A site on the list that Chrome has no permission for: nothing is registered or injected, and the popup offers to grant it.
async function upgrade(grant) {
  const name = grant ? 'upgradeGranted' : 'upgradePlain';
  const ext = folder(old, false), profile = tmp('profile-');
  let t = await launch(ext, profile, name);
  for (let i = 0; i < 40; i++) { if (await t.sw.evaluate(() => !!chrome.storage).catch(() => false)) break; await wait(250); }
  await t.sw.evaluate(() => chrome.storage.local.set({ allowedDomains: ['allowed.test', 'www.reddit.com', 'x.com'] }));
  const before = {}; for (const h of HOSTS) { before[h] = await t.visit(h); }
  await wait(3500);
  info[name + ' 1.2.89 reaches'] = Object.fromEntries(HOSTS.map((h) => [h, t.who(before[h])]));
  ok(name + '.oldReachedEverySite', HOSTS.every((h) => t.who(before[h])), info[name + ' 1.2.89 reaches']); // why this change exists
  replace(ext, dist, grant);
  const newVersion = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8')).version;
  await t.reload(newVersion);
  for (const p of Object.values(before)) await p.close();
  const version = await t.sw.evaluate(() => chrome.runtime.getManifest().version);
  ok(name + '.version', version !== '1.2.89', version);
  ok(name + '.listKept', (await t.list()).join() === 'allowed.test,www.reddit.com,x.com', await t.list());
  const pages = {}; for (const h of HOSTS) pages[h] = await t.visit(h);
  await wait(3000);
  const reached = Object.fromEntries(HOSTS.map((h) => [h, t.who(pages[h])]));
  info[name + ' new reaches'] = reached;
  if (grant) {
    ok(name + '.registeredForList', (await t.registered()).sort().join() === '*://allowed.test/*,*://www.reddit.com/*', await t.registered());
    ok(name + '.listedSitesWork', reached['allowed.test'] && reached['www.reddit.com'] && !reached['plain.test'], reached);
  } else {
    ok(name + '.nothingRegistered', (await t.registered()).length === 0, await t.registered());
    ok(name + '.nothingInjected', !HOSTS.some((h) => reached[h]), reached);
    const pop = await t.popup('allowed.test', await t.tabId('allowed.test'));
    const grants = await pop.locator('.grant-domain-btn').evaluateAll((b) => b.map((x) => x.dataset.grantDomain));
    ok(name + '.popupGrantsOnlyMissing', grants.sort().join() === 'allowed.test,www.reddit.com', grants);
    ok(name + '.popupCurrentSite', /Grant access/.test(await pop.textContent('#allow-domain-btn')), await pop.textContent('#allow-domain-btn'));
    ok(name + '.listStillShown', (await pop.locator('.allowed-domain-item').count()) === 3, null);
    await pop.screenshot({ path: path.join(root, 'artifacts/sites-grant.png') });
    await pop.close();
  }
  info[name] = await t.close(Object.values(pages));
}
await upgrade(true);
await upgrade(false);

// 3) What the build carries: no script for every site, nothing readable by every page.
{
  const m = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
  const sites = (m.content_scripts || []).flatMap((c) => c.matches);
  ok('manifest.onlyX', sites.every((u) => /^https:\/\/(x|twitter)\.com\//.test(u)), sites);
  ok('manifest.noOpenResources', !(m.web_accessible_resources || []).some((r) => r.matches.some((u) => /\*:\/\/\*|http:\/\/\*|https:\/\/\*\//.test(u))), m.web_accessible_resources);
  ok('manifest.optionalHosts', m.optional_host_permissions.length === 2 && !m.host_permissions.some((u) => /^(\*|https?):\/\/\*\//.test(u)), [m.optional_host_permissions, m.host_permissions]);
}
console.log(JSON.stringify(info, null, 1)); console.log(checks);
const pass = Object.values(checks).every(Boolean);
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
