# YouTube Premium Shield — Android 12+ App (WebView)

Ứng dụng YouTube riêng bọc WebView dành cho **Android 12+ (`minSdk = 31`, `targetSdk = 35`)** viết bằng Kotlin, mang lại trải nghiệm gần như app native với đầy đủ tính năng:

## Tính năng chính
1. **Chặn quảng cáo mạnh mẽ (2 tầng giống extension Brave/uAssets):**
   - **Tầng mạng Native (`AdBlockInterceptor`):** chặn các tên miền quảng cáo (`doubleclick.net`, `googlesyndication.com`, `/api/stats/ads`, `/pagead/`, `/youtubei/v1/player/ad_break`, `googlevideo.com/initplayback?*oad=...`) ngay trong `shouldInterceptRequest` trước khi gửi request.
   - **Tầng dữ liệu sớm (`assets/yt_shield.js` qua `WebViewCompat.addDocumentStartJavaScript`):** lọc `adPlacements`, `playerAds`, `adSlots` khỏi `ytInitialPlayerResponse`, `JSON.parse`, `fetch` trước khi trình phát đọc — không nháy, không khựng video.
2. **Tăng tốc video đến X4 (`0.25x` – `4.0x`):**
   - Nút nổi gọn ở góc dưới bên phải mở bảng điều khiển Material BottomSheet với thanh kéo mượt `0.25x`–`4x` và 6 nút chọn nhanh (`1x`, `1.5x`, `2x`, `2.5x`, `3x`, `4x`), giữ nguyên cao độ giọng nói (`preservesPitch = true`).
3. **Phát trong nền khi tắt màn hình & Picture-in-Picture (PiP):**
   - Custom `BgPlayWebView` giữ WebView không bị hệ thống tạm dừng khi tắt màn hình hoặc chuyển app.
   - `MediaPlaybackService` (`foregroundServiceType="mediaPlayback"`) tích hợp `MediaSessionCompat` hiển thị điều khiển **Phát / Tạm dừng / -10s / +10s** ngay trên màn hình khóa & thanh thông báo, tự tạm dừng khi rút tai nghe.
4. **Logo YouTube Premium tùy chỉnh:**
   - Thay logo trên `m.youtube.com` bằng vector `Premium` chuẩn (hoặc chữ tùy chỉnh), tự động đổi màu theo giao diện sáng/tối.

## Hướng dẫn build APK
Yêu cầu: **JDK 17+** và **Android SDK (API 35)** (hoặc mở thư mục `android-app/` bằng Android Studio).

```powershell
cd android-app
.\gradlew.bat testDebugUnitTest assembleDebug
```

File APK sinh ra tại:
`android-app/app/build/outputs/apk/debug/app-debug.apk`
