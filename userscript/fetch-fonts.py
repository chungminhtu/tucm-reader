#!/usr/bin/env python3
"""Tải các phông của bảng Aa về userscript/fonts.json; build.py gói chúng vào userscript.
Chỉ chạy lại khi đổi danh sách phông: python3 userscript/fetch-fonts.py"""
import base64, json, re, urllib.request
KEEP = ('latin', 'latin-ext', 'vietnamese')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': UA}), timeout=30).read()
grid, panel = open('public/x-masonry.js', encoding='utf-8').read(), open('public/x-panel.js', encoding='utf-8').read()
pairs = lambda name: dict(re.findall(r"'([\w ]+)':\s*'([^']+)'", re.search(r'var ' + name + r' = \{(.*?)\};', grid, re.S).group(1)))
weights, alias = pairs('FONT_WEIGHTS'), pairs('FONT_ALIAS')
names = re.findall(r"'([^']+)'", re.search(r'const FONTS = \[(.*?)\]', panel).group(1))
out = {}
for f in dict.fromkeys(alias.get(n, n) for n in names):
    css = get('https://fonts.googleapis.com/css2?family=' + f.replace(' ', '+') + (':wght@' + weights[f] if f in weights else '') + '&display=swap').decode()
    faces = []
    for sub, block in re.findall(r'/\*\s*([\w-]+)\s*\*/\s*(@font-face\s*\{[^}]*\})', css):
        if sub in KEEP:
            url = re.search(r'url\((https://fonts\.gstatic\.com/[^)]+)\)', block).group(1)
            faces.append(block.replace(url, 'data:font/woff2;base64,' + base64.b64encode(get(url)).decode()))
    assert len(faces) == 3, (f, len(faces))
    out[f] = '\n'.join(faces)
json.dump(out, open('userscript/fonts.json', 'w'), indent=1, sort_keys=True)
print('ok', len(out), sum(map(len, out.values())))
