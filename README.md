# YouTube Premium Shield — Safari Edition (iOS / iPadOS / macOS)

Phiên bản chuyên biệt dành cho **Safari trên iPhone, iPad và macOS** (nhánh `feat/safari-background-play`), giúp xem YouTube trực tiếp trên trình duyệt Safari thật (đăng nhập Google 100% bình thường) với đầy đủ tính năng như YouTube Premium.

> **Lưu ý:** Tiện ích chạy trong trình duyệt **Safari** (`m.youtube.com`, `www.youtube.com`, `music.youtube.com`), không can thiệp vào ứng dụng YouTube gốc của iOS do cơ chế sandbox của Apple.

---

## Tính năng nổi bật (`v1.4.2`)

1. **Chặn quảng cáo kiểu Brave (Không khựng video)**
   - Lọc trực tiếp `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams` khỏi `ytInitialPlayerResponse`, `ytInitialData`, `JSON.parse` và `fetch.json()` trước khi trình phát đọc.
   - Ẩn toàn bộ banner quảng cáo, đề xuất tài trợ, Shorts ads và hộp thoại mời *"Mở bằng ứng dụng YouTube"*.
2. **Phát tắt màn hình & Cửa sổ nổi PiP mượt mà trên iOS Safari**
   - Bật `navigator.audioSession.type = 'playback'` (iOS 16.4+), chặn YouTube đăng ký listener `visibilitychange` / `blur` / `pagehide` / `freeze` ngay từ `document-start`.
   - Không bị dừng video khi thoát chế độ toàn màn hình.
   - Hỗ trợ nút **`PiP`** (cửa sổ nổi hình trong hình gốc của iOS) và tôn trọng hoàn toàn thao tác bấm **Pause** chủ động của người dùng trên cửa sổ nổi PiP, màn hình khóa hoặc tai nghe.
   - Đồng bộ nút điều khiển ngoài màn hình khóa & Trung tâm điều khiển (`MediaSession`) và chống popup *"Bạn vẫn đang xem chứ?"*.
3. **Tăng tốc phát video đến `8x` (`0.25x` – `8.0x`)**
   - Cụm nút nổi gọn gàng góc dưới phải màn hình khi xem video (`1x` + `PiP`).
   - Thanh trượt đơn mượt mà từ `0.25x` đến `8x` kèm 8 mức chọn nhanh (`0.5x`, `1x`, `1.5x`, `2x`, `2.5x`, `3x`, `4x`, `8x`), giữ nguyên cao độ giọng nói (`preservesPitch`) và tự ghi nhớ tốc độ giữa các video.
4. **Logo YouTube `Premium` chính chủ (Tự thích ứng Sáng / Tối)**
   - Thay thế duy nhất 1 logo chuẩn vector YouTube `Premium` trên thanh tiêu đề của `m.youtube.com` và `www.youtube.com`, tự động chuyển chữ trắng trên nền tối và chữ đen trên nền sáng.

---

## Hướng dẫn cài đặt trên iPhone / iPad (Không cần máy Mac — 2 phút)

Đây là cách khuyên dùng: **miễn phí, dùng vĩnh viễn (không hết hạn 7 ngày), không cần máy Mac hay Xcode**.

### Bước 1: Tải ứng dụng Userscripts trên App Store
1. Mở **App Store** → tìm **`Userscripts`**.
2. Tải đúng app **Userscripts** (miễn phí, mã nguồn mở của tác giả *Justin Wasack*, biểu tượng `</>`).
3. Mở app **Userscripts** 1 lần để app tự tạo thư mục mặc định (`Userscripts App Documents`).

### Bước 2: Bật quyền tiện ích trong Cài đặt Safari
1. Mở **Cài đặt (Settings)** trên iPhone:
   - **iOS 18 trở lên:** `Ứng dụng (Apps) → Safari → Phần mở rộng (Extensions) → Userscripts`
   - **iOS 17 trở xuống:** `Safari → Phần mở rộng (Extensions) → Userscripts`
2. Bật **Cho phép phần mở rộng (Allow Extension)** *(có thể bật thêm Duyệt riêng tư nếu cần)*.
3. Ở mục quyền trang web bên dưới, chọn **Tất cả trang web (All Websites) → Cho phép (Allow)** *(hoặc cấp quyền riêng cho `youtube.com` và `m.youtube.com`)*.

### Bước 3: Thêm script `YouTube Premium Shield` vào Userscripts
Chọn **1 trong 2 cách** dưới đây (khuyên dùng Cách A):

#### Cách A — Cài 1 chạm trực tiếp trên Safari (Nhanh nhất)
1. Mở **Safari** trên iPhone và truy cập link Raw mới nhất:
   ```text
   https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
   ```
2. Chạm biểu tượng cài đặt trang / mảnh ghép ở **góc trái thanh địa chỉ Safari** → chọn **Userscripts**.
3. Khi thấy thông báo **Userscript Detected — Tap to install**, chạm vào đó → nhấn **Install** là xong!

#### Cách B — Dán trực tiếp trong trình soạn thảo của Userscripts (Dự phòng)
1. Vẫn tại link Raw ở trên, nhấn giữ vào chữ → **Chọn tất cả (Select All)** → **Sao chép (Copy)**.
2. Mở **`https://m.youtube.com`** trên Safari → chạm biểu tượng góc trái thanh địa chỉ → **Userscripts**.
3. Bấm nút **`+`** (tạo script JS mới) → xóa dòng mẫu → **Dán (Paste)** toàn bộ mã vừa copy → bấm **Save (Lưu)**.

### Bước 4: Kích hoạt & kiểm tra
1. Mở **`https://m.youtube.com`** trên Safari và đăng nhập tài khoản Google như bình thường.
2. Chạm biểu tượng góc trái thanh địa chỉ → **Userscripts** → đảm bảo **chỉ bật đúng 1 script** `YouTube Premium Shield (Safari iOS / macOS)` (xóa bản cũ nếu từng cài trùng).
3. Tải lại trang để bắt đầu sử dụng.

---

## Hướng dẫn sử dụng hằng ngày trên iPhone

| Thao tác | Cách dùng |
| --- | --- |
| **Đổi tốc độ `0.25x – 8x`** | Khi đang mở video, bấm nút **`1x`** ở góc dưới phải màn hình để mở bảng thanh trượt + 8 nút tốc độ nhanh. |
| **Bật cửa sổ nổi (PiP) & chạy ngầm** | Bấm nút **`PiP`** ở góc dưới phải màn hình, sau đó vuốt thoát Safari → video chuyển sang cửa sổ nổi và chạy tiếp kể cả khi dùng app khác hoặc tắt màn hình. |
| **Tạm dừng / phát tiếp trong PiP** | Bấm trực tiếp nút **Pause / Play** trên cửa sổ nổi PiP hoặc màn hình khóa — video sẽ dừng/phát đúng ý bạn. |
| **Bật / tắt chế độ phát nền** | Bấm nút **`1x`** → chạm vào nút **Phát tắt màn hình: BẬT/TẮT** trong bảng điều khiển. |
| **Mở nhanh giống app** | Mở `https://m.youtube.com` trên Safari → nhấn giữ tab → chọn **Ghim tab (Pin Tab)** *(không nên dùng "Thêm vào Màn hình chính" vì chế độ Web App độc lập trên iOS không chạy Safari Extension)*. |

> **Mẹo để PiP tự hoạt động mượt nhất trên iPhone:** Vào **Cài đặt iPhone → Cài đặt chung → Hình trong hình (Picture in Picture)** → bật **Bắt đầu Hình trong hình tự động**.

---

## Cách cập nhật lên phiên bản mới

1. Mở Safari vào lại link Raw:
   ```text
   https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
   ```
2. Chạm biểu tượng bên trái thanh địa chỉ → **Userscripts** → bấm **Install / Update** (hoặc dán đè vào script cũ rồi bấm **Save**).
3. Tải lại trang `m.youtube.com`.

---

## Đóng gói thành App Safari Web Extension (Dành cho macOS + Xcode)

Nếu bạn có máy **Mac cài Xcode** và muốn đóng gói thành ứng dụng Safari Web Extension độc lập (không cần app Userscripts):

1. Clone nhánh Safari và đóng gói bộ Web Extension MV3:
   ```bash
   git clone -b feat/safari-background-play https://github.com/Huynguyen382/adsBlockYoutube.git
   cd adsBlockYoutube
   node scripts/build-safari.js
   ```
   Script sẽ xuất ra:
   - `release/safari/youtube-premium-shield.user.js` (bản Userscript)
   - `release/safari/web-extension/` & `release/safari/YouTube-Premium-Shield-Safari-iOS-v1.0.0.zip` (bản Safari Web Extension MV3)
2. Chuyển sang Xcode project trên macOS:
   ```bash
   chmod +x safari/convert-to-xcode.sh
   ./safari/convert-to-xcode.sh
   ```
3. Mở file `.xcodeproj` trong `release/safari/xcode-project/YouTube Premium Shield/`, chọn Apple ID ở mục **Signing & Capabilities** cho cả 2 target (App + Extension), cắm iPhone (đã bật *Developer Mode*) và bấm **Run (`▶`)**.

Xem thêm hướng dẫn chi tiết tại [safari/INSTALL-IPHONE.md](safari/INSTALL-IPHONE.md).

---

## Xử lý nhanh lỗi thường gặp

- **Không thấy script hoạt động:** Kiểm tra lại **Cài đặt → Safari → Phần mở rộng → Userscripts** đã bật **Cho phép** cho `youtube.com` / `Tất cả trang web` chưa; đảm bảo tên file có đuôi `.user.js` (không bị dính `.txt`).
- **Bị hiển thị 2 logo YouTube Premium:** Mở menu **Userscripts** trên Safari và kiểm tra xem bạn có lỡ cài 2 bản script song song không — chỉ giữ lại **1 bản mới nhất (`v1.4.2`)**.
- **Thoát Safari khi đang xem video nhỏ (chưa bật PiP) bị iOS tạm dừng:** Đây là cơ chế tiết kiệm pin của iOS WebKit đối với luồng MSE inline. Hãy bấm nút **`PiP`** trước khi vuốt thoát Safari, hoặc kéo **Trung tâm điều khiển (Control Center)** bấm **Play (`▶`)** 1 lần.

---

## Kiểm thử mã nguồn (Dành cho lập trình viên)

```bash
node tests/verify.js
node scripts/build-safari.js
```
