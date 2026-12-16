# YouTube Premium Shield (iPhone Safari)

Userscript chuyên biệt và tối ưu riêng cho **Safari trên iPhone** (hiện phát triển trên nhánh `feat/safari-esm-v2.4.0`, mục tiêu merge về `feat/safari-background-play`), giúp xem YouTube trực tiếp trên trình duyệt Safari thật (`m.youtube.com`, `youtube.com`, `www.youtube.com`, `youtu.be` — đăng nhập Google 100% bình thường) với trải nghiệm tương đương YouTube Premium.

> **Lưu ý:** Script chạy trực tiếp trong trình duyệt **Safari trên iPhone** (qua app Userscripts miễn phí trên App Store), không chạy trên `music.youtube.com`, không chạy trong iframe nhúng và không can thiệp vào ứng dụng YouTube gốc của iOS.

---

## Tính năng nổi bật (`v2.4.2`)

1. **Chặn quảng cáo đa tầng luôn bật (Always-On Multi-Layer Adblock — Ưu tiên #1)**
   - **Tầng mạng (`fetch`, `XMLHttpRequest`, `navigator.sendBeacon`)**: Ngắt mạch tức thì các endpoint quảng cáo & đo lường (hỗ trợ cả URL tương đối giao thức `//...`): `/youtubei/v1/player/ad_break`, `/get_midroll_info`, `/pagead/`, `/api/stats/ads`, `/ptracking`, `/pcs/activeview`, cùng các tên miền quảng cáo (`doubleclick.net`, `googlesyndication.com`, `googleadservices.com`, `adservice.google.com`, `s0.2mdn.net`, `googletagmanager.com`, `google-analytics.com`), `googlevideo.com/initplayback?...oad=` trả chuẩn HTTP `204` đồng bộ trên cả `fetch` & `XHR`, `/api/stats/qoe?...adformat=`, `/get_video_info?...ad_...=`, `google.com/pagead|ads/`.
   - **Tầng dữ liệu JSON (`ytInitial*`, bẫy sâu `window.ytplayer.config.args`, `JSON.parse`, `fetch`/`XHR`)**: Tự động sinh `AD_REGEX` đồng bộ 100% với toàn bộ `AD_KEYS` và `AD_RENDERERS`, bỏ qua chunk XHR chưa hoàn tất (`readyState !== 4`), dùng cache chữ ký nhẹ TTL 10 giây tiết kiệm RAM; cắt sạch `adPlacements`, `playerAds`, `adSlots`, quảng cáo Feed mobile mới, quảng cáo Shorts (`entries`), hộp thoại chống chặn quảng cáo (`bkaEnforcementMessageViewModel`, `enforcementMessageViewModel`) và dọn khung `itemSectionRenderer` rỗng.
   - **Tầng CSS Mobile 0ms (`document-start`)**: Chèn `<style>` ngay khi khởi động (`initStyles()`) với selector nén `:is(...)` (Safari 15+) để ẩn tức thì thành phần quảng cáo `ytm-*` và lời mời mở app trước lần vẽ đầu tiên.
   - **Tầng dự phòng 0ms & Tự bỏ qua Shorts tài trợ (SSR Sponsored Shorts)**: Theo dõi riêng `class` của `#movie_player` / `#shorts-player` (đối chiếu đúng route) và chạy tức thì ở `loadedmetadata` / `playing` để tắt tiếng, tua nhanh `8x` cho quảng cáo SSAI, tua hết quảng cáo và bấm **Bỏ qua**; tự động tắt tiếng, bỏ qua Shorts tài trợ (`ytm-reel-video-renderer[is-active]`) và tự khôi phục âm thanh khi sang Shorts thường.
2. **Phát tắt màn hình & Cửa sổ nổi PiP mượt mà trên iPhone Safari**
   - Bật `navigator.audioSession.type = 'playback'`, giả lập trạng thái hiển thị trang an toàn (không gây layout thrashing), lọc nhiễu `window.blur` khi trang đang hiển thị, cách ly video preview Trang chủ khỏi state phát chính, và bảo vệ stream PiP (`src`, `srcObject`, `muted`, `load`, `URL.revokeObjectURL`) kèm kiểm tra `webkitSupportsPresentationMode` & rollback khi PiP bị từ chối.
   - Bọc `navigator.mediaSession.setActionHandler` bảo vệ nút **Pause / Play** từ màn hình khóa và AirPods kể cả khi YouTube ghi đè hoặc xóa handler.
   - **Vuốt khung video đang phát từ trên xuống** (khi ở đầu trang, đồng bộ nhãn thả tay và điều kiện kích hoạt) hoặc **chạm vào logo YouTube `Premium`** để tự động thu nhỏ sang **PiP** và quay về **Trang chủ** bằng SPA.
   - **Khôi phục phát nhanh sau khi khóa màn hình lâu**: Phản hồi từ `600ms`, tự hủy tức thì bằng bộ đếm phiên `recoverySeq` khi chuyển video SPA, giữ nguyên tham số playlist (`&list=...`) và giữ sạch URL trực tiếp (`/live/<id>`).
3. **Thanh điều khiển ngay dưới video (`⚡ 1x`, `⧉ PiP`, `🌙 Hẹn giờ`)**
   - **Tốc độ phát `0.25x – 8x`**: Thanh trượt + 8 mức chọn nhanh (`0.5x` đến `8x`), giữ nguyên cao độ giọng nói (`preservesPitch`), tự ghi nhớ qua các video, không ghi đè tốc độ tua `8x` khi đang bỏ qua quảng cáo SSAI và đồng bộ với menu tốc độ gốc của YouTube.
   - **Hẹn giờ ngủ (`🌙 Hẹn giờ`)**: Chọn nhanh **15 / 30 / 60 phút** hoặc tự nhập `1–720 phút` (`font-size: 16px` chống auto-zoom iOS). Hoạt động chính xác theo đồng hồ thực (`wall-clock` + `timeupdate`) và tự tạm dừng vòng lặp UI 1 giây khi tắt màn hình để tiết kiệm pin.
   - **Bảng điều khiển (`⚡ 1x`)**: Bật/tắt Phát tắt màn hình, Ẩn banner mở app (hỗ trợ chạm thanh trạng thái iPhone để về đầu trang mượt mà), 1 tab YouTube, Logo Premium và kiểm tra cập nhật tức thì từ GitHub.
4. **Giao diện Tìm kiếm kiểu YouTube App & Logo `Premium`**
   - Overlay tìm kiếm toàn màn hình kiểu ứng dụng gốc (lịch sử gần đây, gợi ý trực tiếp với cache LRU 40 mục + `AbortController` hủy request cũ khi gõ nhanh, nút điền nhanh `↖`, tự thích ứng Sáng/Tối) và chuyển trang kết quả bằng SPA không làm tắt PiP.
   - Logo vector YouTube `Premium` tự thích ứng Sáng/Tối (tối ưu tọa độ SVG, có nút bật/tắt trong bảng điều khiển).
5. **Chỉ giữ 1 tab YouTube & Cập nhật siêu nhẹ từ GitHub**
   - Giữ link YouTube nội bộ trong cùng 1 tab và tự dừng tab YouTube cũ khi mở tab mới (`BroadcastChannel` + `storage`).
   - Kiểm tra cập nhật định kỳ qua `safari/version.json` (~150 byte) với xác thực URL an toàn và mở tab cài đặt không làm mất tab YouTube hiện tại.

---

## Hướng dẫn cài đặt trên iPhone (Không cần máy Mac — 2 phút)

1. Tải ứng dụng **Userscripts** miễn phí trên App Store (*Justin Wasack*, biểu tượng `</>`).
2. Mở **Cài đặt iPhone → Ứng dụng → Safari → Phần mở rộng → Userscripts** → bật **Cho phép phần mở rộng** và cấp quyền **Cho phép** cho `youtube.com` / `m.youtube.com` (hoặc *Tất cả trang web*).
3. Mở **Safari** trên iPhone, truy cập link Raw mới nhất:
   - **Bản `v2.4.2` (nhánh hiện tại `feat/safari-esm-v2.4.0`):**
     ```text
     https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-esm-v2.4.0/safari/youtube-premium-shield.user.js
     ```
   - **Nhánh chính sau khi merge (`feat/safari-background-play`):**
     ```text
     https://raw.githubusercontent.com/Huynguyen382/adsBlockYoutube/feat/safari-background-play/safari/youtube-premium-shield.user.js
     ```
4. Chạm biểu tượng bên trái thanh địa chỉ Safari → chọn **Userscripts** → nhấn **Tap to install → Install**.
5. Mở **`https://m.youtube.com`** trên Safari, tải lại trang và sử dụng.

Xem hướng dẫn chi tiết từng bước tại [safari/INSTALL-IPHONE.md](safari/INSTALL-IPHONE.md).

---

## Kiến trúc mã nguồn & Lệnh phát triển (Dành cho lập trình viên)

Mã nguồn được tách thành **19 ES Modules (`import`/`export`) không vòng lặp (strict DAG)** dưới `safari/src/` với nguồn phiên bản duy nhất tại `safari/version.json` và bundler `esbuild` (`scripts/build-safari-userscript.js`) nén gọn còn **~91.9 KB** (target `safari15`):

```text
safari/
├── version.json                      # Nguồn phiên bản duy nhất (Single Source of Truth — v2.4.2)
├── youtube-premium-shield.user.js    # File build đầu ra (esbuild IIFE minified, ~91.9 KB)
├── INSTALL-IPHONE.md                 # Hướng dẫn cài đặt chi tiết cho iPhone
└── src/
    ├── package.json                  # { "type": "module" } cho Node & esbuild
    ├── index.js                      # Điểm vào: kiểm tra iframe/YTM/đơn thể & khởi chạy CSS 0ms
    ├── boot.js                       # Khởi động & DOM observer có cửa sổ 4.5s
    ├── core/
    │   ├── constants.js
    │   ├── helpers.js
    │   ├── navigation.js             # Điều hướng SPA & khôi phục trang Watch từ PiP
    │   ├── state.js
    │   └── video.js                  # Tìm video/player hoạt động, pause & thoát PiP
    └── modules/
        ├── adblock.js                # Chặn QC đa tầng, dynamic AD_REGEX, XHR/fetch 204 & SSR Shorts
        ├── banner-lock.js            # Khóa cuộn ẩn banner + hỗ trợ chạm thanh trạng thái iOS
        ├── bg-play-core.js           # AudioSession, MediaSession, PiP, hookVideo
        ├── pip-guard.js              # Bảo vệ stream PiP khi về Trang chủ
        ├── resume-recovery.js        # Khôi phục phát sau khi khóa màn hình (recoverySeq & /live/)
        ├── safari-patches.js         # Giả lập hidden/visibility, EventTarget {once}, media patches
        ├── search-overlay.js         # Giao diện Tìm kiếm kiểu YouTube App + AbortController
        ├── single-tab.js             # Điều phối 1 tab YouTube & hook SPA history
        ├── sleep-timer.js            # Hẹn giờ ngủ wall-clock (tạm dừng UI interval khi tắt màn hình)
        ├── styles.js                 # CSS 0ms document-start tối ưu iPhone (:is, safe-area-inset)
        ├── ui-controls.js            # Logo Premium, thanh 1x/PiP/Hẹn giờ, swipe-down PiP
        └── updater.js                # Kiểm tra cập nhật siêu nhẹ từ GitHub
scripts/
├── build-safari-userscript.js        # esbuild bundler + syntax check + phát hiện orphan & vòng lặp DAG
└── build-safari.js                   # Xuất bản phát hành ra release/safari/
tests/
└── safari-shield.test.mjs            # Bộ 72 kiểm thử tự động mô phỏng iPhone Safari WebKit
```

### Các lệnh thường dùng

```bash
# 0. Cài đặt devDependency (esbuild) lần đầu (trên Windows PowerShell dùng npm.cmd)
npm install

# 1. Build safari/youtube-premium-shield.user.js (minified ~91.9 KB, kiểm tra cú pháp, orphan & DAG)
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
