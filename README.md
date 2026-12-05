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
   - Thay thế chữ **YouTube** trên thanh tiêu đề (và menu trượt) bằng chữ tùy chỉnh (mặc định: **Premium**) kèm biểu tượng Play sắc nét.
   - Tùy chỉnh trực tiếp màu biểu tượng, ẩn/hiện mã quốc gia (`VN`/`US`), tự động tương thích Dark/Light mode của YouTube.

## Phím tắt nhanh trên YouTube

| Phím | Chức năng |
| --- | --- |
| `]` | Tăng tốc độ thêm `+0.25x` (tối đa `8x`) |
| `[` | Giảm tốc độ `-0.25x` (tối thiểu `0.25x`) |
| `\` | Chuyển nhanh giữa `1x` và tốc độ tùy chỉnh trước đó (mặc định `2x`) |

## Hướng dẫn cài đặt (Developer Mode)

1. Mở trình duyệt Chrome / Edge / Cốc Cốc / Brave và truy cập:
   `chrome://extensions`
2. Bật công tắc **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
3. Nhấn **Tải tiện ích đã giải nén (Load unpacked)**.
4. Chọn thư mục gốc của project (thư mục chứa `manifest.json`).
5. Ghim biểu tượng **YouTube Premium Shield** lên thanh công cụ và mở YouTube để trải nghiệm!
