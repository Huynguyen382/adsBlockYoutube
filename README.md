# YouTube Premium Shield (iPhone Safari)

Userscript chuyên biệt và tối ưu riêng cho **Safari trên iPhone** (nhánh `feat/safari-background-play`), giúp xem YouTube trực tiếp trên trình duyệt Safari thật (`m.youtube.com`, `youtube.com`, `www.youtube.com`, `youtu.be` — đăng nhập Google 100% bình thường) với trải nghiệm tương đương YouTube Premium.

> **Lưu ý:** Script chạy trực tiếp trong trình duyệt **Safari trên iPhone** (qua app Userscripts miễn phí trên App Store), không chạy trên `music.youtube.com`, không chạy trong iframe nhúng và không can thiệp vào ứng dụng YouTube gốc của iOS.

---

## Tính năng nổi bật (`v2.4.0`)

1. **Chặn quảng cáo đa tầng luôn bật (Always-On Multi-Layer Adblock — Ưu tiên #1)**
   - **Tầng mạng (`fetch`, `XMLHttpRequest`, `navigator.sendBeacon`)**: Ngắt mạch tức thì các endpoint quảng cáo & đo lường (`/youtubei/v1/player/ad_break`, `/get_midroll_info`, `/pagead/`, `/api/stats/ads`, `/ptracking`, `/pcs/activeview`, cùng toàn bộ tên miền quảng cáo `doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, `adservice.google.com`, `s0.2mdn.net`, `googletagmanager.com`, `google-analytics.com`, `googlevideo.com/initplayback?...oad=` trả chuẩn HTTP `204` đồng bộ trên cả `fetch` & `XHR`, `/api/stats/qoe?...adformat=`, `/get_video_info?...ad_...=`, `google.com/pagead|ads/`).
   - **Tầng dữ liệu JSON (`ytInitial*`, bẫy sâu `window.ytplayer.config.args`, `JSON.parse`, `fetch`/`XHR`)**: Cắt toàn bộ `adPlacements`, `playerAds`, `adSlots`, quảng cáo Feed mobile mới (`adSlotRenderer`, `adLayoutRenderer`, `inFeedAdLayoutRenderer`, `compactPromotedItemRenderer`, `carouselAdRenderer`, `feedAdMetadataViewModel`), quảng cáo Shorts (`entries`), hộp thoại chống chặn quảng cáo (`bkaEnforcementMessageViewModel`, `enforcementMessageViewModel`) và dọn sạch các khung `itemSectionRenderer` rỗng sau khi lọc.
   - **Tầng CSS Mobile**: Ẩn tức thì toàn bộ thành phần quảng cáo `ytm-*` và lời mời mở ứng dụng YouTube.
   - **Tầng dự phòng 0ms & Tự bỏ qua Shorts tài trợ (SSR Sponsored Shorts)**: Theo dõi riêng `class` của `#movie_player` / `#shorts-player` (đối chiếu đúng route) và chạy tức thì ở `loadedmetadata` / `playing` để tắt tiếng (xuyên qua khóa stream PiP), tua nhanh `8x` cho quảng cáo SSAI, tua hết quảng cáo và bấm **Bỏ qua**; đồng thời tự động tắt tiếng và chuyển nhanh qua các Shorts tài trợ dựng sẵn trong DOM (`ytm-ad-slot-renderer`, `ad-badge-view-model`, `[is-ad]`).
2. **Phát tắt màn hình & Cửa sổ nổi PiP mượt mà trên iPhone Safari**
   - Bật `navigator.audioSession.type = 'playback'`, giả lập trạng thái hiển thị trang an toàn (không gây layout thrashing), bảo vệ stream PiP (`src`, `srcObject`, `muted`, `load`, `URL.revokeObjectURL`) khi thu nhỏ về Trang chủ.
   - Bọc `navigator.mediaSession.setActionHandler` bảo vệ nút **Pause / Play** từ màn hình khóa và AirPods kể cả khi YouTube ghi đè hoặc xóa handler.
   - **Vuốt khung video đang phát từ trên xuống** (khi ở đầu trang, không xung đột với cuộn bình luận) hoặc **chạm vào logo YouTube `Premium`** để tự động thu nhỏ sang **PiP** và quay về **Trang chủ** bằng SPA.
   - **Khôi phục phát nhanh sau khi khóa màn hình lâu**: Phản hồi từ `600ms`, giữ nguyên tham số playlist (`&list=...`) và tự hủy nếu người dùng chủ động bấm dừng.
3. **Thanh điều khiển ngay dưới video (`⚡ 1x`, `⧉ PiP`, `🌙 Hẹn giờ`)**
   - **Tốc độ phát `0.25x – 8x`**: Thanh trượt + 8 mức chọn nhanh (`0.5x` đến `8x`), giữ nguyên cao độ giọng nói (`preservesPitch`), tự ghi nhớ qua các video và đồng bộ với menu tốc độ gốc của YouTube.
   - **Hẹn giờ ngủ (`🌙 Hẹn giờ`)**: Chọn nhanh **15 / 30 / 60 phút** hoặc tự nhập `1–720 phút` (`font-size: 16px` chống auto-zoom iOS). Hoạt động chính xác cả khi tắt màn hình hoặc phát PiP nhờ kiểm tra theo đồng hồ thực (`wall-clock` + `timeupdate`).
   - **Bảng điều khiển (`⚡ 1x`)**: Bật/tắt Phát tắt màn hình, Ẩn banner mở app (hỗ trợ chạm thanh trạng thái iPhone để về đầu trang mượt mà), 1 tab YouTube, Logo Premium và kiểm tra cập nhật tức thì từ GitHub.
4. **Giao diện Tìm kiếm kiểu YouTube App & Logo `Premium`**
   - Overlay tìm kiếm toàn màn hình kiểu ứng dụng gốc (lịch sử gần đây, gợi ý trực tiếp với cache LRU 40 mục, nút điền nhanh `↖`, tự thích ứng Sáng/Tối) và chuyển trang kết quả bằng SPA không làm tắt PiP.
   - Logo vector YouTube `Premium` tự thích ứng Sáng/Tối (có nút bật/tắt trong bảng điều khiển).
5. **Chỉ giữ 1 tab YouTube & Cập nhật siêu nhẹ từ GitHub**
   - Giữ link YouTube nội bộ trong cùng 1 tab và tự dừng tab YouTube cũ khi mở tab mới (`BroadcastChannel` + `storage`).
   - Kiểm tra cập nhật định kỳ qua `safari/version.json` (~150 byte) với xác thực URL an toàn từ repo GitHub.

---

## Hướng dẫn cài đặt trên iPhone (Không cần máy Mac — 2 phút)

1. Tải ứng dụng **Userscripts** miễn phí trên App Store (*Justin Wasack*, biểu tượng `</>`).
2. Mở **Cài đặt iPhone → Ứng dụng → Safari → Phần mở rộng → Userscripts** → bật **Cho phép phần mở rộng** và cấp quyền **Cho phép** cho `youtube.com` / `m.youtube.com` (hoặc *Tất cả trang web*).
3. Mở **Safari** trên iPhone, truy cập link Raw mới nhất:
   ```text
   https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
   ```
4. Chạm biểu tượng bên trái thanh địa chỉ Safari → chọn **Userscripts** → nhấn **Tap to install → Install**.
5. Mở **`https://m.youtube.com`** trên Safari, tải lại trang và sử dụng.

Xem hướng dẫn chi tiết từng bước tại [safari/INSTALL-IPHONE.md](safari/INSTALL-IPHONE.md).

---

## Kiến trúc mã nguồn & Lệnh phát triển (Dành cho lập trình viên)

Mã nguồn được tách thành **18 ES Modules (`import`/`export`)** chuẩn dưới `safari/src/` với nguồn phiên bản duy nhất tại `safari/version.json` và bundler `esbuild` (`scripts/build-safari-userscript.js`) nén gọn còn **~94 KB** (giảm ~34% so với bản chưa nén, target `safari15`):

```text
safari/
├── version.json                      # Nguồn phiên bản duy nhất (Single Source of Truth)
├── youtube-premium-shield.user.js    # File build đầu ra (esbuild IIFE minified, ~94 KB)
├── INSTALL-IPHONE.md                 # Hướng dẫn cài đặt chi tiết cho iPhone
└── src/
    ├── package.json                  # { "type": "module" } cho Node & esbuild
    ├── index.js                      # Điểm vào: kiểm tra iframe/YTM/đơn thể trước mọi side effect
    ├── boot.js                       # Khởi động & DOM observer có cửa sổ 4.5s
    ├── core/
    │   ├── constants.js
    │   ├── helpers.js
    │   ├── state.js
    │   └── video.js
    └── modules/
        ├── adblock.js                # Chặn QC đa tầng + XHR/fetch 204 + SSR Sponsored Shorts
        ├── banner-lock.js            # Khóa cuộn ẩn banner + hỗ trợ chạm thanh trạng thái iOS
        ├── bg-play-core.js           # AudioSession, MediaSession, PiP, hookVideo
        ├── pip-guard.js              # Bảo vệ stream PiP khi về Trang chủ
        ├── resume-recovery.js        # Khôi phục phát sau khi khóa màn hình lâu
        ├── safari-patches.js         # Giả lập hidden/visibility, EventTarget {once}, media patches
        ├── search-overlay.js         # Giao diện Tìm kiếm kiểu YouTube App
        ├── single-tab.js             # Điều phối 1 tab YouTube & hook SPA history
        ├── sleep-timer.js            # Hẹn giờ ngủ wall-clock + timeupdate
        ├── styles.js                 # CSS tối ưu iPhone (safe-area-inset)
        ├── ui-controls.js            # Logo Premium, thanh 1x/PiP/Hẹn giờ, swipe-down PiP
        └── updater.js                # Kiểm tra cập nhật siêu nhẹ từ GitHub
scripts/
├── build-safari-userscript.js        # esbuild bundler + kiểm tra cú pháp từng module + phát hiện file thừa
└── build-safari.js                   # Xuất bản phát hành ra release/safari/
tests/
└── safari-shield.test.mjs            # Bộ kiểm thử tự động mô phỏng iPhone Safari WebKit
```

### Các lệnh thường dùng

```bash
# 0. Cài đặt devDependency (esbuild) lần đầu (trên Windows PowerShell dùng npm.cmd)
npm install

# 1. Build safari/youtube-premium-shield.user.js (minified ~94 KB, kiểm tra từng module & orphan)
npm run build

# 2. Build chế độ dễ đọc (không minify để debug)
npm run build:readable

# 3. Kiểm tra đồng bộ giữa safari/src/ và safari/youtube-premium-shield.user.js (CI check)
npm run check

# 4. Chạy bộ kiểm thử tự động cho iPhone Safari
npm test

# 5. Xuất bản file phát hành ra release/safari/youtube-premium-shield.user.js
npm run release
```
