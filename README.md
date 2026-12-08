# Universal Ad Shield — Video, Manga & YouTube (`v2.3.0`)

Tiện ích mở rộng Chrome / Edge / Cốc Cốc / Brave (Manifest V3) phát triển từ nhánh `main` trên nhánh **`feat/universal-adblock`**, cung cấp khả năng **chặn quảng cáo toàn diện trên YouTube, mọi trang xem phim / anime / video và mọi trang đọc truyện tranh / truyện chữ**, đồng thời bổ sung **thanh tua video toàn diện cho web xem phim (`0.25x–8x`, tua nhanh `±10s`/`±30s`, bỏ qua Intro `+85s`)** và giữ nguyên toàn bộ tính năng YouTube Premium Shield.

---

## Tính năng nổi bật

### 1. Chặn quảng cáo toàn diện cho Web Xem Video & Đọc Truyện (Mới — 3 lớp bảo vệ)
- **Lớp 1 — Tầng mạng (`rules/universal_ads.json` — 75 quy tắc DNR không gây lỗi web):**
  - Chặn mạng quảng cáo quốc tế (`doubleclick.net`, `googlesyndication.com`, `taboola.com`, `outbrain.com`, `mgid.com`, `criteo.com`, `adnxs.com`, `pubmatic.com`, `openx.net`...).
  - Chặn mạng **Popunder / nhảy tab / clickjack** chuyên xuất hiện trên web xem phim & đọc truyện (`popads.net`, `popcash.net`, `propellerads.com`, `monetag.com`, `adsterra.com`, `exoclick.com`, `hilltopads.net`, `clickadu.com`, `admaven.com`, `galaksion.com`...).
  - Chặn mạng quảng cáo phổ biến tại Việt Nam & Đông Nam Á (`admicro.vn`, `eclick.vn`, `ants.vn`, `adtima.vn`, `yomedia.vn`, `novanet.vn`, `polyad.net`, `blueseed.tv`, `vlitag.com`, `innity.com`...).
  - Chặn máy chủ quảng cáo video VAST/IMA (`imasdk.googleapis.com`, `springserve.com`, `spotxchange.com`, `vidoomy.com`, `aniview.com`, `primis.tech`, `vidazoo.com`, `connatix.com`).
- **Lớp 2 — Bảo vệ trang ở `MAIN` world (`src/universal-page-shield.js`):**
  - **Chặn Popunder & nhảy tab rác:** Chặn `window.open()` quảng cáo, chặn kỹ thuật tạo thẻ `<a>` ẩn tự click sang trang cá cược/chuyển hướng, vẫn giữ nguyên các link mở tab mới hợp lệ do bạn chủ động bấm.
  - **Chặn quảng cáo Video (VAST / VMAP / HLS):** Trả về thẻ `<VAST version="3.0"></VAST>` rỗng cho các request VAST/VMAP từ JWPlayer, Video.js, FluidPlayer, Clappr... để bỏ qua pre-roll/mid-roll tức thì không lỗi player; lọc đoạn quảng cáo `#EXT-X-CUE-OUT` và segment quảng cáo trong danh sách phát `.m3u8`.
  - **Vô hiệu hóa Anti-Adblock:** Giả lập `canRunAds = true`, `isAdBlockActive = false` và vô hiệu hóa `FuckAdBlock` / `BlockAdBlock`.
- **Lớp 3 — Dọn giao diện & Heuristic thông minh (`src/universal-cosmetic.js` + `src/universal-styles.css`):**
  - **Dọn sạch banner đọc truyện & xem phim:** Ẩn banner **Catfish** dính đáy màn hình, banner trôi nổi (`floating-ads`, `balloon-ad`, `popup-ads`), khung quảng cáo iframe và **ảnh GIF cá cược chèn giữa các trang truyện** (an toàn 100%, không làm mất thanh điều hướng hay ảnh trang truyện).
  - **Diệt lớp phủ tàng hình cướp click:** Tự phát hiện và ẩn các lớp phủ trong suốt `z-index` cao phủ lên khung video hoặc trang truyện để cướp cú bấm đầu tiên.
  - **Gỡ hộp thoại đòi tắt AdBlock & mở khóa cuộn trang:** Tự ẩn hộp thoại cảnh báo tiếng Việt / tiếng Anh và khôi phục `overflow: auto` nếu trang bị khóa cuộn.
  - **Tự bấm "Bỏ qua quảng cáo / Skip Ad"** trên các trình phát video bên thứ 3.
  - **Ngoại lệ (Whitelist) theo từng trang web 1 chạm:** Tắt/bật riêng cho từng tên miền ngay trong Popup hoặc Sidebar (đồng bộ cả quy tắc mạng DNR động lẫn bộ lọc trang).

### 2. Thanh tua video & tăng tốc 0.25x–8x cho mọi Web xem phim / Anime (Mới — `v2.2.0`)
- **Hoạt động trong cả `<iframe>` trình phát nhúng chéo tên miền** (`animevietsub.zone`, JWPlayer, Video.js, Artplayer, DPlayer, Plyr, HLS.js...) và **chế độ Toàn màn hình (Fullscreen)**.
- **Thanh điều khiển nổi gọn nhẹ (`#uws-video-hud`)** tự mờ khi không rê chuột (không che phụ đề, không làm tạm dừng phim khi bấm nhanh):
  - `«10s` / `10s»`: Tua lùi / tua tới 10 giây tức thì.
  - `⚡ 1x`: Mở bảng chọn tốc độ phát từ **`0.25x` đến `8.0x`** (thanh kéo, nút `−`/`+`, 8 mức chọn nhanh + hàng tua `-30s`/`-10s`/`+10s`/`+30s`), giữ nguyên cao độ âm thanh (`preservesPitch = true`).
  - `+85s`: Bỏ qua nhanh đoạn nhạc mở đầu (**Skip Intro / Opening** 85 giây) chỉ với 1 chạm.
- **Phím tắt toàn cục trên Web xem phim & YouTube:**
  - `[` / `]`: Giảm / tăng tốc độ `0.25x`.
  - `\`: Đổi nhanh giữa `1x` và tốc độ tùy chỉnh gần nhất.
  - `J` / `L` (hoặc `Shift + ←` / `Shift + →`): Tua lùi / tua tới `10s`.
  - `Shift + >`: Bỏ qua Intro `+85s`.
- **Đồng bộ trực tiếp với Popup & Sidebar:** Có thể tua nhanh (`-30s`, `-10s`, `+10s`, `+85s Intro`), chỉnh tốc độ và bật/tắt thanh tua nổi ngay trong tab **Tốc độ & Âm thanh**.

### 3. Tăng cường âm thanh `100% – 360%` cho YouTube & mọi web xem phim (Mới — `v2.3.0`)
- Mặc định **100%** (âm thanh gốc, không can thiệp). Kéo thanh **Tăng cường âm thanh** trong Popup/Sidebar (bước `10%`) hoặc chọn nhanh `150 / 200 / 250 / 300 / 360%`; trên web phim còn kéo trực tiếp trong bảng `⚡` của thanh tua nổi.
- Dùng Web Audio (`GainNode` + bộ giới hạn mềm chống rè), chạy cả trong `<iframe>` trình phát nhúng, áp dụng cho tab đang xem và tự giữ khi chuyển tập/video.
- An toàn: video phát từ tên miền khác không có CORS sẽ **không bị đụng tới** (tránh mất tiếng); nếu trình duyệt chưa cho phát âm thanh, mức tăng sẽ áp dụng ngay khi bạn bấm vào trang.

### 4. Chặn quảng cáo YouTube kiểu Brave, Tốc độ 8x & Logo Premium (Từ `main`)
- **Chặn quảng cáo YouTube không khựng:** 20 quy tắc DNR riêng (`rules/youtube_ads.json`) + lọc trực tiếp `adPlacements` / `playerAds` / `adSlots` khỏi `ytInitialPlayerResponse`, `JSON.parse`, `fetch` và `XHR`.
- **Tốc độ phát `0.25x – 8.0x`:** Thanh kéo đơn trong menu ⚙ của YouTube + đồng bộ Popup/Sidebar + phím tắt `[`, `]`, `\`.
- **Tùy chỉnh Logo YouTube `Premium`:** Đổi chữ, màu biểu tượng Play, ẩn mã quốc gia (`VN`/`US`).
- **Hỗ trợ cả chế độ Popup và Sidebar** (Chrome Side Panel), tự thích ứng giao diện Sáng / Tối.

---

## Hướng dẫn cài đặt (Chrome / Edge / Cốc Cốc / Brave)

1. Chuyển sang nhánh `feat/universal-adblock`:
   ```bash
   git checkout feat/universal-adblock
   ```
2. Mở trình duyệt và truy cập `chrome://extensions` (hoặc `edge://extensions`).
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)**.
4. Nhấn **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục gốc của dự án (chứa `manifest.json`).
5. Ghim biểu tượng **Universal Ad Shield** lên thanh công cụ và mở các trang xem phim, đọc truyện hoặc YouTube để sử dụng!

---

## Kiểm thử & Đóng gói

```bash
node tests/verify.js
node scripts/build-package.js
```
