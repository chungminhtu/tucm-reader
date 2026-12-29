// ==UserScript==
// @name         TUCM Reader (X)
// @name:vi      TUCM Reader (X)
// @namespace    x-adblock-edge
// @version      2026.1229.2205
// @description  TUCM Reader for x.com: masonry grid, per-device columns, fonts, and ad hiding (EN/VI). Network: Google Fonts only.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      fonts.googleapis.com
// @connect      fonts.gstatic.com
// @downloadURL  https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js
// @updateURL    https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js
// ==/UserScript==
/* public/x-adblock.js \u2014 shared X ad hider (extension + userscript) */
(function () {
  'use strict';
  if (window.__xabAdblock) return;

  var LABELS = {
    'promoted': 1,
    'ad': 1,
    'ads': 1,
    'sponsored': 1,
    'qu\u1ea3ng c\u00e1o': 1,
    '\u0111\u01b0\u1ee3c qu\u1ea3ng b\u00e1': 1,
    '\u0111\u01b0\u1ee3c t\u00e0i tr\u1ee3': 1
  };
  var PREFIXES = [
    'promoted by',
    '\u0111\u01b0\u1ee3c qu\u1ea3ng b\u00e1 b\u1edfi',
    'qu\u1ea3ng c\u00e1o b\u1edfi',
    'ad from',
    'qu\u1ea3ng c\u00e1o t\u1eeb'
  ];

  var FIRST = Object.keys(LABELS).concat(PREFIXES).map(function (s) { return s.charAt(0); }).join('');

  var queue = [];
  var queued = new Set();
  var changed = new Set();
  var rafPending = false;
  var styleInjected = false;

  function normalize(s) {
    return String(s || '')
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  function ensureStyle() {
    if (styleInjected) return;
    var css = '[data-xab-hidden]{display:none !important}';
    var root = document.documentElement || document.head || document.body;
    if (!root) return;
    var el = document.createElement('style');
    el.textContent = css;
    (document.head || document.documentElement || document.body).appendChild(el);
    styleInjected = true;
  }

  function directText(el) {
    var text = '';
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) text += n.nodeValue;
    // Most text is no label: its first letter tells, before the costly normalize().
    text = text.trim();
    return text && FIRST.indexOf(text.charAt(0).toLowerCase()) >= 0 ? normalize(text) : '';
  }

  function isLabelText(t) {
    if (!t || FIRST.indexOf(t.charAt(0)) < 0) return false;
    if (LABELS[t]) return true;
    for (var i = 0; i < PREFIXES.length; i++) {
      var pf = PREFIXES[i];
      if (t.indexOf(pf) === 0 && (t.length === pf.length || t.charAt(pf.length) === ' ')) return true;
    }
    return false;
  }

  function shouldSkip(el) {
    if (el.closest('[data-testid="tweetText"]')) return true;
    if (el.closest('[contenteditable="true"]')) return true;
    if (el.closest('[data-testid="UserName"]')) return true;
    var a = el.closest('a[href]');
    if (a && a.closest('[data-testid="User-Name"]')) return true;
    return false;
  }

  function hideContainer(from, reason) {
    var node = from;
    while (node && node !== document && node !== document.documentElement) {
      if (node.classList && node.classList.contains('fc-card')) {
        node.setAttribute('data-xab-hidden', '1');
        node.setAttribute('data-xab-reason', reason);
        return;
      }
      node = node.parentElement;
    }
    node = from;
    while (node && node !== document && node !== document.documentElement) {
      if (node.getAttribute && node.getAttribute('data-testid') === 'cellInnerDiv') {
        node.setAttribute('data-xab-hidden', '1');
        node.setAttribute('data-xab-reason', reason);
        return;
      }
      node = node.parentElement;
    }
    node = from;
    while (node && node !== document && node !== document.documentElement) {
      if (node.tagName === 'ARTICLE') {
        node.setAttribute('data-xab-hidden', '1');
        node.setAttribute('data-xab-reason', reason);
        return;
      }
      node = node.parentElement;
    }
  }

  // The text first: it rules out nearly every element, and shouldSkip climbs the page four times.
  function isLabel(el) { return isLabelText(directText(el)) && !shouldSkip(el); }

  // Only elements holding text can be a label, so let the browser walk the text nodes.
  function scanElement(el) {
    if (!el || el.nodeType !== 1 || el.hasAttribute('data-xab-hidden')) return;
    var walk = document.createTreeWalker(el, 4); // 4 = NodeFilter.SHOW_TEXT
    for (var n = walk.nextNode(), last = null; n; n = walk.nextNode()) {
      var p = n.parentNode;
      if (p === last) continue; // directText already took all its text
      last = p;
      if (!isLabel(p) || p.closest('[data-xab-hidden]')) continue;
      ensureStyle();
      hideContainer(p, 'label');
    }
  }

  function checkNoTime(cell) {
    if (!cell || cell.nodeType !== 1) return;
    if (cell.hasAttribute('data-xab-hidden')) return;
    var art = cell.querySelector('article');
    if (!art) return;
    if (art.querySelector('[data-testid="User-Name"]') && !art.querySelector('time')) {
      ensureStyle();
      cell.setAttribute('data-xab-hidden', '1');
      cell.setAttribute('data-xab-reason', 'notime');
    }
  }

  function processNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      var p = node.parentElement;
      if (p) scanElement(p);
      return;
    }
    if (node.nodeType !== 1) return;
    scanElement(node);
    if (node.getAttribute && node.getAttribute('data-testid') === 'cellInnerDiv') {
      checkNoTime(node);
    } else {
      var cells = node.querySelectorAll ? node.querySelectorAll('[data-testid="cellInnerDiv"]') : [];
      for (var i = 0; i < cells.length; i++) checkNoTime(cells[i]);
    }
  }

  // Something was added to or removed from this element. What was added is queued by itself, so
  // never walk the element again: for the list that would be every post, at each new post.
  function checkChanged(el) {
    if (el.nodeType !== 1 || el.closest('[data-xab-hidden]')) return;
    if (isLabel(el)) { ensureStyle(); hideContainer(el, 'label'); return; }
    var cell = el.closest('[data-testid="cellInnerDiv"]');
    if (cell) checkNoTime(cell);
  }

  function flush() {
    rafPending = false;
    var targets = changed;
    changed = new Set();
    var batch = queue;
    queue = [];
    queued.clear();
    for (var i = 0; i < batch.length; i++) processNode(batch[i]);
    targets.forEach(checkChanged);
  }

  function enqueue(node) {
    if (!node) return;
    if (queued.has(node)) return;
    queued.add(node);
    queue.push(node);
    schedule();
  }

  function schedule() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(flush);
  }

  var stale = true; // the page changed since the last sweep: a quiet page costs nothing
  function tick() { if (stale) sweep(); }
  function sweep() {
    stale = false;
    ensureStyle();
    var cells = document.querySelectorAll('[data-testid="cellInnerDiv"]');
    for (var i = 0; i < cells.length; i++) {
      scanElement(cells[i]);
      checkNoTime(cells[i]);
    }
    var cards = document.querySelectorAll('#fc-grid .fc-card');
    for (var j = 0; j < cards.length; j++) {
      scanElement(cards[j]);
    }
  }

  function onMutations(muts) {
    stale = true;
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === 'characterData') {
        enqueue(m.target && m.target.parentElement ? m.target.parentElement : m.target);
        continue;
      }
      if (m.type === 'childList') {
        var added = m.addedNodes;
        for (var j = 0; j < added.length; j++) enqueue(added[j]);
        changed.add(m.target);
        schedule();
      }
    }
  }

  function start() {
    ensureStyle();
    var root = document.documentElement || document;
    try {
      var mo = new MutationObserver(onMutations);
      mo.observe(root, { childList: true, subtree: true, characterData: true });
    } catch (e) { /* ignore */ }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', sweep);
    } else {
      sweep();
    }
    setInterval(tick, 1000);
  }

  window.__xabAdblock = { sweep: sweep, version: 1 };
  start();
})();
(() => {
  'use strict';
// Adapter: gives the unmodified FontChanger x-masonry.js the few chrome.* APIs it calls,
// backed by GM_* (or localStorage) and GM_xmlhttpRequest. This is a port of src/background.ts.
const chrome = (() => {
  const STORE = 'xab-chrome-store-v1';
  const FONT_CACHE = 'xab-fontcss-v1:';
  const KEEP = { latin: 1, 'latin-ext': 1, vietnamese: 1 };
  const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  function sget(k) { try { if (hasGM) { const v = GM_getValue(k, null); return v == null ? null : v; } return localStorage.getItem(k); } catch (_) { return null; } }
  function sset(k, v) { try { if (hasGM) GM_setValue(k, v); else localStorage.setItem(k, v); } catch (_) {} }
  function readStore() { try { return JSON.parse(sget(STORE) || '{}'); } catch (_) { return {}; } }

  // Google Fonts picks the CSS by User-Agent. Edge Android ("EdgA") gets one TrueType
  // block with no /* subset */ comments, so ask as desktop Chrome to get woff2 subsets.
  const FONT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const MIME = { woff2: 'font/woff2', woff: 'font/woff', truetype: 'font/ttf', opentype: 'font/otf' };
  function gm(url, type, headers) {
    return new Promise((res, rej) => {
      if (typeof GM_xmlhttpRequest !== 'function') return rej(new Error('no GM_xmlhttpRequest'));
      GM_xmlhttpRequest({
        method: 'GET', url, responseType: type, timeout: 20000, headers: headers || {},
        onload: (r) => (r.status >= 200 && r.status < 300 ? res(r.response) : rej(new Error('HTTP ' + r.status))),
        onerror: () => rej(new Error('network')), ontimeout: () => rej(new Error('timeout')),
      });
    });
  }
  function b64(buf) {
    const a = new Uint8Array(buf); let out = '';
    for (let i = 0; i < a.length; i += 0x8000) out += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(out);
  }
  // FETCH_FONT_CSS: Google Fonts CSS -> woff2 inlined as data: URIs (x.com CSP font-src allows data:).
  // Only latin, latin-ext and vietnamese subsets are kept (keeps Vietnamese diacritics, small size).
  async function fontCss(fontUrl) {
    const cached = sget(FONT_CACHE + fontUrl);
    if (cached) return cached;
    const css = await gm(fontUrl, 'text', { 'User-Agent': FONT_UA });
    async function inline(block) {
      const u = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('(\w+)'\)/.exec(block);
      if (!u) return null;
      return block.replace(u[1], 'data:' + (MIME[u[2]] || 'font/woff2') + ';base64,' + b64(await gm(u[1], 'arraybuffer')));
    }
    const re = /\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g; let m; const out = [];
    while ((m = re.exec(css))) {
      if (!KEEP[m[1]]) continue;
      const b = await inline(m[2]); if (b) out.push(b);
    }
    // Fallback: the UA header was not applied and Google sent whole-font blocks (no subsets).
    if (!out.length) {
      const all = css.match(/@font-face\s*\{[^}]*\}/g) || [];
      for (const blk of all) { const b = await inline(blk); if (b) out.push(b); }
    }
    if (!out.length) throw new Error('no font blocks');
    const res = out.join('\n');
    sset(FONT_CACHE + fontUrl, res);
    return res;
  }
  // x.com's page CSP font-src does not allow data: URLs, so @font-face rules with data: URIs are
  // blocked. Register each face with the FontFace API from an ArrayBuffer instead: that is not a
  // URL load, so CSP font-src does not apply. Returns the number of faces that loaded.
  const added = {};
  async function registerFaces(css) {
    const blocks = css.match(/@font-face\s*\{[^}]*\}/g) || [];
    let ok = 0;
    for (const blk of blocks) {
      const fam = /font-family:\s*['"]?([^;'"]+)/.exec(blk);
      const data = /url\(data:[^;]+;base64,([^)]+)\)/.exec(blk);
      if (!fam || !data) continue;
      const key = fam[1] + '|' + data[1].slice(0, 64) + data[1].length;
      if (added[key]) { ok++; continue; }
      const desc = {};
      const w = /font-weight:\s*([^;]+);/.exec(blk); if (w) desc.weight = w[1].trim();
      const st = /font-style:\s*([^;]+);/.exec(blk); if (st) desc.style = st[1].trim();
      const ur = /unicode-range:\s*([^;]+);/.exec(blk); if (ur) desc.unicodeRange = ur[1].trim();
      desc.display = 'swap';
      const bin = atob(data[1]); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      try {
        const face = new FontFace(fam[1].trim(), buf.buffer, desc);
        await face.load();
        document.fonts.add(face);
        added[key] = face; ok++;
      } catch (_) {}
    }
    if (!ok) throw new Error('font faces failed to load');
    return ok;
  }
  const listeners = [];
  const api = {
    storage: {
      local: {
        get(defaults, cb) {
          const st = readStore();
          const out = Object.assign({}, defaults || {});
          Object.keys(out).forEach((k) => { if (k in st) out[k] = st[k]; });
          setTimeout(() => cb && cb(out), 0);
        },
        set(obj, cb) {
          const st = readStore(); const ch = {};
          Object.keys(obj).forEach((k) => { ch[k] = { oldValue: st[k], newValue: obj[k] }; st[k] = obj[k]; });
          sset(STORE, JSON.stringify(st));
          setTimeout(() => { listeners.forEach((l) => { try { l(ch, 'local'); } catch (_) {} }); cb && cb(); }, 0);
        },
      },
      onChanged: { addListener(l) { listeners.push(l); } },
    },
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version: 'userscript' }),
      sendMessage(msg, cb) {
        const done = (r) => { try { cb && cb(r); } catch (_) {} };
        // Font load result is kept for the Aa panel status line (evidence on phones, no console there).
        const fontStatus = (st) => { api.fontStatus = st; try { window.dispatchEvent(new CustomEvent('xab-font-status')); } catch (_) {} };
        // The CSS sent back is only a comment: the faces are already in document.fonts, and data: rules
        // would only be blocked by CSP.
        if (msg && msg.type === 'FETCH_FONT_CSS') fontCss(msg.fontUrl).then(registerFaces).then((n) => { fontStatus({ url: msg.fontUrl, ok: true, size: n }); done({ success: true, css: '/* ' + n + ' font faces via FontFace API */' }); }, (e) => { fontStatus({ url: msg.fontUrl, ok: false, error: String(e.message) }); done({ success: false, error: String(e.message) }); });
        else done({ success: false, error: 'unknown message' });
      },
    },
  };
  return api;
})();

  const XCSS = "/* X (Twitter) masonry grid: static CSS (bypasses X's CSP).\n   Pairs with public/x-masonry.js, which styles X's OWN live cells; nothing here\n   covers, clones or disables X's controls.\n\n   html.fc-home   the grid is on (/home).\n   html.fc-multi  two or more columns; with one column X keeps its own positions.\n   [data-fc-host] X's list container, [data-fc-wide] its ancestors up to <main>. */\n\n/* Full width: keep X's left nav, hide the right sidebar, let the list grow. */\nhtml.fc-home [data-fc-composer] {\n  display: none !important;\n}\nhtml.fc-nav-off header[role=\"banner\"] {\n  display: none !important;\n}\n/* Post or article page: no side bars, X's own column in the middle. */\n@media (min-width: 600px) {\n  html.fc-read header[role=\"banner\"],\n  html.fc-read [data-testid=\"sidebarColumn\"] {\n    display: none !important;\n  }\n  html.fc-read main[role=\"main\"] {\n    align-items: stretch !important;\n  }\n  /* The wrappers around the column, never anything inside it. */\n  html.fc-read main[role=\"main\"] div:not([data-testid=\"primaryColumn\"], [data-testid=\"primaryColumn\"] *) {\n    width: 100% !important;\n    max-width: none !important;\n  }\n  html.fc-read [data-testid=\"primaryColumn\"] {\n    margin: 0 auto !important;\n  }\n  /* A reading column of 750px on a big screen. In the dialog it fills the dialog,\n     which has its own width. */\n  html.fc-read [data-testid=\"primaryColumn\"] {\n    width: 100% !important;\n    max-width: 750px !important; /* not width: X's column grows (flex) past any width */\n  }\n  html.fc-read.fc-framed [data-testid=\"primaryColumn\"] {\n    max-width: none !important;\n  }\n  html.fc-read [data-fc-read] {\n    box-sizing: border-box !important;\n    width: 100% !important;\n    max-width: none !important;\n  }\n}\nhtml.fc-home [data-testid=\"sidebarColumn\"] {\n  display: none !important;\n}\nhtml.fc-home header[role=\"banner\"] {\n  flex-grow: 0 !important;\n}\n/* Pin X's centered nav rail (the fixed header>div>div) to the left edge. */\nhtml.fc-home header[role=\"banner\"] > div > div {\n  left: 0 !important;\n}\nhtml.fc-home main[role=\"main\"] {\n  align-items: stretch !important;\n  min-width: 0 !important;\n}\nhtml.fc-home [data-fc-wide] {\n  width: 100% !important;\n  max-width: none !important;\n}\n\n/* Not inherited: else a moved card restyles every element of its post. */\n@property --fc-x { syntax: '*'; inherits: false; }\n@property --fc-y { syntax: '*'; inherits: false; }\n@property --fc-h { syntax: '*'; inherits: false; }\n\n/* Columns. X's inline translateY stays untouched but is overridden here; the script\n   sets the variables on each cell. The wrapper height drives X's virtualizer. */\nhtml.fc-multi [data-testid=\"primaryColumn\"] [data-testid=\"cellInnerDiv\"] {\n  position: absolute !important;\n  top: 0;\n  left: 0;\n  width: var(--fc-w) !important;\n  height: var(--fc-h, auto) !important;\n  overflow: visible !important;\n  transform: translate(var(--fc-x, 0px), var(--fc-y, 0px)) !important;\n  pointer-events: none; /* the wrapper may reach over another card: only its content takes clicks */\n}\nhtml.fc-multi [data-testid=\"primaryColumn\"] [data-testid=\"cellInnerDiv\"] > * {\n  pointer-events: auto;\n}\n/* A hidden ad keeps its (1px) wrapper, so X still measures the height we set. */\nhtml.fc-multi [data-testid=\"cellInnerDiv\"][data-xab-hidden] {\n  display: block !important;\n}\nhtml.fc-multi [data-testid=\"cellInnerDiv\"][data-xab-hidden] > * {\n  display: none !important;\n}\n/* The card is the cell's content box. X draws its divider there: replace it. */\nhtml.fc-multi [data-fc-card] > div {\n  box-sizing: border-box;\n  border: 1px solid rgba(128, 128, 128, 0.25) !important;\n  border-radius: 14px;\n}\n/* Touch, columns: also less room under the buttons and smaller corners. The buttons\n   themselves keep X's size. */\n@media (pointer: coarse) {\n  html.fc-multi [data-fc-av] + * {\n    padding-bottom: 6px !important;\n  }\n  html.fc-multi [data-fc-card] > div {\n    border-radius: 8px;\n  }\n}\n/* X is still filling a card that came back: its outline at the height kept for it. */\nhtml.fc-multi [data-fc-filling]::before {\n  content: '';\n  position: absolute;\n  top: 0;\n  left: 0;\n  box-sizing: border-box;\n  width: 100%;\n  height: var(--fc-box);\n  border: 1px solid rgba(128, 128, 128, 0.25);\n  border-radius: 14px;\n}\n@media (pointer: coarse) {\n  html.fc-multi [data-fc-filling]::before { border-radius: 8px; }\n}\nhtml.fc-multi [data-fc-filling] > div { border-color: transparent !important; }\n/* Posts X joins with a line: one card, one under the other. */\nhtml.fc-multi [data-fc-joined] > div {\n  border-top: 0 !important;\n  border-top-left-radius: 0;\n  border-top-right-radius: 0;\n}\nhtml.fc-multi [data-fc-joined-next] > div {\n  border-bottom: 0 !important;\n  border-bottom-left-radius: 0;\n  border-bottom-right-radius: 0;\n}\nhtml.fc-multi [data-fc-host] article {\n  border-radius: 14px;\n  max-width: 100%;\n}\n\n/* Text and media use the full card width: the avatar column sits in the row's\n   top-left corner and only the header line (user name, \"...\" menu) is indented. */\nhtml.fc-home [data-fc-row] {\n  display: block !important;\n  position: relative !important;\n  min-height: 40px !important;\n}\nhtml.fc-home [data-fc-av] {\n  position: absolute !important;\n  top: 0 !important;\n  left: 0 !important;\n  width: 40px !important;\n  height: 40px !important;\n  margin: 0 !important;\n  z-index: 1;\n}\nhtml.fc-home [data-fc-hdr] {\n  margin-left: 52px !important;\n  min-height: 40px !important;\n}\n\n/* Read easily: never clamp tweet text X already loaded. */\n[data-testid=\"tweetText\"] {\n  -webkit-line-clamp: unset !important;\n  max-height: none !important;\n  overflow: visible !important;\n}\n\n/* Floating buttons: layout pill (#fc-layout), grid on/off (#fc-gridtoggle) and\n   the userscript text panel (#xab-fab) are icon-only soft-corner squares with one\n   style. Phones and touch screens: a row in the page itself, see below. Elsewhere: one\n   VERTICAL strip on the right side of the window, with padding to\n   the bottom. Pure CSS, no measuring: it sits ABOVE X's Grok + Chat cluster (top edge\n   113 px from the bottom, 46 px circles at right 17 px; read off the owner's 1600x943 screenshot,\n   assumed 1 screenshot px = 1 CSS px) with a gap; low\n   windows move the strip left of that cluster. z-index 1 and first in <body>: below X's own\n   buttons, Chat box and menus (assumed to be stacked higher, not checked on real x.com), so\n   X's buttons always stay on top and clickable. Not gated by html.fc-home: #xab-fab shows on every page. */\n#fc-fabbar {\n  position: fixed;\n  right: 8px;\n  bottom: calc(124px + env(safe-area-inset-bottom, 0px));\n  z-index: 1;\n  display: flex;\n  flex-direction: column;\n  align-items: flex-end;\n  gap: 6px;\n}\n#fc-fabbar:empty { display: none; }\n@media (max-height: 440px) { #fc-fabbar { right: 72px; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); } }\n/* Phone, and touch screens of any width: posts fill the screen, so a floating button always\n   covers one. The buttons are a row at the top of the page: it pushes X down and scrolls away. */\n@media (max-width: 599px), (pointer: coarse) {\n  #fc-fabbar {\n    position: static;\n    flex-direction: row;\n    justify-content: flex-end;\n    align-items: center;\n    box-sizing: border-box;\n    height: 48px;\n    padding: 0 8px;\n  }\n}\n/* X's photo / video viewer is open. The row keeps its place, so the page behind does not move. */\nhtml.fc-media #fc-fabbar,\nhtml.fc-media #xab-panel {\n  visibility: hidden !important;\n}\n#xab-panel {\n  position: fixed;\n  right: 70px;\n  bottom: 8px;\n  z-index: 1;\n  width: min(250px, calc(100vw - 12px));\n  max-height: calc(100vh - 16px);\n  overflow-y: auto;\n  box-sizing: border-box;\n  padding: 8px;\n  border-radius: 12px;\n  background: #16181c;\n  border: 1px solid #2f3336;\n  box-shadow: 0 4px 20px rgba(0, 0, 0, .5);\n}\n@media (max-width: 500px) { #xab-panel { bottom: 61px; max-height: calc(100vh - 69px); } }\n@media (max-height: 440px) { #xab-panel { right: 124px; } }\n#fc-reload { order: 0; }\n#fc-layout { order: 1; }\n#fc-gridtoggle { order: 2; }\n#fc-navtoggle { order: 3; }\n#xab-fab { order: 4; }\n#fc-reload,\n#fc-layout,\n#fc-gridtoggle,\n#fc-navtoggle,\n#xab-fab {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex: 0 0 40px;\n  width: 40px;\n  height: 40px;\n  margin: 0;\n  padding: 0;\n  white-space: nowrap;\n  font: 700 15px/1 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;\n  color: #fff;\n  background: #1d9bf0;\n  border: none;\n  border-radius: 12px;\n  cursor: pointer;\n  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);\n}\n#fc-fabbar svg { display: block; flex: none; }\n/* Keep the button glyphs (Aa) in the system UI font: the chosen reading font is\n   forced on \"body *\", and this id selector is more specific. */\n#fc-fabbar,\n#fc-fabbar * {\n  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;\n}\n#fc-reload:hover,\n#fc-layout:hover,\n#fc-gridtoggle:hover,\n#fc-navtoggle:hover,\n#xab-fab:hover {\n  background: #1a8cd8;\n}\n\n/* Phone, and touch screens of any width (foldable, tablet): tighter padding. */\n@media (max-width: 599px), (pointer: coarse) {\n  [data-fc-host] article {\n    padding-left: 8px !important;\n    padding-right: 8px !important;\n  }\n}\n\n/* Quote with condensed media: X lays it out as a row [testCondensedMedia thumb | text]\n   sized for its ~550px column. In a narrow card that squeezes the text: stack it.\n   fc-narrow comes from the script, which knows the card width: a container query made\n   the browser style every new post twice. */\nhtml.fc-home.fc-narrow [data-fc-condensed] {\n  flex-direction: column !important;\n}\nhtml.fc-home.fc-narrow [data-fc-condensed] > * {\n  width: 100% !important;\n  flex-basis: auto !important;\n  margin-left: 0 !important;\n  margin-right: 0 !important;\n}\n\n/* No browser pull-to-refresh / scroll chaining on any X page (grid and normal\n   page). X's own JS pull-to-refresh is stopped in x-masonry.js. */\nhtml, body {\n  overscroll-behavior-y: none !important;\n}\n\n/* Quoted post: a light gray box, so a quote is clear from the post around it.\n   X pads its quote box 12px; in a grid card or reading column that is too much, so\n   the box keeps a tighter padding. */\n[data-fc-quote] {\n  background-color: rgba(128, 128, 128, 0.12) !important;\n}\nhtml.fc-home [data-fc-quote],\nhtml.fc-read [data-fc-quote] {\n  padding: 8px !important;\n}\n@media (pointer: coarse), (max-width: 599px) {\n  html.fc-home [data-fc-quote],\n  html.fc-read [data-fc-quote] {\n    padding: 6px !important;\n  }\n}\n\n/* Quoted X Article: X places the full-width article card (article-cover-image)\n   in the same flex-direction:row container as the quote's tweetText (flex:8 1 0%).\n   The article card takes 100% width, squeezing the tweetText sibling to 0px wide;\n   with our line-clamp override above, that 0px-wide text wraps one character per\n   line and stretches the quote box to thousands of pixels of empty gray space.\n   Stack the row vertically so the article card and any quote text sit cleanly. */\n[data-fc-stack] {\n  flex-direction: column !important;\n}\n[data-fc-stack] > * {\n  width: 100% !important;\n  flex-basis: auto !important;\n  margin-left: 0 !important;\n  margin-right: 0 !important;\n}\n\n/* A post opened over the page (public/x-dialog.js): X's own post page in a frame. */\n#fc-dialog {\n  position: fixed;\n  inset: 0;\n  z-index: 2147483647;\n  box-sizing: border-box;\n  width: max(min(600px, 94vw), min(var(--fc-dialog-w, 900px), calc(100vw - 200px)));\n  height: 94vh;\n  max-width: none;\n  max-height: none;\n  margin: auto;\n  padding: 0;\n  overflow: hidden;\n  border: 1px solid rgba(128, 128, 128, 0.35);\n  border-radius: 16px;\n}\n/* Closed, it keeps its frame at full size out of the window: X's page stays ready in it,\n   and what X does only on screen (video) stops. */\n#fc-dialog:not([open]) {\n  display: block;\n  visibility: hidden;\n  pointer-events: none;\n  transform: translateX(-200vw);\n}\n#fc-dialog-back { display: none; position: fixed; inset: 0; z-index: 2147483646; background: rgba(0, 0, 0, 0.6); }\n#fc-dialog[open] + #fc-dialog-back { display: block; }\n#fc-dialog-frame { display: block; width: 100%; height: 100%; border: 0; opacity: 0; }\n#fc-dialog-close {\n  position: absolute;\n  top: 8px;\n  right: 12px;\n  width: 36px;\n  height: 36px;\n  border: 0;\n  border-radius: 50%;\n  background: rgba(15, 20, 25, 0.75);\n  color: #fff;\n  font-size: 16px;\n  cursor: pointer;\n}\n/* The post as the feed has it, until X's page is drawn below it. */\n#fc-pv {\n  position: absolute;\n  inset: 0;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n}\n.fc-pv-in {\n  box-sizing: border-box;\n  padding: var(--fc-pv-top) 16px 24px var(--fc-pv-left);\n}\n.fc-pv-who { display: flex; gap: 8px; align-items: center; }\n.fc-pv-face { flex: none; width: 40px; height: 40px; border-radius: 50%; background: rgba(128, 128, 128, 0.25); }\n.fc-pv-id { min-width: 0; font-size: 15px; line-height: 20px; }\n.fc-pv-name { font-weight: 700; }\n.fc-pv-at { opacity: 0.6; }\n.fc-pv-text { margin-top: var(--fc-pv-gap); overflow-wrap: anywhere; }\n.fc-pv-a { color: #1d9bf0; }\n.fc-pv-pics { display: grid; gap: 2px; margin-top: 12px; border-radius: 16px; overflow: hidden; }\n.fc-pv-pics:not([data-n=\"1\"]) { grid-template-columns: 1fr 1fr; }\n.fc-pv-pic { display: block; width: 100%; max-height: 510px; object-fit: cover; }\n.fc-pv-cover { display: block; width: 100%; object-fit: cover; }\n.fc-pv-title { margin: 16px 0; font-size: 32px; line-height: 1.2; font-weight: 700; }\n.fc-pv-quote { margin-top: 12px; padding: 8px; border: 1px solid rgba(128, 128, 128, 0.35); border-radius: 16px; }\n@media (pointer: coarse), (max-width: 599px) {\n  .fc-pv-quote { padding: 6px; }\n}\n.fc-pv-quote .fc-pv-text { margin-top: 4px; }\n.fc-pv-wait {\n  width: 24px;\n  height: 24px;\n  margin: 32px auto;\n  border: 3px solid rgba(29, 155, 240, 0.25);\n  border-top-color: #1d9bf0;\n  border-radius: 50%;\n  opacity: 0;\n  animation: fc-pv-spin 0.8s linear infinite, fc-pv-show 0s 0.6s forwards;\n}\n@keyframes fc-pv-spin { to { transform: rotate(360deg); } }\n@keyframes fc-pv-show { to { opacity: 1; } }\n";
  function startMasonry() {
    const st = document.createElement('style'); st.id = 'xab-fc-css'; st.textContent = XCSS;
    (document.head || document.documentElement).appendChild(st);
    // ---- BEGIN public/x-masonry.js ----
// TUCM Reader: X (Twitter) masonry grid + typography.
// Plain classic content script (isolated world, no ES-module loader) so it runs
// despite X's strict CSP.
//
// GRID: the cards ARE X's own live cells ([data-testid="cellInnerDiv"]). We never
// clone, move, wrap or remove them and never forward or synthesize a click: every
// button, menu, link and video is X's own React node, in its own React parent.
// We only set CSS variables on each cell (--fc-x, --fc-y, --fc-h) and x.css turns
// them into columns.
//
// WHY IT FILLS: X's virtualizer measures the cell WRAPPER's height, sums those
// heights into translateY and mounts what lies within about 2500px of the viewport
// (measured on live x.com, 2026-12-22). So each wrapper gets height = the distance
// from its grid Y to the next cell's grid Y (0 for cells side by side) and its
// content overflows. X's sums then equal our grid Y: it mounts the right cells and
// loads more at the right time, using the page's own scroll.
//
// Column count comes from chrome.storage (xColsMobile 1-3 / xColsTablet 1-4 /
// xColsDesktop 'auto'|1-8). One column = X's own layout, only styled by x.css.
// TOGGLES: layout (masonry <-> rows, xLayout) and grid on/off (xGridOff).
(function () {
  'use strict';
  // In a frame only the post dialog (x-dialog.js) is ours: fonts and html.fc-read, no grid, no buttons.
  var inDialog = window.top !== window;
  if (inDialog) {
    try { if (window.frameElement.id !== 'fc-dialog-frame') return; } catch (e) { return; }
  }
  var GAP = 10; // px between cards (4 on a phone or any touch screen, see measure)
  var HOLD = 1000; // ms a remounted card keeps its known height while X fills it again
  var CELL = '[data-testid="cellInnerDiv"]';

  // Grid pages: the home timeline and a user's profile timelines (/user and its tabs:
  // with_replies, reposts, media...). X's own routes (search, explore, settings...)
  // and single posts/articles stay as X has them.
  var OFF_PATHS = {};
  ('explore search notifications messages settings compose intent share login signup logout jobs tos privacy about help account i new connect_people onboarding lists bookmarks communities premium verified download rules safety mobile').split(' ').forEach(function (s) { OFF_PATHS[s] = 1; });
  function isHome() {
    var h = location.hostname.replace(/^www\./, '');
    if (h !== 'x.com' && !/twitter\.com$/.test(h)) return false;
    var p = location.pathname;
    if (p === '/home' || p === '/') return true;
    var m = /^\/([A-Za-z0-9_]{1,15})(?:\/(with_replies|replies|reposts|media|likes|articles|topics|highlights|lists)\/?)?\/?$/.exec(p);
    return !!m && !OFF_PATHS[m[1].toLowerCase()];
  }
  // Not innerWidth: on a phone that grows when one post is wider than the screen,
  // and the grid would switch to the tablet column count.
  function viewWidth() { return document.documentElement.clientWidth; }
  // Keep X's left nav visible; the grid fills the width to the RIGHT of it. The
  // right sidebar is hidden via CSS. Nav width is measured at runtime (it's
  // responsive: a wide labelled rail or a narrow icon rail).
  var navHidden = false;
  function navWidth() {
    if (navHidden) return 0;
    var hdr = document.querySelector('header[role="banner"]');
    if (!hdr) return 0;
    // The visible nav rail is the fixed inner column (header > div > div, ~275px);
    // the header box itself is wider (X reserves centered gutter). CSS pins that
    // rail to the left edge; we offset the grid by the rail's width, not the box.
    var rail = hdr.querySelector(':scope > div > div') || hdr;
    var w = Math.round(rail.getBoundingClientRect().width);
    return (w > 0 && w < viewWidth() * 0.5) ? w : 0;
  }
  // Bucket by viewport: <600 mobile, 600..1200 tablet, >1200 desktop.
  var xColsMobile = 1, xColsTablet = 2, xColsDesktop = 'auto';
  function clampInt(n, lo, hi, fallback) {
    n = parseInt(n, 10);
    if (isNaN(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }
  function colCount() {
    var iw = viewWidth();
    if (iw < 600) return clampInt(xColsMobile, 1, 4, 1);
    if (iw <= 1200) return clampInt(xColsTablet, 1, 6, 2);
    if (xColsDesktop === 'auto') {
      var w = iw - navWidth(); // full width MINUS the left nav
      if (w > 2400) return 8;
      if (w > 2000) return 6;
      if (w > 1600) return 4;
      if (w > 1200) return 3;
      if (w > 800) return 2;
      return 1;
    }
    return clampInt(xColsDesktop, 1, 8, 3);
  }
  var gridOff = false;
  var layoutMode = 'masonry'; // 'masonry' (staggered columns) | 'rows' (aligned rows)
  var layoutBtn = null, gridToggleBtn = null, navToggleBtn = null;

  // ---- Grid on X's live cells ------------------------------------------------
  var host = null;            // X's list container (parent of the cells)
  var wide = [];              // ancestors of host marked data-fc-wide
  var order = [];             // records of every known cell, in timeline order
  var byEl = new WeakMap();   // live cell -> record
  var watched = new WeakSet(); // cells / contents already observed
  // What changed since the last relayout; everything else keeps what is known of it.
  var touched = new Set();    // cells X changed inside: tag, measure and read them again
  var offsets = new WeakMap(); // cell -> X's offset, until X writes its style again
  var listNew = true;         // cells added or removed
  var hostW = -1, hostTop = 0;
  var live = [];              // records of the cells mounted now
  var cols = 0, colW = 0;
  var pinnedCols = 0;         // column count the pinned columns belong to
  var lastShift = 0, lastEnd = 0, lastTop = NaN;
  var cellMo = null, sizeRo = null, presizeEl = null;

  function setVar(el, name, value) {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  }
  // X's own offset of a cell (inline transform: translateY(Npx)).
  function offsetOf(cell) {
    var t = offsets.get(cell);
    if (t === undefined) {
      var m = /translateY\(([-\d.]+)px\)/.exec(cell.style.transform), rec = byEl.get(cell);
      t = m ? parseFloat(m[1]) : 0;
      offsets.set(cell, t);
      if (rec && rec.drawn && !cell.style.getPropertyValue('--fc-h')) rec.drawn = null; // X replaced the whole style
    }
    return t;
  }
  function keyOf(cell) {
    var link = cell.querySelector('article a[href*="/status/"]');
    var m = link && /\/status\/(\d+)/.exec(link.getAttribute('href'));
    if (!m) return 'x:' + (cell.textContent || '').slice(0, 80);
    var ctx = cell.querySelector('[data-testid="socialContext"]'); // the same post reposted by someone else
    return m[1] + (ctx ? ':' + ctx.textContent : '');
  }
  // Records of the mounted cells, merged into `order`. The mounted cells are one
  // contiguous slice of the timeline, so a remounted cell is recognised by its place
  // next to a known neighbour plus its key, never by key alone: empty separators and
  // repeated posts share keys.
  function reconcile(cells) {
    var n = cells.length, recs = [], keys = [], i, fresh = false;
    for (i = 0; i < n; i++) {
      recs.push(byEl.get(cells[i]));
      if (!recs[i]) fresh = true;
      else if (recs[i].key.charAt(0) === 'x' && touched.has(cells[i])) recs[i].key = keyOf(cells[i]); // X filled a placeholder
    }
    if (fresh) {
      var at = new Map();
      order.forEach(function (r, k) { at.set(r, k); });
      var anchor = -1;
      for (i = 0; i < n && anchor < 0; i++) if (recs[i] && at.has(recs[i])) anchor = i;
      for (i = 0; i < n; i++) keys.push(recs[i] ? recs[i].key : keyOf(cells[i]));
      // All cells are new elements (back from a post): line up on a post id.
      for (i = 0; i < n && anchor < 0; i++) {
        if (keys[i].charAt(0) === 'x') continue;
        for (var k = 0; k < order.length; k++) {
          if (order[k].key === keys[i]) { recs[i] = order[k]; anchor = i; break; }
        }
      }
      if (anchor >= 0) {
        extend(1); extend(-1);
      }
      for (i = 0; i < n; i++) {
        if (recs[i] && byEl.get(cells[i]) === recs[i]) continue;
        if (recs[i]) { recs[i].hold = Date.now() + HOLD; recs[i].since = Date.now(); } // remount restarts the fill clock: time unmounted must not count
        else recs[i] = { key: keys[i], col: -1, pinned: false, hold: 0, gone: false, up: false, down: false, joined: false, settled: false, since: 0, h: 0, y: 0, base: 0 };
        recs[i].el = cells[i]; recs[i].drawn = null; recs[i].seen = -1; recs[i].late = recs[i].linked = false;
        byEl.set(cells[i], recs[i]);
      }
    }
    function extend(step) {
      var pos = at.get(recs[anchor]);
      for (var j = anchor + step; j >= 0 && j < n; j += step) {
        if (recs[j]) { if (at.has(recs[j])) pos = at.get(recs[j]); continue; }
        for (var d = 1; d <= 8; d++) { // a few removed cells may lie between
          var r = order[pos + d * step];
          if (!r) break;
          if (r.key === keys[j] && recs.indexOf(r) < 0) { recs[j] = r; pos += d * step; break; }
        }
      }
    }
    // Replace that slice; cells X removed inside it disappear.
    var set = new Set(recs), first = -1, last = -1;
    for (i = 0; i < order.length; i++) if (set.has(order[i])) { if (first < 0) first = i; last = i; }
    order = first < 0 ? recs.slice() : order.slice(0, first).concat(recs, order.slice(last + 1));
    return recs;
  }
  // Grid position of every record: y = card top, base = X's offset for the cell, the
  // running max of y. It grows by at least 1px per cell, so every known cell has its
  // own offset (see presize).
  function place(pinLimit) {
    var bottoms = [], i, c, rec, base = -1, prev = null; // prev: the last card with a height
    for (i = 0; i < order.length; i++) {
      rec = order[i];
      rec.joined = !!(rec.h && prev && (rec.up || prev.down));
      if (rec.h) prev = rec;
    }
    prev = null;
    for (c = 0; c < cols; c++) bottoms.push(0);
    if (layoutMode === 'rows') {
      var n = 0, top = 0, end = 0;
      for (i = 0; i < order.length; i++) {
        rec = order[i];
        if (rec.joined) { // under the card it belongs to, in the same slot
          rec.col = prev.col; rec.y = prev.y + prev.h; base = rec.base = Math.max(base + 1, rec.y);
          end = Math.max(end, rec.y + rec.h + GAP); prev = rec;
          continue;
        }
        if (n === cols && rec.h) { n = 0; top = end; }
        rec.col = Math.min(n, cols - 1); rec.y = top; base = rec.base = Math.max(base + 1, top);
        if (rec.h) { n++; end = Math.max(end, top + rec.h + GAP); prev = rec; }
      }
      return Math.max(base + 1, end);
    }
    for (i = 0; i < order.length; i++) {
      rec = order[i];
      if (rec.joined) { rec.col = prev.col; bottoms[rec.col] -= GAP; } // right under the card it belongs to
      else if (!rec.pinned || rec.col >= cols) {
        rec.col = 0;
        for (c = 1; c < cols; c++) if (bottoms[c] < bottoms[rec.col]) rec.col = c;
      }
      rec.y = bottoms[rec.col];
      base = rec.base = Math.max(base + 1, rec.y);
      if (rec.h) { bottoms[rec.col] += rec.h + GAP; prev = rec; }
      // A card the user has seen keeps its column, so it never jumps sideways.
      if (rec.y < pinLimit) rec.pinned = true;
    }
    return Math.max(base + 1, Math.min.apply(null, bottoms));
  }
  // Notes what X changed. Returns whether the grid may have to move; a change inside a post
  // does so only through its height, which the ResizeObserver reports.
  function note(records) {
    var move = false;
    for (var i = 0; i < records.length; i++) {
      var m = records[i], t = m.target;
      if (t === host) {
        listNew = move = true;
        for (var j = 0; j < m.addedNodes.length; j++) if (m.addedNodes[j].nodeType === 1) touched.add(m.addedNodes[j]);
      } else if (m.type === 'attributes') {
        move = true;
        if (m.attributeName === 'style') offsets.delete(t); else touched.add(t);
      } else {
        if (t.parentNode === host) move = true; // the content box itself was replaced
        while (t && t.parentNode !== host) t = t.parentNode;
        if (t) touched.add(t);
      }
    }
    return move;
  }
  function onCells(records) { if (note(records)) relayout(false, null, true); }
  // Runs before the next paint. The host's entry says when the columns may change; a post
  // whose height is the known one needs nothing.
  function onSizes(entries) {
    var again = false, sizes = new Map();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i], t = e.target;
      if (t === host) { if (e.contentRect.width !== hostW) { hostW = e.contentRect.width; again = true; } continue; }
      var rec = t.parentNode && byEl.get(t.parentNode), h = Math.ceil(e.borderBoxSize[0].blockSize);
      if (rec && rec.el === t.parentNode && rec.seen !== h) sizes.set(t.parentNode, h);
    }
    if (again && measure()) return; // every height was read again, at the new width
    if (sizes.size) relayout(false, sizes);
  }
  // full: read every mounted cell again (new column width). sizes: cell -> its new height.
  // echo: X wrote something, perhaps only its offsets.
  function relayout(full, sizes, echo) {
    if (!host || cols < 2) return;
    note(cellMo.takeRecords());
    var cells = [], i, rec, now = Date.now();
    for (var el = host.firstElementChild; el; el = el.nextElementSibling) {
      if (byEl.has(el) || el.getAttribute('data-testid') === 'cellInnerDiv') cells.push({ el: el, t: offsetOf(el) });
    }
    if (!cells.length) return;
    cells.sort(function (a, b) { return a.t - b.t; }); // stable: ties keep DOM order
    var t0 = cells[0].t, same = !listNew && cells.length === live.length;
    for (i = 0; same && i < cells.length; i++) same = live[i].el === cells[i].el;
    // X only moved its offsets after our heights: the cards stay where they are.
    if (echo && same && !touched.size && t0 === lastTop && live.every(function (r) { return r.drawn && !(r.late && r.hold <= now); })) return;
    // Tags first (they change heights), then reads, then writes: one forced layout at most.
    cells.forEach(function (c) { if (full || touched.has(c.el) || !byEl.has(c.el)) tagCell(c.el); });
    var mounted = same ? live : reconcile(cells.map(function (c) { return c.el; })), read = !!full;
    for (i = 0; i < cells.length; i++) {
      var cell = cells[i].el, body = cell.firstElementChild;
      rec = mounted[i];
      var fresh = full || rec.seen < 0 || touched.has(cell), grown = !!sizes && sizes.has(cell);
      if (!fresh && !grown && !(rec.late && rec.hold <= now)) {
        if (rec.late && rec.wait) relayoutSoon(rec.hold); // its own hold ends later than the one that woke us
        continue;
      }
      if (fresh && (!body || cell.hasAttribute('data-xab-hidden'))) rec.seen = 0; // x.css hides it: no need to ask
      else if (fresh) { rec.seen = Math.ceil(body.getBoundingClientRect().height); read = true; }
      else if (grown) rec.seen = sizes.get(cell);
      var h = rec.seen;
      if (rec.key === 'x:') rec.hold = 0; // an empty cell has nothing to fill
      var held = rec.late = rec.hold > now; // late: look again when the hold is over
      rec.gone = cell.hasAttribute('data-xab-hidden') || (rec.gone && held);
      if (fresh) rec.linked = false;
      if (h > 1 && !held && !rec.linked) { var links = linksOf(cell); rec.up = links.up; rec.down = links.down; rec.linked = true; }
      if (h <= 1 || rec.gone) h = 0; // X's empty separators and hidden ads take no room
      // While X fills a remounted card it is first shorter, or for a moment taller.
      if (rec.h && h !== rec.h && held && !rec.gone && (h < rec.h || rec.settled)) { rec.box = h < rec.h; h = rec.h; rec.wait = true; relayoutSoon(rec.hold); }
      else rec.box = rec.wait = false;
      if (h !== rec.h) { rec.since = now; rec.settled = false; } // accepted height: X is filling again
      rec.h = h;
      if (!watched.has(cell)) { watched.add(cell); cellMo.observe(cell, { attributes: true, attributeFilter: ['style', 'data-xab-hidden'] }); }
      if (body && !watched.has(body)) { watched.add(body); sizeRo.observe(body); }
    }
    // Drop references to cells X removed (they would leak whole posts).
    if (!same) live.forEach(function (r) {
      if (!r.el || r.el.isConnected) return;
      r.el = null;
      if (now - r.since > HOLD) r.settled = true; // never unset here: a remount resets since, and only a settled height is held against growth \u2014 an unsettled card grows at once
    });
    live = mounted; lastTop = t0;
    listNew = false; touched.clear();
    // Pin what is above, on, or up to one screen below the viewport. Without a new cell the
    // place read last is near enough, and reading it here would force a layout.
    if (read) hostTop = host.getBoundingClientRect().top;
    var end = place(window.innerHeight * 2 - hostTop - t0 + (mounted[0].base || 0));
    // X's offset of the first mounted cell depends only on cells above it: anchor there.
    var shift = t0 - mounted[0].base, first = order.indexOf(mounted[0]);
    for (i = 0; i < mounted.length; i++) {
      rec = mounted[i];
      var after = first + i + 1 < order.length ? order[first + i + 1].base : end, joinedNext = false;
      for (var q = first + i + 1; q < order.length && !order[q].h; q++);
      if (rec.h && order[q]) joinedNext = order[q].joined;
      draw(rec, rec.col * (colW + GAP), rec.y + shift, after - rec.base, rec.joined, joinedNext, rec.box ? rec.h : 0);
    }
    lastShift = shift; lastEnd = end;
    presize(false);
    cellMo.takeRecords(); // our own style writes
  }
  // Writes only what differs from what this cell already has.
  function draw(rec, x, y, h, joined, joinedNext, box) {
    var el = rec.el, d = rec.drawn;
    if (!d) {
      d = rec.drawn = {};
      d.joined = el.hasAttribute('data-fc-joined'); d.joinedNext = el.hasAttribute('data-fc-joined-next');
      d.box = el.hasAttribute('data-fc-filling') ? -1 : 0;
    }
    if (d.joined !== joined) el.toggleAttribute('data-fc-joined', d.joined = joined);
    if (d.joinedNext !== joinedNext) el.toggleAttribute('data-fc-joined-next', d.joinedNext = joinedNext);
    if (d.x !== x) el.style.setProperty('--fc-x', (d.x = x) + 'px');
    if (d.y !== y) el.style.setProperty('--fc-y', (d.y = y) + 'px');
    if (d.h !== h) el.style.setProperty('--fc-h', (d.h = h) + 'px');
    // Still filling: draw the card at the height kept for it, or its place looks like a hole.
    if (d.box !== box) {
      if (box) el.style.setProperty('--fc-box', box + 'px'); else el.style.removeProperty('--fc-box');
      el.toggleAttribute('data-fc-filling', !!box);
      d.box = box;
    }
  }
  // X measures a cell the moment it mounts, before any observer of ours runs, and
  // moves the scroll by the difference to the height it remembers. So the known cells
  // just outside the mounted slice get their wrapper height from a style rule keyed by
  // the offset X will give them. Writing a stylesheet restyles the page, so it covers
  // extra cells and is written again only when a needed rule is missing or changed: only on
  // the side the reader scrolls to, so a scroll through new posts writes nothing. Not at
  // scrollend: that comes after every wheel notch. Below, X mounts and drops
  // the last cells at once: cells never near the screen (not pinned) are no reason to write.
  var sized = new Map(); // offset -> height, as written
  function sizeAt(i) {
    return (i + 1 < order.length ? order[i + 1].base : lastEnd) - order[i].base;
  }
  var dir = 1, lastY = 0;
  window.addEventListener('scroll', function (e) { // capture: before X mounts cells for it
    if (e.target !== document || !live.length) return;
    var y = window.scrollY, d = y < lastY ? -1 : y > lastY ? 1 : dir;
    lastY = y;
    if (d !== dir) { dir = d; presize(false); }
  }, { capture: true, passive: true });
  function presize(all) {
    var a = order.indexOf(live[0]), b = order.indexOf(live[live.length - 1]), i, ok = !all;
    for (i = Math.max(0, a - 25); ok && i < Math.min(order.length, b + 26); i++) {
      if (i < a ? dir < 0 : i > b && dir > 0 && order[i].pinned) ok = sized.get(order[i].base + lastShift) === sizeAt(i);
    }
    if (ok) return;
    sized = new Map();
    for (i = Math.max(0, a - 80); i < Math.min(order.length, b + 81); i++) {
      sized.set(order[i].base + lastShift, sizeAt(i));
    }
    var css = '';
    sized.forEach(function (h, t) {
      css += 'html.fc-multi [data-testid="cellInnerDiv"][style*="translateY(' + t + 'px)"]{--fc-h:' + h + 'px}\n';
    });
    if (!presizeEl) {
      presizeEl = document.createElement('style');
      presizeEl.id = 'fc-presize';
      document.head.appendChild(presizeEl);
    }
    presizeEl.textContent = css;
  }
  // Marks for x.css on the parts of a post that need other layout. Attributes only (no
  // node is added or moved); plain selectors, because :has() here cost about 50ms per
  // scroll step (measured live).
  var tagged = new WeakSet();
  function tagPosts(root) {
    var arts = root.querySelectorAll('article');
    for (var i = 0; i < arts.length; i++) {
      var names = arts[i].querySelectorAll('div[role="link"] [data-testid="User-Name"]');
      for (var j = 0; j < names.length; j++) {
        var q = names[j].closest('div[role="link"]');
        if (tagged.has(q)) continue;
        tagged.add(q);
        q.setAttribute('data-fc-quote', '');
        // A quoted X Article card and the quote text share one row: stack them.
        var cover = q.querySelector('[data-testid="article-cover-image"]');
        var text = cover && q.querySelector('[data-testid="tweetText"]');
        if (text) {
          var row = cover.parentElement;
          while (row !== q && !row.contains(text)) row = row.parentElement;
          if (row !== q) row.setAttribute('data-fc-stack', '');
        }
      }
    }
  }
  function tagCell(cell) {
    var art = cell.querySelector('article');
    if (cell.hasAttribute('data-fc-card') !== !!art) cell.toggleAttribute('data-fc-card', !!art);
    if (!art) return;
    var av = art.querySelector('[data-testid="Tweet-User-Avatar"]');
    var col = av && !av.closest('div[role="link"]') && av.parentElement;
    if (col && !tagged.has(col) && col.nextElementSibling) {
      tagged.add(col);
      col.setAttribute('data-fc-av', '');
      col.parentElement.setAttribute('data-fc-row', '');
      if (col.nextElementSibling.firstElementChild) col.nextElementSibling.firstElementChild.setAttribute('data-fc-hdr', '');
    }
    var thumb = art.querySelector('[data-testid="testCondensedMedia"]');
    if (thumb && !tagged.has(thumb)) { tagged.add(thumb); thumb.parentElement.setAttribute('data-fc-condensed', ''); }
    tagPosts(cell);
  }
  // X joins the posts of one conversation with a 2px line in the avatar column: above the
  // avatar = belongs to the cell before, below it = the next cell belongs to this one.
  function isLine(e) {
    if (e.firstElementChild || e.offsetWidth < 1 || e.offsetWidth > 3) return false;
    var c = getComputedStyle(e).backgroundColor;
    return c !== 'transparent' && !/, 0\)$/.test(c);
  }
  function hasLine(root) { return [].some.call(root.querySelectorAll('div'), isLine); }
  function linksOf(cell) {
    var art = cell.querySelector('article'), av = art && art.querySelector('[data-testid="Tweet-User-Avatar"]');
    if (!av || av.closest('div[role="link"]')) return { up: false, down: false };
    var up = false;
    for (var n = av.parentElement; n && n !== art && !up; n = n.parentElement) {
      for (var p = n.previousElementSibling; p && !up; p = p.previousElementSibling) up = hasLine(p);
    }
    return { up: up, down: hasLine(av.parentElement) };
  }
  // New font or text size: the heights kept for unmounted cards are of the old text. A card
  // that comes back taller must grow at once, not be held short under the next card.
  function unsettle() { order.forEach(function (r) { r.settled = false; }); }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', unsettle);
  var soon = 0;
  function relayoutSoon(at) {
    if (soon) return;
    soon = setTimeout(function () { soon = 0; relayout(); }, Math.max(50, at - Date.now() + 2));
  }
  // Column count / width from the real space, cols = 1 for X's own layout. Returns whether they changed.
  function measure() {
    if (!host) return;
    var n = colCount();
    GAP = viewWidth() < 600 || matchMedia('(pointer: coarse)').matches ? 4 : 10;
    var root = document.documentElement;
    var w = n > 1 ? Math.floor((host.clientWidth - (n - 1) * GAP) / n) : 0;
    // Cards narrower than 320px inside (a card in columns has a 1px border on each side).
    root.classList.toggle('fc-narrow', (n > 1 ? w - 2 : host.clientWidth) < 320);
    if (n === cols && w === colW) return false;
    for (var i = 0; i < order.length; i++) {
      order[i].hold = 0; // heights change with the width
      if (n !== pinnedCols) order[i].pinned = false;
    }
    cols = pinnedCols = n; colW = w;
    root.classList.toggle('fc-multi', n > 1);
    root.setAttribute('data-fc-cols', String(n));
    setVar(root, '--fc-w', w + 'px');
    relayout(true);
    return true;
  }
  function mount(list) {
    if (host === list) return;
    if (host) detach();
    host = list;
    host.setAttribute('data-fc-host', version());
    for (var p = host.parentElement; p && p.getAttribute('role') !== 'main'; p = p.parentElement) {
      p.setAttribute('data-fc-wide', '');
      wide.push(p);
    }
    // Mutation and resize callbacks run before the next paint, so a new or resized
    // cell is never drawn in the wrong place.
    cellMo = new MutationObserver(onCells);
    cellMo.observe(host, { childList: true, subtree: true });
    sizeRo = new ResizeObserver(onSizes);
    sizeRo.observe(host);
    watched = new WeakSet();
    touched = new Set(host.children); offsets = new WeakMap(); listNew = true; hostW = -1;
    cols = 0; colW = 0;
    measure();
  }
  // Keeps `order` and the wrapper heights (presize), so the grid and X's own scroll
  // restore are the same when the user comes back from a post.
  function detach() {
    if (!host) return;
    if (cols > 1 && live.length) presize(true);
    cellMo.disconnect(); sizeRo.disconnect();
    for (var i = 0; i < host.children.length; i++) {
      var s = host.children[i].style;
      s.removeProperty('--fc-x'); s.removeProperty('--fc-y'); s.removeProperty('--fc-h'); s.removeProperty('--fc-box');
      host.children[i].removeAttribute('data-fc-filling');
    }
    live.forEach(function (r) { r.drawn = null; });
    host.removeAttribute('data-fc-host');
    wide.forEach(function (p) { p.removeAttribute('data-fc-wide'); });
    wide = []; host = null; cols = 0; colW = 0; live = [];
  }
  function version() {
    try { return chrome.runtime.getManifest().version; } catch (e) { return 'dev'; }
  }
  // Quote marks outside the grid (post pages, profiles, one column).
  function tagPage() {
    if (host && cols > 1) return;
    if (host) { touched.forEach(tagCell); touched.clear(); }
    else tagPosts(document);
  }
  var tagSoon = 0;
  function onPageChange(records) {
    // Only X's list or its posts changed: the grid's own observer has it.
    var inList = !!records && !!host && host.isConnected;
    for (var i = 0; inList && i < records.length; i++) inList = host.contains(records[i].target);
    if (inList && cols > 1) return;
    if (!inList) sync();
    if (!tagSoon) tagSoon = requestAnimationFrame(function () { tagSoon = 0; tagPage(); });
  }
  var lastComposer = null;
  // Hide X's inline composer (CSS only, via data-fc-composer) while the grid is on.
  // Climb from the textarea, staying inside primaryColumn, to the largest ancestor
  // holding neither a timeline cell nor a [role=tab] (the feed tabs; X's toolBar
  // has an EMPTY [role=tablist] with no tabs, so a tablist stop halts too early).
  // Mark nothing when no cell or tab is mounted yet. Mark only while the grid is
  // on; unmark when it goes off, so tabs and #layers dialogs / post reply boxes
  // stay untouched.
  function tagComposer(on) {
    var node = null;
    if (on) {
      var col = document.querySelector('[data-testid="primaryColumn"]');
      var ta = col && col.querySelector('[data-testid^="tweetTextarea_"]');
      if (ta && (col.querySelector(CELL) || col.querySelector('[role="tab"]'))) {
        node = ta;
        while (node.parentElement && node.parentElement !== col && !node.parentElement.querySelector(CELL) && !node.parentElement.querySelector('[role="tab"]')) node = node.parentElement;
        if (node.parentElement === col && !node.parentElement.querySelector(CELL) && !node.parentElement.querySelector('[role="tab"]')) node = null;
      }
    }
    if (node !== lastComposer) {
      if (lastComposer && lastComposer.isConnected) lastComposer.removeAttribute('data-fc-composer');
      lastComposer = node;
      if (node) node.setAttribute('data-fc-composer', '');
    }
  }
  function applyNavHidden() {
    document.documentElement.classList.toggle('fc-nav-off', navHidden);
  }
  // A post or article is open: x.css widens X's column. Marks the wrappers between the
  // column and its list or article body, which may carry X's 600px limit too.
  var BODY = '[data-testid="twitterArticleRichTextView"], [data-testid="longformRichTextComponent"], [data-testid="twitterArticleReadView"]';
  function tagRead() {
    var col = document.querySelector('[data-testid="primaryColumn"]');
    if (!col) return;
    var found = [].slice.call(col.querySelectorAll(BODY)), cell = col.querySelector(CELL);
    if (cell) found.push(cell.parentElement);
    found.forEach(function (n) {
      for (; n && n !== col && !n.hasAttribute('data-fc-read'); n = n.parentElement) n.setAttribute('data-fc-read', '');
    });
  }
  // Mount, follow or leave X's list. Cheap when nothing changed.
  function sync() {
    var on = !inDialog && !gridOff && isHome(), root = document.documentElement;
    if (!root) return; // the dialog's frame was sent to a post before its page began: start() syncs
    // A post or article page: x.css hides both side bars, X's own page stays as it is.
    root.classList.toggle('fc-read', inDialog || /^\/\w+\/(status|article)\/\d+/.test(location.pathname));
    root.classList.toggle('fc-framed', inDialog);
    // X's photo / video viewer: x.css hides our buttons.
    root.classList.toggle('fc-media', /^\/\w+\/status\/\d+\/(photo|video|mediaviewer)\b/i.test(location.pathname));
    if (root.classList.contains('fc-read')) tagRead();
    if (on !== root.classList.contains('fc-home')) {
      // Set before X renders the list, so its first measurement is already right.
      root.classList.toggle('fc-home', on);
      root.classList.toggle('fc-multi', on && pinnedCols > 1);
    }
    tagComposer(on);
    if (!on) { if (host) detach(); return; }
    if (host && host.isConnected) return;
    if (host) detach();
    var cell = document.querySelector('[data-testid="primaryColumn"] ' + CELL);
    if (cell) mount(cell.parentElement);
  }

  // One shared bar for our buttons (layout, grid on/off and the userscript Aa button).
  // x.css: a row at the top of the page on phones and touch, a floating strip elsewhere.
  function fabBar() {
    var bar = document.getElementById('fc-fabbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'fc-fabbar';
      document.body.insertBefore(bar, document.body.firstChild);
    }
    return bar;
  }

  // Icon-only round buttons: icons are SVG built with createElementNS (no innerHTML,
  // safe under X's Trusted Types CSP) so they sit exactly in the centre of the circle.
  // Each icon is a list of [x, y, w, h] rects on a 20x20 box.
  var ICONS = {
    masonry: [[2, 2, 7, 9], [11, 2, 7, 5], [2, 13, 7, 5], [11, 9, 7, 9]],
    rows: [[2, 2, 7, 7], [11, 2, 7, 7], [2, 11, 7, 7], [11, 11, 7, 7]],
    grid: [[2, 3, 4, 14], [8, 3, 4, 14], [14, 3, 4, 14]],
    feed: [[2, 3, 16, 3], [2, 8.5, 16, 3], [2, 14, 16, 3]],
    navShow: 'M12 4l-6 6 6 6',
    navHide: 'M8 4l6 6-6 6',
    // Circular arrow (SVG path, not rects).
    reload: 'M10 3a7 7 0 1 0 7 7h-2.2a4.8 4.8 0 1 1-1.4-3.4L11 9h6V3l-2.1 2.1A7 7 0 0 0 10 3z'
  };
  function setIcon(btn, name, label) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    if (typeof ICONS[name] === 'string') {
      var pth = document.createElementNS(NS, 'path');
      pth.setAttribute('d', ICONS[name]);
      if (name.indexOf('nav') === 0) { pth.setAttribute('fill', 'none'); pth.setAttribute('stroke', 'currentColor'); pth.setAttribute('stroke-width', '2.4'); pth.setAttribute('stroke-linecap', 'round'); pth.setAttribute('stroke-linejoin', 'round'); }
      else pth.setAttribute('fill', 'currentColor');
      svg.appendChild(pth);
    } else ICONS[name].forEach(function (r) {
      var e = document.createElementNS(NS, 'rect');
      e.setAttribute('x', r[0]); e.setAttribute('y', r[1]);
      e.setAttribute('width', r[2]); e.setAttribute('height', r[3]);
      e.setAttribute('rx', '1.5'); e.setAttribute('fill', 'currentColor');
      svg.appendChild(e);
    });
    btn.textContent = '';
    btn.appendChild(svg);
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }

  // ---- Reload button + no pull-to-refresh (owner 2026-11-14) ----------------
  // Scrolling up on a phone ended in a pull-to-refresh that loaded new posts and
  // lost the place. Two sources: the browser's own pull-to-refresh (x.css sets
  // overscroll-behavior:none on html/body and the grid) and X's OWN JS
  // pull-to-refresh (proven live: a touch pull at scrollY 0 fires a HomeTimeline
  // request; only reaching the top does not). We stop that downward pull's
  // touchmove at window capture so X never sees it. New posts: the reload button.
  var reloadBtn = null;
  function ensureReloadBtn() {
    if (reloadBtn || !document.body) return;
    reloadBtn = document.createElement('button');
    reloadBtn.id = 'fc-reload';
    reloadBtn.type = 'button';
    reloadBtn.addEventListener('click', function () { location.reload(); });
    fabBar().appendChild(reloadBtn);
    setIcon(reloadBtn, 'reload', 'Reload page (new posts)');
  }
  var ptrX = null, ptrY = null;
  window.addEventListener('touchstart', function (e) {
    if (e.touches.length === 1) { ptrX = e.touches[0].clientX; ptrY = e.touches[0].clientY; }
    else ptrY = null;
  }, { capture: true, passive: true });
  window.addEventListener('touchmove', function (e) {
    if (ptrY === null || e.touches.length !== 1) return;
    var dy = e.touches[0].clientY - ptrY, dx = e.touches[0].clientX - ptrX;
    var top = (document.scrollingElement || document.documentElement).scrollTop <= 0;
    if (top && dy > 0 && dy > Math.abs(dx)) e.stopPropagation();
  }, { capture: true, passive: true });

  // ---- Layout mode (masonry <-> aligned rows) -------------------------------
  function updateLayoutBtn() {
    if (layoutBtn) setIcon(layoutBtn, layoutMode === 'rows' ? 'rows' : 'masonry', layoutMode === 'rows' ? 'Layout: rows' : 'Layout: masonry');
  }
  function ensureLayoutBtn() {
    if (layoutBtn) return;
    layoutBtn = document.createElement('button');
    layoutBtn.id = 'fc-layout';
    layoutBtn.type = 'button';
    layoutBtn.addEventListener('click', toggleLayout);
    fabBar().appendChild(layoutBtn);
    updateLayoutBtn();
  }
  function toggleLayout() {
    layoutMode = layoutMode === 'rows' ? 'masonry' : 'rows';
    try { chrome.storage.local.set({ xLayout: layoutMode }); } catch (e) { /* no storage */ }
    updateLayoutBtn();
    relayout();
  }
  function loadLayoutMode() {
    try {
      chrome.storage.local.get({ xLayout: 'masonry' }, function (res) {
        var mode = (res && res.xLayout === 'rows') ? 'rows' : 'masonry';
        if (mode === layoutMode) { updateLayoutBtn(); return; }
        layoutMode = mode;
        updateLayoutBtn();
        relayout();
      });
    } catch (e) { /* no storage */ }
  }

  // ---- Left nav on/off (fc-navtoggle) --------------------------------------
  function updateNavToggleBtn() {
    if (navToggleBtn) setIcon(navToggleBtn, navHidden ? 'navShow' : 'navHide', navHidden ? 'Show left sidebar' : 'Hide left sidebar');
  }
  function ensureNavToggleBtn() {
    if (navToggleBtn) return;
    navToggleBtn = document.createElement('button');
    navToggleBtn.id = 'fc-navtoggle';
    navToggleBtn.type = 'button';
    navToggleBtn.addEventListener('click', function () {
      navHidden = !navHidden;
      try { chrome.storage.local.set({ xNavHidden: navHidden }); } catch (e) { /* no storage */ }
      applyNavHidden();
      updateNavToggleBtn();
      measure();
      syncChromeUi();
    });
    fabBar().appendChild(navToggleBtn);
    updateNavToggleBtn();
  }
  // ---- Grid on/off (fc-gridtoggle) -----------------------------------------
  function updateGridToggleBtn() {
    if (gridToggleBtn) setIcon(gridToggleBtn, gridOff ? 'feed' : 'grid', gridOff ? 'Grid off (feed)' : 'Grid on');
  }
  function ensureGridToggleBtn() {
    if (gridToggleBtn) return;
    gridToggleBtn = document.createElement('button');
    gridToggleBtn.id = 'fc-gridtoggle';
    gridToggleBtn.type = 'button';
    gridToggleBtn.addEventListener('click', function () {
      gridOff = !gridOff;
      try { chrome.storage.local.set({ xGridOff: gridOff }); } catch (e) { /* no storage */ }
      updateGridToggleBtn();
      sync();
      syncChromeUi();
    });
    fabBar().appendChild(gridToggleBtn);
    updateGridToggleBtn();
  }
  // Grid toggle only on /home; layout button only while there are columns to lay out.
  function syncChromeUi() {
    if (gridToggleBtn) gridToggleBtn.style.display = isHome() ? '' : 'none';
    if (layoutBtn) layoutBtn.style.display = host ? '' : 'none';
    // Ask the rail itself, not the window width or BottomBar: those hid the button on real X.
    if (navToggleBtn) navToggleBtn.style.display = (navHidden ? document.querySelector('html:not(.fc-read) header[role="banner"]') : navWidth() > 0) ? '' : 'none';
  }

  // ---- Typography ----------------------------------------------------------
  // X's CSP blocks the crxjs module content script (src/content/main.ts), so the
  // popup's font settings never reach X through it. This classic content script
  // is CSP-exempt (isolated world) and reads chrome.storage directly, so it owns
  // typography on X: injects a settings-driven <style>, re-applies on change.
  // Size/weight/line-height/letter-spacing are scoped to tweet text (applying to
  // every element breaks X's icon sizing); font-family is applied broadly.
  var TYPO_DEFAULTS = {
    fontFamily: 'Lexend Deca', fontSize: 16, fontWeight: 400,
    lineHeight: 1.5, letterSpacing: 0,
    features: { typography: true },
  };

  // Bookerly is Amazon's own font (not on Google Fonts): use it when the device
  // has it installed, otherwise the closest open serif, Literata (has Vietnamese).
  var FONT_ALIAS = { 'Bookerly': 'Literata' };

  // Weights to ask for (same as FONT_MAP in src/content/main.ts). Without them Google
  // sends weight 400 only, and the browser fakes the bold ones.
  var FONT_WEIGHTS = {
    'Lexend Deca': '100..900', 'Outfit': '100..900', 'Urbanist': '100..900',
    'Figtree': '300..900', 'Plus Jakarta Sans': '200..800', 'Manrope': '200..800',
    'Rubik': '300..900', 'Zalando Sans': '200..900', 'Geologica': '100..900',
    'Readex Pro': '160..700', 'Literata': '200..900', 'DM Sans': '400;500;600;700',
    'Poppins': '100;200;300;400;500;600;700;800;900',
  };
  var fontWanted = '', fontShown = '';

  function loadFontLink(family) {
    if (family === fontWanted) return; // a slider step, not a new font
    fontWanted = family;
    var id = 'fc-x-font';
    var url = 'https://fonts.googleapis.com/css2?family=' +
      encodeURIComponent(family).replace(/%20/g, '+') +
      (FONT_WEIGHTS[family] ? ':wght@' + FONT_WEIGHTS[family] : '') + '&display=swap';
    chrome.runtime.sendMessage(
      { type: 'FETCH_FONT_CSS', fontUrl: url },
      function (response) {
        var failed = chrome.runtime.lastError || !response || !response.success;
        if (family !== fontWanted) return; // another font was chosen meanwhile
        if (failed) { fontWanted = fontShown; return; } // the next change tries again
        fontShown = family;
        var style = document.getElementById(id);
        if (!style) {
          style = document.createElement('style');
          style.id = id;
          (document.head || document.documentElement).appendChild(style);
        }
        if (style.textContent !== response.css) style.textContent = response.css;
        unsettle(); // the userscript's faces are ready here, without a loadingdone event
      }
    );
  }

  function applyTypography(s) {
    unsettle();
    var on = !s.features || s.features.typography !== false;
    var style = document.getElementById('fc-x-type');
    if (!style) {
      style = document.createElement('style');
      style.id = 'fc-x-type';
      (document.head || document.documentElement).appendChild(style);
    }
    if (!on) { style.textContent = ''; return; }
    var alias = FONT_ALIAS[s.fontFamily];
    if (s.fontFamily) loadFontLink(alias || s.fontFamily);
    var fam = "'" + s.fontFamily + "', " + (alias ? "'" + alias + "', " : '') + "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    var textSel = '[data-testid="tweetText"], [data-testid="tweetText"] *';
    style.textContent =
      // No family chosen: keep X's own font.
      (s.fontFamily ? 'body, body * { font-family: ' + fam + ' !important; }\n' : '') +
      textSel + ' {\n' +
      '  font-size: ' + s.fontSize + 'px !important;\n' +
      '  font-weight: ' + s.fontWeight + ' !important;\n' +
      '  line-height: ' + s.lineHeight + ' !important;\n' +
      '  letter-spacing: ' + s.letterSpacing + 'px !important;\n' +
      '}';
  }

  function refreshTypography() {
    try {
      chrome.storage.local.get(TYPO_DEFAULTS, function (res) {
        if (chrome.runtime && chrome.runtime.lastError) { applyTypography(TYPO_DEFAULTS); return; }
        applyTypography(res || TYPO_DEFAULTS);
      });
    } catch (e) { applyTypography(TYPO_DEFAULTS); }
  }

  function applyColPrefs(res) {
    if (!res) return;
    xColsMobile = clampInt(res.xColsMobile, 1, 4, 1);
    xColsTablet = clampInt(res.xColsTablet, 1, 6, 2);
    if (res.xColsDesktop === 'auto') xColsDesktop = 'auto';
    else xColsDesktop = clampInt(res.xColsDesktop, 1, 8, 'auto');
  }
  function loadGridPrefs() {
    try {
      chrome.storage.local.get({
        xColsMobile: 1, xColsTablet: 2, xColsDesktop: 'auto', xGridOff: false, xNavHidden: false
      }, function (res) {
        applyColPrefs(res);
        gridOff = !!(res && res.xGridOff);
        navHidden = !!(res && res.xNavHidden);
        applyNavHidden();
        updateGridToggleBtn();
        updateNavToggleBtn();
        sync();
        measure();
        syncChromeUi();
      });
    } catch (e) { /* no storage */ }
  }

  try {
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area !== 'local') return;
        refreshTypography();
        if (changes.xLayout) loadLayoutMode();
        if (changes.xColsMobile || changes.xColsTablet || changes.xColsDesktop || changes.xGridOff || changes.xNavHidden) {
          loadGridPrefs();
        }
      });
    }
  } catch (e) { /* no storage access */ }
  refreshTypography();
  loadLayoutMode();
  loadGridPrefs();

  window.addEventListener('resize', measure);
  function start() {
    if (!inDialog) {
      ensureReloadBtn();
      ensureGridToggleBtn();
      ensureNavToggleBtn();
      ensureLayoutBtn();
    }
    // X swaps the list on route and tab changes; catch it before the next paint.
    new MutationObserver(onPageChange).observe(document.body, { childList: true, subtree: true });
    if (window.navigation) window.navigation.addEventListener('currententrychange', sync);
    window.addEventListener('popstate', sync);
    setInterval(function () { sync(); syncChromeUi(); }, 1000);
    onPageChange();
    syncChromeUi();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();

    // ---- END public/x-masonry.js ----
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startMasonry, { once: true });
  else startMasonry();
// Shared settings panel (phones have no popup; desktop uses this too). Writes the same keys the FontChanger
// typography / columns code reads from chrome.storage.local.
(() => {
  'use strict';
  if (window.top !== window) return; // not inside the post dialog
  // Only families that ship the Google Fonts "vietnamese" subset (checked 2026-11-11).
  const FONTS = ['Lexend Deca', 'Plus Jakarta Sans', 'Manrope', 'Tilt Neon', 'Alata', 'Zalando Sans', 'Geologica', 'Readex Pro', 'Literata', 'Bookerly'];
  const DEF = { fontFamily: 'Lexend Deca', fontSize: 16, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0, xColsMobile: 1, xColsTablet: 2, xColsDesktop: 'auto', xDialogWidth: 900 };
  const vi = /^vi/i.test((document.documentElement && document.documentElement.lang) || navigator.language || '');
  const T = vi
    ? { font: 'Ph\u00f4ng ch\u1eef', sys: 'M\u1eb7c \u0111\u1ecbnh c\u1ee7a X', size: 'C\u1ee1 ch\u1eef', weight: '\u0110\u1ed9 \u0111\u1eadm', lh: 'Gi\u00e3n d\u00f2ng', ls: 'Gi\u00e3n ch\u1eef', dw: '\u0110\u1ed9 r\u1ed9ng b\u00e0i m\u1edf', cols: 'S\u1ed1 c\u1ed9t', mobile: '\u0110i\u1ec7n tho\u1ea1i', tablet: 'M\u00e1y t\u00ednh b\u1ea3ng', desktop: 'M\u00e1y t\u00ednh', now: '\u0111ang d\u00f9ng', auto: 'T\u1ef1 \u0111\u1ed9ng', close: '\u0110\u00f3ng', title: 'C\u00e0i \u0111\u1eb7t ch\u1eef' }
    : { font: 'Font', sys: 'X default', size: 'Font size', weight: 'Weight', lh: 'Line height', ls: 'Letter spacing', dw: 'Open post width', cols: 'Columns', mobile: 'Phone', tablet: 'Tablet', desktop: 'Desktop', now: 'in use', auto: 'Auto', close: 'Close', title: 'Text settings' };
  function bucket() {
    const w = window.innerWidth;
    if (w < 600) return 'mobile';
    if (w <= 1200) return 'tablet';
    return 'desktop';
  }
  function bucketKey(b) {
    return b === 'mobile' ? 'xColsMobile' : b === 'tablet' ? 'xColsTablet' : 'xColsDesktop';
  }
  function el(tag, props, kids) {
    const e = document.createElement(tag);
    Object.assign(e, props || {});
    (kids || []).forEach((k) => e.appendChild(typeof k === 'string' ? document.createTextNode(k) : k));
    return e;
  }
  function row(label, input, valueEl) {
    const r = el('label', {}, [el('span', { textContent: label }), input]);
    r.style.cssText = 'display:flex;flex-direction:column;gap:3px;margin:4px 0;font:13px system-ui,sans-serif;color:#e7e9ea';
    if (valueEl) r.firstChild.appendChild(valueEl);
    return r;
  }
  // One column select per device size (same keys and ranges as the extension popup).
  const COL_BUCKETS = [
    { b: 'mobile', range: '<600px', opts: [1, 2, 3, 4] },
    { b: 'tablet', range: '600-1200px', opts: [1, 2, 3, 4, 5, 6] },
    { b: 'desktop', range: '>1200px', opts: ['auto', 1, 2, 3, 4, 5, 6, 7, 8] },
  ];
  // Build once: listeners and the menu command must not accumulate on reopen.
  // fill(values) puts stored values into the existing controls, adding a missing
  // font / weight option so a select is never blank; called at start and each open.
  function build(s) {
    const st = Object.assign({}, s);
    const fab = el('button', { id: 'xab-fab', textContent: 'Aa', title: T.title, type: 'button' });
    const panel = el('div', { id: 'xab-panel' });
    panel.style.display = 'none';
    const fieldCss = 'padding:6px;border-radius:6px;background:#000;color:#fff;border:1px solid #536471;font-size:14px';
    const sel = el('select', { id: 'xab-font' }); sel.style.cssText = fieldCss;
    sel.appendChild(el('option', { value: '', textContent: T.sys }));
    FONTS.forEach((f) => sel.appendChild(el('option', { value: f, textContent: f })));
    const size = el('input', { id: 'xab-size', type: 'range', min: 12, max: 28, step: 1 });
    const sizeV = el('b', { textContent: '' });
    const wt = el('select', { id: 'xab-weight' }); wt.style.cssText = fieldCss;
    [300, 400, 500, 600, 700].forEach((w) => wt.appendChild(el('option', { value: w, textContent: String(w) })));
    const lh = el('input', { id: 'xab-lh', type: 'range', min: 1.2, max: 2.0, step: 0.1 });
    const lhV = el('b', { textContent: '' });
    const ls = el('input', { id: 'xab-ls', type: 'range', min: -0.5, max: 2, step: 0.1 });
    const lsV = el('b', { textContent: '' });
    const dw = el('input', { id: 'xab-dialog-w', type: 'range', min: 600, max: 1800, step: 50 });
    const dwV = el('b', { textContent: '' });
    const colRows = COL_BUCKETS.map((c) => {
      const key = bucketKey(c.b);
      const s2 = el('select', { id: 'xab-cols-' + c.b }); s2.style.cssText = fieldCss;
      c.opts.forEach((o) => s2.appendChild(el('option', { value: String(o), textContent: o === 'auto' ? T.auto : String(o) })));
      s2.addEventListener('change', () => {
        const val = s2.value === 'auto' ? 'auto' : +s2.value;
        st[key] = val;
        chrome.storage.local.set({ [key]: val });
      });
      const tag = el('b', { textContent: '' });
      tag.style.color = '#1d9bf0';
      return { b: c.b, key, sel: s2, tag, row: row(T.cols + ' \u00b7 ' + T[c.b] + ' (' + c.range + ')', s2, tag) };
    });
    const markBucket = () => { const b = bucket(); colRows.forEach((r) => { r.tag.textContent = r.b === b ? ' \u00b7 ' + T.now : ''; }); };
    markBucket();
    const close = el('button', { textContent: T.close, type: 'button' });
    close.style.cssText = 'margin-top:4px;padding:4px 10px;border-radius:999px;border:1px solid #536471;background:transparent;color:#fff';
    const fst = el('div', { id: 'xab-font-status' });
    fst.style.cssText = 'font:11px system-ui,sans-serif;color:#8b98a5;margin:2px 0 4px;word-break:break-word';
    const showStatus = () => {
      const f = typeof chrome !== 'undefined' && chrome.fontStatus ? chrome.fontStatus : null;
      if (!f || !sel.value) { fst.textContent = ''; return; }
      const fam = decodeURIComponent((/family=([^&:]+)/.exec(f.url) || [])[1] || '').replace(/\+/g, ' ');
      fst.textContent = f.ok ? (vi ? '\u0110\u00e3 t\u1ea3i ph\u00f4ng: ' : 'Font loaded: ') + fam : (vi ? 'L\u1ed7i t\u1ea3i ph\u00f4ng ' : 'Font load error ') + fam + ': ' + f.error;
      fst.style.color = f.ok ? '#00ba7c' : '#f4212e';
    };
    // Save only the key of the control that changed: ranges clamp and the weight
    // select may be blank for stored values outside its list, so saving all five
    // at once would overwrite the other keys with clamped / 0 values. Labels keep
    // the stored value (set by fill), not the clamped input value.
    const save = (key, val, label, text) => { st[key] = val; if (label) label.textContent = text; chrome.storage.local.set({ [key]: val }); showStatus(); };
    sel.addEventListener('input', () => save('fontFamily', sel.value));
    sel.addEventListener('change', () => save('fontFamily', sel.value));
    size.addEventListener('input', () => save('fontSize', +size.value, sizeV, ' ' + size.value + 'px'));
    wt.addEventListener('input', () => save('fontWeight', +wt.value));
    wt.addEventListener('change', () => save('fontWeight', +wt.value));
    lh.addEventListener('input', () => save('lineHeight', +(+lh.value).toFixed(1), lhV, ' ' + lh.value));
    ls.addEventListener('input', () => save('letterSpacing', +(+ls.value).toFixed(1), lsV, ' ' + ls.value + 'px'));
    dw.addEventListener('input', () => save('xDialogWidth', +dw.value, dwV, ' ' + dw.value + 'px'));
    window.addEventListener('resize', markBucket);
    window.addEventListener('xab-font-status', showStatus);
    // Position and stacking are plain CSS (x.css #xab-panel): no measuring, no timers.
    // Shown at once from the controls already filled; saved values refill after (async, off the click).
    const openPanel = () => { panel.style.display = 'block'; chrome.storage.local.get(DEF, fill); };
    fab.addEventListener('click', () => { if (panel.style.display === 'none') openPanel(); else panel.style.display = 'none'; });
    close.addEventListener('click', () => { panel.style.display = 'none'; });
    // Click outside closes the panel (and is swallowed so it does not open a post).
    // downInside: a slider drag released outside fires click outside; ignore it.
    let downInside = false;
    window.addEventListener('pointerdown', (e) => { downInside = panel.contains(e.target); }, true);
    window.addEventListener('click', (e) => {
      const inside = downInside || panel.contains(e.target) || fab.contains(e.target);
      downInside = false;
      if (panel.style.display === 'none' || inside) return;
      panel.style.display = 'none';
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    // A click inside the same-origin post dialog iframe never reaches this window.
    window.addEventListener('blur', () => { if (document.activeElement && document.activeElement.tagName === 'IFRAME') panel.style.display = 'none'; });
    panel.append(row(T.font, sel), fst, row(T.size, size, sizeV), row(T.weight, wt), row(T.lh, lh, lhV), row(T.ls, ls, lsV), row(T.dw, dw, dwV), ...colRows.map((r) => r.row), close);
    let bar = document.getElementById('fc-fabbar');
    if (!bar) { bar = el('div', { id: 'fc-fabbar' }); document.body.insertBefore(bar, document.body.firstChild); }
    fab.setAttribute('aria-label', T.title);
    bar.appendChild(fab);
    document.body.insertBefore(panel, document.body.firstChild);
    if (typeof GM_registerMenuCommand === 'function') {
      try { GM_registerMenuCommand(T.title, openPanel); } catch (_) {}
    }
    function fill(v) {
      Object.assign(st, v);
      if (v.fontFamily && !FONTS.includes(v.fontFamily) && ![...sel.options].some((o) => o.value === v.fontFamily)) sel.appendChild(el('option', { value: v.fontFamily, textContent: v.fontFamily }));
      sel.value = v.fontFamily || '';
      size.value = v.fontSize; sizeV.textContent = ' ' + v.fontSize + 'px';
      if (v.fontWeight && ![300, 400, 500, 600, 700].includes(+v.fontWeight) && ![...wt.options].some((o) => +o.value === +v.fontWeight)) wt.appendChild(el('option', { value: v.fontWeight, textContent: String(v.fontWeight) }));
      wt.value = String(v.fontWeight);
      lh.value = v.lineHeight; lhV.textContent = ' ' + v.lineHeight;
      ls.value = v.letterSpacing || 0; lsV.textContent = ' ' + (v.letterSpacing || 0) + 'px';
      dw.value = v.xDialogWidth; dwV.textContent = ' ' + v.xDialogWidth + 'px';
      colRows.forEach((r) => { r.sel.value = String(v[r.key]); });
      markBucket();
      showStatus();
    }
    fill(s);
  }
  function start() { chrome.storage.local.get(DEF, build); }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();

// Opens a post in a dialog over the page (shared: extension + userscript).
// The dialog holds X's OWN post page in a same-origin frame, so every button in it
// is X's. Logged in, X answers a frame with X-Frame-Options: deny; the extension sets
// it to SAMEORIGIN (x-frame-rules.json). A userscript cannot: there the post opens in
// the page itself, without a reload.
// Speed: a click shows the post at once, drawn from what the feed already has (preview),
// until X's page is ready in the frame. The frame is started while the reader is idle, kept
// (hidden, silent) when the dialog closes, and moved to the next post by X's own router.
// Inside the frame x-masonry.js sets html.fc-read, which hides both side bars.
(function () {
  'use strict';
  // Esc closes X's own menu or viewer first, when one is really on screen (X also keeps
  // drawers with role="dialog" on the page: they do not count).
  function overlayOpen() {
    return [].some.call(document.querySelectorAll('[aria-modal="true"], [role="menu"]'), function (e) { return e.id !== 'fc-dialog' && e.getClientRects().length > 0; });
  }
  function onEsc(getDialog) {
    window.addEventListener('keydown', function (e) {
      var d = e.key === 'Escape' && !e.isComposing && getDialog();
      if (!d || overlayOpen()) return;
      e.preventDefault(); e.stopImmediatePropagation();
      d.close();
    }, true);
  }
  if (window.top !== window) { // keys in the frame do not reach the dialog
    onEsc(function () { try { return window.frameElement.id === 'fc-dialog-frame' && window.frameElement.closest('dialog[open]'); } catch (e) { return null; } });
    // The kept frame is silent while the dialog is closed.
    document.addEventListener('play', function (e) {
      try { if (window.frameElement.id === 'fc-dialog-frame' && !window.frameElement.closest('dialog[open]')) e.target.pause(); } catch (x) { /* not our frame */ }
    }, true);
    return;
  }
  var MIN_WIDTH = 700; // below this X's own full page is already the best view
  var POST = /^\/\w+\/(status|article)\/\d+\/?$/;
  var COLUMN = '[data-testid="primaryColumn"]', READ = '[data-testid="twitterArticleReadView"]';
  var dlg = null, frame = null, back = null; // kept while closed; back: the dark layer over the page
  var want = '';                    // the post the frame shows or is on its way to
  var fresh = false;                // the frame loaded `want` as a page, not by X's router
  var old = new WeakSet();          // posts already drawn when `want` was asked for
  var done = false;                 // `want` has been drawn
  var retried = false;              // stored "deny" pages were already rewritten for this frame
  var routes = true;                // X's router follows us; once it did not: load every post
  var turn = 0;                     // counts openings, so an earlier one stops waiting
  var backKey = null, backLen = 0;

  // X refused the frame: leave the clicks to X. A userscript can never change that; for the
  // extension it can have been the network, so it tries again after a minute.
  var USERSCRIPT = false, refusedUntil = 0, REFUSED = 'tucm-frame-refused';
  try { USERSCRIPT = chrome.runtime.getManifest().version === 'userscript'; } catch (e) { /* extension was reloaded */ }
  try { if (USERSCRIPT && sessionStorage.getItem(REFUSED)) refusedUntil = Infinity; } catch (e) { /* no storage */ }
  function refuse() {
    if (!navigator.onLine) return;
    refusedUntil = USERSCRIPT ? Infinity : Date.now() + 60000;
    try { if (USERSCRIPT) sessionStorage.setItem(REFUSED, '1'); } catch (e) { /* no storage */ }
  }

  // Width of the dialog, from the Aa panel.
  var width = 900;
  chrome.storage.local.get({ xDialogWidth: width }, function (v) { width = v.xDialogWidth; });
  chrome.storage.onChanged.addListener(function (c, area) { if (area === 'local' && c.xDialogWidth) width = c.xDialogWidth.newValue || 900; });

  // Any status/article link inside the post (time, text wrapper, hidden anchor).
  function linkOf(post) {
    return [].find.call(post.querySelectorAll('a[href*="/status/"], a[href*="/article/"]'), function (l) { return POST.test(l.pathname); });
  }
  // The post's address when this click means "open the post", else ''.
  function postUrl(e) {
    if (Date.now() < refusedUntil || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return '';
    if (document.documentElement.clientWidth < MIN_WIDTH || document.documentElement.classList.contains('fc-read')) return '';
    var t = e.target.closest ? e.target : e.target.parentElement;
    var post = t && t.closest('[data-testid="cellInnerDiv"] article');
    if (!post) return '';
    var a = t.closest('a[href]');
    if (a && !POST.test(a.pathname)) return ''; // profile / external / quote links keep X's click
    if (!a) {
      if (String(getSelection())) return '';
      // Buttons, media and quoted posts keep X's own click.
      var own = t.closest('button, [role="button"], [role="group"], [role="link"], [role="menuitem"], input, video, [data-testid="tweetPhoto"], [data-testid="videoPlayer"]');
      if (own && post.contains(own) && !inArticleCard(post, t)) return '';
      a = linkOf(post);
    }
    return a && a.origin === location.origin && POST.test(a.pathname) ? a.href : '';
  }

  // The post's own X Article card (cover, title): it is a role="link" without an address.
  // A quoted article has its author's name inside and keeps X's click.
  function inArticleCard(post, t) {
    var cover = post.querySelector('[data-testid="article-cover-image"]');
    var card = cover && (cover.closest('[role="link"]') || cover);
    return !!card && post.contains(card) && card.contains(t) && !t.closest('button, [role="button"]') && !card.querySelector('[data-testid="User-Name"]');
  }

  // X's service worker may answer with a page it stored earlier, "deny" included, which no
  // header rule sees. Store the same page again with SAMEORIGIN. Returns how many.
  async function allowCachedPages() {
    var n = 0;
    for (var name of await caches.keys()) {
      var cache = await caches.open(name);
      for (var req of await cache.keys()) {
        var res = await cache.match(req, { ignoreVary: true });
        if (!res || !/deny/i.test(res.headers.get('x-frame-options') || '')) continue;
        var headers = new Headers(res.headers);
        headers.set('x-frame-options', 'SAMEORIGIN');
        await cache.put(req, new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: headers }));
        n++;
      }
    }
    return n;
  }

  // No dialog: let X's router show the post in this page (no reload). The dialog's own
  // history entry becomes the post, so Back returns to the feed.
  function openInPage(url) {
    var cell = document.querySelector('[data-testid="cellInnerDiv"]');
    drop(); // before popstate, which our own listener would swallow
    history.replaceState({}, '', url);
    pop(window);
    setTimeout(function () { // the router did nothing: the feed is still on screen
      if (location.href === url && cell && cell.isConnected && cell.getClientRects().length) location.reload();
    }, 3000);
  }

  // ---- The frame ------------------------------------------------------------
  function pop(w) { w.dispatchEvent(new w.PopStateEvent('popstate', { state: {} })); }
  function frameDoc() { try { return frame.contentDocument; } catch (e) { return null; } } // null: refused
  function aim(url, asPage) {
    var doc = frameDoc();
    want = url; fresh = asPage; done = false;
    old = new WeakSet(doc ? doc.querySelectorAll(COLUMN + ' article, ' + COLUMN + ' ' + READ) : []);
  }
  function load(url) { aim(url, true); frame.contentWindow.location.replace(url); }
  // Replace, never push: the frame's history entries would get in the way of Back.
  function route(url) {
    var doc = frameDoc();
    if (!doc || doc.URL === 'about:blank') { load(url); return; }
    aim(url, false);
    frame.contentWindow.history.replaceState({}, '', url);
    pop(frame.contentWindow);
  }
  // The post `want` in the frame, once X has drawn it. A post of the page before, or a reply
  // that is the same post, does not count.
  function drawn() {
    var doc = frameDoc();
    if (!doc || !doc.querySelector('html.fc-read')) return null;
    var id = '/' + /(\d+)\/?$/.exec(want)[1], article = want.indexOf('/article/') > 0;
    return [].find.call(doc.querySelectorAll(COLUMN + ' article, ' + COLUMN + ' ' + READ), function (e) {
      if (old.has(e)) return false;
      return fresh || (article && e.matches(READ)) || [].some.call(e.querySelectorAll('a[href*="' + id + '"]'), function (l) { return POST.test(l.pathname) && l.pathname.indexOf(id) > 0; });
    }) || null;
  }
  function blocked(d) {
    if (dlg !== d) return;
    if (!retried) {
      retried = true;
      allowCachedPages().catch(function () { return 0; }).then(function (n) {
        if (n && dlg === d) load(want); else blocked(d);
      });
      return;
    }
    refuse();
    if (d.open) openInPage(want); else drop();
  }
  function build(url) {
    var d = dlg = document.createElement('dialog');
    d.id = 'fc-dialog'; d.setAttribute('aria-modal', 'true');
    back = document.createElement('div'); back.id = 'fc-dialog-back';
    d.inert = true; // closed: nothing in it takes the focus
    var x = document.createElement('button');
    x.type = 'button'; x.id = 'fc-dialog-close'; x.textContent = '\u2715'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    var f = frame = document.createElement('iframe');
    f.id = 'fc-dialog-frame';
    // A refused frame has no document we can read.
    f.addEventListener('error', function () { blocked(d); });
    f.addEventListener('load', function () { if (frame === f && !frameDoc()) blocked(d); });
    f.src = url;
    d.append(f, x);
    d.addEventListener('close', function () { if (dlg === d && !d.open) closed(); });
    dress();
    aim(url, true); retried = false;
    document.body.append(d, back);
  }
  function dress() {
    dlg.style.setProperty('--fc-dialog-w', width + 'px');
    dlg.style.background = getComputedStyle(document.body).backgroundColor;
  }
  function drop() { var d = dlg, b = back; dlg = frame = back = null; turn++; if (d) { d.remove(); b.remove(); } }

  // A second X page costs memory: not on a weak device, on saved data, or in a small window.
  function mayKeep() {
    var c = navigator.connection;
    return !(navigator.deviceMemory < 4) && !(c && c.saveData) && document.documentElement.clientWidth >= MIN_WIDTH;
  }
  function closed() {
    turn++;
    dlg.inert = true;
    clearPreview();
    frame.style.opacity = '';
    var doc = frameDoc(), moved = history.length !== backLen || !doc || doc.location.pathname !== new URL(want).pathname;
    if (doc) doc.querySelectorAll('video, audio').forEach(function (v) { v.pause(); });
    if (moved) backKey = null; // links were followed in the frame: their entries lie above ours
    if (moved || !mayKeep()) drop();
  }
  // Start the frame with a post of the feed (X then has the code for post pages too) while
  // the reader rests: X's start keeps this page's thread busy.
  var used = 0, hiddenAt = 0;
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove', 'scroll'].forEach(function (t) {
    window.addEventListener(t, function () { used = Date.now(); }, { capture: true, passive: true });
  });
  // X's page may take the focus while it starts: give it back, keys belong to the feed.
  var left = null, leftAt = 0;
  window.addEventListener('focusout', function (e) { left = e.target; leftAt = Date.now(); }, true);
  window.addEventListener('blur', function () {
    setTimeout(function () {
      if (!frame || isOpen() || document.activeElement !== frame) return;
      frame.blur(); window.focus();
      if (left && left !== frame && left.isConnected && Date.now() - leftAt < 100) left.focus({ preventScroll: true });
    }, 0);
  });
  function warm() {
    if (dlg || document.hidden || Date.now() < refusedUntil || !mayKeep() || document.documentElement.classList.contains('fc-read')) return;
    var post = [].find.call(document.querySelectorAll('[data-testid="cellInnerDiv"]:not([data-xab-hidden]) article'), function (p) { return linkOf(p) && !p.querySelector('video, [data-testid="videoPlayer"]'); });
    if (post) build(linkOf(post).href);
  }
  setInterval(function () {
    if (isOpen()) return;
    hiddenAt = document.hidden ? hiddenAt || Date.now() : 0;
    if (dlg) { if (!mayKeep() || (hiddenAt && Date.now() - hiddenAt > 300000)) drop(); return; }
    if (document.readyState !== 'complete' || Date.now() - used < 700) return;
    if (window.requestIdleCallback) requestIdleCallback(warm); else warm();
  }, 1000);

  // ---- The preview: our own elements, filled from the post in the feed --------
  var place = { top: 65, left: 16, gap: 12 }; // of the avatar and the text on X's page; measured there later
  function el(cls, text) { var e = document.createElement('div'); e.className = cls; if (text) e.textContent = text; return e; }
  function pic(cls, src, ratio) {
    var i = document.createElement('img');
    i.className = cls; i.alt = ''; i.decoding = 'sync'; i.src = src;
    if (ratio) i.style.aspectRatio = String(ratio);
    return i;
  }
  // The text of a node: emoji are images, links are coloured.
  function say(to, node) {
    node.childNodes.forEach(function (n) {
      if (n.nodeType === 3) to.append(n.nodeValue);
      else if (n.nodeName === 'IMG') to.append(n.alt);
      else if (n.nodeType === 1 && !/^https?:\/\/$/.test(n.textContent)) { // X hides that part of a link
        var s = to;
        if (n.nodeName === 'A') { s = document.createElement('span'); s.className = 'fc-pv-a'; to.append(s); }
        say(s, n);
      }
    });
    return to;
  }
  function photos(root, skip) {
    var out = [];
    root.querySelectorAll('[data-testid="tweetPhoto"] img, [data-testid="card.wrapper"] img, video[poster]').forEach(function (m) {
      var src = m.poster || m.currentSrc || m.src;
      if (src && !(skip && skip.contains(m)) && out.length < 4) out.push(pic('fc-pv-pic', src, m.naturalHeight ? m.naturalWidth / m.naturalHeight : 16 / 9));
    });
    if (!out.length) return '';
    var box = el('fc-pv-pics'); box.dataset.n = out.length; box.append.apply(box, out);
    return box;
  }
  function text(root, skip) {
    var t = [].find.call(root.querySelectorAll('[data-testid="tweetText"]'), function (n) { return !(skip && skip.contains(n)); });
    if (!t) return '';
    var c = getComputedStyle(t), e = say(el('fc-pv-text'), t);
    e.dir = 'auto';
    ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'whiteSpace'].forEach(function (k) { e.style[k] = c[k]; });
    return e;
  }
  function nameOf(box) { var a = box && (box.querySelector('a') || box.querySelector('span')); return a ? say(el('fc-pv-name'), a) : ''; }
  function preview(post, url) {
    var box = el('fc-pv-in'), names = post.querySelectorAll('[data-testid="User-Name"]');
    var quote = names[1] && names[1].closest('[role="link"]');
    var face = post.querySelector('[data-testid="Tweet-User-Avatar"] img');
    var who = el('fc-pv-who'), id = el('fc-pv-id');
    id.append(nameOf(names[0]), el('fc-pv-at', '@' + new URL(url).pathname.split('/')[1]));
    who.append(face ? pic('fc-pv-face', face.currentSrc || face.src) : el('fc-pv-face'), id);
    var cover = post.querySelector('[data-testid="article-cover-image"]');
    if (cover && !(quote && quote.contains(cover))) { // an X Article: cover, title, author
      var card = cover.closest('[role="link"]') || cover.parentElement, img = cover.querySelector('img') || (cover.nodeName === 'IMG' ? cover : null);
      var title = [].find.call(card.querySelectorAll('*'), function (n) { return !cover.contains(n) && !n.contains(cover) && !n.firstElementChild && n.textContent.trim(); });
      if (img) box.append(pic('fc-pv-cover', img.currentSrc || img.src, img.naturalHeight ? img.naturalWidth / img.naturalHeight : 2.5));
      if (title) box.append(el('fc-pv-title', title.textContent));
      box.append(who);
    } else {
      box.append(who, text(post, quote), photos(post, quote));
      if (quote) { var q = el('fc-pv-quote'); q.append(nameOf(names[1]), text(quote), photos(quote)); box.append(q); }
    }
    box.append(el('fc-pv-wait'));
    var pv = el(''); pv.id = 'fc-pv';
    pv.style.color = getComputedStyle(names[0] || post).color;
    pv.style.background = dlg.style.background;
    pv.style.setProperty('--fc-pv-top', place.top + 'px');
    pv.style.setProperty('--fc-pv-left', place.left + 'px');
    pv.style.setProperty('--fc-pv-gap', place.gap + 'px');
    pv.append(box);
    return pv;
  }
  function clearPreview() { var pv = document.getElementById('fc-pv'); if (pv) pv.remove(); }
  // Where X really puts the avatar and the text, so that the next preview sits exactly there.
  function learn(post) {
    var av = post.querySelector('[data-testid="Tweet-User-Avatar"]'), tx = post.querySelector('[data-testid="tweetText"]');
    if (!av || !tx || frame.contentWindow.scrollY) return;
    var a = av.getBoundingClientRect(), t = tx.getBoundingClientRect(), gap = t.top - a.bottom;
    if (a.top >= 0 && a.top < 150 && a.left >= 0 && a.left < 100 && gap >= 0 && gap < 60) place = { top: a.top, left: a.left, gap: gap };
  }

  // ---- Open and close ---------------------------------------------------------
  function isOpen() { return !!dlg && dlg.open; }
  function close() { if (dlg) dlg.close(); }
  function reveal(post) {
    if (post) { done = true; learn(post); }
    var pv = document.getElementById('fc-pv');
    if (pv && pv.scrollTop) frame.contentWindow.scrollTo(0, pv.scrollTop);
    frame.style.opacity = 1;
    clearPreview();
  }
  // X fades its photos in: when the feed's post has some, wait a moment for them.
  function hasPhotos(post) {
    if (!document.querySelector('#fc-pv .fc-pv-pic, #fc-pv .fc-pv-cover')) return true;
    var all = [].slice.call(post.querySelectorAll('[data-testid="tweetPhoto"] img, [data-testid="card.wrapper"] img, [data-testid="article-cover-image"] img, video'));
    return all.length > 0 && all.every(function (m) { return m.nodeName === 'VIDEO' || m.complete; });
  }
  function open(url, post) {
    var move = dlg && want !== url;
    if (move) aim(url, false); else if (!dlg) build(url);
    var d = dlg;
    dress();
    dlg.inert = false;
    if (done) reveal(); else frame.after(preview(post, url));
    // Not showModal(): it makes the whole page inert, and Chrome then restyles every node of
    // X's page at each open and close. x.css puts the dialog and `back` on top instead.
    dlg.show();
    if (!done) wait();
    // X's router draws the post in this same thread: only after the dialog is on screen.
    if (move) requestAnimationFrame(function () {
      setTimeout(function () { if (dlg === d && want === url) (routes ? route : load)(url); }, 0);
    });
    // Browser Back closes the dialog instead of leaving the feed. One entry is
    // enough: it is used again while it is still the current one.
    var nav = window.navigation, key = nav && nav.currentEntry && nav.currentEntry.key;
    if (!key || key !== backKey) {
      history.pushState(history.state, '', location.href);
      backKey = nav && nav.currentEntry ? nav.currentEntry.key : null;
    }
    backLen = history.length;
  }
  // Look at the frame before every paint until the post is there.
  function wait() {
    var my = ++turn, since = Date.now(), found = 0, starting = !frameDoc() || !frameDoc().querySelector(COLUMN);
    requestAnimationFrame(function step() {
      if (my !== turn || !isOpen()) return;
      var post = drawn(), now = Date.now();
      if (post) {
        found = found || now;
        if (hasPhotos(post) || now - found > 600) { reveal(post); return; }
      } else {
        var doc = frameDoc(), col = doc && doc.querySelector(COLUMN);
        if (col && starting) { // X just started: it may have read the address before we changed it
          starting = false; since = now;
          if (!fresh) pop(frame.contentWindow);
        }
        var still = col && !col.querySelector('[role="progressbar"]') && col.textContent.trim();
        if (still && !fresh && now - since > 1500) { routes = false; load(want); since = now; starting = true; } // the router did nothing
        else if (still && fresh && now - since > 4000) { reveal(); return; } // X says something else: post deleted, limit reached
        else if (!col && now - since > 12000) { openInPage(want); return; } // X does not start in the frame
      }
      requestAnimationFrame(step);
    });
  }

  onEsc(function () { return isOpen() && dlg; });
  // The page behind is not inert: keep the focus in the dialog.
  window.addEventListener('focusin', function (e) {
    if (isOpen() && e.target.nodeType === 1 && !dlg.contains(e.target)) document.getElementById('fc-dialog-close').focus({ preventScroll: true });
  }, true);
  window.addEventListener('click', function (e) {
    if (isOpen()) { // a click outside closes it, and does nothing else
      var r = dlg.getBoundingClientRect();
      if (e.isTrusted && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) {
        e.preventDefault(); e.stopImmediatePropagation();
        close();
      }
      return;
    }
    var url = e.isTrusted && postUrl(e);
    if (!url) return;
    e.preventDefault(); e.stopImmediatePropagation();
    open(url, e.target.closest ? e.target.closest('article') : e.target.parentElement.closest('article'));
  }, true);
  window.addEventListener('popstate', function (e) {
    if (!isOpen()) return;
    e.stopImmediatePropagation(); // same page for X: nothing to route
    close();
  }, true);
})();

})();
