// Long posts open by themselves (shared: extension + userscript; owner, 2027-01-02): presses X's own "Show more" as soon
// as X draws it, before it is seen. X puts the whole text in the same place, no page opens.
// The ONLY X button this code may press. Never one in a quote (a quote is a link to another post), in an ad, or a link.
(function () {
  'use strict';
  if (window.__xabMoHet) return;
  window.__xabMoHet = true;
  var BUTTON = 'button, [role="button"]', LABEL = /^(Show more|Hiển thị thêm)$/, TRIES = 3;
  var tried = new WeakMap(), off = false; // button -> { n, at }

  function isMore(b) {
    return !b.closest('a[href]') && (b.getAttribute('data-testid') === 'tweet-text-show-more-link' || LABEL.test(b.textContent.trim().normalize('NFC')));
  }
  function press(b) {
    if (off || !b.isConnected || !isMore(b)) return;
    var post = b.closest('article'), t = tried.get(b) || { n: 0, at: 0 };
    if (!post || b.closest('div[role="link"], [data-xab-hidden]') || t.n >= TRIES || Date.now() - t.at < 1000) return;
    if (![].some.call(post.querySelectorAll('time'), function (e) { return !e.closest('div[role="link"]'); })) return; // an ad has no time
    tried.set(b, { n: t.n + 1, at: Date.now() });
    var at = location.href;
    b.click();
    if (location.href !== at) { off = true; history.back(); } // X changed what the button does: never again on this page
  }
  function look(root) {
    if (root.matches && root.matches(BUTTON)) press(root);
    root.querySelectorAll(BUTTON).forEach(press);
  }
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1 && n.isConnected) look(n); }); });
  }).observe(document, { childList: true, subtree: true });
  // A press X did not take (it was still starting) is made again.
  setInterval(function () { if (!off && !document.hidden) document.querySelectorAll('article').forEach(look); }, 2000);
  look(document);
})();
