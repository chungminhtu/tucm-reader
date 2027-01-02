// "Đáng xem" on the home timeline: a star button opens a list of the posts worth reading, best first, each with its
// original text, Vietnamese translation and analysis (shared: extension + userscript). Off until switched on in the popup or the Aa panel (storage key xDangXem).
// Reads only the posts X has already put on the page: it never scrolls and never touches X's nodes.
// Order: the owner's own model through src/background.ts (src/shared/ai.ts) plus the word rules below; the rules alone
// where there is no model (userscript, or an extension without dang-xem.json).
(function () {
  'use strict';
  if (window.top !== window) return;
  // points | reason shown on the post | words. "agent*" also takes endings. A line counts once; a post shows its first two reasons.
  var RULES = [
    'Ngưỡng: 5',
    '+2 | Chạy máy nhà | dgx spark*, gb10, macbook*, mac mini, mac studio, apple silicon, neural engine, m4 max, m5, m5 max, m6, rtx, 5090, 4090, vram, laptop, iphone, android, esp32*, on-device, on device, locally, local, self-host*, 本地',
    '+2 | Tốc độ | tok/s, t/s, tokens per second, tokens/s, x faster, % faster, faster, fps, real-time, realtime, speedup, latency, ms, 高速, 倍',
    '+2 | Kỹ thuật chạy model | dflash*, mtp, speculative, drafter, kv cache, decode, prefill, quant*, gguf, nvfp4, exl3, bpw, 4-bit, int4, fp8, mlx, vllm, llama.cpp, sglang, tensorrt*, cuda, inference, parameter*, compressed, 推論, 量子化',
    '+3 | Lấy về dùng được | github, github.com, huggingface.co, hugging face, open source*, open-source*, opensource*, open weight*, open-weight*, mit-licensed, apache 2.0, weights, 开源, オープンソース',
    '+2 | Model mở | qwen*, deepseek*, muse glimmer, glimmer, gemma*, mistral*, nemotron*, minimax*, lfm*, glm*, kimi*, cohere transcribe*',
    '+3 | Agent và code | claude code, codex, cursor, hermes, harness, subagent*, sub-agent*, multi-agent*, agent*, agentic, orchestrat*, mcp, skill, skills, system prompt, playwright, knowledge base, obsidian, 智能体',
    '+2 | Giọng nói | tts, asr, stt, vad, voice*, speech, transcri*, dictat*, full-duplex, audio',
    '+2 | Ảnh, video, slide | comfyui, lora, video generation, h3 video, image edit*, image model, upscal*, diffusion, avatar*, 4k, flux*, ltx*, text-to-video, slide, slides, pptx',
    '+2 | Cách làm | workflow*, setup, guide, tips, bench*, compared with, i put, step by step, 工作流, 实测, 仓库',
    '+2 | Backend | backend, queue*, worker*, load balanc*, cloudflare, postgres*, redis, rate limit*, in-memory',
    '+3 | Mới ra | introducing, meet, releasing, released, release, launching, we just, just got, is live, is out, now available, is now on, now has, shipped, shipping, new model, announcing, 发布, 公開, 昨日出した',
    '-4 | Không hợp | giveaway, airdrop, memecoin, $btc, crypto, trump, election, hiring, good morning, horoscope',
  ].join('\n');

  // RULES -> { min, groups: [{ points, reason, re, authors }] }
  function parse(text) {
    var rules = { min: 5, groups: [] };
    text.split('\n').forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === '#') return;
      var min = /^ngưỡng\s*:\s*(\d+)/i.exec(line.normalize('NFC'));
      if (min) { rules.min = +min[1]; return; }
      var p = line.split('|').map(function (s) { return s.trim(); });
      var points = parseInt(p[0], 10), words = (p[2] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      if (!points || !words.length) return;
      var authors = {}, terms = [];
      words.forEach(function (w) { if (w.charAt(0) === '@') authors[w.slice(1).toLowerCase()] = 1; else terms.push(w); });
      rules.groups.push({ points: points, reason: p[1], authors: authors, re: terms.length ? new RegExp(terms.map(term).join('|'), 'i') : null });
    });
    return rules;
  }
  // A Latin word matches whole ("rag" is not in "storage"); "agent*" also takes endings. The number
  // in front of a unit belongs to the match, so the reason can say "149 tok/s".
  function term(w) {
    var open = /\*$/.test(w), s = w.replace(/\*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    var latin = /^[a-z0-9]/i.test(w), unit = /^(x |%)|\/s$|^(ms|fps|tokens per second)$/i.test(w);
    return (unit ? '\\d[\\d.,]*\\s?' : latin ? '(?<![a-z0-9])' : '') + s + (open ? '[a-z]*' : latin ? '(?![a-z0-9])' : '');
  }
  // post: { handle, text, quote, links } -> { score, why }
  function score(rules, post) {
    var body = [post.text, post.quote, (post.links || []).join(' ')].join('\n'), total = 0, why = [];
    rules.groups.forEach(function (g) {
      var m = g.re && g.re.exec(body), by = g.authors[String(post.handle || '').toLowerCase()];
      if (!m && !by) return;
      total += g.points;
      if (g.points > 0) why.push(g.reason + ': ' + (by ? '@' + post.handle : m[0].replace(/\s+/g, ' ')));
    });
    return { score: total, why: why.slice(0, 2).join(' · ') }; // in the order of RULES
  }
  // The same news: the same outside link, or mostly the same words.
  function words(post) {
    return new Set((post.text || '').toLowerCase().replace(/https?:\/\/\S+|@\w+/g, ' ').match(/[\p{L}\p{N}]{3,}/gu) || []);
  }
  function same(a, b) {
    if (a.id === b.id) return true;
    if ((a.links || []).some(function (l) { return (b.links || []).indexOf(l) >= 0; })) return true;
    var x = words(a), y = words(b), n = 0;
    if (x.size < 6 || y.size < 6) return false;
    x.forEach(function (w) { if (y.has(w)) n++; });
    return n / (x.size + y.size - n) >= 0.6;
  }

  var SEEN_MAX = 2000, AD = /^(ad|promoted|sponsored|quảng cáo|được quảng bá|được tài trợ)$/i;
  var KEY = 'xDangXem', MIN = 85; // MIN: for rank(), settled on posts the owner had sent
  var rules = parse(RULES), timer = 0, posts = new Map(), seen = new Set(), done = new WeakMap();
  var button = null, panel = null, opener = null, looks = null, picks = [], dirty = false;
  var DEEP = 10, TRIES = 2, notes = {}, fulls = {}, tried = {}, grading = false, reading = false, aiOff = true /* until it answers once */, retryAt = 0;

  // Safari has no requestIdleCallback.
  function idle(f) { if (window.requestIdleCallback) requestIdleCallback(f, { timeout: 2000 }); else setTimeout(function () { f({ timeRemaining: function () { return 6; } }); }, 50); }
  function isHome() { return location.pathname === '/home'; }

  // ---- Read -----------------------------------------------------------------
  // Text with the emoji X draws as images.
  function textOf(el) {
    var s = '';
    if (el) el.childNodes.forEach(function (n) { s += n.nodeType === 3 ? n.nodeValue : n.nodeName === 'IMG' ? n.alt : n.nodeName === 'BR' ? '\n' : textOf(n); });
    return s;
  }
  function timeOf(art) {
    return [].find.call(art.querySelectorAll('a[href*="/status/"] time'), function (t) { return !t.closest('div[role="link"]'); });
  }
  function isAd(art) {
    return !!art.closest('[data-xab-hidden]') || [].some.call(art.querySelectorAll('span'), function (e) {
      return !e.firstElementChild && AD.test(e.textContent.trim().normalize('NFC')) && !e.closest('[data-testid="tweetText"], [data-testid="User-Name"], [data-fc-vi]');
    });
  }
  function read(art, time) {
    var m = /^\/(\w+)\/status\/(\d+)/.exec(time.closest('a').getAttribute('href').replace(/^https:\/\/x\.com/, ''));
    if (!m) return null;
    var texts = [].slice.call(art.querySelectorAll('[data-testid="tweetText"]')), own = texts.find(function (t) { return !t.closest('div[role="link"]'); });
    var name = art.querySelector('[data-testid="User-Name"] a');
    return {
      id: m[2], handle: m[1], url: '/' + m[1] + '/status/' + m[2], name: textOf(name).trim(), time: time.textContent,
      text: textOf(own).trim(), quote: textOf(texts.find(function (t) { return t !== own; })).trim(),
      links: [].map.call(own ? own.querySelectorAll('a[href^="http"]') : [], function (a) { return a.textContent.trim().replace(/^https?:\/\/(www\.)?|…$/g, ''); }).filter(function (l) { return /^[^/\s]+\/\S/.test(l); }),
      images: [].map.call(art.querySelectorAll('[data-testid="tweetPhoto"] img'), function (i) { return i.src; }).filter(function (u) { return /^(https:\/\/pbs\.twimg\.com\/|data:image\/)/.test(u); }).slice(0, 4),
      cut: !!art.querySelector('[data-testid="tweet-text-show-more-link"]') || /…$/.test(textOf(own).trim()),
    };
  }
  // X keeps about 2500px of posts on each side, so looking twice a second misses none at reading speed.
  // At most 6ms at a time, when the browser is idle. No layout is read.
  function scan(spare) {
    if (!timer) return;
    var arts = document.querySelectorAll('[data-testid="primaryColumn"] [data-testid="cellInnerDiv"] article'), end = performance.now() + Math.min(6, spare.timeRemaining());
    for (var i = 0; i < arts.length && performance.now() < end; i++) {
      var time = timeOf(arts[i]), id = time && time.closest('a').getAttribute('href');
      if (!id) continue; // an ad has no time
      if (arts[i].closest('[data-xab-hidden]')) { drop(id); continue; }
      var text = arts[i].querySelector('[data-testid="tweetText"]'), mark = id + (text ? text.textContent.length : 0);
      if (done.get(arts[i]) === mark) continue;
      done.set(arts[i], mark);
      if (isAd(arts[i])) { drop(id); continue; }
      var p = read(arts[i], time);
      if (!p) continue;
      var s = score(rules, p), old = posts.get(p.id);
      p.score = s.score; p.why = s.why; p.at = old ? old.at : posts.size; p.ai = old ? old.ai : undefined;
      posts.set(p.id, p); dirty = true;
    }
    if (dirty && !panel) { dirty = false; picks = choose(); paintButton(); }
  }
  // ---- The model ------------------------------------------------------------
  function send(msg, done) { try { chrome.runtime.sendMessage(msg, function (r) { done(chrome.runtime.lastError || !r ? undefined : r.value); }); } catch (e) { /* the extension was reloaded */ } }
  function plain(p) { return { id: p.id, handle: p.handle, text: p.text, quote: p.quote, links: p.links }; }
  function askModel() {
    if (Date.now() < retryAt) return;
    if (!grading) {
      var lot = Array.from(posts.values()).filter(function (p) { return p.ai === undefined && !seen.has(p.id); }).slice(0, 10);
      if (lot.length) {
        grading = true;
        send({ type: 'GRADE', posts: lot.map(plain) }, function (got) {
          grading = false; aiOff = !got; dirty = true;
          if (!got) { retryAt = Date.now() + 60000; refresh(); return; }
          // null: the model left this post out; the rules decide it.
          lot.forEach(function (p) { var now = posts.get(p.id); if (now) now.ai = p.id in got ? got[p.id] : null; });
          refresh();
        });
      }
    }
    if (reading || grading || aiOff) return;
    // The first ones before the list is opened, the rest while it is open: the translation first, then the analysis.
    var job;
    picks.slice(0, panel ? picks.length : DEEP).some(function (p) {
      return [['FULL', fulls, 'dxFull'], ['DEEP', notes, 'dxNotes']].some(function (k) {
        var t = tried[k[0] + p.id];
        if (k[1][p.id] || (t && (t.n >= TRIES || Date.now() - t.at < 30000))) return false;
        job = { type: k[0], into: k[1], key: k[2], post: p };
        return true;
      });
    });
    if (!job) return;
    reading = true;
    var id = job.post.id, was = tried[job.type + id];
    tried[job.type + id] = { n: was ? was.n + 1 : 1, at: Date.now() };
    send({ type: job.type, post: plain(job.post) }, function (got) {
      reading = false;
      if (got) {
        job.into[id] = got;
        var keep = {}, save = {};
        // A post that could not be read whole is asked for again on the next visit.
        Object.keys(job.into).slice(-200).forEach(function (i) { if (job.into[i].whole !== false) keep[i] = job.into[i]; });
        save[job.key] = keep;
        try { chrome.storage.local.set(save); } catch (e) { /* the extension was reloaded */ }
      }
      refresh();
    });
  }
  function graded(p) { return p.ai !== undefined && p.ai !== null; }
  function value(p) { return graded(p) ? p.ai + 3 * p.score : 60 + 3 * p.score; }
  function good(p) { return graded(p) ? value(p) >= MIN : p.score >= rules.min; }
  function drop(href) { var m = /\/status\/(\d+)/.exec(href); if (m && posts.delete(m[1])) dirty = true; }
  // Best first; one post for each piece of news; nothing the reader has seen, nor its copies.
  function choose() {
    var fresh = [], kept = [], old = [];
    posts.forEach(function (p) { if (good(p)) (seen.has(p.id) ? old : fresh).push(p); });
    fresh.sort(function (a, b) { return value(b) - value(a) || a.at - b.at; });
    fresh.forEach(function (p) { if (!old.concat(kept).some(function (k) { return same(k, p); })) kept.push(p); });
    return kept;
  }
  function markSeen(id) {
    if (seen.has(id)) return;
    seen.add(id);
    try { chrome.storage.local.set({ dxSeen: Array.from(seen).slice(-SEEN_MAX) }); } catch (e) { /* the extension was reloaded */ }
  }

  // ---- Show -----------------------------------------------------------------
  function make(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function paintButton() {
    if (!button) {
      button = make('button'); button.id = 'dx-open'; button.type = 'button';
      var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), star = document.createElementNS(NS, 'path');
      svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20'); svg.setAttribute('aria-hidden', 'true');
      star.setAttribute('d', 'M10 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z'); star.setAttribute('fill', 'currentColor');
      svg.append(star); button.append(svg, make('span'));
      button.addEventListener('click', open);
    }
    var bar = document.getElementById('fc-fabbar') || document.body; // TUCM Reader's own strip of buttons
    if (button.parentNode !== bar) bar.append(button);
    button.hidden = !isHome();
    var label = 'Mở Đáng xem (' + picks.length + ' bài)';
    if (button.title !== label) { button.title = label; button.setAttribute('aria-label', label); button.lastChild.textContent = picks.length || ''; }
  }
  // Text with its line breaks; web addresses are links.
  function prose(cls, text, lang) {
    var e = make('p', cls), at = 0;
    if (lang) e.lang = lang;
    text.replace(/https?:\/\/[^\s]+[^\s.,;:!?)\]}'"”’]/g, function (u, i) {
      var a = make('a', '', u.replace(/^https?:\/\/(www\.)?/, '')); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      e.append(text.slice(at, i), a); at = i + u.length;
    });
    e.append(text.slice(at));
    return e;
  }
  function gaveUp(type, id) { var t = tried[type + id]; return !!t && t.n >= TRIES; }
  // The parts of a post, each on its own: who, the original, the Vietnamese, the analysis. null: nothing to show.
  var PARTS = {
    who: function (p) {
      var e = make('header', 'dx-who'), by = make('p', 'dx-by'), go = make('a', 'dx-go', 'Mở bài trên X');
      by.append(make('b', '', p.name), ' @' + p.handle + ' · ' + p.time);
      go.href = p.url; go.target = '_blank'; go.rel = 'noopener'; go.addEventListener('click', function () { markSeen(p.id); });
      e.append(by, go, make('p', 'dx-why', (graded(p) ? ['AI chấm ' + p.ai] : []).concat(p.why || []).join(' · ')));
      return e;
    },
    goc: function (p) {
      var f = fulls[p.id], e = make('section', 'dx-goc'), words = make('div'), text = f ? f.text : p.text, quote = f ? f.quote : p.quote;
      e.setAttribute('aria-label', 'Bài gốc');
      if (text) words.append(prose('dx-text', text));
      if (quote) words.append(prose('dx-text dx-quote', quote));
      if (p.cut && !(f && f.whole)) words.append(make('p', 'dx-wait', 'X chỉ tải phần đầu. Mở bài trên X để đọc hết.'));
      e.append(words);
      if (p.images.length) { var pics = make('div', 'dx-pics'); p.images.forEach(function (u) { var i = make('img'); i.src = u; i.alt = ''; pics.append(i); }); e.append(pics); }
      return e;
    },
    viet: function (p) {
      var f = fulls[p.id], e = make('section', 'dx-viet');
      e.setAttribute('aria-label', 'Bản dịch tiếng Việt');
      if (f) {
        if (!f.vi && !f.quoteVi) return null; // already Vietnamese, or no words
        if (f.vi || f.text) e.append(prose('dx-text', f.vi || f.text, 'vi'));
        if (f.quote) e.append(prose('dx-text dx-quote', f.quoteVi || f.quote, 'vi'));
      } else if (aiOff) return null;
      else e.append(make('p', 'dx-wait', gaveUp('FULL', p.id) ? 'Chưa dịch được bài này.' : 'Đang dịch…'));
      return e;
    },
    xet: function (p) {
      var n = notes[p.id], e = make('section', 'dx-xet');
      e.setAttribute('aria-label', 'Phân tích');
      if (n) {
        [['Nói gì', n.noi_gi], ['Dùng cho', n.dung_cho], ['Đáng ngờ', n.dang_ngo]].forEach(function (l) { var d = make('p', 'dx-note'); d.append(make('b', '', l[0]), l[1]); e.append(d); });
        e.append(make('p', 'dx-wait', 'AI đã đọc ' + n.read));
      } else if (aiOff) return null;
      else e.append(make('p', 'dx-wait', gaveUp('DEEP', p.id) ? 'Chưa phân tích được bài này.' : 'Đang phân tích…'));
      return e;
    },
  };
  // Only a part that changed is replaced: the reader keeps the place and the selected text.
  function fill(li, p) {
    var last = null;
    Object.keys(PARTS).forEach(function (k) {
      var now = PARTS[k](p), old = li.querySelector(':scope > [data-part="' + k + '"]');
      if (now) now.dataset.part = k;
      if (old && now && old.isEqualNode(now)) { last = old; return; }
      if (old) { if (now) old.replaceWith(now); else old.remove(); } else if (now) { if (last) last.after(now); else li.prepend(now); }
      if (now) last = now;
    });
    li.dataset.parts = li.children.length - 1;
  }
  function refresh() {
    if (!panel) return;
    picks.forEach(function (p) {
      var now = posts.get(p.id), li = panel.querySelector('.dx-card[data-id="' + p.id + '"]');
      if (now) p.ai = now.ai;
      if (li) fill(li, p);
    });
    panel.querySelector('.dx-count').textContent = summary();
  }
  function summary() {
    return picks.length + ' trong ' + posts.size + ' bài X đã tải' + (!picks.length || !aiOff ? '' : picks.some(graded) ? ' · AI đang tắt' : ' · không có AI: chấm bằng từ khóa, chưa dịch');
  }
  function card(p) {
    var li = make('li', 'dx-card'); li.dataset.id = p.id;
    fill(li, p);
    return li;
  }
  function open() {
    if (panel) return;
    picks = choose(); opener = document.activeElement;
    var bg = getComputedStyle(document.body).backgroundColor, c = (bg.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    panel = make('section'); panel.id = 'dx-panel'; panel.tabIndex = -1;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Đáng xem');
    panel.classList.toggle('dx-dark', c[3] !== 0 && c[0] + c[1] + c[2] < 380);
    var head = make('header'), close = make('button', 'dx-close', 'Về bảng tin'), list = make('ol');
    close.type = 'button'; close.addEventListener('click', shut);
    head.append(make('h1', '', 'Đáng xem'), make('p', 'dx-count', summary()), close);
    picks.forEach(function (p) { list.append(card(p)); });
    panel.append(head, picks.length ? list : make('p', 'dx-none', 'Chưa có bài mới hợp gu. Lướt thêm bảng tin rồi mở lại.'));
    document.body.append(panel); panel.focus();
    // On screen for a second = seen: it will not come up again. A post taller than the screen counts when it fills half of it.
    var timers = new Map();
    looks = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var id = e.target.dataset.id, on = e.intersectionRatio >= 0.6 || (e.isIntersecting && e.intersectionRect.height >= panel.clientHeight / 2);
        if (!on) { clearTimeout(timers.get(id)); timers.delete(id); }
        else if (!timers.has(id)) timers.set(id, setTimeout(function () { if (panel && !document.hidden) markSeen(id); }, 1000));
      });
    }, { root: panel, threshold: [0, 0.01, 0.02, 0.04, 0.07, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6] });
    panel.querySelectorAll('.dx-card').forEach(function (a) { looks.observe(a); });
  }
  function shut() {
    if (!panel) return;
    looks.disconnect(); panel.remove(); panel = null;
    picks = choose(); paintButton();
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
  }
  window.addEventListener('keydown', function (e) {
    if (!panel) return;
    if (e.key === 'Escape') { e.preventDefault(); shut(); }
    e.stopImmediatePropagation(); // X's own shortcuts (j, k, l = like...) must not act on the page behind
  }, true);

  // ---- On and off -----------------------------------------------------------
  function tick() {
    if (button) button.hidden = !isHome();
    if (!isHome()) { shut(); return; }
    if (document.hidden) return;
    if (!panel) idle(scan);
    askModel();
  }
  function turn(on) {
    if (on === !!timer) return;
    if (on) { timer = setInterval(tick, 500); return; }
    clearInterval(timer); timer = 0;
    shut(); if (button) button.remove();
    button = null; posts.clear(); done = new WeakMap(); picks = []; retryAt = 0;
  }
  chrome.storage.local.get({ xDangXem: false, dxSeen: [], dxNotes: {}, dxFull: {} }, function (v) {
    seen = new Set(v.dxSeen); notes = v.dxNotes; fulls = v.dxFull;
    turn(v[KEY] === true);
  });
  chrome.storage.onChanged.addListener(function (c, area) { if (area === 'local' && c[KEY]) turn(c[KEY].newValue === true); });
})();
