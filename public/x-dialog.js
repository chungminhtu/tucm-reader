// Opens a post in a dialog over the page (shared: extension + userscript).
// The dialog holds X's OWN post page in a same-origin frame, so every button in it
// is X's. Logged in, X answers a frame with X-Frame-Options: deny; the extension sets
// it to SAMEORIGIN (x-frame-rules.json). A userscript cannot: there the post opens in
// the page itself, without a reload.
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
    onEsc(function () { try { return window.frameElement.id === 'fc-dialog-frame' && window.frameElement.closest('dialog'); } catch (e) { return null; } });
    return;
  }
  var MIN_WIDTH = 700; // below this X's own full page is already the best view
  var POST = /^\/\w+\/(status|article)\/\d+\/?$/;
  var dlg = null, backKey = null;
  var refused = false; // X refused the frame: leave the next clicks to X

  // Width of the dialog, from the Aa panel.
  var width = 900;
  chrome.storage.local.get({ xDialogWidth: width }, function (v) { width = v.xDialogWidth; });
  chrome.storage.onChanged.addListener(function (c, area) { if (area === 'local' && c.xDialogWidth) width = c.xDialogWidth.newValue || 900; });

  // The post's address when this click means "open the post", else ''.
  function postUrl(e) {
    if (refused || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return '';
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
      // Any status/article link inside the post (time, text wrapper, hidden anchor).
      a = [].find.call(post.querySelectorAll('a[href*="/status/"], a[href*="/article/"]'), function (l) { return POST.test(l.pathname); });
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
  function openInPage(d, url) {
    var cell = document.querySelector('[data-testid="cellInnerDiv"]');
    dlg = null; backKey = null; // before popstate, which our own listener would swallow
    d.close();
    history.replaceState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    setTimeout(function () { // the router did nothing: the feed is still on screen
      if (location.href === url && cell && cell.isConnected && cell.getClientRects().length) location.reload();
    }, 3000);
  }

  function close() { if (dlg) dlg.close(); }

  function open(url) {
    var d = dlg = document.createElement('dialog');
    d.id = 'fc-dialog';
    d.style.setProperty('--fc-dialog-w', width + 'px');
    d.style.background = getComputedStyle(document.body).backgroundColor;
    var x = document.createElement('button');
    x.type = 'button'; x.id = 'fc-dialog-close'; x.textContent = '\u2715'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    var f = document.createElement('iframe');
    f.id = 'fc-dialog-frame';
    // A refused frame has no document we can read.
    var retried = false;
    var blocked = function () {
      if (dlg !== d) return;
      if (retried) { refused = true; openInPage(d, url); return; }
      retried = true;
      allowCachedPages().catch(function () { return 0; }).then(function (n) {
        if (n && dlg === d) f.src = url; else blocked();
      });
    };
    f.addEventListener('error', blocked);
    f.addEventListener('load', function () {
      var doc = null; try { doc = f.contentDocument; } catch (e) { /* cross-origin */ }
      if (!doc) blocked();
    });
    f.src = url;
    d.append(f, x);
    d.addEventListener('close', function () { d.remove(); if (dlg === d) dlg = null; });
    document.body.append(d);
    d.showModal();
    // Show once the post is drawn; if X draws in the frame but slowly, show the
    // frame anyway after 4 s. Nothing after 12 s: open the post in the page.
    var until = Date.now() + 12000, showAt = Date.now() + 4000;
    var timer = setInterval(function () {
      var doc = null;
      try { doc = f.contentDocument; } catch (e) { /* not X's page */ }
      var ready = doc && doc.querySelector('html.fc-read [data-testid="primaryColumn"] article');
      if (ready || (doc && Date.now() > showAt)) f.style.opacity = 1;
      if (ready || dlg !== d) clearInterval(timer);
      else if (Date.now() > until) { clearInterval(timer); openInPage(d, url); }
    }, 100);
    // Browser Back closes the dialog instead of leaving the feed. One entry is
    // enough: it is used again while it is still the current one.
    var nav = window.navigation, key = nav && nav.currentEntry && nav.currentEntry.key;
    if (!key || key !== backKey) {
      history.pushState(history.state, '', location.href);
      backKey = nav && nav.currentEntry ? nav.currentEntry.key : null;
    }
  }

  onEsc(function () { return dlg; });
  window.addEventListener('click', function (e) {
    if (dlg) { // a click outside closes it, and does nothing else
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
    open(url);
  }, true);
  window.addEventListener('popstate', function (e) {
    if (!dlg) return;
    e.stopImmediatePropagation(); // same page for X: nothing to route
    close();
  }, true);
})();
