# Userscript Tampermonkey — TUCM Reader (X)

Userscript cho điện thoại / Edge mobile: lưới masonry, số cột theo thiết bị, phông chữ, và ẩn quảng cáo trên x.com.

## Build

Từ gốc repo:

```
python3 userscript/build.py
```

Ra file: `userscript/dist/x-masonry.user.js` (ghép `public/x-adblock.js` + shim + `src/content/x.css` + `public/x-masonry.js` + `public/x-panel.js`, không sửa nội dung file dùng chung).

Phông của bảng Aa nằm sẵn trong script (`userscript/fonts.json`). Đổi danh sách phông thì chạy lại `python3 userscript/fetch-fonts.py` rồi build.

## Kiểm thử

```
node test/run-masonry-mobile.mjs
node test/run-masonry-devices.mjs
```

## Cài đặt

- Mọi máy: https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js (script tự cập nhật từ link này mỗi khi có bản phát hành mới)
- NetBird: http://minhtu-m5max-64gb.netbird.selfhosted:7445/x-masonry.user.js
- LAN: http://<IP>:7446/x-masonry.user.js (IP: `ipconfig getifaddr en0`)
