// Opens a post in a dialog over the page (shared: extension + userscript).
// The dialog holds X's OWN post page in a same-origin frame (X allows it:
// X-Frame-Options SAMEORIGIN, frame-src 'self'), so every button in it is X's.
// Inside the frame x-masonry.js sets html.fc-read, which hides both side bars.
(function () {
  'use strict';
  if (window.top !== window) return;
  var MIN_WIDTH = 700; // below this X's own full page is already the best view
  var dlg = null, backKey = null;

  // The post's address when this click means "open the post", else ''.
  function postUrl(e) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return '';
    if (document.documentElement.clientWidth < MIN_WIDTH || document.documentElement.classList.contains('fc-read')) return '';
    var t = e.target.closest ? e.target : e.target.parentElement;
    var post = t && t.closest('[data-testid="cellInnerDiv"] article');
    if (!post) return '';
    var a = t.closest('a[href]');
    if (a && !/^\/\w+\/(status|article)\/\d+\/?$/.test(a.pathname)) return ''; // profile / external / quote links keep X's click
    if (!a) {
      if (String(getSelection())) return '';
      // Buttons, media and quoted posts keep X's own click.
      var own = t.closest('button, [role="button"], [role="group"], [role="link"], [role="menuitem"], input, video, [data-testid="tweetPhoto"], [data-testid="videoPlayer"]');
      if (own && post.contains(own)) return '';
      // Any status/article link inside the post (time, text wrapper, hidden anchor).
      a = post.querySelector('a[href*="/status/"], a[href*="/article/"]');
    }
    return a && a.origin === location.origin && /^\/\w+\/(status|article)\/\d+\/?$/.test(a.pathname) ? a.href : '';
  }

  function close() { if (dlg) dlg.close(); }

  function open(url) {
    var d = dlg = document.createElement('dialog');
    d.id = 'fc-dialog';
    d.style.background = getComputedStyle(document.body).backgroundColor;
    var x = document.createElement('button');
    x.type = 'button'; x.id = 'fc-dialog-close'; x.textContent = '\u2715'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    var f = document.createElement('iframe');
    f.id = 'fc-dialog-frame';
    // X serves X-Frame-Options: DENY to logged-in frame requests (browser console:
    // "Refused to display ... in a frame"). Detect it on load/error and fall back
    // to the full page at once instead of sitting on a blank dialog.
    var blocked = function () { if (dlg === d) { close(); location.assign(url); } };
    f.addEventListener('error', blocked);
    f.addEventListener('load', function () {
      var doc = null; try { doc = f.contentDocument; } catch (e) { /* cross-origin */ }
      if (!doc) blocked();
    });
    f.src = url;
    d.append(f, x);
    d.addEventListener('click', function (e) { if (e.target === d) close(); }); // backdrop
    d.addEventListener('close', function () { d.remove(); if (dlg === d) dlg = null; });
    document.body.append(d);
    d.showModal();
    // Show the frame once X has drawn the post without its side bars. If X never
    // draws it in a frame, open the full page instead of leaving an empty dialog.
    // Show once the post is drawn; if X draws in the frame but slowly, show the
    // frame anyway after 4 s instead of reloading the whole page. Only a frame
    // X refuses (no accessible document at all) falls back to the full page.
    var until = Date.now() + 12000, showAt = Date.now() + 4000;
    var timer = setInterval(function () {
      var doc = null;
      try { doc = f.contentDocument; } catch (e) { /* not X's page */ }
      var ready = doc && doc.querySelector('html.fc-read [data-testid="primaryColumn"] article');
      if (ready || (doc && Date.now() > showAt)) f.style.opacity = 1;
      if (ready || dlg !== d) clearInterval(timer);
      else if (Date.now() > until) { clearInterval(timer); location.assign(url); }
    }, 100);
    // Browser Back closes the dialog instead of leaving the feed. One entry is
    // enough: it is used again while it is still the current one.
    var nav = window.navigation, key = nav && nav.currentEntry && nav.currentEntry.key;
    if (!key || key !== backKey) {
      history.pushState(history.state, '', location.href);
      backKey = nav && nav.currentEntry ? nav.currentEntry.key : null;
    }
  }

  window.addEventListener('click', function (e) {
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
