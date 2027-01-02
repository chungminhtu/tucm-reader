// Every post on X in Vietnamese (shared: extension + userscript). X translates only some posts by itself; this one
// translates all the others with the owner's own model (src/shared/ai.ts through src/background.ts), which also decides
// what is Vietnamese already. Where there is no model (userscript, public build) the first answer turns it off.
// X's nodes stay as they are: the original gets one attribute (x.css hides it) and the translation is our own node after it.
(function () {
  'use strict';
  if (window.__xabDich) return;
  window.__xabDich = true;
  var POST = '[data-testid="tweetText"], [data-testid="UserDescription"]';
  var ZONE = '[data-testid="card.wrapper"], [data-testid="twitterArticleRichTextView"], [data-testid="twitter-article-title"], [data-testid="birdwatch-pivot"], [data-testid="article-cover-image"]';
  var BLOCK = 'div, p, h1, h2, h3, h4, h5, h6, li, ul, ol, blockquote, pre, section, article, img, video, svg, button, time';
  var LANES = 6, off = false, busy = 0;
  var known = new Map(); // original text -> translation; '' = nothing to translate
  var waiting = new Map(); // original text -> { at: not before, fails }
  var shown = new Map(); // original element -> { text, box }

  // The text as the reader sees it, and its links. X hides the "https://" of an address and ends a long one with "…".
  function parse(el) {
    var links = [], s = '';
    (function walk(n) {
      n.childNodes.forEach(function (c) {
        if (c.nodeType === 3) s += c.nodeValue;
        else if (c.nodeName === 'IMG') s += c.alt;
        else if (c.nodeName === 'BR') s += '\n';
        else if (c.nodeName === 'A') {
          var label = c.textContent.trim().replace(/^https?:\/\/(www\.)?|…$/g, '');
          if (label) links.push({ label: label, href: c.href });
          s += label;
        } else if (c.nodeType === 1) walk(c);
      });
    })(el);
    return { text: s.trim(), links: links };
  }
  // The elements to translate in and around a node.
  function units(root) {
    var out = [].slice.call(root.querySelectorAll(POST)), up = root.closest(POST + ', ' + ZONE);
    if (up && up.matches(POST)) return [up];
    var zones = [].slice.call(root.querySelectorAll(ZONE));
    if (up) zones.push(up);
    zones.forEach(function (z) {
      // An X Article's title and first lines are beside its cover, in the same card.
      if (z.dataset.testid === 'article-cover-image') z = z.closest('[role="link"]') || z.parentElement;
      [z].concat([].slice.call(z.querySelectorAll('div, p, h1, h2, h3, h4, h5, h6, li, blockquote'))).forEach(function (e) {
        if (e.querySelector(BLOCK) || e.closest('[data-fc-vi], pre, button, [data-testid="User-Name"], ' + POST)) return;
        if (e.textContent.trim().split(/\s+/).length > 1) out.push(e);
      });
    });
    return out;
  }

  function link(l) {
    var a = document.createElement('a');
    a.textContent = l.label; a.href = l.href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  function write(box, text, links) {
    var rest = text, lost = [];
    links.forEach(function (l) {
      var i = rest.indexOf(l.label);
      if (i < 0) { lost.push(l); return; }
      box.append(rest.slice(0, i), link(l)); rest = rest.slice(i + l.label.length);
    });
    box.append(rest);
    lost.forEach(function (l) { if (text.indexOf(l.label) < 0) box.append(' ', link(l)); }); // no link is ever lost
  }
  function drop(el) {
    var s = shown.get(el);
    if (!s) return;
    shown.delete(el); s.box.remove(); el.removeAttribute('data-fc-src');
  }
  function put(el, p, vi) {
    drop(el);
    var post = el.matches(POST), box = document.createElement('div'), words = document.createElement('span');
    box.className = el.className; box.style.cssText = el.style.cssText;
    box.setAttribute('data-fc-vi', post ? 'post' : ''); box.lang = 'vi'; box.dir = 'auto';
    write(words, vi, p.links); box.append(words);
    if (post) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = 'Hiện bản gốc';
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation(); // X would open the post
        var orig = el.getAttribute('data-fc-src') === 'vi';
        el.setAttribute('data-fc-src', orig ? 'goc' : 'vi'); words.hidden = orig;
        b.textContent = orig ? 'Hiện bản dịch' : 'Hiện bản gốc';
      });
      box.append(b);
    }
    el.setAttribute('data-fc-src', 'vi'); el.after(box);
    shown.set(el, { text: p.text, box: box });
  }
  // The model did not answer: say so, the original stays, and it goes on trying.
  function late(el, p) {
    if (shown.has(el) || !el.matches(POST)) return;
    var box = document.createElement('div');
    box.setAttribute('data-fc-vi', 'late'); box.textContent = 'Chưa dịch được, đang thử lại…';
    el.after(box); shown.set(el, { text: p.text, box: box, late: true });
  }
  function check(el) {
    if (off || !el.isConnected || el.closest('[data-xab-hidden]')) return;
    var p = parse(el), s = shown.get(el), vi = known.get(p.text);
    if (s && s.text === p.text && !(s.late && vi !== undefined)) return;
    if (!p.text || vi === '') { drop(el); return; }
    if (vi !== undefined) { put(el, p, vi); return; }
    drop(el);
    var w = waiting.get(p.text);
    if (!w) waiting.set(p.text, { at: 0, fails: 0, els: new Set([el]) });
    else { w.els.add(el); if (w.fails > 1) late(el, p); }
  }
  function stop() {
    off = true; seen.disconnect(); clearInterval(timer); waiting.clear();
    Array.from(shown.keys()).forEach(drop);
  }
  function pump() {
    if (off || document.hidden) return;
    Array.from(waiting.keys()).forEach(function (text) {
      var w = waiting.get(text);
      if (!w || w.sent || w.at > Date.now()) return; // no w: an answer that came at once has emptied the list
      w.els.forEach(function (e) { if (!e.isConnected) w.els.delete(e); });
      if (!w.els.size) { waiting.delete(text); return; } // scrolled away: asked for when X mounts it again
      if (busy >= LANES) return;
      busy++; w.sent = true;
      var over = false, end = function (r) {
        if (over) return;
        over = true; busy--; w.sent = false;
        if (off) return;
        if (r && typeof r.value === 'string') { waiting.delete(text); known.set(text, r.value); if (known.size > 3000) known.delete(known.keys().next().value); }
        else if (!r || !r.retry) { stop(); return; } // no model here
        else { w.fails++; w.at = Date.now() + Math.min(15000, 1000 * w.fails); }
        w.els.forEach(check); pump();
      };
      // A worker Chrome stopped never answers: ask again.
      setTimeout(function () { end({ retry: true }); }, 200000);
      try { chrome.runtime.sendMessage({ type: 'VIET', text: text }, function (r) { end(chrome.runtime.lastError ? { retry: true } : r); }); } catch (e) { stop(); }
    });
  }

  var seen = new MutationObserver(function (ms) {
    var found = new Set();
    ms.forEach(function (m) {
      var t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t || t.closest('[data-fc-vi]')) return;
      m.removedNodes.forEach(function (n) { if (shown.has(n)) drop(n); });
      var inside = t.closest(POST);
      if (inside) { found.add(inside); return; }
      if (m.type === 'characterData') { if (t.closest(ZONE)) units(t).forEach(function (e) { found.add(e); }); return; }
      m.addedNodes.forEach(function (n) { if (n.nodeType === 1 && !n.hasAttribute('data-fc-vi')) units(n).forEach(function (e) { found.add(e); }); });
    });
    if (found.size) { found.forEach(check); pump(); }
  });
  // Nothing may be left out: look at the whole page again every two seconds.
  function sweep() {
    if (off || document.hidden) return;
    Array.from(shown.keys()).forEach(function (el) { if (!el.isConnected || shown.get(el).box.previousSibling !== el) drop(el); });
    units(document.body).forEach(check); pump();
  }
  var timer = setInterval(sweep, 2000);
  seen.observe(document.body, { childList: true, subtree: true, characterData: true });
  document.addEventListener('visibilitychange', sweep);
  sweep();
})();
