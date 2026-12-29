# Userscript Tampermonkey — TUCM Reader (X)

Userscript cho điện thoại / Edge mobile: lưới masonry, số cột theo thiết bị, phông chữ, và ẩn quảng cáo trên x.com.

## Build

Từ gốc repo:

```
python3 userscript/build.py
```

Ra file: `userscript/dist/x-masonry.user.js` (ghép `public/x-adblock.js` + shim + `src/content/x.css` + `public/x-masonry.js` + `public/x-panel.js` + `userscript/update.js`, không sửa nội dung file dùng chung).

Phông của bảng Aa nằm sẵn trong script (`userscript/fonts.json`). Đổi danh sách phông thì chạy lại `python3 userscript/fetch-fonts.py` rồi build.

## Kiểm thử

```
node test/run-masonry-mobile.mjs
node test/run-masonry-devices.mjs
node test/run-userscript-update.mjs
```

## Tự cập nhật

Từ 1.2.89, mỗi lần mở x.com script hỏi bản phát hành mới nhất trên GitHub, lưu bản mới và tự tải lại trang một lần nếu trang chưa được dùng; đang đọc thì lần tải lại sau mới chạy bản mới. Không cần Tampermonkey. Bản cũ hơn 1.2.89 phải cài lại một lần. Trình duyệt không cho chạy mã đã lưu thì nút Aa hiện chấm đỏ và nút cài bản mới.

## Cài đặt

- Mọi máy: https://github.com/chungminhtu/tucm-reader/releases/latest/download/x-masonry.user.js (script tự cập nhật từ link này mỗi khi có bản phát hành mới)
- NetBird: http://minhtu-m5max-64gb.netbird.selfhosted:7445/x-masonry.user.js
- LAN: http://<IP>:7446/x-masonry.user.js (IP: `ipconfig getifaddr en0`)
