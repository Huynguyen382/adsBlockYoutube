# Universal Ad Shield — Video, Manga & YouTube (`v2.0.0`)

Tiện ích mở rộng Chrome / Edge / Cốc Cốc / Brave (Manifest V3) phát triển từ nhánh `main` trên nhánh **`feat/universal-adblock`**, cung cấp khả năng **chặn quảng cáo toàn diện trên YouTube, mọi trang xem phim / anime / video và mọi trang đọc truyện tranh / truyện chữ**, đồng thời giữ nguyên toàn bộ tính năng YouTube Premium Shield (tốc độ 8x, logo Premium, giao diện Popup & Sidebar).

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

### 2. Chặn quảng cáo YouTube kiểu Brave, Tốc độ 8x & Logo Premium (Từ `main`)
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
