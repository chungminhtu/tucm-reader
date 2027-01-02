// Grid on tablet and desktop: columns made of X's own live cells, real mouse clicks,
// scroll stability, menu, rows, grid off, back from a post.
// USERSCRIPT=<file> runs another build (the clone-based 1.2.51 fails here).
import { devices } from '/Volumes/DATA/TOOLS/x-adblock-edge/node_modules/playwright/index.mjs';
import path from 'node:path';
import { launch, look, open, root, tapFab } from './grid-harness.mjs';

const out = path.join(root, 'artifacts/videos-devices');
const browser = await launch();
const result = {}, videos = {};
const desktop = { viewport: { width: 1440, height: 900 } };
const good = (s, cols) => s.on && s.cols === cols && s.lefts === cols && s.overlaps === 0 && s.gap <= 24 && s.miss === 0 && s.hit > 0 && s.ads === 0 && s.clones === 0;

async function run(name, device, fn) {
  const t = await open(browser, out, device);
  try { result[name] = await fn(t.page); } catch (e) { result[name] = { pass: false, error: String(e.message).split('\n')[0] }; }
  if (t.errors.length) { result[name].errors = t.errors; result[name].pass = false; }
  videos[name] = await t.close();
}

await run('ipadPortrait', devices['iPad Mini'], async (page) => {
  const def = await look(page);
  await tapFab(page, 'xab-fab'); await page.selectOption('#xab-cols-tablet', '3'); await page.waitForTimeout(800);
  await tapFab(page, 'xab-fab'); await page.waitForTimeout(300);
  const after = await look(page);
  return { def, after, pass: good(def, 2) && good(after, 3) };
});

await run('ipadLandscape', devices['iPad Mini landscape'], async (page) => { const def = await look(page); return { def, pass: good(def, 2) }; });

// Every button, by real mouse, at the top, after scrolling, after cells were recycled.
await run('trustedClicks', desktop, async (page) => {
  const clicks = [];
  const clickAll = async (where) => {
    for (const act of ['reply', 'retweet', 'like', 'grok', 'bookmark', 'share', 'caret']) {
      const b = await page.evaluate((act) => {
        const bar = document.getElementById('fc-fabbar').getBoundingClientRect();
        for (const e of document.querySelectorAll('[data-act="' + act + '"]')) {
          const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          // The button the user sees, whatever layer it is in (a clone has no __it).
          if (r.width && y > 60 && y < bar.top - 60 && x > 300 && document.elementFromPoint(x, y) === e) return { x, y, bottom: r.bottom, right: r.right, id: (e.closest('[data-testid="cellInnerDiv"]')?.__it || {}).id };
        }
        return null;
      }, act);
      if (!b) { clicks.push({ where, act, ok: false, why: 'no button' }); continue; }
      await page.evaluate(() => { window.__hits.length = 0; document.getElementById('layers').replaceChildren(); });
      await page.mouse.click(b.x, b.y);
      await page.waitForTimeout(60);
      const r = await page.evaluate(() => { const m = document.querySelector('#layers [role="menu"]'), q = m && m.getBoundingClientRect(); return { hits: [...window.__hits], menu: q && { top: q.top, right: q.right } }; });
      let ok = r.hits.length === 1 && r.hits[0].act === act && r.hits[0].id === b.id && r.hits[0].trusted && r.hits[0].wait < 50;
      if (act === 'caret') ok = ok && !!r.menu && Math.abs(r.menu.top - b.bottom) < 3 && Math.abs(r.menu.right - b.right) < 3;
      clicks.push({ where, act, ok, ...(ok ? { ms: Math.round(r.hits[0].wait * 10) / 10 } : { got: r, want: b }) });
    }
    await page.evaluate(() => document.getElementById('layers').replaceChildren());
  };
  const scroll = async (px, n) => { for (let i = 0; i < n; i++) { await page.mouse.wheel(0, px); await page.waitForTimeout(60); } await page.waitForTimeout(500); };
  await page.mouse.move(700, 400);
  await clickAll('top'); await scroll(450, 10); await clickAll('middle'); await scroll(450, 16); await clickAll('down'); await scroll(-450, 30); await clickAll('back at top');
  const bad = clicks.filter((c) => !c.ok);
  return { clicks: clicks.length, slowestMs: Math.max(...clicks.map((c) => c.ms || 0)), bad: bad.slice(0, 5), pass: bad.length === 0 };
});

// 12 screens down and up: no overlap, no hole, no card that moves by itself.
await run('scroll', desktop, async (page) => {
  await page.evaluate(() => {
    window.__jumps = []; let prev = new Map(), ps = scrollY;
    (function f() {
      const now = new Map(), s = scrollY;
      document.querySelectorAll('[data-fc-host] > *').forEach((c) => {
        const b = c.firstElementChild; if (!b) return; const r = b.getBoundingClientRect(); if (r.height < 2 || r.bottom < 0 || r.top > innerHeight) return;
        now.set(c, [r.left, r.top]); const p = prev.get(c);
        if (p && (Math.abs(r.left - p[0]) > 2 || Math.abs(r.top - p[1] + s - ps) > 2)) window.__jumps.push([c.__it.id, Math.round(r.left - p[0]), Math.round(r.top - p[1] + s - ps)]);
      });
      prev = now; ps = s; requestAnimationFrame(f);
    })();
  });
  const bad = []; let steps = 0, first = null;
  const at = new Map();
  await page.mouse.move(700, 400);
  for (const dir of [1, -1]) for (let i = 0; i < 24; i++) {
    await page.mouse.wheel(0, 450 * dir); await page.waitForTimeout(150);
    const s = await look(page); steps++; if (!first) first = s;
    if (!good(s, 2)) bad.push([dir * (i + 1), s]);
    const y = await page.evaluate(() => [...document.querySelectorAll('[data-fc-host] > *')].filter((c) => c.querySelector('article') && !c.hasAttribute('data-xab-hidden')).map((c) => [c.__it.id, Math.round(c.firstElementChild.getBoundingClientRect().top + scrollY), Math.round(c.firstElementChild.getBoundingClientRect().left)]));
    if (dir === 1 && i === 23) at.set('down', y);
    if (dir === 1) y.forEach(([id, t, l]) => at.set(id, [t, l]));
    else y.forEach(([id, t, l]) => { const o = at.get(id); if (o && i > 12 && (Math.abs(o[0] - t) > 2 || o[1] !== l)) bad.push(['moved', id, o, [t, l]]); });
  }
  const jumps = await page.evaluate(() => window.__jumps);
  return { steps, first, jumps: jumps.length, jumpSample: jumps.slice(0, 5), bad: bad.slice(0, 4), pass: bad.length === 0 && jumps.length === 0 };
});

// A post made long in place (X's "Show more") is short again when X mounts it anew:
// its old height must not stay as a hole.
await run('collapsedPost', desktop, async (page) => {
  await page.evaluate(() => { const d = document.createElement('div'); d.style.height = '2600px'; document.querySelector('[data-fc-host] .media').after(d); window.__first = d.closest('[data-testid="cellInnerDiv"]'); });
  await page.waitForTimeout(400);
  await page.mouse.move(700, 400);
  for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, 450); await page.waitForTimeout(100); }
  const unmounted = await page.evaluate(() => !window.__first.isConnected);
  for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, -450); await page.waitForTimeout(100); }
  await page.waitForTimeout(300);
  const s = await look(page);
  return { unmounted, s, pass: unmounted && good(s, 2) };
});

// X's own menu item replaces the post in its live cell; Undo brings it back.
await run('notInterested', desktop, async (page) => {
  const id = await page.evaluate(() => document.querySelector('[data-testid="caret"]').closest('[data-testid="cellInnerDiv"]').__it.id);
  await page.click('[data-testid="caret"] >> nth=0'); await page.click('#layers [role="menuitem"]'); await page.waitForTimeout(300);
  const text = () => page.evaluate((id) => [...document.querySelectorAll('[data-testid="cellInnerDiv"]')].find((c) => c.__it.id === id).textContent, id);
  const gone = /won't show up/.test(await text()); const s = await look(page);
  await page.click('text=Undo'); await page.waitForTimeout(400);
  const back = /Tiếng Việt/.test(await text()); const s2 = await look(page);
  return { gone, back, pass: gone && back && good(s, 2) && good(s2, 2) };
});

await run('rows', desktop, async (page) => {
  await tapFab(page, 'fc-layout'); await page.waitForTimeout(600);
  const tops = await page.evaluate(() => [...document.querySelectorAll('[data-fc-host] > *')].filter((c) => c.querySelector('article') && c.offsetParent && !c.hasAttribute('data-joined') && !c.hasAttribute('data-xab-hidden')).slice(0, 6).map((c) => Math.round(c.firstElementChild.getBoundingClientRect().top)));
  const s = await look(page);
  return { tops, s, pass: tops[0] === tops[1] && tops[2] === tops[3] && tops[4] === tops[5] && tops[2] > tops[0] && s.overlaps === 0 && s.miss === 0 };
});

// Open a profile by a user link on a post and come back: the profile gets the grid,
// and Back restores the feed in the same place and columns.
await run('backFromPost', desktop, async (page) => {
  await page.mouse.move(700, 400);
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 450); await page.waitForTimeout(80); }
  await page.waitForTimeout(400);
  const pos = () => page.evaluate(() => [...document.querySelectorAll('[data-fc-host] > *')].filter((c) => c.querySelector('article')).map((c) => { const r = c.firstElementChild.getBoundingClientRect(); return [c.__it.id, Math.round(r.left), Math.round(r.top)]; }).filter((x) => x[2] > 0 && x[2] < innerHeight));
  const a = await pos();
  const link = await page.evaluate(() => { const e = [...document.querySelectorAll('[data-fc-host] article a[href]')].find((x) => { const y = x.getBoundingClientRect().top; return y > 100 && y < 600; }); const r = e.getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; });
  await page.mouse.click(link.x, link.y); await page.waitForTimeout(800);
  const prof = await page.evaluate(() => ({ path: location.pathname, on: document.documentElement.classList.contains('fc-home'), grid: !!document.querySelector('[data-fc-host] article'), dialog: !!document.querySelector('#fc-dialog[open]'), side: document.querySelector('[data-testid="sidebarColumn"]').offsetWidth }));
  await page.goBack(); await page.waitForTimeout(1200);
  const b = await pos();
  const same = (x, y) => x.length === y.length && x.length > 2 && x.every((v, i) => v[0] === y[i][0] && Math.abs(v[1] - y[i][1]) <= 2 && Math.abs(v[2] - y[i][2]) <= 2);
  return { prof, a: a.slice(0, 4), b: b.slice(0, 4), pass: prof.path === '/u' && prof.on && prof.grid && !prof.dialog && prof.side === 0 && same(a, b) };
});


await run('composer', desktop, async (page) => {
  const st = () => page.evaluate(() => {
    const c = document.querySelector('[data-fc-composer]'), tabs = document.querySelector('[role="tablist"] [role="tab"]')?.closest('[role="tablist"]');
    const sec = document.querySelector('[data-testid="primaryColumn"] section');
    const q = (s) => { const e = document.querySelector(s); return e ? e.offsetHeight : -1; };
    const comp = document.getElementById('composer');
    return { marked: !!c, composerH: comp ? comp.offsetHeight : -1, avatarH: q('[data-testid="composerAvatar"]'), toolBarH: q('[data-testid="toolBar"]'), postH: q('[data-testid="PostButton"]'), tabsH: tabs ? tabs.offsetHeight : -1, hostTop: sec ? Math.round(sec.getBoundingClientRect().top) : -1 };
  });
  const on = await st();
  await tapFab(page, 'fc-gridtoggle'); await page.waitForTimeout(500);
  const off = await st();
  await tapFab(page, 'fc-gridtoggle'); await page.waitForTimeout(500);
  await page.evaluate(() => {
    const old = document.getElementById('composer'), d = document.createElement('div');
    d.id = 'composer'; d.style.height = '116px';
    d.innerHTML = '<div style="display:flex"><div data-testid="composerAvatar" style="width:40px;height:40px;flex:none"></div><div><div data-testid="tweetTextarea_1">new</div><div data-testid="toolBar"><nav><div role="tablist"></div></nav><button data-testid="PostButton">Post</button></div></div></div>';
    old.replaceWith(d);
  });
  await page.waitForTimeout(1200);
  const rerendered = await st();
  const hidden = (s) => s.marked && s.composerH === 0 && s.avatarH === 0 && s.toolBarH === 0 && s.postH === 0 && s.tabsH > 0;
  return { on, off, rerendered, pass: hidden(on) && off.composerH > 0 && off.avatarH > 0 && off.toolBarH > 0 && off.postH > 0 && off.hostTop > on.hostTop && hidden(rerendered) };
});

await run('composerEarly', desktop, async (page) => {
  await page.evaluate(() => {
    const pc = document.querySelector('[data-testid="primaryColumn"]');
    const sec = pc.querySelector('section'), tabs = pc.querySelector('[role="tablist"]');
    if (sec) sec.remove(); if (tabs) tabs.remove();
  });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => ({ marked: !!document.querySelector('[data-fc-composer]'), htmlHidden: getComputedStyle(document.documentElement).display === 'none', bodyVisible: document.body.offsetHeight > 0, htmlClass: document.documentElement.className }));
  return { ...r, pass: !r.marked && !r.htmlHidden && r.bodyVisible };
});

await run('sidebarToggle', desktop, async (page) => {
  const geom = () => page.evaluate(() => {
    const h = document.querySelector('[data-fc-host]').getBoundingClientRect(), hdr = document.querySelector('header[role="banner"]');
    return { left: Math.round(h.left), width: Math.round(h.width), header: getComputedStyle(hdr).display };
  });
  const before = await geom();
  await tapFab(page, 'fc-navtoggle'); await page.waitForTimeout(600);
  const hidden = await geom(); const s = await look(page);
  await page.reload(); await page.waitForTimeout(2000);
  const kept = await geom();
  await tapFab(page, 'fc-navtoggle'); await page.waitForTimeout(600);
  const restored = await geom();
  return { before, hidden, s, kept, restored, pass: before.header !== 'none' && hidden.header === 'none' && hidden.left === 0 && hidden.width > before.width && kept.header === 'none' && restored.header !== 'none' && restored.left > 0 && good(s, 3) };
});

// The button must show whenever X shows its left rail: also with a BottomBar node in
// the page, and in a narrow window that still has the icon rail.
await run('sidebarButtonShown', desktop, async (page) => {
  const seen = async () => {
    const isOpen = await page.evaluate(() => document.getElementById('fc-fabbar').classList.contains('fc-menu-open'));
    if (!isOpen) await page.click('#fc-menu');
    await page.waitForTimeout(80);
    return page.evaluate(() => {
      const b = document.getElementById('fc-navtoggle'), r = b.getBoundingClientRect();
      return r.width > 0 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === b;
    });
  };
  await page.evaluate(() => { const d = document.createElement('div'); d.dataset.testid = 'BottomBar'; document.body.append(d); });
  await page.waitForTimeout(1500); const withBottomBar = await seen();
  await page.evaluate(() => document.querySelector('[data-testid="BottomBar"]').remove());
  await page.addStyleTag({ content: 'header[role="banner"]{display:flex!important} header[role="banner"]>div,header[role="banner"]>div>div{width:68px!important}' });
  await page.setViewportSize({ width: 560, height: 900 }); await page.waitForTimeout(1500);
  const narrow = await seen();
  return { withBottomBar, narrow, pass: withBottomBar && narrow };
});

// A post or article page: both side bars gone, X's own column 750px wide (all of a smaller window), centred.
await run('readPage', { viewport: { width: 1680, height: 900 } }, async (page) => {
  const geom = () => page.evaluate(() => {
    const c = document.querySelector('[data-testid="primaryColumn"]').getBoundingClientRect(), w = (s) => document.querySelector(s).offsetWidth;
    return { off: Math.abs(c.left - (document.documentElement.clientWidth - c.width) / 2) <= 1, w: c.width, nav: w('header[role="banner"]'), side: w('[data-testid="sidebarColumn"]'), over: document.documentElement.scrollWidth > document.documentElement.clientWidth };
  });
  const ok = (g, w = 750) => g.off && g.w === w && !g.nav && !g.side && !g.over, r = {};
  await page.goto('https://x.com/u/status/1000'); await page.waitForTimeout(800); r.post = await geom();
  await page.goBack(); await page.waitForTimeout(1200);
  r.home = await page.evaluate(() => ({ nav: document.querySelector('header[role="banner"]').offsetWidth, read: document.documentElement.classList.contains('fc-read') }));
  await page.goto('https://x.com/u/article/2000'); await page.waitForTimeout(800); r.article = await geom();
  await page.setViewportSize({ width: 700, height: 900 }); await page.waitForTimeout(500); r.narrow = await geom();
  await page.goto('https://x.com/u'); await page.waitForTimeout(800); r.profile = await geom();
  return { ...r, pass: ok(r.post) && ok(r.article) && ok(r.narrow, 700) && r.home.nav > 0 && !r.home.read && r.profile.nav > 0 };
});

// A click on a post opens X's own post page in a dialog; the grid stays behind it untouched.
await run('dialog', desktop, async (page) => {
  await page.mouse.move(700, 400);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 450); await page.waitForTimeout(80); }
  await page.waitForTimeout(1500);
  const pos = () => page.evaluate(() => JSON.stringify([scrollY, location.pathname, [...document.querySelectorAll('[data-fc-host] > *')].map((c) => { const r = c.firstElementChild?.getBoundingClientRect(); return r && [c.__it.id, Math.round(r.left), Math.round(r.top)]; })]));
  const spot = (sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll('[data-fc-host] article ' + sel)].find((x) => { const y = x.getBoundingClientRect().top; return y > 100 && y < 700; }), r = e.getBoundingClientRect(); return [r.left + 4, r.top + 4]; }, sel);
  const isOpen = () => page.evaluate(() => !!document.querySelector('#fc-dialog[open]'));
  const before = await pos(), r = {};
  await page.mouse.click(...await spot('[data-testid="tweetText"]')); await page.waitForTimeout(1500);
  const frame = page.frames().find((f) => /\/status\/\d+$/.test(f.url()));
  r.inside = await frame.evaluate(() => ({ post: !!document.getElementById('thread'), nav: document.querySelector('header[role="banner"]').offsetWidth, side: document.querySelector('[data-testid="sidebarColumn"]').offsetWidth, w: document.querySelector('[data-testid="primaryColumn"]').offsetWidth, over: document.documentElement.scrollWidth > innerWidth, shown: getComputedStyle(frameElement).opacity === '1', buttons: !!document.getElementById('fc-fabbar'), font: !!document.getElementById('fc-x-font') }));
  await page.screenshot({ path: path.join(root, 'artifacts/dialog-1440.png') });
  r.x = await isOpen(); await page.click('#fc-dialog-close'); await page.waitForTimeout(200); r.x = r.x && !(await isOpen());
  const openTime = async () => { await page.mouse.click(...await spot('time')); await page.waitForTimeout(1200); return isOpen(); };
  r.back = await openTime(); await page.goBack(); await page.waitForTimeout(400); r.back = r.back && !(await isOpen());
  r.backdrop = await openTime(); await page.mouse.click(20, 450); await page.waitForTimeout(200); r.backdrop = r.backdrop && !(await isOpen());
  r.esc = await openTime(); await page.frames().at(-1).click('#thread'); await page.keyboard.press('Escape'); await page.waitForTimeout(200); r.esc = r.esc && !(await isOpen());
  // Esc also when X stops every key itself, with the focus outside the frame, and at once.
  await page.evaluate(() => window.addEventListener('keydown', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true));
  r.esc2 = await openTime(); await page.keyboard.press('Escape'); await page.waitForTimeout(200); r.esc2 = r.esc2 && !(await isOpen());
  r.same = before === await pos();
  await page.evaluate(() => { window.__hits.length = 0; });
  await page.mouse.click(...await spot('[data-testid="like"]')); await page.waitForTimeout(200);
  r.like = await page.evaluate(() => window.__hits.length === 1 && window.__hits[0].trusted && !document.querySelector('#fc-dialog[open]'));
  const n = r.inside;
  return { ...r, pass: n.post && !n.nav && !n.side && n.w === 898 && n.shown && !n.over && !n.buttons && n.font && r.x && r.back && r.backdrop && r.esc && r.esc2 && r.same && r.like };
});

// The article card opens the dialog too: 900px, then the width set in the Aa panel.
await run('articleDialog', { viewport: { width: 2056, height: 1000 } }, async (page) => {
  await page.click('#card [data-testid="article-cover-image"]'); await page.waitForTimeout(1500);
  const frame = page.frames().find((f) => /\/status\/1003$/.test(f.url()));
  const s = frame && await frame.evaluate(() => ({ col: document.querySelector('[data-testid="primaryColumn"]').offsetWidth, text: document.querySelector('[data-testid="twitterArticleRichTextView"]').offsetWidth, over: document.documentElement.scrollWidth > innerWidth }));
  await page.screenshot({ path: path.join(root, 'artifacts/article-dialog-2056.png') });
  await page.click('#fc-dialog-close'); await tapFab(page, 'xab-fab'); await page.fill('#xab-dialog-w', '1200'); await tapFab(page, 'xab-fab');
  await page.click('#card [data-testid="article-cover-image"]'); await page.waitForTimeout(1000);
  const set = await page.evaluate(() => document.getElementById('fc-dialog').offsetWidth);
  return { ...s, set, path: new URL(page.url()).pathname, pass: !!s && s.col === 898 && s.text >= 850 && set === 1200 && !s.over && page.url().endsWith('/home') };
});

// Posts X joins with a line stay one under the other, touching, in both layouts.
await run('joinedPosts', { viewport: { width: 1900, height: 1000 } }, async (page) => {
  const pairs = () => page.evaluate(() => [...document.querySelectorAll('[data-fc-host] > [data-joined]')].map((c) => {
    const p = [...c.parentElement.children].find((x) => +x.__it.id === +c.__it.id - 1); if (!p) return null;
    const a = p.firstElementChild.getBoundingClientRect(), b = c.firstElementChild.getBoundingClientRect();
    return [c.__it.id, Math.round(b.left - a.left), Math.round(b.top - a.bottom)];
  }).filter(Boolean));
  const r = { masonry: await pairs(), marks: await page.evaluate(() => [document.querySelectorAll('[data-fc-joined]').length, document.querySelectorAll('[data-joined]').length]) };
  await page.screenshot({ path: path.join(root, 'artifacts/joined-posts.png') });
  await page.mouse.move(900, 500); for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 450); await page.waitForTimeout(120); }
  await page.waitForTimeout(500); r.scrolled = await pairs(); r.look = await look(page);
  await tapFab(page, 'fc-layout'); await page.waitForTimeout(500); r.rows = await pairs(); r.rowsOverlaps = (await look(page)).overlaps;
  const good = (l) => l.length > 1 && l.every((x) => x[1] === 0 && Math.abs(x[2]) <= 1);
  return { ...r, pass: good(r.masonry) && good(r.scrolled) && good(r.rows) && r.marks[0] === r.marks[1] && r.look.overlaps === 0 && r.look.cols > 2 && r.rowsOverlaps === 0 };
});

// X refuses the frame (userscript, logged in): the post opens in the page with no reload,
// Back returns to the feed, and the next click is X's own.
await run('frameDenied', desktop, async (page) => {
  await page.context().route('https://x.com/u/status/**', (r) => (r.request().frame().parentFrame() ? r.fulfill({ contentType: 'text/html', headers: { 'x-frame-options': 'DENY' }, body: '<html><body>no</body></html>' }) : r.fallback()));
  page.removeAllListeners('console'); // Chrome reports the refusal
  await page.reload(); await page.waitForSelector('[data-fc-host] article'); await page.waitForTimeout(500); // the frame kept ready is refused too
  await page.evaluate(() => { window.__same = 1; });
  const click = async () => { const p = await page.evaluate(() => { const r = [...document.querySelectorAll('[data-fc-host] article time')].find((x) => x.getBoundingClientRect().top > 100).getBoundingClientRect(); return [r.left + 4, r.top + 4]; }); await page.mouse.click(...p); };
  const st = () => page.evaluate(() => ({ path: location.pathname, post: !!document.getElementById('thread'), dialog: !!document.querySelector('#fc-dialog[open]'), same: window.__same === 1 }));
  const r = {}, inPage = (s) => /^\/u\/status\/\d+$/.test(s.path) && s.post && !s.dialog && s.same;
  await click(); await page.waitForTimeout(4500); r.first = await st();
  await page.goBack(); await page.waitForTimeout(1200); r.back = await st();
  await click(); await page.waitForTimeout(300); r.second = await st();
  return { ...r, pass: inPage(r.first) && r.back.path === '/home' && !r.back.post && r.back.same && inPage(r.second) };
});

// X draws nothing in the frame: the full post page opens instead of an empty dialog.
await run('dialogFallback', desktop, async (page) => {
  await page.context().route('https://x.com/u/status/**', (r) => (r.request().frame().parentFrame() ? r.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }) : r.fallback()));
  await page.reload(); await page.waitForSelector('[data-fc-host] article'); await page.waitForTimeout(500);
  const p = await page.evaluate(() => { const r = [...document.querySelectorAll('[data-fc-host] article time')].find((x) => x.getBoundingClientRect().top > 100).getBoundingClientRect(); return [r.left + 4, r.top + 4]; });
  await page.mouse.click(...p); await page.waitForTimeout(14500);
  const s = await page.evaluate(() => ({ path: location.pathname, post: !!document.getElementById('thread'), dialog: !!document.querySelector('#fc-dialog[open]') }));
  return { ...s, pass: /^\/u\/status\/\d+$/.test(s.path) && s.post && !s.dialog };
});

await run('gridOff', desktop, async (page) => {
  await tapFab(page, 'fc-gridtoggle'); await page.waitForTimeout(600);
  const off = () => page.evaluate(() => ({ host: !!document.querySelector('[data-fc-host]'), w: document.querySelector('[data-testid="cellInnerDiv"]').offsetWidth, vars: document.querySelectorAll('[style*="--fc-y"]').length, side: document.querySelector('[data-testid="sidebarColumn"]').offsetWidth }));
  const a = await off(); await page.reload(); await page.waitForTimeout(2000); const b = await off();
  await tapFab(page, 'fc-gridtoggle'); await page.waitForTimeout(800); const on = await look(page);
  const plain = (s) => !s.host && s.w === 600 && s.vars === 0 && s.side === 350;
  return { a, b, pass: plain(a) && plain(b) && good(on, 2) };
});

// Profile page (@user) and its tabs (with_replies, reposts, media): X's profile timeline
// gets the same grid as home, sidebar hidden, grid toggle shown; desktop buttons are the
// same one button bottom-right, the menu opens above it.
await run('profile', desktop, async (page) => {
  const tabs = {};
  for (const path of ['/u', '/u/with_replies', '/u/reposts', '/u/media']) {
    await page.goto('https://x.com' + path); await page.waitForSelector('[data-fc-host] article', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1200);
    const s = await look(page);
    const meta = await page.evaluate(() => ({
      cls: document.documentElement.className,
      side: document.querySelector('[data-testid="sidebarColumn"]').offsetWidth,
      nav: document.querySelector('header[role="banner"]').offsetWidth,
      toggle: getComputedStyle(document.getElementById('fc-gridtoggle')).display,
      path: location.pathname,
    }));
    tabs[path] = { s, meta, pass: good(s, 2) && /fc-home/.test(meta.cls) && meta.side === 0 && meta.nav > 0 && meta.toggle !== 'none' && meta.path === path };
  }
  const bar = await page.evaluate(() => {
    const trig = document.getElementById('fc-menu').getBoundingClientRect();
    return { right: Math.round(innerWidth - trig.right), bottom: Math.round(innerHeight - trig.bottom), w: Math.round(trig.width), h: Math.round(trig.height), closed: getComputedStyle(document.getElementById('fc-menu-pop')).display === 'none' };
  });
  await page.click('#fc-menu');
  const menu = await page.evaluate(() => {
    const pop = document.getElementById('fc-menu-pop'), items = [...pop.querySelectorAll('button')].map((e) => e.getBoundingClientRect()).filter((q) => q.width > 0);
    const trig = document.getElementById('fc-menu').getBoundingClientRect();
    return { n: items.length, column: items.every((q, i, a) => i === 0 || Math.abs(q.left - a[0].left) <= 2), above: items.every((q) => q.bottom <= trig.top + 1), inView: items.every((q) => q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight) };
  });
  await page.mouse.click(5, 5);
  const strip = bar.closed && bar.right === 8 && bar.bottom === 124 && bar.w === 40 && bar.h === 40 && menu.n >= 2 && menu.column && menu.above && menu.inView;
  return { tabs, bar, menu, pass: Object.values(tabs).every((t) => t.pass) && strip };
});

await browser.close();
console.log(JSON.stringify(result, null, 1)); console.log('Videos:', videos);
const ok = Object.values(result).every((r) => r.pass);
console.log(Object.entries(result).map(([k, r]) => (r.pass ? 'ok   ' : 'FAIL ') + k).join('\n')); console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
