#!/usr/bin/env python3
"""Ghép userscript Tampermonkey: public/x-adblock.js + shim + x.css + x-masonry.js + public/x-panel.js + public/x-dialog.js + public/x-mo-het.js + public/x-dang-xem.js + public/x-dich.js,
tất cả trong app(); userscript/update.js chọn chạy app() này hay bản mới hơn đã lưu.
Chạy từ thư mục gốc repo: python3 userscript/build.py"""
import json, os, re, time
# Tampermonkey tự cập nhật từ bản phát hành mới nhất trên GitHub: chạy trên mọi máy, không cần NetBird (owner, 2026-12-29)
U = 'https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js'
rd = lambda p: open(p, encoding='utf-8').read()

body = f"""(() => {{
  'use strict';
  const SCRIPT_VERSION = {json.dumps(json.loads(rd('package.json'))['version'])}, SCRIPT_URL = {json.dumps(U)};
  function app() {{
{rd('public/x-adblock.js')}
  const FONTS_CSS = {json.dumps(json.loads(rd('userscript/fonts.json')))};
{rd('userscript/shim.js')}
  const XCSS = {json.dumps(rd('src/content/x.css'))};
  function startMasonry() {{
    const st = document.createElement('style'); st.id = 'xab-fc-css'; st.textContent = XCSS;
    (document.head || document.documentElement).appendChild(st);
    // ---- BEGIN public/x-masonry.js ----
{rd('public/x-masonry.js')}
    // ---- END public/x-masonry.js ----
  }}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startMasonry, {{ once: true }});
  else startMasonry();
{rd('public/x-panel.js')}
{rd('public/x-dialog.js')}
{rd('public/x-mo-het.js')}
{rd('public/x-dang-xem.js')}
  if (document.body) startDich(); else document.addEventListener('DOMContentLoaded', startDich, {{ once: true }});
  function startDich() {{
{rd('public/x-dich.js')}
  }}
  }}
{rd('userscript/update.js')}
}})();
"""
hdr = f"""// ==UserScript==
// @name         TUCM Reader (X)
// @name:vi      TUCM Reader (X)
// @namespace    x-adblock-edge
// @version      {time.strftime('%Y.%m%d.%H%M')}
// @description  TUCM Reader for x.com: masonry grid, per-device columns, fonts, and ad hiding (EN/VI). The panel's fonts are inside the script.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      fonts.googleapis.com
// @connect      fonts.gstatic.com
// @downloadURL  {U}
// @updateURL    {U}
// ==/UserScript==
"""
out = hdr + body
hd, rest = out.split('// ==/UserScript==\n', 1)
rest = re.sub(r'[^\x00-\x7F]', lambda c: '\\u%04x' % ord(c.group()) if ord(c.group()) < 0x10000 else '\\u%04x\\u%04x' % (0xD800 + ((ord(c.group()) - 0x10000) >> 10), 0xDC00 + ((ord(c.group()) - 0x10000) & 0x3FF)), rest)
out = hd + '// ==/UserScript==\n' + rest
assert not re.search(r'[^\x00-\x7F]', out)
os.makedirs('userscript/dist', exist_ok=True)
open('userscript/dist/x-masonry.user.js', 'w', encoding='ascii').write(out)
print('ok', len(out))
