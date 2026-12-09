# Báo cáo phân tích & đề xuất nâng cấp giao diện tab Auto Video (`/video`)

> **Phạm vi:** Chỉ áp dụng cho tab **Auto Video** (`src/dashboard/public/video.html`, `src/dashboard/public/video.js`, tạo mới `src/dashboard/public/video.css`, và cập nhật ghi chú ngắn ở `docs/dashboard-ui.md` sau khi hoàn tất). **Không đụng** các tab khác, không sửa `style.css`, `common.js` hay backend `src/integrations/video/`.
>
> **Ngày lập:** 2026-12-09 · **Cơ sở khảo sát:** Mã nguồn thực tế (`video.html`, `video.js` 2.304 dòng, `style.css` 1.990 dòng, `common.js`, `docs/dashboard-ui.md`, `test/videoHardening.test.ts`) và dữ liệu chạy thật tại `data/video/jobs.json` (14 video: 100% khung dọc 9:16, 10 `styled` + 4 `collab`, 1 `final_review` + 4 `approved` + 9 `stopped`).

---

## 1. Tóm tắt đánh giá

Trang Auto Video hiện đã có bộ tính năng nghiệp vụ rất đầy đủ (3 kiểu dựng, hàng đợi, màn duyệt 3 chặng có phím tắt, gói SEO, chia sẻ link kèm highlight bóng đá, quản lý giọng và dọn dung lượng). Tuy nhiên, do nhiều tính năng được bồi đắp liên tiếp trực tiếp vào `video.js` và nối thêm cuối `style.css`, giao diện hiện đang gặp 4 nhóm vấn đề chính:

1. **Rối mắt và dàn trải phía trên đường gấp:** Bảng `<details id="vid-models">` nằm chễm chệ giữa thanh công cụ và danh sách video; chưa có dải tổng quan nhanh; mở biểu mẫu tạo video đẩy toàn bộ danh sách video tụt sâu xuống dưới.
2. **Thẻ video không hợp với tỷ lệ thực tế & bị loãng thông tin:** 100% video hiện có là khung dọc 9:16, nhưng `.vid-cover` ép khung 16:9 với `object-fit: contain` khiến gần **70% diện tích ảnh bìa là hai dải đen trống**; 64% danh sách hiện tại là video `Đã dừng` trộn lẫn trong bộ lọc mặc định `Tất cả`; bấm "Chi tiết" làm thẻ bung `grid-column: 1 / -1` gây nhảy lưới mạnh.
3. **Màn duyệt quá tải theo chiều dọc:** Cột trái (`.vid-rv-player`) và cột phải (`.vid-rv-side`) cùng đặt `position: sticky` nhưng đều nhồi nhiều khối dài vượt xa `100vh`; video phát nhưng danh sách cảnh không tự sáng cảnh hiện tại; 12–14 ô input góp ý từng cảnh hiện lộ thiên kéo dài danh sách.
4. **Một số bug CSS/tương phản có thật & thiếu cô lập CSS:** Tab `/video` là tab phức tạp nhất nhưng chưa tách `video.css` riêng như `/`, `/trends`, `/fbpredict`; tồn tại lỗi layout ở header Màn duyệt (`[data-rv-slot="meta"]`), lỗi tương phản chế độ sáng trong `.vid-rv-player`, lỗi mất phân biệt màu AI ở `.vid-turn`, và menu `.vid-menu` có thể tràn mép phải.

**Mục tiêu nâng cấp:** Làm trang Auto Video **gọn hơn, sắc nét hơn, ít nhiễu hơn và thao tác nhanh hơn** theo đúng ngôn ngữ thiết kế **"bàn dựng phim"** trong `docs/dashboard-ui.md` (nền xám than, một màu nhấn hổ phách `--accent` / `--accent-ink`, chữ `Be Vietnam Pro` + số/timecode `JetBrains Mono`, icon Lucide qua `ico()`, không emoji làm icon, không glow/gradient, không viền một bên, chữ `≥ 12px`).

---

## 2. Phân tích chi tiết các mặt hạn chế hiện tại

### 2.1. Lỗi CSS / giao diện & tiếp cận tồn đọng trong code hiện tại

| # | Vị trí trong code | Hạn chế / Lỗi thực tế |
|---|---|---|
| B1 | `video.js:1737`, `style.css:1805–1806`, `1899–1900` | **Vỡ layout header Màn duyệt:** `.vid-rv-left` được bọc bên trong `<span data-rv-slot="meta">`, không còn là con trực tiếp của `.vid-rv-head`. Vì vậy `.vid-rv-left { margin-left: auto }`, `.vid-rv-left + .btn-square`, và thứ tự `order: 4 / order: 5` trên mobile đều mất tác dụng. |
| B2 | `style.css:1677` | **Mất tương phản ở chế độ sáng (`[data-theme="light"]`):** `.vid-rv-player .vid-ailook, .vid-rv-player .vid-rv-claude` ép nền tối cứng `#141415`, nhưng các thành phần bên trong (`.btn-small`, `.vid-warn`, `table`, `<a>`) ăn theo biến màu của giao diện sáng (chữ tối / nền nút sáng), làm khu vực dưới trình phát bị lệch tông và khó đọc khi bật theme sáng. |
| B3 | `style.css:1378–1380` vs `1618` | **Mất phân biệt 3 AI trong khung bàn luận:** `.vid-turn.who-claude/gemini/muse` đặt `border-left-color`, nhưng ở lớp Unslop (`1618`) `.vid-turn` bị ghi đè `border: 1px solid var(--card-border)`, làm 3 AI trông hoàn toàn giống nhau (khác với `.talk-msg` của trang Công ty AI đã đổi sang chấm màu trước tên `<b>::before`). |
| B4 | `style.css:1798` | **Menu "Thêm" tràn mép phải & không tự đóng:** `.vid-menu-list` luôn neo `left: 0`, dễ bị tràn khỏi màn hình ở thẻ cột phải; `<details class="vid-menu">` không tự đóng khi bấm ra ngoài hoặc sau khi bấm 1 mục; nút mở dùng `ico("download")` dù bên trong có cả Tạm dừng / Huỷ / Xoá / Đăng. |
| B5 | `video.js:1261, 1266` | **Thiếu tiếp cận bàn phím:** `.vid-cover` (`<div>`) và `.vid-title` (`<b>`) mang `data-action="vid-toggle"` nhưng không có `role="button"` hay `tabindex="0"` (vi phạm quy ước ở `docs/dashboard-ui.md:28`). |
| B6 | `video.js:2230` | **Handler click tắt nhầm trạng thái phần tử không phải nút:** Mọi phần tử khớp `[data-action^="vid-"]` đều bị gán `btn.disabled = true`, kể cả các thao tác UI đồng bộ tức thì (lọc, đóng/mở thẻ, mở cài đặt). |
| B7 | `video.html:21` | **Header trên điện thoại tốn chỗ:** Khác với `trends.css:82` và `fbpredict.css:91`, trang `/video` không ẩn `.topbar-sub` ở `@media (max-width: 720px)`. |
| B8 | `style.css:1322–1990` | **CSS Auto Video phân mảnh qua 7 đoạn tự ghi đè nhau:** `.vid-grid` khai báo 3 lần (`1323`, `1636`, `1689`), `.vid-todo-item` 3 lần (`1516`, `1641`, `1785`), `.vid-cards` 2 lần (`1383`, `1792`), `.vid-steps` đổi màu 2 lần (`1413`, `1653`). Chỉnh trực tiếp trong `style.css` rất khó kiểm soát và dễ ảnh hưởng các tab khác. |

### 2.2. Bố cục trang chính & phân cấp thị giác

- **Thiếu thanh tóm tắt nhanh (KPI strip):** Người dùng mở trang phải tự lướt xuống bộ lọc hoặc đếm trong từng khối để biết tổng quan bao nhiêu video đang chạy, bao nhiêu video chờ duyệt, bao nhiêu video lỗi, máy đang rảnh hay bận. Các tab mới (`/trends`, `/fbpredict`) đã có thanh trạng thái / dải 4 ô số rất gọn và rõ.
- **Panel `#vid-models` đặt sai chỗ (`video.js:149`):** Bảng cấu hình model đang dùng là thông tin tra cứu tĩnh (chỉ đổi khi sửa `.env` và khởi động lại), nhưng lại nằm cố định ở giữa thanh công cụ và danh sách video, hiển thị hàng loạt chip tên model dài (dễ gãy thành 2–3 dòng) làm ngắt mạch thị giác của màn hình làm việc chính.
- **Nút hành động quan trọng nhất bị làm mờ nhạt:** Ở `style.css:1694` và `1819`, `.vid-todo-item .btn-primary` và `.vid-actions .btn-primary` bị ép về màu xám nút thường (`var(--btn-bg)`). Kết quả là nút "Xem video" / "Duyệt kịch bản" trông y hệt nút "Chi tiết" và "Thêm", khiến mắt không bắt ngay được hành động cần làm.
- **Hàng đợi (`#vid-queue-panel`) thiếu thanh tiến độ trực quan:** Chỉ hiển thị một dòng chữ nối dài (`badge + work + phase + eta`), chưa có thanh tiến trình mỏng để nhìn lướt độ hoàn thành cảnh/bước.

### 2.3. Lưới thẻ video, ảnh bìa & bộ lọc

- **Ảnh bìa 9:16 bị lãng phí ~70% diện tích (`style.css:1392–1394`):** Thực tế 14/14 video đều là `short` (9:16), nhưng khung ảnh bìa là `16:9` với `object-fit: contain`. Ảnh bị thu nhỏ thành một dải dọc mảnh ở giữa hai mảng đen lớn — làm lưới thẻ tối, đơn điệu và khó phân biệt phong cách hình của từng video.
- **Rừng chip & lặp trạng thái trên mỗi thẻ (`video.js:1215–1279`):**
  - Mỗi thẻ hiện cùng lúc: badge trạng thái trên ảnh bìa + tiêu đề (không giới hạn số dòng, dễ lệch chiều cao hàng) + 4–5 viên `.vid-chip` (tên phong cách dài như `Phim phong cách Engineering Briefing Board` dễ tràn) + thanh `.vid-steps` + dòng `.vid-step-now` lặp lại tên bước + dòng trạng thái + 3 nút hành động.
  - Ngược lại, các tín hiệu hữu ích khi lướt danh sách (đã có link chia sẻ hay chưa, số cảnh lỗi, đã có gói SEO hay chưa) không xuất hiện trên thẻ gọn.
- **Mở chi tiết ngay trong lưới phá vỡ bố cục (`style.css:1387`):** `.vid-job.open` chiếm `grid-column: 1 / -1` làm xô lệch toàn bộ lưới bên dưới và đổ ra một cột dọc rất dài chứa đồng thời Thiết lập, Video player, Chia sẻ, Gói SEO, Kịch bản, Bàn luận, Thời gian, Nhật ký.
- **Bộ lọc thiếu tiện ích quản lý khi danh sách dài (`video.js:1320–1349`):**
  - Mặc định `Tất cả` hiện trộn lẫn 9/14 video `Đã dừng` với các video đang dùng (`final_review`, `approved`).
  - Không có nút ẩn nhanh video `Đã dừng`, không lọc được theo kiểu dựng (`Phim phong cách` / `AI phối hợp` / `LumReels`), không có sắp xếp (cần xử lý trước / mới nhất / A→Z), không có chế độ xem danh sách gọn (compact list), và không lưu bộ lọc vào `localStorage` (tải lại trang bị reset về `all`).

### 2.4. Biểu mẫu tạo video (`#vid-create`)

- **Bung inline làm đẩy trang và lệch trái (`style.css:1523`):** Khung `#vid-create` rộng tối đa `760px` nằm dạt trái trong lưới rộng 100%, đẩy toàn bộ Hàng đợi và Danh sách video xuống dưới, lại **không có nút đóng `×`** trên khung (phải cuộn ngược lên bấm lại nút trên toolbar).
- **Mật độ chữ dày đặc ("tường văn bản"):** Khi chọn `Phim phong cách`, cùng lúc xuất hiện đoạn mô tả `#vid-style-blurb` (~60 từ), 2 nhãn checkbox mỗi nhãn 2–3 dòng chữ dày (`#vid-auto-approve`, `#vid-source-photos`), và đoạn ghi chú dưới cùng. Khó quét nhanh phần nào là thiết lập bắt buộc, phần nào là chú thích.
- **Trạng thái chọn kiểu dựng chưa đồng bộ thẩm mỹ (`style.css:1987`):** `.vid-engine-card.on` dùng viền trắng gắt `var(--text)` thay vì ngôn ngữ `--accent-ink` / `--accent-tint` của toàn dashboard.
- **Thiếu phản hồi số lượng khi nhập nhiều dòng:** `#vid-topic` cho phép nhập tối đa 20 dòng (mỗi dòng 1 video) nhưng không hiện bộ đếm `N video sẽ xếp hàng` hay nút chuyển nhanh giữa tab `Video giải thích` và `Phim AI dài tập`.

### 2.5. Màn duyệt toàn màn hình (`.vid-review`)

- **Tràn chiều cao ở cả hai cột `sticky` (`style.css:1554, 1560, 1565`):**
  - Ở `final_review` khung dọc 9:16, lưới 3 cột `360px | minmax(320px, 1.2fr) | minmax(300px, 1fr)` làm màn hình laptop 1280–1366 px bị ép chật.
  - Cột trái nhồi thêm `aiLookBlock` + `filmReviewBlock` + `usageBlock` + `aiFixBlock` ngay bên dưới trình phát `<video>` bên trong cùng khối `.vid-rv-player` có `position: sticky`, khiến cột trái cao quá màn hình.
  - Cột phải (`.vid-rv-side`, cũng `position: sticky`) nhồi ảnh bìa + toàn bộ biểu mẫu Gói xuất bản (6–8 ô input/textarea + 3 phương án tiêu đề + gợi ý tập tiếp + kiểm tra bản quyền) + khối Đăng + ô Góp ý chung ở tận đáy → cao 1.500–2.000 px, ô Góp ý chung bị đẩy khuất khỏi tầm mắt.
- **Trình phát không đồng bộ với danh sách cảnh:** Dù `video.js:1456` đã lắng nghe `timeupdate` để cập nhật timecode, cảnh đang phát trong cột giữa không được đánh dấu nổi bật.
- **Danh sách cảnh loãng vì lộ thiên hàng loạt ô input:** Cả `reviewScriptView` và `reviewFinalView` đều hiển thị sẵn `<input data-k="sfb-i">` ở tất cả 12–14 cảnh dù phần lớn cảnh không cần góp ý.
- **Thiếu điều hướng qua lại giữa nhiều video chờ duyệt:** Nhãn `còn N việc chờ` chỉ là văn bản tĩnh, không có nút trước/sau để lướt qua các video chờ duyệt trước khi quyết định.
- **Màn duyệt ảnh (`image_review`) thiếu tóm tắt & lọc nhanh:** Chưa có dòng đếm số ảnh lỗi / số ảnh đang đánh dấu vẽ lại, chưa có lọc `Chỉ xem ảnh cần sửa`, và nút footer `Vẽ lại các cảnh đã đánh dấu` chưa báo con số `(N)`.

### 2.6. Ngăn Cài đặt (`#vid-settings`) & khả năng bảo trì

- **Ngăn Cài đặt xếp dọc dài không có tab (`video.js:249–289`):** Kết nối (14–16 dòng) + Dung lượng + Giọng đọc (slider tốc độ/cao độ/biểu cảm + form Nhái giọng) xếp chồng thành một cột dài, khó nhảy nhanh tới phần cần chỉnh (dù `style.css:547` đã có sẵn mẫu `.drawer-tabs`).
- **Gợi ý `.env` trong `#vid-config` hiển thị chữ thường phẳng:** Các tên biến môi trường và lệnh terminal không được bọc `<code>`, khó quét khi cần cấu hình.

---

## 3. Định hướng thiết kế nâng cấp

Giữ trọn vẹn triết lý **"Bàn dựng phim"** (`docs/dashboard-ui.md`):
- **Bảng màu & chất liệu:** Bề mặt phẳng xám than (`--bg`, `--card-bg`, `--panel`), viền mảnh đều 4 cạnh (`--card-border`), chỉ một màu nhấn `--accent` (nút hành động chính toàn màn hình) và `--accent-ink` / `--accent-tint` (trạng thái chọn, số liệu nổi bật, CTA cấp hai). Hỗ trợ chuẩn cả `dark` và `light`.
- **Chữ & số:** `Be Vietnam Pro` cho chữ, `JetBrains Mono` + `tabular-nums` cho mọi con số, bộ đếm, timecode, ngày tháng, thời lượng. Không chữ `< 12px`.
- **Không gian & mật độ:** Loại bỏ thành phần cấu hình tĩnh khỏi luồng chính, ưu tiên không gian cho 3 việc CEO làm hằng ngày: **(1) Xem cái gì cần duyệt/xử lý**, **(2) Theo dõi video đang chạy**, **(3) Tạo video mới & quản lý kho video**.

### Sơ đồ bố cục trang chính (sau nâng cấp)

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ [Toolbar gọn]  [+ Video giải thích (accent)]  [+ Phim dài tập]             │
│                                  [● 11/14 dịch vụ] [Model] [⚙ Cài đặt]    │
├──────────────┬──────────────┬──────────────┬───────────────────────────────┤
│ Cần xử lý    │ Đang chạy    │ Đã duyệt/đăng│ Tổng video                    │
│     1        │   0 (rảnh)   │      4       │   14 (9 đã dừng)              │
├──────────────┴──────────────┴──────────────┴───────────────────────────────┤
│ Cần bạn xử lý (1)  — chỉ hiện khi có video chờ duyệt hoặc lỗi              │
│ [● Chờ xem video]  Barca hạ Man City 2-1... · Phim phong cách · 12p [Xem]  │
├────────────────────────────────────────────────────────────────────────────┤
│ Hàng đợi xử lý — chỉ hiện khi đang chạy / xếp hàng / tạm dừng              │
│ [▶] Tên video · Dựng phim (cảnh 5/12)  [======----] 42%  ~14:30  [Tạm dừng]│
├────────────────────────────────────────────────────────────────────────────┤
│ Video                                        [Lưới | Danh sách] [Sắp xếp ▾]│
│ [Tất cả 14] [Chờ duyệt 1] [Đã duyệt 4] ...   [✓ Ẩn đã dừng] [Kiểu ▾] [Tìm]│
│ ┌────────────────────────────────────┐ ┌─────────────────────────────────┐ │
│ │┌─────┐ Barca hạ Man City 2-1: Đã   │ │┌─────┐ Haaland ghi bàn, vì sao  │ │
│ ││9:16 │ đủ gọi là ứng viên vô địch? │ ││9:16 │ Man City vẫn thua...     │ │
│ ││ảnh  │ Engineering Briefing · 1–2m │ ││ảnh  │ Chalkboard · 1–2m · 09/12│ │
│ ││trọn │ ▬▬▬▬▬▬▬○ Bước 6/7 · Xem lại │ ││trọn │ ● Đã duyệt · 09/12       │ │
│ ││khung│ [Xem video] [Chi tiết] [⋯]  │ ││khung│ [Chi tiết] [Chia sẻ] [⋯] │ │
│ │└─────┘                             │ │└─────┘                          │ │
│ └────────────────────────────────────┘ └─────────────────────────────────┘ │
├────────────────────────────────────────────────────────────────────────────┤
│ Hiệu quả video đã đăng (ẩn khi chưa nối & chưa đăng)                       │
│ Các bộ phim dài tập (ẩn khi chưa có series)                                │
└────────────────────────────────────────────────────────────────────────────┘
   → Bấm "Chi tiết": mở Ngăn chi tiết bên phải (680px, 4 tab), KHÔNG nhảy lưới
   → Bấm "Video giải thích" / "Phim dài tập": mở Hộp thoại/Ngăn tạo video gọn
   → Bấm "Cài đặt" / "Model" / "11/14 dịch vụ": mở Ngăn cài đặt 4 tab
```

---

## 4. Đề xuất khắc phục & nâng cấp chi tiết (7 gói triển khai)

### Gói 1 — Tách `video.css` cô lập hoàn toàn & vá các bug CSS/A11y tồn đọng

1. **Tạo file mới `src/dashboard/public/video.css`** và nhúng vào `src/dashboard/public/video.html` ngay sau `style.css`:
   ```html
   <link rel="stylesheet" href="style.css" />
   <link rel="stylesheet" href="video.css" />
   ```
   - Mọi quy tắc nâng cấp giao diện Auto Video viết tập trung, sạch sẽ trong `video.css` (dùng tiền tố `.vid-*` và phạm vi `#view-video`, `#vid-review`, `#vid-settings`, `#vid-detail`, `#vid-create-modal`).
   - **Không chỉnh sửa `style.css`** để bảo đảm 100% không tác động sang các tab Công ty AI, SEO, Luồng, Xu hướng, FbPredict, Nguồn GitHub.
2. **Vá 6 lỗi thực tế từ mục 2.1:**
   - **B1 (Header Màn duyệt):** Trong `renderReview()`, đặt `<span class="vid-rv-meta" data-rv-slot="meta">` là flex container gọn có `margin-left: auto; display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap;` (desktop), còn trên mobile `≤ 720px` đặt `order: 4; flex: 1 1 100%; margin-left: 0;` — không phụ thuộc selector con trực tiếp `.vid-rv-left + .btn-square`.
   - **B2 (Theme sáng trong `.vid-rv-player`):** Tách phần khối phân tích (`aiLook`, `filmReview`, `usage`, `aiFix`) ra khỏi khung đen `.vid-rv-player` (đưa sang tab bên cột phải ở Gói 5). Khung đen `.vid-rv-player` chỉ giữ `<video>`, `.vid-monitor-bar` (timecode) và nút "Ghi chú tại giây đang xem" — chữ và nút trong khung monitor dùng biến màu cố định tương phản cao cho cả hai theme.
   - **B3 (Phân biệt màu 3 AI trong `.vid-turn`):** Giữ viền đều 4 cạnh (`1px solid var(--card-border)`, đúng chuẩn Unslop không viền một bên), thêm chấm màu `6px` trước tên AI qua `.vid-turn b::before` dùng đúng 3 biến có sẵn `--eng-claude`, `--eng-gemini`, `--eng-muse`.
   - **B4 (Menu "Thêm" `.vid-menu`):**
     - Đặt `.vid-menu-list { left: auto; right: 0; }` (trên mobile `≤ 640px` cho phép căn phù hợp để không tràn cạnh trái).
     - Thay icon nút mở menu từ `ico("download")` sang nhãn gọn `Thao tác` + `ico("chev-down")` (hoặc icon `chev-down` / `settings` đã có trong `common.js`).
     - Thêm listener toàn cục trong `video.js`: khi click bất kỳ đâu ngoài `.vid-menu[open]`, hoặc ngay sau khi click một nút/link trong `.vid-menu-list`, tự đóng tất cả `.vid-menu[open]`.
   - **B5 (Tiếp cận bàn phím):** Đổi phần tử bấm mở chi tiết hoặc gắn `role="button" tabindex="0"` kèm xử lý `keydown` (`Enter` / `Space`) cho `.vid-cover` và `.vid-title`.
   - **B6 (Click handler):** Trong `video.js:2226`, chỉ gán `btn.disabled = true` khi `btn.tagName === "BUTTON"` và hành động là gọi API (không disable các action đổi UI cục bộ như `vid-toggle`, `vid-filter`, `vid-view-mode`, `vid-rv-tab`, `vid-settings`, `vid-create`, `vid-seek`, `vid-mark-time`).
   - **B7 (Mobile topbar):** Trong `video.css` thêm `@media (max-width: 720px) { .topbar-sub { display: none; } }` đồng bộ với `trends.css` và `fbpredict.css`.

---

### Gói 2 — Thanh thao tác đầu trang, Dải 4 ô số (KPI Strip) & Khối Việc cần làm sắc nét

1. **Thanh thao tác đầu trang (`.vid-toolbar`):**
   - Bố cục 1 hàng gọn kiểu status bar:
     - Trái: Nút chính `+ Video giải thích` (`.btn-primary`), nút phụ `+ Phim dài tập` (`.btn`).
     - Phải (`margin-left: auto`):
       - Nút pill sức khoẻ dịch vụ `#vid-health` (viền mỏng `--card-border`, chấm xanh/hổ phách, chữ `11/14 dịch vụ` hoặc `2 chưa nối`), bấm mở Ngăn cài đặt tab `Kết nối`.
       - Nút gọn `Model` (hiện số model đang bật, ví dụ `Model (6)`), bấm mở Ngăn cài đặt tab `Model đang dùng`.
       - Nút `Cài đặt` (`ico("settings")`).
   - **Gỡ `<details id="vid-models">` khỏi màn hình chính** (chuyển nội dung bảng sang Ngăn Cài đặt — Gói 6).
2. **Dải 4 ô số nhanh (`.vid-kpis`, `grid-template-columns: repeat(4, minmax(0, 1fr))`, mobile 2×2):**
   Đồng nhất kiểu thiết kế với `.tr-kpis` ở `/trends`:
   - **Ô 1 — Cần xử lý:** số video ở `script_review | image_review | final_review | failed` (số `--accent-ink` khi > 0, `--red-soft` nếu có lỗi); dòng phụ ghi rõ ví dụ `1 chờ xem · 0 lỗi`. Bấm → lọc `review` (hoặc `failed` nếu chỉ có lỗi) và cuộn tới `#vid-todo`.
   - **Ô 2 — Đang chạy:** số video đang chạy + xếp hàng + tạm dừng; dòng phụ hiển thị tên ngắn video đang chạy và tiến độ (`Cảnh 4/12`) hoặc `Máy đang rảnh`. Bấm → lọc `running`.
   - **Ô 3 — Sẵn sàng / Đã đăng:** tổng `approved + published`; dòng phụ ghi `X đã duyệt · Y đã đăng`. Bấm → lọc `approved` hoặc `published`.
   - **Ô 4 — Kho video:** tổng số video; dòng phụ ghi `X đã dừng` (nếu có). Bấm → lọc `all` (hiện tất cả kể cả đã dừng).
3. **Khối "Cần bạn xử lý" (`#vid-todo`):**
   - Dùng đường viền nhấn nhẹ `color-mix(in srgb, var(--accent) 45%, var(--card-border))` cho khung ngoài để tách biệt rõ vùng cần hành động khỏi danh sách lưu trữ.
   - Nút hành động trên từng dòng (`.vid-todo-item .btn-todo-cta`) dùng nền `--accent-tint`, viền `--accent-ink`, chữ `--accent-ink` (nổi bật rõ ràng mà không tranh chấp solid `--accent` với nút `+ Video giải thích`); riêng mục `failed` giữ viền đỏ dịu `color-mix(in srgb, var(--red) 45%, var(--card-border))`.
   - Dòng phụ mỗi mục bổ sung kiểu dựng (`Phim phong cách` / `AI phối hợp` / `LumReels`) để nắm ngay ngữ cảnh trước khi bấm mở.
4. **Hàng đợi xử lý (`#vid-queue-panel`):**
   - Đặt ngay sau `#vid-todo` (ẩn khi rỗng).
   - Với video đang chạy (`d.running === j.id`): hiển thị nổi bật hơn các video chờ lượt, kèm **thanh tiến trình mỏng 4px** tính theo `work.done / work.total` (nếu có) hoặc tỉ lệ vị trí bước trong `job.flow`, và dòng phase/ETA dùng font `--mono`.

---

### Gói 3 — Nâng cấp Lưới thẻ Video (đúng tỷ lệ 9:16), Bộ lọc thông minh & Ngăn Chi tiết

1. **Thiết kế lại thẻ Video gọn — đẹp — hết 70% viền đen (`.vid-job`):**
   - Chuyển lưới thẻ sang **thẻ ngang 2 vùng (`poster` bên trái + `thông tin` bên phải)**:
     - Lưới desktop: `grid-template-columns: repeat(auto-fill, minmax(400px, 1fr)); gap: 14px;` (2 cột trên 1280px, 3 cột trên 1440px+, 1 cột trên mobile).
     - **Khung ảnh bìa bên trái (`.vid-cover`):**
       - Với video dọc `short` (9:16 — 100% kho hiện tại): `width: 96px; aspect-ratio: 9 / 16;` (`object-fit: cover; object-position: center;` — **lấp đầy 100% khung ảnh, không còn dải đen hai bên**, hiển thị trọn vẹn poster dựng phim!).
       - Với video `square` (1:1): `width: 112px; aspect-ratio: 1 / 1; object-fit: cover;`.
       - Với video `long` (16:9): `width: 148px; aspect-ratio: 16 / 9; object-fit: cover;` (căn giữa theo chiều dọc hoặc `align-self: stretch` trong vùng trái).
       - Khi chưa có ảnh: nền `--panel` với icon `ico("clapper")` + nhãn bước ngắn ở giữa.
       - **Bỏ `.vid-cover-badge` đè lên góc ảnh** (để poster sạch sẽ, không bị che chữ trên thumbnail nhỏ; thay vào đó đưa badge trạng thái lên dòng đầu tiên của cột thông tin bên phải).
     - **Cột thông tin bên phải (`.vid-tile-info`):**
       - **Hàng 1 (Header trạng thái):** Badge trạng thái `.qstate` + ngày tạo (`09/12`, font `--mono`, đẩy sát phải) + chấm/nhãn phụ ngắn nếu có (`Có link chia sẻ` / `Đã có SEO` / `N cảnh lỗi`).
       - **Hàng 2 (Tiêu đề):** `.vid-title` cỡ `14px`, `font-weight: 600`, giới hạn **tối đa 2 dòng** (`-webkit-line-clamp: 2`), `title` mang tiêu đề đầy đủ khi hover.
       - **Hàng 3 (Metadata phẳng — thay rừng `.vid-chip`):** Một dòng chữ gọn cỡ `12px` màu `--text-dim`, phân cách bằng `·`:
         `Phim phong cách · Chalkboard · 9:16 · 1–2 phút` (tên phong cách cắt gọn có `text-overflow: ellipsis` nếu quá dài, không wrap thành 3 hàng chip).
       - **Hàng 4 (Tiến độ):**
         - Chỉ hiện thanh `.vid-steps` + dòng trạng thái ngắn khi video **chưa xong** (đang chạy, xếp hàng, chờ duyệt, tạm dừng, lỗi). Với video `approved`, `published`, `stopped` không cần thanh tiến độ 7–10 đoạn gây nặng thẻ.
       - **Hàng 5 (Hành động dính đáy thẻ `margin-top: auto`):**
         - Nếu video chờ duyệt (`VID_REVIEWABLE`): nút nổi bật `.btn-review-cta` (`Xem video` / `Duyệt kịch bản` / `Duyệt ảnh`).
         - Nếu video lỗi: nút `Xử lý lỗi` (mở Ngăn chi tiết ở mục lỗi) + nút `Chạy lại`.
         - Nút `Chi tiết` (mở Ngăn chi tiết bên phải).
         - Nếu `approved`/`published` và đã cấu hình chia sẻ: nút nhanh `Chia sẻ` (mở thẳng tab `Xuất bản & Chia sẻ` trong Ngăn chi tiết).
         - Menu gọn `Thao tác ▾` chứa tải MP4 / Kịch bản / Giọng / Phụ đề / Nội dung đăng / Đăng nhanh / Huỷ / Xoá.
2. **Chế độ xem `Danh sách gọn` (`.vid-cards.is-list`):**
   - Nút chuyển 2 chế độ (`Lưới` / `Danh sách`) đặt ở góc phải tiêu đề panel "Video".
   - Chế độ danh sách hiển thị mỗi video trên **1 hàng gọn** (`ảnh nhỏ 36×64 | tiêu đề + phong cách | badge trạng thái | ngày | nút hành động chính + Chi tiết + Thao tác`), rất thuận tiện khi kho lên 30–100 video.
3. **Thanh lọc & sắp xếp thông minh (`.vid-filter`), lưu vào `localStorage` (`vid-prefs-v1`):**
   - Hàng 1: Các chip trạng thái kèm bộ đếm (giữ nguyên bộ `VID_FILTERS`), cộng nút toggle **`Ẩn đã dừng`** (mặc định: tự bật nếu đang có ít nhất 1 video khác `stopped` và chưa có thiết lập cũ trong `localStorage`, giúp màn hình không bị 9 video `Đã dừng` làm loãng ngay lần đầu mở; luôn hiện rõ chip `Đã dừng (9)` để bấm xem lại chỉ bằng 1 click).
   - Hàng 2 (hoặc gộp phải trên màn rộng):
     - Ô tìm kiếm `#vid-search` (debounce 150 ms, tìm theo tiêu đề, chủ đề, **và tên phong cách** `job.styled?.name`).
     - Select lọc kiểu dựng: `Mọi kiểu dựng` · `Phim phong cách` · `AI phối hợp` · `LumReels`.
     - Select sắp xếp: `Cần xử lý trước` (mặc định) · `Mới cập nhật` · `Mới tạo` · `Tên A→Z`.
   - Khi lọc có điều kiện đang bật (khác mặc định), hiển thị thêm dòng nhỏ `Đang hiện X/Y video` + nút `Đặt lại bộ lọc`.
4. **Ngăn Chi tiết video bên phải (`#vid-detail`, thay cho `.vid-job.open` bung toàn lưới):**
   - Mở khi bấm "Chi tiết" (hoặc link `/video?job=<id>` cho video không ở trạng thái chờ duyệt).
   - Là drawer rộng `min(720px, 100vw)` (nhớ focus, `Esc` đóng được, dùng chung tầng chồng `z-index: 60` với ngăn Cài đặt, không gây layout shift cho lưới thẻ!).
   - Phần đầu drawer: Badge trạng thái, tiêu đề, thông số ngắn (kiểu dựng, tỷ lệ, thời lượng, ngày tạo), các nút nhanh (tải MP4, Chạy lại / Tạm dừng / Huỷ / Xoá, hoặc mở Màn duyệt nếu đang chờ duyệt).
   - **4 tab con bên trong drawer** (chỉ hiện tab nào có dữ liệu):
     1. `Tổng quan`: Trình phát `<video>` + ảnh bìa (nếu có `output`), lỗi + cảnh lỗi + nút `Chạy lại từ bước…` (nếu `failed`), thanh bước đầy đủ có nhãn, bảng Thiết lập (`jobSettings`), Token Claude (`usageBlock`).
     2. `Xuất bản & Chia sẻ`: Khối `Chia sẻ đường dẫn` + `Highlight` (tự động mở và gọi `fillShare` khi vào tab này, không cần bấm mở `<details>` thêm một lần), khối `Gói xuất bản` (`renderVidSeo`), khối `Đăng` (`publishBlock`).
     3. `Kịch bản & AI`: Kịch bản (`renderScript`), trạng thái phối hợp (`collabStatus`), bản nghiên cứu (`lazyBlock`), bàn luận giữa các AI (`lazyBlock`), Gemini xem phim (`filmReviewBlock`).
     4. `Nhật ký & Thời gian`: Thanh thời gian từng bước (`stageTimesBlock`) và khung nhật ký live (`[data-live="log"]`) luôn mở, tự cuộn cuối khi video đang chạy.
   - **Lưu ý cập nhật live:** Khi drawer đang mở cho `job.id`, các cập nhật SSE của `job.progress` / `phase` / `work` vá trực tiếp vào `[data-live="log"]` và `[data-live="status"]` trong drawer mà không đóng drawer hay mất chữ người dùng đang gõ (dùng cơ chế giữ `[data-k]` tương tự `patchReviewSlot`).

---

### Gói 4 — Hộp thoại Tạo Video gọn, phân nhóm rõ & bớt tường văn bản

1. **Chuyển `#vid-create` thành hộp thoại căn giữa (`role="dialog"`, rộng `min(760px, 94vw)`, cao tối đa `90vh`, đầu và chân dính cố định, thân cuộn được):**
   - Không còn đẩy toàn bộ danh sách video tụt xuống dưới khi bấm tạo mới.
   - Đầu hộp thoại: Tab chuyển ngay giữa **`Video giải thích`** và **`Phim AI dài tập`** + nút đóng `×` (`Esc` đóng được, dữ liệu đã gõ vẫn tự lưu vào `sessionStorage` qua `saveDrafts()`).
   - Chân hộp thoại dính đáy:
     - Trái: Bộ đếm động số chủ đề đã nhập (ví dụ `2 video sẽ xếp hàng · tối đa 20`) và tóm tắt thiết lập hiện tại (`Phim phong cách · 9:16 · 1–2 phút`).
     - Phải: Nút `Đóng` + nút chính `Xếp vào hàng đợi` (hoặc `Xếp N video vào hàng đợi`).
2. **Tái cấu trúc nội dung form `Video giải thích` thành 3 nhóm nhẹ, giảm mật độ chữ:**
   - **Nhóm 1 — Chủ đề & Kiểu dựng:**
     - `#vid-topic` (có dòng đếm số dòng ngay góc phải label).
     - 3 thẻ `.vid-engine-pick` cải tiến: trạng thái `.on` dùng `border-color: var(--accent-ink); background: var(--accent-tint);` kèm dấu chọn gọn (không dùng viền trắng gắt `var(--text)`).
     - Di chuyển đoạn giải thích luồng dài (`#vid-collab`, dòng giải thích cuối của `#vid-styled`) thành một dòng tóm tắt 1 dòng + `<details class="vid-hint-more"><summary>Xem luồng chạy & lưu ý</summary>…</details>`.
   - **Nhóm 2 — Phong cách & Định dạng (lưới 2 cột cân đối):**
     - Khi `styled`: chọn phong cách (`#vid-style`) kèm tóm tắt ngắn 2 dòng; hai checkbox `#vid-auto-approve` và `#vid-source-photos` viết gọn tiêu đề đậm 1 dòng + dòng phụ ngắn 1 dòng màu `--text-dim` (phần cảnh báo bản quyền dài thu gọn vào nút/chi tiết hoặc câu ngắn sắc sảo).
     - Hàng lưới 2 cột đều nhau: `Tỷ lệ khung hình` + `Thời lượng`, `Đối tượng` + `Kiểu mở đầu`, `Giọng đọc` (kèm nút nghe thử) + `Nhạc nền` (ẩn với `styled`).
   - **Nhóm 3 — Tuỳ chọn thêm (`<details class="vid-more">`):**
     - Giữ nguyên các ô (`#vid-music-mood`, `#vid-sources`, `#vid-ref-file`, `#vid-notes`).
     - Hiện badge nhỏ trên `<summary>` nếu bên trong đang có dữ liệu (ví dụ `Tuỳ chọn thêm · có tài liệu nguồn`) và **tự động mở sẵn** khi nhận handoff từ tab Xu hướng (`applyTrendHandoff()`), để người dùng thấy ngay tài liệu nguồn đã được điền!

---

### Gói 5 — Tối ưu Màn duyệt toàn màn hình (`.vid-review`)

1. **Khung cuộn độc lập theo cột trên desktop (`> 1100px`):**
   - Đặt `.vid-rv-body { overflow: hidden; display: flex; flex-direction: column; }` trên desktop (`> 1100px`), còn `.vid-rv-grid` chiếm `flex: 1; min-height: 0; height: 100%;` và mỗi cột con (`.vid-rv-player-col`, `.vid-rv-main`, `.vid-rv-side`) có `overflow-y: auto; min-height: 0; padding-right: 4px;`.
   - Trên màn nhỏ (`≤ 1100px`), tự động quay lại cuộn 1 cột như bình thường.
   - Ở `final_review` khung dọc `short`: đổi lưới thành `minmax(280px, 340px) minmax(0, 1.15fr) minmax(300px, 380px)` để vừa vặn trên cả màn hình 1280px mà không tràn ngang.
2. **Tách cột phải thành Tab con (`.vid-rv-tabs`) & làm sạch cột Monitor:**
   - **Trong `final_review`:**
     - **Cột trái (Monitor):** CHỈ chứa `<video id="vid-rv-player">`, thanh `.vid-monitor-bar` (timecode `--mono` + tổng thời lượng + fps), nút `Ghi chú tại giây đang xem`, và 1 dòng tóm tắt nhanh kết quả kiểm tra (`Gemini: 2 vòng sửa, sạch · -14.1 LUFS` hoặc `rea-video: 18% AI`). Nhờ đó màn hình video luôn sạch và nằm gọn 100% trong khung nhìn!
     - **Cột giữa (Kịch bản theo cảnh):** Danh sách cảnh có nút nhảy giây `[00:12]`.
       - **Tự động tô sáng cảnh đang phát (`.vid-rv-scene.is-playing`):** Trong listener `timeupdate` (`video.js:1456`), so `player.currentTime` với `data-from` / `data-to` của từng cảnh để đánh dấu cảnh đang phát bằng viền `--accent-ink` (thêm công tắc nhỏ `Theo dõi cảnh` để tự cuộn mượt nếu muốn).
       - **Thu gọn ô góp ý từng cảnh:** Mỗi cảnh mặc định chỉ hiện nút nhỏ `Góp ý` (icon `pencil`) ở góc phải tiêu đề cảnh; bấm vào (hoặc khi ô đã có nội dung) mới mở `<input data-k="sfb-i">`. Giúp chiều cao danh sách cảnh gọn đi ~35–40%, đọc lời thoại cực kỳ thoáng!
     - **Cột phải (`.vid-rv-side`, có 3 tab con giữ trạng thái qua `state.rvTab`):**
       - Tab 1 — **`Góp ý & Kiểm tra`** (mặc định): Ô `Góp ý chung` đặt **ngay trên cùng** (không bao giờ bị đẩy xuống đáy nữa!), theo sau là `filmReviewBlock`, `aiLookBlock`, `aiFixBlock`, `usageBlock`, và ghi chú Claude.
       - Tab 2 — **`Xuất bản & Chia sẻ`**: Ảnh bìa thu gọn, `shareBlock` (nếu có), `renderVidSeo`, `publishBlock`. Hiện chấm/nhãn nhỏ trên tab nếu đã có gói SEO hoặc chưa lưu.
       - *(Lưu ý kỹ thuật: render cả 2 panel tab trong DOM và ẩn/hiện bằng `[hidden]` thay vì huỷ DOM khi đổi tab, để mọi input `[data-k]` — như Góp ý chung, tiêu đề SEO, chọn kênh đăng — luôn được giữ nguyên giá trị và đọc được khi bấm nút ở footer!)*
   - **Trong `script_review`:**
     - Cột trái: Tiêu đề + tóm tắt nhanh (`N cảnh · X từ · ≈ MM:SS`) + danh sách cảnh (áp dụng cùng kiểu nút mở ô góp ý từng cảnh như trên).
     - Cột phải (2 tab, giữ DOM bằng `[hidden]`):
       - Tab 1 — **`Góp ý & Phong cách`**: Ô `Góp ý chung` ở trên cùng + `collabStatus` + `filmStyleBlock` + `scriptIssues` + `scriptNotes` + chỉnh nhạc nền.
       - Tab 2 — **`Nghiên cứu & Token`**: `lazyBlock("research")` (tự mở khi chọn tab) + `usageBlock`.
   - **Trong `image_review`:**
     - Thêm thanh tóm tắt đầu màn (`.vid-img-bar`): `N ảnh · X cảnh báo chữ/lệch · Y cảnh đánh dấu vẽ lại` + nút toggle `Chỉ xem ảnh cần sửa` + nút `Bỏ đánh dấu tất cả`.
     - Khi thay đổi checkbox `redo-i`, cập nhật động nhãn nút footer thành `Vẽ lại các cảnh đã đánh dấu (Y)`.
3. **Header & Footer Màn duyệt thông minh hơn:**
   - Trên header: thay dòng tĩnh `còn N việc chờ` bằng bộ điều hướng gọn `‹  1 / N chờ  ›` (dùng `ico("chev-left")`, `ico("chev-right")`), cho phép chuyển xem trước/sau giữa các video chờ duyệt (nhắc xác nhận nhẹ nếu có góp ý chưa gửi, hoặc lưu tạm).
   - Trên footer: hiển thị bộ đếm động số góp ý cảnh (`+3 góp ý cảnh`) cạnh nút `Yêu cầu sửa` / `Sửa bản dựng` khi người dùng nhập góp ý; giữ nguyên toàn bộ phím tắt `⌘↵`, `Shift+⌘↵`, `Space`, `J`, `K`, `Esc`.

---

### Gói 6 — Tổ chức Ngăn Cài đặt (`#vid-settings`) thành 4 tab gọn

1. Chuyển `#vid-settings` dùng thanh `.drawer-tabs` ngay dưới `.drawer-head`:
   - **Tab 1 — `Kết nối`:** Danh sách dịch vụ (`#vid-config`), nhóm gọn thành 2 mục `Đang bật (X)` và `Chưa nối / Để sau (Y)` (hoặc lọc nhanh), tự động bọc các tên biến `.env` (`[A-Z][A-Z0-9_]{3,}`) và lệnh `npm run ...` trong thẻ `<code>` để dễ đọc và copy.
   - **Tab 2 — `Model đang dùng`:** Di chuyển toàn bộ bảng `#vid-models` từ màn hình chính vào đây, giữ nguyên nhóm theo chặng, hiển thị gọn gàng, cuộn ngang mượt.
   - **Tab 3 — `Giọng đọc`:** Bộ chọn giọng, nghe thử, 3 thanh trượt tốc độ/cao độ/biểu cảm sắp gọn dạng lưới, và khối `Nhái giọng của bạn`.
   - **Tab 4 — `Dung lượng`:** Khối xem trước & dọn file trung gian (`#vid-cleanup`).
2. Các nút ngoài màn hình chính (`#vid-health`, nút `Model`, nút `Cài đặt`) mở thẳng đúng tab tương ứng của Ngăn Cài đặt.

---

### Gói 7 — Tối ưu chi tiết trải nghiệm nhỏ (micro-UX) & giữ sạch mã

- **Debounce ô tìm kiếm:** Gắn `debounce(..., 150)` (có sẵn ở `common.js:48`) cho `#vid-search` để không gọi `renderVideo()` liên tục từng phím gõ khi kho video lớn.
- **Đảm bảo hợp đồng & test hiện có:**
  - Giữ nguyên `esc(st.runnerUp.name)` và `esc(st.runnerUp.why)` trong `src/dashboard/public/video.js` (bắt buộc cho `test/videoHardening.test.ts:451–453`).
  - Giữ nguyên `localStorage` khoá `vid-from-trend` (handoff từ `/trends`) và `vid-form` (lựa chọn biểu mẫu), `sessionStorage` khoá `vid-drafts` (nháp đang gõ).
  - Giữ nguyên deep-link `/video?job=<id>` (video chờ duyệt mở Màn duyệt; video khác mở Ngăn Chi tiết mới).
  - Giữ nguyên `#vid-engine` ẩn và toàn bộ `id` / `data-k` hiện có của các input form để không làm lệch `FORM_KEYS` và `DRAFT_KEYS`.

---

## 5. Ranh giới tệp cần sửa & tệp KHÔNG được đụng

| Tệp | Hành động | Ghi chú |
|---|---|---|
| `src/dashboard/public/video.css` | **Tạo mới** | Toàn bộ CSS nâng cấp của riêng trang Auto Video |
| `src/dashboard/public/video.html` | **Sửa nhỏ** | Thêm `<link rel="stylesheet" href="video.css" />` sau `style.css` |
| `src/dashboard/public/video.js` | **Sửa** | Cập nhật render, drawer chi tiết, modal tạo video, tab màn duyệt & cài đặt, lọc/sắp xếp, sửa bug nhỏ |
| `docs/dashboard-ui.md` | **Cập nhật sau cùng** | Thêm 1 đoạn ngắn mô tả `video.css`, Ngăn chi tiết, tab trong Màn duyệt/Cài đặt |
| `src/dashboard/public/style.css` | **KHÔNG ĐỤNG** | Dùng chung cho 7 trang; mọi override của `/video` nằm trong `video.css` |
| `src/dashboard/public/common.js` | **KHÔNG ĐỤNG** | Đã có đủ toàn bộ icon Lucide cần thiết (`plus`, `settings`, `x`, `play`, `pause`, `chev-left`, `chev-right`, `chev-down`, `pencil`, `search`, `download`, `check`, `alert`, `clapper`, `pin`, `volume`, `refresh`, `copy`, `external`…) |
| `src/dashboard/public/{index,seo,trends,fbpredict,flows,github}.*` | **KHÔNG ĐỤNG** | Yêu cầu rõ: không đụng các tab khác |
| `src/integrations/video/*`, `src/dashboard/server.ts` | **KHÔNG ĐỤNG** | Mọi nâng cấp đều thuần phía giao diện từ dữ liệu `/api/video` đang có |

---

## 6. Lộ trình triển khai cho AI thực thi

Triển khai tuần tự 5 bước; hoàn thành và tự kiểm tiêu chí xong của từng bước trước khi sang bước kế tiếp:

### Bước 1 — Tạo `video.css`, nối vào `video.html` và vá các bug CSS/A11y (Gói 1)
- Tạo `src/dashboard/public/video.css`, thêm `<link rel="stylesheet" href="video.css" />` vào `video.html`.
- Vá B1–B7: header Màn duyệt `[data-rv-slot="meta"]`, chấm màu AI ở `.vid-turn`, menu `.vid-menu` neo phải + tự đóng khi click ngoài, ẩn `.topbar-sub` trên mobile `≤ 720px`, sửa handler click `disabled`, thêm `role="button" tabindex="0"` + `keydown` cho phần tử bấm.
- **Tiêu chí xong:** `node --check src/dashboard/public/video.js` qua; không có file nào ngoài 3 file của `/video` bị sửa.

### Bước 2 — Tái cấu trúc đầu trang & Ngăn Cài đặt 4 tab (Gói 2 + Gói 6)
- Xây dựng thanh thao tác gọn (`.vid-toolbar`), dải 4 ô KPI (`.vid-kpis`), nâng cấp `#vid-todo` (CTA rõ ràng, hiển thị kiểu dựng) và `#vid-queue-panel` (thanh tiến trình mỏng).
- Chuyển `#vid-models` từ màn hình chính vào tab `Model đang dùng` của Ngăn Cài đặt; tách Ngăn Cài đặt thành 4 tab (`Kết nối`, `Model đang dùng`, `Giọng đọc`, `Dung lượng`), highlight tên biến `.env` bằng `<code>`.
- **Tiêu chí xong:** Màn hình đầu trang không còn panel `#vid-models`; bấm từng ô KPI lọc đúng; bấm `11/14 dịch vụ` / `Model` / `Cài đặt` mở đúng tab tương ứng.

### Bước 3 — Nâng cấp Lưới thẻ Video 9:16, Bộ lọc thông minh & Ngăn Chi tiết (Gói 3)
- Chuyển thẻ `.vid-job` sang thẻ ngang tối ưu tỷ lệ `9:16` / `1:1` / `16:9` (không viền đen, bỏ lặp badge, tiêu đề clamp 2 dòng, metadata 1 dòng phẳng), bổ sung chế độ xem `Lưới` / `Danh sách`.
- Thêm toggle `Ẩn đã dừng`, lọc theo kiểu dựng, sắp xếp, tìm theo tên phong cách, debounce tìm kiếm 150 ms, lưu vào `localStorage` (`vid-prefs-v1`).
- Xây dựng Ngăn Chi tiết `#vid-detail` (4 tab con, cập nhật live log/status không mất chữ đang gõ, nối deep-link `/video?job=<id>`).
- **Tiêu chí xong:** Bấm "Chi tiết" mở ngăn bên phải không làm nhảy lưới thẻ; tải lại trang giữ nguyên bộ lọc & chế độ xem; toàn bộ nút tải, chia sẻ, highlight, SEO, đăng bài, chạy lại cảnh lỗi hoạt động đầy đủ trong ngăn chi tiết.

### Bước 4 — Chuyển Tạo Video sang hộp thoại gọn & Nâng cấp Màn duyệt (Gói 4 + Gói 5)
- Chuyển `#vid-create` sang hộp thoại căn giữa có tab `Video giải thích` / `Phim AI dài tập`, nút đóng `×`, bộ đếm số chủ đề ở chân dính đáy, rút gọn tường văn bản, tự mở `<details class="vid-more">` khi nhận handoff từ tab Xu hướng (`applyTrendHandoff`).
- Nâng cấp Màn duyệt `.vid-review`: cột cuộn độc lập trên desktop, làm sạch cột Monitor (khắc phục hoàn toàn lỗi tương phản chế độ sáng B2), chia tab cột phải bằng `[hidden]` để không mất giá trị `[data-k]`, tô sáng cảnh đang phát theo `timeupdate`, thu gọn ô góp ý từng cảnh sau nút `Góp ý`, bộ đếm cảnh góp ý / ảnh vẽ lại ở footer, điều hướng `‹ 1/N chờ ›` trên header, thanh lọc `Chỉ xem ảnh cần sửa` ở `image_review`.
- **Tiêu chí xong:** Duyệt thử đủ 3 chặng (`script_review`, `image_review`, `final_review`) giữ nguyên phím tắt `⌘↵`, `Space`, `J`/`K`, `Esc`, duyệt xong tự chuyển việc tiếp; đổi tab trong Màn duyệt không mất chữ đang gõ.

### Bước 5 — Kiểm thử tổng thể & cập nhật tài liệu
- Chạy kiểm tra cú pháp, kiểu và test tự động:
  ```bash
  node --check src/dashboard/public/video.js
  npx tsc -p . --noEmit
  npx vitest run test/videoHardening.test.ts
  ```
- Kiểm tra giao diện bằng Playwright (hoặc trình duyệt thật trên `http://localhost:4100/video`) ở đủ 4 khung hình/trạng thái:
  1. Desktop `1440×900` — chế độ tối (`dark`) và sáng (`light`)
  2. Laptop `1280×800` — kiểm tra Màn duyệt 3 cột `final_review` không tràn ngang
  3. Mobile `390×844` — kiểm tra nút `≥ 40px`, input `≥ 16px`, không tràn ngang
  4. Chạy `npx impeccable detect --json` trên DOM đã chụp (theo `docs/dashboard-ui.md:11`) để bảo đảm không sinh lỗi thiết kế mới (không emoji, không glow/gradient, không chữ `< 12px`, đủ tương phản).
- Cập nhật ngắn mục Auto Video trong `docs/dashboard-ui.md`.

---

## 7. Các điểm mặc định đề xuất (AI thực thi có thể áp dụng ngay nếu người dùng không đổi)

1. **Mặc định bật `Ẩn đã dừng`:** Khi chưa có tuỳ chọn cũ trong `localStorage` và kho có ít nhất 1 video khác `stopped`, mặc định bật `Ẩn đã dừng` (vẫn hiện chip `Đã dừng (N)` để bấm xem lại ngay). *Nếu người dùng muốn luôn thấy cả video đã dừng lúc mới mở, chỉ cần đổi giá trị khởi tạo `hideStopped: false`.*
2. **Chi tiết thẻ mở bằng Ngăn trượt bên phải (`#vid-detail`) thay vì bung inline:** Giúp lưới thẻ ổn định tuyệt đối và phân tab gọn gàng cho video đã xong / đang chạy / lỗi. Video chờ duyệt vẫn mở Màn duyệt toàn màn hình như cũ.
3. **Chuyển bảng `Model đang dùng` vào tab trong Ngăn Cài đặt:** Giải phóng màn hình chính và giữ 1 nút `Model (N)` truy cập 1-click ngay trên thanh công cụ đầu trang.
