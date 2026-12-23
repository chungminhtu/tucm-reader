// Extension only: tells src/background.ts whether reloading this X tab now would disturb
// the reader (an open post dialog, a draft, a video with sound, or use in the last minute).
(function () {
  'use strict';
  var last = Date.now();
  ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (t) {
    window.addEventListener(t, function () { last = Date.now(); }, { capture: true, passive: true });
  });
  function busy() {
    if (document.querySelector('#fc-dialog[open]')) return true;
    if ([].some.call(document.querySelectorAll('[contenteditable="true"], textarea'), function (e) { return (e.value || e.textContent || '').trim(); })) return true;
    if ([].some.call(document.querySelectorAll('video'), function (v) { return !v.paused && !v.muted; })) return true;
    return document.visibilityState === 'visible' && Date.now() - last < 60000;
  }
  chrome.runtime.onMessage.addListener(function (m, _s, reply) { if (m && m.type === 'X_BUSY') reply(busy()); });
})();
