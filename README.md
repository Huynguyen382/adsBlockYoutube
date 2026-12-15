# YouTube Premium Shield — Safari Edition (iOS / iPadOS / macOS)

Phiên bản chuyên biệt dành cho **Safari trên iPhone, iPad và macOS** (nhánh `feat/safari-background-play`), giúp xem YouTube trực tiếp trên trình duyệt Safari thật (đăng nhập Google 100% bình thường) với đầy đủ tính năng như YouTube Premium.

> **Lưu ý:** Tiện ích chạy trong trình duyệt **Safari** (`m.youtube.com`, `www.youtube.com`, `music.youtube.com`), không can thiệp vào ứng dụng YouTube gốc của iOS do cơ chế sandbox của Apple.

---

## Tính năng nổi bật (`v2.3.8`)

1. **Chặn quảng cáo kiểu Brave nâng cấp toàn diện & Ẩn gợi ý mở app YouTube trong trang**
   - Lọc trực tiếp `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, `richItemRenderer.content` (quảng cáo Feed mới), `engagement-panel-ads` và `player_response` qua `ytInitial*`, `JSON.parse`, `fetch` (`json`/`text`/`clone`) và `XMLHttpRequest`.
   - Bổ sung **Fallback Ad-Skipper** tự tắt tiếng, tua hết và bấm "Bỏ qua quảng cáo" nếu có quảng cáo SSAI lọt qua, sau đó khôi phục âm lượng và tốc độ gốc.
   - Xóa thẻ `<meta name="apple-itunes-app">` từ `document-start`, ẩn các hộp thoại/nút mời mở app YouTube trong trang, đồng thời **tự động cuộn kích hoạt ẩn thanh công cụ Safari mobile & khóa trần cuộn ngay sát phần logo (`104px`, `v2.3.3`)** (kèm `overscroll-behavior-y: none`) để thu gọn thanh công cụ & Universal Links **"MỞ trong ứng dụng YouTube"** (có nút bật/tắt **🔒 Cuộn ẩn banner mở app** trong bảng `⚡ 1x`).
   - **Khắc phục lỗi nút Tìm kiếm khi cuộn dở trang & Giao diện Tìm kiếm kiểu App (`v2.3.8`):** Luôn giữ thanh tìm kiếm đầu trang bấm được ở mọi vị trí cuộn, mở hộp thoại tìm kiếm toàn màn hình kiểu **YouTube App** (lịch sử gần đây, gợi ý trực tiếp in đậm phần mở rộng, nút điền nhanh `↖`, tự khớp Sáng/Tối) và chuyển trang kết quả bằng **SPA không làm tắt PiP**.
2. **Phát tắt màn hình & Cửa sổ nổi PiP mượt mà trên iOS Safari**
   - Bật `navigator.audioSession.type = 'playback'` (iOS 16.4+), chặn YouTube đăng ký listener `visibilitychange` / `blur` / `pagehide` / `freeze` ngay từ `document-start`, tự gắn lại điều khiển **MediaSession** (màn hình khóa / AirPods) mỗi khi chuyển video.
   - **Vuốt khung video đang phát từ trên xuống** (giữ nguyên độ mượt cuộn 60/120Hz và thao tác Pull-to-Refresh khi video đang dừng) hoặc **bấm vào logo YouTube `Premium`** để tự động thu nhỏ video sang cửa sổ nổi **PiP** và quay về **Trang chủ** mượt mà bằng SPA.
   - **Chỉ một video phát tại một thời điểm (`v2.1.3`):** Khi PiP đang phát, video xem trước ở Trang chủ không tự phát khi lướt; chọn một video khác thì cửa sổ PiP cũ tự dừng và đóng trước khi video mới phát.
   - Tôn trọng hoàn toàn thao tác bấm **Pause** chủ động trên cửa sổ nổi PiP, màn hình khóa hoặc tai nghe.
   - **Khôi phục phát nhanh sau khi khóa màn hình lâu (`v2.3.0`):** Phủ cả trường hợp dừng trước khi khóa lẫn bị dừng giữa chừng (cuộc gọi / hẹn giờ ngủ), phản hồi nhanh từ `600ms` và có lớp bảo vệ không tải lại trang oan khi mất mạng hoặc 4G đang buffer chậm.
   - **Không đơ web sau khi mở khóa (`v2.1.2`):** Dừng video rồi khóa màn hình lâu, khi mở lại trang vẫn thao tác bình thường — sự kiện “mở khóa” luôn được chuyển tới YouTube, không còn tích tụ listener cũ và không truy vấn DOM nặng mỗi lần YouTube đọc `document.hidden`.
3. **Thanh điều khiển nổi bật ngay dưới khung video (`⚡ 1x`, `⧉ PiP`, `🌙 Hẹn giờ`) & Tối ưu YouTube Shorts (`v2.3.7`)**
   - Đặt cố định ngay dưới video (phía trên tiêu đề) với màu tương phản cao (**Đỏ** cho tốc độ `0.25x – 8x`, **Xanh dương** cho `PiP`, **Tím** cho `Hẹn giờ ngủ`) — dễ nhìn và không bao giờ bấm nhầm sang video đề xuất bên dưới.
   - **Tối ưu YouTube Shorts:** Tự chọn đúng thẻ `<video>` đang hiển thị trong khung nhìn (không nhầm với Short trước/sau), lọc quảng cáo `adSlotRenderer` trong Shorts, thanh điều khiển nổi nhỏ gọn góc trên trái (không che nút Tìm kiếm/Menu/Like), nhận diện đúng ID `/shorts/<id>` cho PiP & khôi phục sau khóa máy, tự gắn tốc độ khi vuốt chuyển Short.
   - **Hẹn giờ dừng video khi ngủ quên (`🌙 Hẹn giờ`):** Chọn nhanh **15 / 30 / 60 phút** hoặc **tự nhập số phút** tùy ý (`1–720 phút`). Hoạt động chính xác cả khi **tắt màn hình hoặc đang phát PiP** (kiểm tra theo đồng hồ thực qua sự kiện `timeupdate`), tự dừng phát hoàn toàn và không tự phát lại.
   - Thanh trượt đơn mượt mà `0.25x – 8x` kèm 8 mức chọn nhanh (`0.5x`, `1x`, `1.5x`, `2x`, `2.5x`, `3x`, `4x`, `8x`), giữ nguyên cao độ giọng nói (`preservesPitch`) và tự ghi nhớ tốc độ giữa các video.
4. **Logo YouTube `Premium` chính chủ (Tự thích ứng Sáng / Tối)**
   - Thay thế duy nhất 1 logo chuẩn vector YouTube `Premium` trên thanh tiêu đề của `m.youtube.com` và `www.youtube.com`, tự động chuyển chữ trắng trên nền tối và chữ đen trên nền sáng.
5. **Chỉ giữ 1 tab YouTube hoạt động trên Safari Mobile (`v2.3.1`)**
   - **Trên bản Safari Web Extension (`background.js`):** Tự động phát hiện và **đóng toàn bộ các tab YouTube cũ** (`youtube.com`, `m.youtube.com`, `youtu.be`) mỗi khi bạn mở hoặc chuyển sang một tab YouTube mới (giữ nguyên các tab khác như Google/đăng nhập).
   - **Trên bản Userscript:** Tự giữ các link YouTube nội bộ mở trong cùng 1 tab (gỡ `target="_blank"`), tự dừng phát / thoát PiP và thử đóng tab cũ khi bạn mở tab YouTube mới.
   - **Mẹo tạo icon ngoài Màn hình chính tự đóng tab YouTube cũ (không cần Mac):** Dùng app **Phím tắt (Shortcuts)** có sẵn trên iPhone với 3 bước: `Safari → Tìm tab` (`URL chứa youtube.com`) → `Safari → Đóng tab` → `Safari → Mở URL` (`https://m.youtube.com`), sau đó **Thêm vào Màn hình chính**.
6. **Tự động kiểm tra & thông báo cập nhật siêu nhẹ từ GitHub**
   - Tự động kiểm tra qua tệp `safari/version.json` (~150 byte, chu kỳ 6 giờ, không bị giới hạn 60 req/giờ của GitHub API trên 4G) hoặc kiểm tra thủ công tức thì bằng nút **🔄 Kiểm tra cập nhật từ GitHub** trong bảng `⚡ 1x`.
   - Khi có bản mới trên git, hiển thị **popup thông báo** ngay trên Safari kèm nút **Cập nhật ngay** mở tab mới để không mất video đang xem.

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
| **Đổi tốc độ `0.25x – 8x`** | Bấm nút màu đỏ **`⚡ 1x`** ngay dưới khung video để mở bảng thanh trượt + 8 nút tốc độ nhanh. |
| **Bật cửa sổ nổi (PiP) & chạy ngầm** | Bấm nút màu xanh **`⧉ PiP`** ngay dưới video, sau đó vuốt thoát Safari → video chuyển sang cửa sổ nổi và chạy tiếp kể cả khi dùng app khác hoặc tắt màn hình. |
| **Hẹn giờ ngủ (tự dừng video)** | Bấm nút **`🌙 Hẹn giờ`** ngay dưới khung video → chọn nhanh **15 / 30 / 60 phút** hoặc nhập số phút tùy ý → bấm **Đặt giờ** (hoạt động ngay cả khi khóa màn hình hoặc bật PiP). |
| **Về Trang chủ vẫn giữ video PiP** | Khi đang xem video, **vuốt khung video từ trên xuống** hoặc bấm vào logo **YouTube `Premium`** ở góc trên trái → tự thu nhỏ video sang PiP và quay về Trang chủ để tìm video khác. |
| **Tạm dừng / phát tiếp trong PiP** | Bấm trực tiếp nút **Pause / Play** trên cửa sổ nổi PiP hoặc màn hình khóa — video sẽ dừng/phát đúng ý bạn. |
| **Bật / tắt chế độ phát nền** | Bấm nút **`⚡ 1x`** → chạm vào nút **Phát tắt màn hình: BẬT/TẮT** trong bảng điều khiển. |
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
- **Bị hiển thị 2 logo YouTube Premium hoặc vẫn thấy nút `1x`/`PiP` màu đen cũ ở góc dưới phải:** Mở menu **Userscripts** trên Safari (hoặc trong app **Tệp / Files → Userscripts**) và **xóa sạch mọi bản script cũ**, chỉ giữ lại **duy nhất 1 bản mới nhất (`v2.2.3`)** rồi tải lại trang (bấm nút `⚡ 1x` để xác nhận tiêu đề ghi `Safari v2.2.3`).
- **Thanh có nút `MỞ` xanh dương ("Mở trong ứng dụng YouTube") trên cùng Safari:** Đây là thanh Universal Links do chính hệ điều hành iOS hiển thị bên ngoài trang web khi iPhone có cài sẵn ứng dụng YouTube gốc — không extension nào ẩn được; bạn chỉ có thể gỡ ứng dụng YouTube gốc hoặc bật *Yêu cầu trang web cho máy tính*.
- **Thoát Safari khi đang xem video nhỏ (chưa bật PiP) bị iOS tạm dừng:** Đây là cơ chế tiết kiệm pin của iOS WebKit đối với luồng MSE inline. Hãy bấm nút **`PiP`** trước khi vuốt thoát Safari, hoặc kéo **Trung tâm điều khiển (Control Center)** bấm **Play (`▶`)** 1 lần.

---

## Kiểm thử mã nguồn (Dành cho lập trình viên)

```bash
node tests/verify.js
node scripts/build-safari.js
```
