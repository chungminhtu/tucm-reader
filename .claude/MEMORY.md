# Nhật ký lỗi & bài học — TUCM Reader (20 dòng)

- 1.2.68: thêm lưới cho `/user` nhưng chỉ nhận đúng đường dẫn gốc; owner đang ở tab "Bài đăng lại" (`/user/...`) → lưới không bật, sidebar vẫn hiện.
- 1.2.68: dải nút dọc chỉ đặt trong `@media (max-width:599px), (pointer: coarse)`; cửa sổ desktop rộng vẫn hàng ngang che nút chat của X.
- Test fixture chỉ thử `/u`, không thử `/u/with_replies`, `/u/reposts`, `/u/media`, nên báo PASS không bắt được lỗi thật.
- 1.2.69: giảm padding quote theo giá trị X 12px lấy từ trí nhớ/class, chưa đo trên x.com thật.
- 1.2.70: `isHome()` nhận tab hồ sơ (`with_replies`, `replies`, `reposts`, `media`, `likes`, `articles`, `topics`, `highlights`, `lists`); tên đường dẫn tab là giả định, chưa kiểm chứng trên x.com thật.
- 1.2.70: `#fc-fabbar` thành dải dọc mép phải mọi kích thước cửa sổ, bottom 76px + safe-area, tự nâng trên `BottomBar`.
- Máy này không có Chrome for Testing: test dùng `XAB_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.
- `run-fonts.mjs` phải nạp extension qua CDP `Extensions.loadUnpacked` vì Chrome mới bỏ `--load-extension`.
- Deploy 1.2.69 không gửi được lên Air (`air-nb` timeout); 1.2.70 đã gửi lại thành công.
- Lần sau: trước khi nói “đã sửa”, chạy `.claude/hooks/verify.sh`, dán log thật, và ghi rõ phần chưa kiểm chứng trên x.com/điện thoại thật.
