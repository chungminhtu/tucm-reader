  // Self-update, for browsers that run this script and never update it (no script manager, no GM_ functions).
  // Opening x.com runs the newest of two copies at once: this installed one, or a newer one saved earlier. Then it
  // asks the latest GitHub release for a newer one and saves it. HANDOFF.md row 49.
  // The saved copy is the whole x-masonry.user.js; TUCM_SAVED tells it to run app() only, so this installed
  // updater is always the one in charge.
  // Two files of the release (scripts/deploy.mjs) carry it: latest.js and x-masonry.update.js. They only put text into
  // their own <script> element, so nothing of a new version runs before its sha256 is checked.
  if (typeof TUCM_SAVED !== 'undefined') { app(); return; }
  const RELEASES = SCRIPT_URL.split('/latest/')[0], META = 'xab-update-v1', CODE = 'xab-update-code-v1';
  const ARGS = ['GM_getValue', 'GM_setValue', 'GM_registerMenuCommand', 'GM_xmlhttpRequest', 'TUCM_SAVED'];
  const top = window.top === window;
  const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';
  const get = (k) => { try { return (hasGM ? GM_getValue(k, null) : localStorage.getItem(k)) || ''; } catch (_) { return ''; } };
  const put = (k, v) => { try { if (hasGM) GM_setValue(k, v); else localStorage.setItem(k, v); } catch (_) {} };
  // { v: saved version, fails: starts in a row with no Aa button, bad: version never to take again, full: version that found no room, seen/at: see tell() }
  const meta = () => { try { return JSON.parse(get(META)) || {}; } catch (_) { return {}; } };
  const note = (o) => put(META, JSON.stringify(Object.assign(meta(), o)));
  const drop = (o) => { put(CODE, ''); note(Object.assign({ v: '', fails: 0 }, o)); };
  const newer = (a, b) => { const x = String(a || 0).split('.'), y = String(b || 0).split('.'); for (let i = 0; i < 3; i++) if ((+x[i] || 0) !== (+y[i] || 0)) return (+x[i] || 0) > (+y[i] || 0); return false; };

  // x.com's CSP runs a <script> that carries the page's own nonce. No nonce by the end of the page: ''.
  const nonce = () => new Promise((done) => {
    const find = () => { const s = document.querySelector('script[nonce]'); if (s && s.nonce) end(s.nonce); };
    const end = (n) => { o.disconnect(); document.removeEventListener('DOMContentLoaded', last); done(n); };
    const last = () => { find(); end(''); };
    const o = new MutationObserver(find);
    if (document.readyState !== 'loading') return last();
    o.observe(document, { childList: true, subtree: true }); document.addEventListener('DOMContentLoaded', last); find();
  });
  const script = async (set) => { const s = document.createElement('script'); s.nonce = await nonce(); set(s); return s; };
  // Code -> function, without running it. null: broken code, or a browser that lets a script run no saved code.
  async function compile(code) {
    try { return new Function(...ARGS, code); } catch (e) { if (e instanceof SyntaxError) return null; }
    const s = await script((s) => { s.textContent = 'document.currentScript.run = function (' + ARGS + ') {' + code + '\n};'; });
    (document.head || document.documentElement).appendChild(s); s.remove();
    return s.run || null;
  }
  const load = (url) => script((s) => { s.referrerPolicy = 'no-referrer'; s.src = url; }).then((s) => new Promise((done, fail) => {
    s.onload = () => { s.remove(); if (s.textContent) done(s.textContent); else fail(new Error('blocked')); };
    s.onerror = () => { s.remove(); fail(new Error('network')); };
    (document.head || document.documentElement).appendChild(s);
  }));

  let running = SCRIPT_VERSION, touched = false;
  // The Aa panel (public/x-panel.js) shows it: a new version this browser cannot take by itself.
  const announce = (v) => { document.documentElement.dataset.xabUpdate = v; window.dispatchEvent(new CustomEvent('xab-update')); };
  // GitHub answers 60 of these an hour for one address: ask at most every 10 minutes, remember the answer.
  async function tell() {
    const m = meta();
    if (!(Date.now() - m.at < 600000)) {
      note({ at: Date.now() });
      const r = await fetch(RELEASES.replace('github.com/', 'api.github.com/repos/') + '/latest', { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.ok) note({ seen: String((await r.json()).tag_name).replace(/^v/, '') });
    }
    const { seen } = meta();
    if (newer(seen, running)) announce(seen);
  }

  async function start() {
    const m = meta(), code = m.v ? get(CODE) : '';
    if (!code || !newer(m.v, SCRIPT_VERSION)) { app(); if (top && m.v) drop(); return; }
    const run = await compile(code);
    if (!run) { app(); if (top && await compile('')) drop({ bad: m.v }); return; }
    running = m.v;
    const failed = () => { const fails = (meta().fails || 0) + 1; if (fails > 1) drop({ bad: m.v }); else note({ fails }); };
    try {
      run(typeof GM_getValue === 'function' ? GM_getValue : undefined, typeof GM_setValue === 'function' ? GM_setValue : undefined,
        typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : undefined, typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : undefined, true);
    } catch (e) { if (top) failed(); throw e; }
    // Counted only on a page that had its time, so leaving or refreshing early never costs a good version.
    const look = () => setTimeout(() => { if (!document.getElementById('xab-fab')) failed(); else if (meta().fails) note({ fails: 0 }); }, 15000);
    if (top) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', look, { once: true }); else look(); }
  }

  let last = 0;
  async function check() {
    last = Date.now();
    if (!await nonce()) return;
    if (!await compile('')) return tell();
    let next;
    try { next = JSON.parse(await load(RELEASES + '/latest/download/latest.js')); } catch (_) { return tell(); }
    const m = meta();
    if (!/^\d+\.\d+\.\d+$/.test(next.v) || !newer(next.v, SCRIPT_VERSION) || next.v === m.bad) return;
    if (m.v && !newer(next.v, m.v)) { if (newer(m.v, running)) announce(m.v); return; } // saved, but it did not run here
    if (next.v === m.full) return announce(next.v);
    const code = await load(RELEASES + '/download/v' + next.v + '/x-masonry.update.js');
    const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))), (b) => b.toString(16).padStart(2, '0')).join('');
    if (sum !== next.sha256) throw new Error('TUCM Reader ' + next.v + ': wrong sha256, not saved');
    if (!await compile(code)) return note({ bad: next.v });
    put(CODE, code);
    if (get(CODE) !== code) { drop({ full: next.v }); return announce(next.v); } // no room: do not download it again on every page
    note({ v: next.v, fails: 0 });
    // One refresh is enough: this page just opened and nobody used it yet. Once per version, never a loop.
    if (touched || performance.now() > 30000) return;
    try { if (sessionStorage.getItem(META) === next.v) return; sessionStorage.setItem(META, next.v); } catch (_) { return; }
    location.reload();
  }

  start().catch((e) => console.error(e));
  if (top) {
    for (const t of ['pointerdown', 'touchstart', 'wheel', 'keydown']) window.addEventListener(t, () => { touched = true; }, { capture: true, passive: true, once: true });
    const go = () => check().catch((e) => console.warn(String(e.message)));
    // After load: a <script> added earlier would keep X's own load event waiting for GitHub.
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 300000) go(); });
  }
