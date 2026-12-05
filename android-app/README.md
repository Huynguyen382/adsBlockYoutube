# YouTube Premium Shield — Native Android 12+ App (v2.0.0)

Ứng dụng YouTube **100% Native Android 12+ (`minSdk = 31`, `targetSdk = 35`)** xây dựng theo **Kiến trúc 1** (không dùng WebView để duyệt hay phát video):

## Kiến trúc & Tính năng chính

1. **Trình phát Native AndroidX Media3 (`ExoPlayer` + `MediaSessionService`)**:
   - Phát trực tiếp luồng video/audio không quảng cáo (bóc tách qua `NewPipeExtractor v0.27.1`, ghép video HD 1080p/720p + audio bằng `MergingMediaSource`, dự phòng HLS).
   - **Tua 0.25x – 4.0x tích hợp trực tiếp trên video**: nút tốc độ `1x` nằm ngay trên thanh điều khiển video, mở bảng thanh trượt đơn + các mức nhanh (`0.5x` → `4x`) đồng bộ mượt mà.
   - **Chọn chất lượng video** (`1080p`, `720p`, `480p`, `360p`…) và giữ đúng vị trí đang xem khi chuyển chất lượng.
   - **Phát trong nền & khi tắt màn hình**: chạy chuẩn qua `MediaSessionService` (`foregroundServiceType="mediaPlayback"`), có điều khiển Play/Pause ngoài màn hình khóa & tự dừng khi rút tai nghe.
2. **Cử chỉ & trải nghiệm chuẩn YouTube Mobile gốc**:
   - **Vuốt video đang xem xuống** (kéo mượt theo tay) → thu nhỏ thành thanh **Miniplayer** (có thanh tiến trình màu đỏ chạy thực) và quay ngay về Trang chủ để duyệt/tìm video khác.
   - **Vuốt Miniplayer lên** để phóng to lại video, hoặc **vuốt ngang** để đóng.
   - **Vuốt video lên** để vào Toàn màn hình, và **vuốt xuống ở giữa màn hình** để thoát Toàn màn hình.
   - **Chạm đúp nửa trái / nửa phải video** để tua lùi / tua tới `10 giây` (cộng dồn khi chạm liên tiếp).
   - **Nhấn giữ trên video** để tua nhanh tức thì `2x` (thả tay quay về tốc độ cũ).
   - **Vuốt dọc mép trái / phải ở chế độ toàn màn hình** để chỉnh **Độ sáng / Âm lượng**.
   - Thanh công cụ dưới video: **Mở rộng mô tả**, **Chia sẻ**, **Hẹn giờ tắt (Sleep Timer)**, **Khóa màn hình chống chạm nhầm (Screen Lock)**, công tắc **Tự động phát video tiếp theo (Autoplay)** và **Gợi ý tìm kiếm trực tiếp + Lịch sử tìm kiếm**.
   - Hỗ trợ **Picture-in-Picture (PiP)** chuẩn Android 12+ (`setAutoEnterEnabled` + `setSeamlessResizeEnabled`).
3. **Đăng nhập Google (Hybrid Sign-In) & Lọc quảng cáo InnerTube**:
   - Màn hình đăng nhập Google một lần (`GoogleLoginActivity`) xóa cờ WebView (`; wv`, `Version/x.x`) tránh lỗi `403 disallowed_useragent`, lưu cookie phiên YouTube cục bộ trên máy.
   - Sử dụng `SAPISIDHASH` gọi InnerTube lấy **Trang chủ cá nhân hóa**, **Kênh đăng ký**, **Lịch sử**, đồng thời bỏ qua hoàn toàn mọi renderer quảng cáo (`adSlotRenderer`, `promotedSparklesWebRenderer`, `displayAdRenderer`, v.v.).
   - Khi chưa đăng nhập vẫn xem được tab Thịnh hành & Tìm kiếm qua `NewPipeExtractor`.
4. **Giao diện Material 3 tối giản & Logo YouTube Premium chính chủ**:
   - Hiển thị logo vector YouTube `Premium` chính chủ (không bị lặp logo) và hỗ trợ đổi tên logo tùy chỉnh trong Cài đặt.

## Yêu cầu & Cách build APK

- **JDK 17 hoặc 21**
- **Android SDK 35** (`platforms/android-35`, `build-tools/35.0.0`)

```powershell
cd android-app
.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon
```

File APK debug sau khi build nằm tại:
`android-app/app/build/outputs/apk/debug/app-debug.apk`
