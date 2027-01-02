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
    ? { font: 'Phông chữ', sys: 'Mặc định của X', size: 'Cỡ chữ', weight: 'Độ đậm', lh: 'Giãn dòng', ls: 'Giãn chữ', dw: 'Độ rộng bài mở', cols: 'Số cột', mobile: 'Điện thoại', tablet: 'Máy tính bảng', desktop: 'Máy tính', now: 'đang dùng', auto: 'Tự động', close: 'Đóng', update: 'Cập nhật script', install: 'Cài bản ', title: 'Cài đặt chữ' }
    : { font: 'Font', sys: 'X default', size: 'Font size', weight: 'Weight', lh: 'Line height', ls: 'Letter spacing', dw: 'Open post width', cols: 'Columns', mobile: 'Phone', tablet: 'Tablet', desktop: 'Desktop', now: 'in use', auto: 'Auto', close: 'Close', update: 'Update script', install: 'Install ', title: 'Text settings' };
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
    fab.setAttribute('aria-label', T.title);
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
      return { b: c.b, key, sel: s2, tag, row: row(T.cols + ' · ' + T[c.b] + ' (' + c.range + ')', s2, tag) };
    });
    const markBucket = () => { const b = bucket(); colRows.forEach((r) => { r.tag.textContent = r.b === b ? ' · ' + T.now : ''; }); };
    markBucket();
    const close = el('button', { textContent: T.close, type: 'button' });
    const pill = 'padding:4px 10px;border-radius:999px;border:1px solid #536471;background:transparent;color:#fff';
    close.style.cssText = pill;
    // The running version, and in the userscript a link that installs the newest one: a browser may run the
    // script without ever updating it (owner, 2026-12-30). The extension updates itself, so it gets no link.
    const about = chrome.runtime.getManifest();
    const version = el('span', { id: 'xab-version', textContent: 'v' + (about.version_name || about.version) });
    version.style.cssText = 'margin-left:auto;font:12px system-ui,sans-serif;color:#8b98a5;white-space:nowrap';
    const foot = el('div', {}, [close, version]);
    foot.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px';
    if (about.install_url) {
      const update = el('a', { id: 'xab-update', textContent: T.update, href: about.install_url, target: '_blank', rel: 'noopener' });
      update.style.cssText = pill + ';font:13px system-ui,sans-serif;text-decoration:none;white-space:nowrap';
      foot.appendChild(update);
      // userscript/update.js found a version it cannot take by itself: a dot on Aa, and the link names that version.
      const dot = el('span', { id: 'xab-update-dot' });
      dot.style.cssText = 'position:absolute;top:-4px;right:-4px;width:10px;height:10px;border:2px solid #fff;border-radius:50%;background:#f4212e;pointer-events:none';
      const showUpdate = () => {
        const v = document.documentElement.dataset.xabUpdate; if (!v) return;
        update.textContent = T.install + v; update.style.background = update.style.borderColor = '#1d9bf0';
        // The dot goes on the floating bar, whose visible button is the menu trigger: Aa itself
        // sits inside the dropdown, hidden until the menu is opened (owner 2027-01-02).
        fab.style.position = 'relative'; fab.title = T.install + v; fab.setAttribute('aria-label', T.title + ', ' + T.install + v);
        (document.getElementById('fc-fabbar') || fab).appendChild(dot);
      };
      window.addEventListener('xab-update', showUpdate); showUpdate();
    }
    const fst = el('div', { id: 'xab-font-status' });
    fst.style.cssText = 'font:11px system-ui,sans-serif;color:#8b98a5;margin:2px 0 4px;word-break:break-word';
    const showStatus = () => {
      const f = typeof chrome !== 'undefined' && chrome.fontStatus ? chrome.fontStatus : null;
      if (!f || !sel.value) { fst.textContent = ''; return; }
      const fam = decodeURIComponent((/family=([^&:]+)/.exec(f.url) || [])[1] || '').replace(/\+/g, ' ');
      fst.textContent = f.ok ? (vi ? 'Đã tải phông: ' : 'Font loaded: ') + fam : (vi ? 'Lỗi tải phông ' : 'Font load error ') + fam + ': ' + f.error;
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
      // The reader's bar (menu trigger and items) is "inside": its own handler toggles the
      // menu and the items act. In the userscript this handler runs BEFORE x-masonry's
      // (build.py defers startMasonry), so it must not swallow the bar's clicks.
      const inside = downInside || panel.contains(e.target) || fab.contains(e.target) ||
        (e.target.closest && e.target.closest('#fc-fabbar'));
      downInside = false;
      if (panel.style.display === 'none' || inside) return;
      panel.style.display = 'none';
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    // A click inside the same-origin post dialog iframe never reaches this window.
    window.addEventListener('blur', () => { if (document.activeElement && document.activeElement.tagName === 'IFRAME') panel.style.display = 'none'; });
    panel.append(row(T.font, sel), fst, row(T.size, size, sizeV), row(T.weight, wt), row(T.lh, lh, lhV), row(T.ls, ls, lsV), row(T.dw, dw, dwV), ...colRows.map((r) => r.row), foot);
    // The Aa button lives in the dropdown menu of the one floating button (x-masonry.js).
    const pop = document.getElementById('fc-menu-pop');
    if (pop) pop.appendChild(fab);
    else {
      let bar = document.getElementById('fc-fabbar');
      if (!bar) { bar = el('div', { id: 'fc-fabbar' }); document.body.insertBefore(bar, document.body.firstChild); }
      bar.appendChild(fab); // no dropdown here: the button stays in the bar
    }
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
  // Defer by readyState, like build.py's startMasonry: an updated version eval'd mid-parse
  // (body already there, DOMContentLoaded not yet fired) must still run startMasonry FIRST,
  // or this builds a bare #fc-fabbar with no menu trigger before the bar exists.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
