# YouTube Premium Shield — Native Android 12+ App (v2.0.0)

Ứng dụng YouTube **100% Native Android 12+ (`minSdk = 31`, `targetSdk = 35`)** xây dựng theo **Kiến trúc 1** (không dùng WebView để duyệt hay phát video):

## Kiến trúc & Tính năng chính

1. **Trình phát Native AndroidX Media3 (`ExoPlayer` + `MediaSessionService`)**:
   - Phát trực tiếp luồng video/audio không quảng cáo (bóc tách qua `NewPipeExtractor v0.27.1`, ghép video HD 1080p/720p + audio bằng `MergingMediaSource`, dự phòng HLS).
   - **Tua 0.25x – 4.0x tích hợp trực tiếp trên video**: nút tốc độ `1x` nằm ngay trên thanh điều khiển video, mở bảng thanh trượt đơn + các mức nhanh (`0.5x` → `4x`) đồng bộ mượt mà.
   - **Chọn chất lượng video** (`1080p`, `720p`, `480p`, `360p`…) và giữ đúng vị trí đang xem khi chuyển chất lượng.
   - **Phát trong nền & khi tắt màn hình**: chạy chuẩn qua `MediaSessionService` (`foregroundServiceType="mediaPlayback"`), có điều khiển Play/Pause ngoài màn hình khóa & tự dừng khi rút tai nghe.
2. **Thu nhỏ trình phát trong app (Miniplayer) & Cửa sổ nổi PiP mượt như app gốc**:
   - Nhấn nút `⌄` trên video (hoặc nút Back) để thu nhỏ video xuống thanh **Miniplayer** (64dp) ngay trong app — vừa nghe/xem vừa tìm kiếm hoặc chuyển tab tự do.
   - Hỗ trợ **Picture-in-Picture (PiP)** chuẩn Android 12+ (`setAutoEnterEnabled` + `setSeamlessResizeEnabled`), không còn lỗi trắng màn hình hay vướng giao diện web.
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
