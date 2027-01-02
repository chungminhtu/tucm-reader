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
      if (now - r.since > HOLD) r.settled = true; // never unset here: a remount resets since, and only a settled height is held against growth — an unsettled card grows at once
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

  // One shared bar for our buttons (owner 2027-01-02: the strip of buttons covered the
  // view): ONE round button (#fc-menu) that opens a dropdown menu (#fc-menu-pop) with the
  // rest hidden inside. x.css: bottom-left above X's BottomBar on phones and touch,
  // bottom-right above the Grok cluster elsewhere; the menu opens above the button.
  var menuOpen = false;
  function setMenu(open) {
    menuOpen = open;
    var bar = document.getElementById('fc-fabbar');
    if (bar) bar.classList.toggle('fc-menu-open', open);
    // x-dialog.js checks this class: while the menu is open it lets clicks through so this
    // handler (which may run after it, in the userscript) closes the menu and swallows them.
    document.documentElement.classList.toggle('fc-menu-open', open);
    var trig = document.getElementById('fc-menu');
    if (trig) trig.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  // The menu never opens empty: syncChromeUi hides #fc-menu when every item is hidden.
  function menuHasItems() {
    var pop = document.getElementById('fc-menu-pop');
    if (!pop) return false;
    for (var i = 0; i < pop.children.length; i++) {
      var c = pop.children[i];
      if (!c.hidden && c.style.display !== 'none') return true;
    }
    return false;
  }
  // One capture handler, registered when this file is evaluated — before the dialog's and the
  // panel's own window handlers (in tests every file is an init script and the bar is only
  // built once the body exists, so a handler registered inside fabBar() would run second):
  // the trigger toggles the menu here (the panel's handler would swallow the click as
  // "outside"), a click on a menu item is left to the item and to the panel, and a click
  // outside closes the menu and is swallowed so it does not open a post (with the panel open
  // the panel's handler takes the click instead).
  window.addEventListener('click', function (e) {
    var bar = document.getElementById('fc-fabbar');
    if (!bar) return;
    var trig = document.getElementById('fc-menu');
    if (trig && trig.contains(e.target)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!menuOpen && !menuHasItems()) return;
      setMenu(!menuOpen);
      return;
    }
    if (bar.contains(e.target) || !menuOpen) return;
    setMenu(false);
    var panel = document.getElementById('xab-panel');
    if (!panel || panel.style.display === 'none') { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  function fabBar() {
    var bar = document.getElementById('fc-fabbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'fc-fabbar';
      var trig = document.createElement('button');
      trig.id = 'fc-menu';
      trig.type = 'button';
      trig.setAttribute('aria-haspopup', 'true');
      trig.setAttribute('aria-expanded', 'false');
      var pop = document.createElement('div');
      pop.id = 'fc-menu-pop';
      bar.appendChild(trig);
      bar.appendChild(pop);
      document.body.insertBefore(bar, document.body.firstChild);
      setIcon(trig, 'menu', 'Reader menu');
      // Any item click acts and then closes the menu (the item's own listener runs first).
      pop.addEventListener('click', function () { setMenu(false); });
    }
    return bar;
  }
  function menuPop() { fabBar(); return document.getElementById('fc-menu-pop'); }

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
    menu: [[3, 4.5, 14, 2.4], [3, 8.8, 14, 2.4], [3, 13.1, 14, 2.4]],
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
    menuPop().appendChild(reloadBtn);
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
    menuPop().appendChild(layoutBtn);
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
    menuPop().appendChild(navToggleBtn);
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
    menuPop().appendChild(gridToggleBtn);
    updateGridToggleBtn();
  }
  // Grid toggle only on /home; layout button only while there are columns to lay out.
  function syncChromeUi() {
    if (gridToggleBtn) gridToggleBtn.style.display = isHome() ? '' : 'none';
    if (layoutBtn) layoutBtn.style.display = host ? '' : 'none';
    // Ask the rail itself, not the window width or BottomBar: those hid the button on real X.
    if (navToggleBtn) navToggleBtn.style.display = (navHidden ? document.querySelector('html:not(.fc-read) header[role="banner"]') : navWidth() > 0) ? '' : 'none';
    // Every item hidden (post page without a rail, before the Aa panel loads): hide the
    // whole button; the dropdown never opens empty.
    var has = menuHasItems();
    if (!has && menuOpen) setMenu(false);
    var trig = document.getElementById('fc-menu');
    if (trig) trig.style.display = has ? '' : 'none';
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
    var textSel = '[data-testid="tweetText"], [data-testid="tweetText"] *, [data-fc-vi="post"], [data-fc-vi="post"] > span, [data-fc-vi="post"] a';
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
