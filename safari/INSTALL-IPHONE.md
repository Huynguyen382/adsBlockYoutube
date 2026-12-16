# Hướng dẫn Cài đặt & Sử dụng YouTube Premium Shield trên iPhone Safari

Phiên bản **`v2.4.2`** (nhánh hiện tại `feat/safari-esm-v2.4.0`, mục tiêu merge về `feat/safari-background-play`) được xây dựng **thuần túy và tối ưu riêng cho Safari trên iPhone** dưới dạng Userscript (19 ES modules không vòng lặp, đóng gói & minify bằng `esbuild` chỉ **~90.6 KB**). Bạn chỉ cần mất **2 phút cài trực tiếp trên iPhone** — **miễn phí, dùng vĩnh viễn, không cần máy Mac hay Xcode**.

---

## Bước 1: Tải ứng dụng Userscripts trên App Store

1. Mở **App Store** trên iPhone → tìm **`Userscripts`**.
2. Tải đúng ứng dụng **Userscripts** (miễn phí, mã nguồn mở của tác giả *Justin Wasack*, biểu tượng `</>`).
3. Mở ứng dụng **Userscripts** một lần để ứng dụng tự khởi tạo thư mục lưu script.

---

## Bước 2: Bật quyền tiện ích trong Cài đặt Safari

1. Mở **Cài đặt (Settings)** trên iPhone:
   - **iOS 18 trở lên:** `Ứng dụng (Apps) → Safari → Phần mở rộng (Extensions) → Userscripts`
   - **iOS 17 trở xuống:** `Safari → Phần mở rộng (Extensions) → Userscripts`
2. Bật **Cho phép phần mở rộng (Allow Extension)**.
3. Ở mục quyền trang web bên dưới, chọn **Tất cả trang web (All Websites) → Cho phép (Allow)** *(hoặc cấp quyền riêng cho `youtube.com` và `m.youtube.com`)*.

---

## Bước 3: Cài đặt `YouTube Premium Shield (iPhone Safari)`

### Cách A — Cài 1 chạm trực tiếp trên Safari (Khuyên dùng)
1. Mở **Safari** trên iPhone và truy cập link Raw mới nhất:
   - **Bản `v2.4.2` (nhánh `feat/safari-esm-v2.4.0`):**
     ```text
     https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-esm-v2.4.0/safari/youtube-premium-shield.user.js
     ```
   - **Nhánh chính sau khi merge (`feat/safari-background-play`):**
     ```text
     https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
     ```
2. Chạm biểu tượng cài đặt trang / mảnh ghép ở **góc trái thanh địa chỉ Safari** → chọn **Userscripts**.
3. Khi hiện thông báo **Userscript Detected — Tap to install**, chạm vào đó → nhấn **Install** là xong!

### Cách B — Lưu thủ công từ máy tính (Dự phòng)
1. Trên máy tính, chạy:
   ```bash
   node scripts/build-safari.js
   ```
2. Gửi file `release/safari/youtube-premium-shield.user.js` sang iPhone → **Lưu vào Tệp (Save to Files)** → chọn thư mục **Userscripts** (đảm bảo đuôi file là `.user.js`, không bị dính `.txt`).

---

## Bước 4: Kích hoạt & kiểm tra trên iPhone

1. Mở **`https://m.youtube.com`** trên Safari và đăng nhập tài khoản Google như bình thường.
2. Chạm biểu tượng góc trái thanh địa chỉ → **Userscripts** → đảm bảo **chỉ bật đúng 1 script** `YouTube Premium Shield (iPhone Safari)` (xóa các bản cũ nếu từng cài trùng).
3. Tải lại trang để bắt đầu sử dụng.

---

## Hướng dẫn sử dụng hằng ngày

| Tính năng | Thao tác trên iPhone |
| --- | --- |
| **Chặn quảng cáo đa tầng** | **Luôn tự động bật** (chặn tầng mạng `fetch`/`XHR`/`sendBeacon` kể cả URL `//...` với HTTP `204` cho `initplayback`, lọc JSON Innertube/Feed/Shorts/Anti-Adblock bằng `AD_REGEX` động, chèn CSS ẩn quảng cáo ngay từ `0ms` lúc mở trang, bỏ qua 0ms cho quảng cáo SSAI và tự chuyển qua Shorts tài trợ kèm khôi phục âm thanh). |
| **Đổi tốc độ `0.25x – 8x`** | Bấm nút màu đỏ **`⚡ 1x`** ngay dưới khung video để mở thanh trượt + 8 mức chọn nhanh (`0.5x` đến `8x`). |
| **Cửa sổ nổi (PiP) & tắt màn hình** | Bấm nút màu xanh **`⧉ PiP`** ngay dưới video rồi vuốt thoát Safari hoặc khóa màn hình — video vẫn phát mượt, nút Pause/Play trên AirPods & màn hình khóa hoạt động đầy đủ, khôi phục phát nhanh cả video thường lẫn livestream `/live/`. |
| **Hẹn giờ ngủ (tự dừng video)** | Bấm nút **`🌙 Hẹn giờ`** ngay dưới video → chọn **15 / 30 / 60 phút** hoặc tự nhập số phút (`1–720`). Hoạt động chính xác khi khóa màn hình và tự tạm dừng vòng lặp UI 1 giây để tiết kiệm pin. |
| **Thu nhỏ PiP & về Trang chủ** | Khi video đang phát, **vuốt khung video từ trên xuống** (khi ở đầu trang) hoặc **chạm vào logo YouTube `Premium`** ở góc trên trái. |
| **Tìm kiếm kiểu App** | Chạm vào biểu tượng kính lúp trên thanh đầu trang để mở giao diện tìm kiếm toàn màn hình có lịch sử gần đây & gợi ý trực tiếp (tự hủy request cũ khi gõ nhanh) mà không làm tắt PiP. |
| **Kiểm tra cập nhật** | Bấm **`⚡ 1x`** → **`🔄 Kiểm tra cập nhật từ GitHub`** (script cũng tự kiểm tra nhẹ qua `safari/version.json` mỗi 6 giờ và mở tab cập nhật không làm mất tab YouTube đang xem). |

> **Mẹo dùng mượt nhất trên iPhone:**
> - Vào **Cài đặt iPhone → Cài đặt chung → Hình trong hình (Picture in Picture)** → bật **Bắt đầu Hình trong hình tự động**.
> - Tạo biểu tượng mở nhanh ngoài Màn hình chính tự đóng tab YouTube cũ bằng app **Phím tắt (Shortcuts)**: `Safari → Tìm tab` (`URL chứa youtube.com`) → `Safari → Đóng tab` → `Safari → Mở URL` (`https://m.youtube.com`) → **Thêm vào Màn hình chính**.
