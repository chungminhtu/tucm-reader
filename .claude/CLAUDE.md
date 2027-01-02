# Hợp đồng làm việc — TUCM Reader (dành cho agent)

Mục tiêu: không bao giờ tuyên bố “đã sửa” khi chưa build thật và chạy test thật.

- Nguồn duy nhất: `public/x-masonry.js`, `public/x-adblock.js`, `public/x-panel.js`, `public/x-dialog.js`, `public/x-dang-xem.js`, `public/x-dich.js`, `public/x-mo-het.js`, `src/content/x.css`. Hai đích: extension (crxjs) và userscript Tampermonkey; sửa file chung thì cả hai phải được build.
- Mỗi thay đổi code:
  1. Tăng `version` trong `package.json`.
  2. `npm run build` và `python3 userscript/build.py`.
  3. Chạy đủ suite: `run-adblock`, `run-masonry-mobile`, `run-masonry-devices`, `run-fonts`, `run-frame`, `run-dialog-speed`, `run-grid-gaps`, `run-userscript-update`, `run-sites`, `run-dang-xem`, `run-dich`, `run-mo-het`, `run-autoupdate`.
  4. Commit đúng file đã sửa, push, rồi `node scripts/deploy.mjs`.
- Không sửa test/fixture để “làm cho pass” thay vì sửa lỗi thật; nếu phải sửa fixture, ghi rõ lý do trong `HANDOFF.md`.
- Test fixture (`test/x-fixture.html`) KHÔNG phải x.com thật: kết luận về hành vi thật phải ghi rõ “chưa kiểm chứng trên x.com thật” khi không có profile đăng nhập.
- Không tuyên bố đã kiểm tra đường dẫn/DOM thật khi chỉ giả định (ví dụ tên tab hồ sơ, cấu trúc cell của X).
- Nếu test fail hoặc chưa chạy: nói đúng như vậy, dán output thật, không suy diễn thành “đã pass”.
- Mọi câu trả lời bằng tiếng Việt; giữ nguyên đường dẫn, lệnh và thuật ngữ kỹ thuật.
- Trước khi kết thúc lượt, chạy `.claude/hooks/verify.sh` (hook Stop tự chạy) và đưa kết quả thật, không tự viết “PASS” khi script chưa chạy.
- Máy này không có Chrome for Testing: dùng `XAB_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.
- Khi không kiểm chứng được điều gì (X thật, điện thoại thật, Air offline), ghi rõ để owner quyết định.
