# Hướng dẫn Đóng gói & Cài đặt Extension cho Safari trên iPhone

Do Apple quy định Safari trên iPhone chỉ chạy tiện ích thông qua một ứng dụng chứa Safari Extension, bạn có **2 cách chính thức** để cài lên iPhone:

---

## Cách 1: Cài trực tiếp lên iPhone KHÔNG cần máy Mac (Khuyên dùng — 2 phút)

Cách này chạy **đầy đủ tính năng** (chặn quảng cáo kiểu Brave, phát khi tắt màn hình Safari, tua `0.25x – 8x`, cửa sổ nổi PiP iOS, logo YouTube `Premium`, ẩn banner mời mở app YouTube) ngay trên **Safari iPhone**, và bạn chỉ cần máy Windows hoặc chỉ cần chính chiếc iPhone.

### Bước 1: Cài ứng dụng Userscripts (miễn phí, mã nguồn mở trên App Store)
1. Mở **App Store** trên iPhone → tìm và tải ứng dụng **Userscripts** (của tác giả *Justin Wasack* — icon chữ `</>`) hoặc **Stay for Safari**.
2. Mở app **Userscripts** một lần → nhấn **Set Userscripts Directory** → chọn tạo/dùng thư mục `Userscripts` trong **Tệp (Files) → Trên iPhone (On My iPhone)** (hoặc iCloud Drive).

### Bước 2: Bật tiện ích trong Cài đặt Safari của iPhone
1. Mở **Cài đặt (Settings)** trên iPhone → **Ứng dụng (Apps)** → **Safari** → **Phần mở rộng (Extensions)**.
2. Chọn **Userscripts** → bật **Cho phép phần mở rộng (Allow Extension)**.
3. Ở mục quyền trang web bên dưới, chọn **Tất cả trang web (All Websites)** → **Cho phép (Allow)** (hoặc chỉ bật riêng cho `youtube.com` và `m.youtube.com`).

### Bước 3: Thêm file extension vào iPhone
Bạn chọn 1 trong 2 cách đưa file [youtube-premium-shield.user.js](youtube-premium-shield.user.js) vào thư mục `Userscripts` trên iPhone:
- **Cách nhanh nhất (không cần cắm dây):** Mở Safari trên iPhone và truy cập link Raw từ GitHub của chính repo này:
  `https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js`
  → Nhấn nút **Chia sẻ (Share)** → **Lưu vào Tệp (Save to Files)** → chọn thư mục **Userscripts** bạn đã tạo ở Bước 1 (đảm bảo tên file kết thúc bằng `.user.js`, không có `.txt` ở cuối).
- **Hoặc từ máy Windows:** Chạy lệnh đóng gói:
  ```powershell
  node scripts/build-safari.js
  ```
  Sau đó gửi file `release/safari/youtube-premium-shield.user.js` sang iPhone (qua iCloud Drive / Google Drive / Telegram / Zalo) rồi **Lưu vào Tệp → thư mục Userscripts**.

### Bước 4: Kích hoạt & sử dụng trên Safari iPhone
1. Mở Safari → vào **`https://m.youtube.com`** (đăng nhập tài khoản Google bình thường trên Safari — không bao giờ bị chặn vì đây là trình duyệt Safari thật!).
2. Nhấn biểu tượng mảnh ghép/cài đặt trên thanh địa chỉ Safari → chọn **Userscripts** → đảm bảo **`YouTube Premium Shield (Safari iOS / macOS)`** đang ở trạng thái **Bật (xanh)** → tải lại trang.
3. Khi xem video:
   - Quảng cáo bị chặn tự động.
   - Góc dưới phải có cụm nút **`1x`** (bấm để mở bảng tua `0.25x – 8x` & bật/tắt phát tắt màn hình) và nút **`PiP`** (bật cửa sổ nổi iOS).
   - Khóa màn hình hoặc thoát ra màn hình chính: âm thanh vẫn phát nền (nếu iOS tạm dừng ở lần đầu, chỉ cần bấm nút Play ngoài màn hình khóa 1 lần).

### Mẹo mở nhanh từ Màn hình chính & chỉ giữ đúng 1 tab YouTube (Không cần Mac)
Do iOS chặn Safari Extension trong chế độ *"Thêm vào Màn hình chính (Web App)"* và chặn Userscript đóng tab người dùng tự mở, bạn có thể tạo icon ngoài Màn hình chính bằng app **Phím tắt (Shortcuts)** có sẵn trên iPhone để **luôn chỉ giữ duy nhất 1 tab YouTube**:
1. Mở app **Phím tắt (Shortcuts)** → tạo phím tắt mới tên **`YouTube`**.
2. Thêm lần lượt 3 hành động:
   - **Safari → `Tìm tab` (Find Tabs)** → lọc `URL` **chứa** `youtube.com`.
   - **Safari → `Đóng tab` (Close Tabs)** → đóng các tab tìm được ở bước trên.
   - **Safari → `Mở URL` (Open URLs)** → `https://m.youtube.com`.
3. Nhấn **Chia sẻ → Thêm vào Màn hình chính** (chọn biểu tượng YouTube). Lần đầu chạy chọn **Luôn cho phép** đóng tab (có thể bật *Cài đặt → Phím tắt → Nâng cao → Cho phép xóa mà không cần xác nhận*).

*(Nếu bạn dùng **Cách 2 — Safari Web Extension** bên dưới, tiện ích đã tích hợp sẵn cơ chế tự động đóng các tab YouTube cũ ngay trong `background.js`, kể cả khi bạn tự gõ URL mở tab mới trong Safari).*

---

## Cách 2: Đóng gói thành App Safari Web Extension riêng (Cần máy Mac + Xcode)

Nếu bạn có máy **Mac cài Xcode** và muốn đóng gói bộ extension MV3 (`manifest.json`, DNR rules, popup, `src/`) thành một ứng dụng iOS độc lập (không cần app Userscripts):

### Bước 1: Đóng gói thư mục Safari Web Extension
Chạy lệnh sau (trên Windows hoặc Mac):
```bash
node scripts/build-safari.js
```
Lệnh này sẽ tạo ra:
- `release/safari/web-extension/` — bộ Safari Web Extension MV3 đã chuẩn hóa (`background.scripts` + `persistent: false` tương thích iOS 15.4+).
- `release/safari/YouTube-Premium-Shield-Safari-iOS-v1.0.0.zip` — file nén sẵn để copy sang Mac.

### Bước 2: Chuyển đổi sang Xcode Project trên máy Mac
Copy repo (hoặc giải nén `YouTube-Premium-Shield-Safari-iOS-v1.0.0.zip`) lên máy Mac, mở Terminal và chạy:
```bash
chmod +x safari/convert-to-xcode.sh
./safari/convert-to-xcode.sh
```
Hoặc chạy trực tiếp công cụ chính chủ của Apple:
```bash
xcrun safari-web-extension-converter release/safari/web-extension \
  --project-location release/safari/xcode-project \
  --app-name "YouTube Premium Shield" \
  --bundle-identifier "com.ytpremium.shield.safari" \
  --ios-only --swift
```

### Bước 3: Cài đặt lên iPhone qua Xcode
1. Mở file `release/safari/xcode-project/YouTube Premium Shield/YouTube Premium Shield.xcodeproj` bằng **Xcode**.
2. Chọn target **`YouTube Premium Shield (iOS)`** và **`YouTube Premium Shield Extension`** → tab **Signing & Capabilities** → chọn **Team** bằng Apple ID miễn phí của bạn (đổi Bundle Identifier thành duy nhất nếu bị trùng).
3. Cắm cáp iPhone vào Mac (bật **Chế độ nhà phát triển / Developer Mode** trên iPhone trong *Cài đặt → Quyền riêng tư & Bảo mật*), chọn thiết bị iPhone trên Xcode và nhấn **Run (`▶`)**.
4. Trên iPhone vào **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → nhấn **Tin cậy (Trust)** chứng chỉ Apple ID của bạn.
5. Vào **Cài đặt → Ứng dụng → Safari → Phần mở rộng → YouTube Premium Shield** → bật **Cho phép phần mở rộng** và cấp quyền cho `youtube.com`.

> **Lưu ý về Apple ID miễn phí:** App tự ký bằng Apple ID miễn phí qua Xcode có hiệu lực **7 ngày** (hết 7 ngày cắm máy Mac bấm Run lại), còn **Cách 1 (Userscripts trên App Store)** dùng **vĩnh viễn, không hết hạn và không cần máy Mac**.
