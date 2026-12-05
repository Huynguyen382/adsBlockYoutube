# YouTube Premium Shield

Tiện ích mở rộng Chrome/Edge/Brave (Manifest V3) giúp xem YouTube không quảng cáo mượt mà như Brave, tăng tốc phát video đến **8x**, và tùy biến logo YouTube thành **Premium** (hoặc chữ bất kỳ bạn muốn).

## Tính năng chính

1. **Chặn quảng cáo kiểu Brave & uBlock Origin (Không khựng video)**
   - **Tầng mạng (`declarativeNetRequest`)**: Chặn các tên miền và endpoint quảng cáo (`doubleclick.net`, `googlesyndication.com`, `/api/stats/ads`, `/pagead/`, `/ptracking`, `/get_midroll_info`, `/youtubei/v1/player/ad_break`, `googlevideo.com/initplayback?*oad=`).
   - **Tầng dữ liệu (`MAIN` world `page-adblock.js`)**: Gỡ bỏ `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams` trực tiếp khỏi `ytInitialPlayerResponse`, `ytInitialData`, `JSON.parse`, `fetch` và `XMLHttpRequest` trước khi trình phát đọc — giúp video vào thẳng nội dung, không bị nháy hoặc khựng.
   - **Chống AdBlock & SSAP Recovery**: Vô hiệu hóa `onAbnormalityDetected`, hỗ trợ phục hồi khi gặp thông báo chặn trình phát và tự động tua qua quảng cáo SSAP nếu xuất hiện.
   - **Ẩn quảng cáo giao diện (Cosmetic CSS)**: Ẩn banner trang chủ, quảng cáo trong kết quả tìm kiếm, đề xuất tài trợ, Shorts ads và hộp thoại nhắc tắt AdBlock.

2. **Tăng tốc phát video đến 8x (`0.25x` – `8.0x`)**
   - Tích hợp trực tiếp vào menu **Cài đặt (⚙) → Tốc độ phát** gốc của YouTube dưới dạng **một thanh kéo duy nhất** (`0.25x`–`8x`) kèm nút `−`/`+` và 8 nút chọn nhanh (`0.5x`, `1x`, `1.5x`, `2x`, `3x`, `4x`, `6x`, `8x`).
   - Hỗ trợ đồng bộ với popup tiện ích, cả YouTube thường và YouTube Shorts, giữ nguyên cao độ âm thanh (`preservesPitch = true`), tự động ghi nhớ tốc độ giữa các video.

3. **Thay thế Logo YouTube (mặc định `Premium`)**
   - Thay thế chữ **YouTube** trên thanh tiêu đề (và menu trượt) bằng chữ tùy chỉnh (mặc định: **Premium** chuẩn vector gốc của YouTube) kèm biểu tượng Play sắc nét.
   - Tùy chỉnh trực tiếp màu biểu tượng, ẩn/hiện mã quốc gia (`VN`/`US`), tự động đổi màu chính xác theo Dark/Light mode của YouTube.

4. **Phát khi tắt màn hình dành riêng cho Safari (iOS / iPadOS / macOS)**
   - Tự động nhận diện trình duyệt **Safari** (`src/safari-bg-play.js`) — hoàn toàn không can thiệp trên Chrome/Edge/Brave.
   - Giả lập Page Visibility API (`hidden`, `webkitHidden`, `visibilityState`, `webkitVisibilityState`, `hasFocus`), chặn sự kiện `visibilitychange`/`pagehide`/`freeze` dừng video, tự tiếp tục phát nếu iOS tạm dừng khi khóa màn hình, đồng bộ nút điều khiển trên màn hình khóa (`MediaSession`) và làm mới `_lact` chống popup "Tiếp tục xem?".
   - Có sẵn bản Userscript độc lập cho Safari iOS tại `safari/youtube-premium-shield.user.js`.

## Phím tắt nhanh trên YouTube

| Phím | Chức năng |
| --- | --- |
| `]` | Tăng tốc độ thêm `+0.25x` (tối đa `8x`) |
| `[` | Giảm tốc độ `-0.25x` (tối thiểu `0.25x`) |
| `\` | Chuyển nhanh giữa `1x` và tốc độ tùy chỉnh trước đó (mặc định `2x`) |

## Hướng dẫn cài đặt trên Safari (iPhone / iPad / Mac)

- **Cách 1 (Không cần máy Mac — dùng Userscript trên iPhone/iPad):**
  1. Cài ứng dụng miễn phí **Userscripts** trên App Store và bật trong **Cài đặt → Safari → Phần mở rộng → Userscripts**.
  2. Chép file `safari/youtube-premium-shield.user.js` vào thư mục của ứng dụng Userscripts và mở `m.youtube.com` trên Safari.
  3. Khi khóa màn hình, âm thanh tiếp tục phát (nếu iOS tạm dừng ở lần đầu, kéo **Trung tâm điều khiển / Màn hình khóa** và bấm **Play**).
- **Cách 2 (Chuyển đổi thành Safari Web Extension bằng Xcode trên Mac):**
  ```bash
  xcrun safari-web-extension-converter ./release/unpacked --project-location ./safari-xcode --app-name "YouTube Premium Shield"
  ```

## Hướng dẫn cài đặt (Developer Mode)

1. Mở trình duyệt Chrome / Edge / Cốc Cốc / Brave và truy cập:
   `chrome://extensions`
2. Bật công tắc **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
3. Nhấn **Tải tiện ích đã giải nén (Load unpacked)**.
4. Chọn thư mục **`d:\BlockAds`**.
5. Ghim biểu tượng **YouTube Premium Shield** lên thanh công cụ và mở YouTube để trải nghiệm!
