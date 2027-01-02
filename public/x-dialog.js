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
  // The words of a post's translation (public/x-dich.js) when it stands in the place of the original.
  function shownText(t) { return t.getAttribute('data-fc-src') === 'vi' && t.nextElementSibling && t.nextElementSibling.querySelector('span') || t; }
  function text(root, skip) {
    var t = [].find.call(root.querySelectorAll('[data-testid="tweetText"]'), function (n) { return !(skip && skip.contains(n)); });
    if (!t) return '';
    t = shownText(t);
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
    var a = av.getBoundingClientRect(), t = shownText(tx).getBoundingClientRect(), gap = t.top - a.bottom;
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
    // The reader's menu is open: x-masonry's own handler takes the click (closes the menu and
    // swallows it). In the userscript that handler runs AFTER this one (build.py defers
    // startMasonry until the body exists), so this one must let the click through.
    if (document.documentElement.classList.contains('fc-menu-open')) return;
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
