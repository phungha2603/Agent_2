# PLAN1 — Đánh giá & Đề xuất nâng cấp Công ty AI (Giao diện & Vai trò / Playbook 16 vị trí)

> **Mục đích tài liệu**: Báo cáo đánh giá hiện trạng và lộ trình nâng cấp cụ thể cho **hệ thống Công ty AI** — gồm **Phần A (Giao diện & Frontend)** và **Phần B (Vai trò 16 vị trí, Playbook & cơ chế kiểm tra)** — viết dưới dạng đặc tả để một AI khác có thể đọc và triển khai trực tiếp mà không cần khảo sát lại từ đầu.
> **Ngày lập**: 2026-12-06
> **Phạm vi**: **CHỈ** hệ thống Công ty AI (`/` và `playbooks/`, `src/org/`, `src/verify/roleChecks.ts`). **KHÔNG** đụng đến các tab khác (Auto Content SEO, Auto Video, Luồng nghiệp vụ, Xu hướng, Nguồn GitHub).

---

# PHẦN A — ĐÁNH GIÁ & NÂNG CẤP GIAO DIỆN CÔNG TY AI

---

## 1. Phạm vi & Ràng buộc cứng (Bắt buộc tuân thủ khi triển khai)

1. **Cô lập phạm vi tuyệt đối**:
   - **Được sửa**: `src/dashboard/public/index.html`, `src/dashboard/public/app.js`, và file CSS mới tách riêng `src/dashboard/public/company.css` (nhúng sau `style.css` chỉ trong `index.html`).
   - **Không đụng**: `video.*`, `seo.*`, `trends.*`, `flows.*`, `github.*`, `src/integrations/*`, `src/dashboard/server.ts`.
   - **Hạn chế tối đa sửa `style.css` và `common.js`**: Vì 6 trang dùng chung `style.css` và `common.js`. Nếu cần thêm icon Lucide mới, chỉ bổ sung key vào `ICONS` trong `common.js` (không đổi icon/hàm cũ). Không xoá hay sửa selector đang dùng ở các trang khác trong `style.css`.
2. **Tuân thủ quy ước thiết kế của repo** (`AGENTS.md`, `docs/dashboard-ui.md`):
   - Hướng thị giác **"bàn dựng phim"** (Unslop + Impeccable): nền xám than (`--bg`, `--card-bg`, `--panel`), **một màu nhấn hổ phách** `--accent` (chữ nhấn dùng `--accent-ink` để đảm bảo tương phản ở cả dark & light theme).
   - Font: `Be Vietnam Pro` cho giao diện, `JetBrains Mono` (`--mono`) + `tabular-nums` cho số liệu, bộ đếm, mã `AG-xx`.
   - Icon chỉ qua `ico(name)` trong `common.js` (HTML tĩnh dùng `<span data-ico="…">`). **Cấm**: emoji làm icon, glow, gradient màu nền, viền dày một bên (`border-left` màu nổi), chữ in hoa giãn (`letter-spacing`), cỡ chữ `< 12px`.
   - Thuần HTML/CSS/JS (không React/Vue/Tailwind, không thêm bước build).
   - Chữ giao diện bằng **tiếng Việt**; tên biến, hàm, class CSS, commit bằng **tiếng Anh**.
   - **Không** đếm hay hiển thị token/chi phí của Claude/Gemini (đã gỡ 03/12/2026).
3. **Bảo toàn các năng lực đã làm tốt hiện tại**:
   - Cập nhật thời gian thực qua SSE (`/api/events?topic=company`) và tự đồng bộ lại khi reconnect (`resyncOpenViews`).
   - Không làm mất chữ đang gõ (kể cả bộ gõ tiếng Việt Telex/VNI `isComposing` / `compositionend`) và không làm mất vị trí cuộn khi SSE đẩy dữ liệu mới (`data-keep`, `data-dirty`, `prevSearch`, `actions.dataset.sig`).
   - Hộp thoại có `role="dialog"`, `aria-modal="true"`, giữ focus (`trapFocus`) và trả focus khi đóng (`releaseFocus`), hỗ trợ `prefers-reduced-motion`.
   - Deep-link từ thông báo điện thoại: `/?task=<id>` và `/?inbox=waiting`.
   - Cơ chế xác nhận cảnh báo đỏ (`approve-confirmed`) khi duyệt task có cảnh báo.

---

## 2. Đánh giá hiện trạng (Audit kèm bằng chứng mã nguồn)

### 2.1. Quá tải thanh công cụ phía trên màn hình (Above-the-fold Overload) & Trùng lặp thông tin

- **Hiện trạng (`index.html:15-113`)**: Trước khi tới vùng làm việc chính (`#org` hoặc các view), trang xếp chồng liên tiếp **7–8 dải ngang**:
  1. `.topbar` (dòng 15–36): `app-nav` (6 link) + `brand` (logo + tiêu đề + dòng mô tả dài) + `controls` (2 review badge + nút `approve-all` + cụm 3 nút `Tạm dừng / Dừng / Đặt lại` + nút `Dự án mới` + nút theme + trạng thái SSE). Trên laptop `1280px–1440px`, `.topbar` xuống 2–3 dòng và đang `position: sticky` (`style.css:754`), chiếm cố định **110–150px** chiều cao màn hình.
  2. `.composer` (dòng 38–59): bung mở mặc định khi chưa có plan hoặc khi bấm `Dự án mới`.
  3. `#done-banner` & `#agy-banner` (dòng 61–63).
  4. `.telemetry` (dòng 65, `app.js:255-296`): vòng tròn tiến độ + 6 ô KPI + 4 nút engine (`Claude`, `Gemini`, `Muse`, `Thư mục dự án`).
  5. `details.models-panel` (dòng 66): một dòng `<details>Model đang dùng</details>` lạc lõng nằm kẹp giữa `.telemetry` và `.steer-bar`.
  6. `.steer-bar` (dòng 68–74): thanh nhập "Chỉ thị cả đội" luôn hiển thị chiếm cả hàng ngang, kể cả khi CEO đang xem tab `Năng lực vị trí`, `Sản phẩm`, `Hội thoại AI` hay khi chưa có dự án chạy.
  7. `.viewbar` (dòng 76–96): 6 tab con + hàng `.filters` (4 nút lọc + ô tìm kiếm + nút `Đường nối: Tắt` + `focus-chip`).
  8. `.org-toolbar` (dòng 102–113): thanh chọn `Gọn / Chi tiết` + chú giải đường nối.
- **Tác động UX**:
  - Trên màn hình `1440×900` hoặc `1280×800`, phần chrome cố định chiếm **320–430px (~40–50% viewport)** trước khi thấy nhân sự đầu tiên.
  - **Thông tin "Chờ bạn duyệt" bị lặp ở 4 nơi cùng lúc**: `#review-badges` trên `.topbar` (`app.js:1155`), ô KPI `q-waiting_you` trong `.telemetry` (`app.js:279`), `#ceo-node` trên sơ đồ tổ chức (`app.js:734`), và nút `#approve-all-btn` trên `.topbar` (`app.js:304`).
  - Nút **"Sếp đề xuất cân tải"** bị lặp ở 2 nơi: cuối thẻ `AG-01` (`app.js:458`) và đầu `#flow-panel` (`app.js:935`).

### 2.2. Sơ đồ tổ chức (`#view-org`) — Thẻ bị ép chật & Thiếu thao tác nhanh ở chế độ Gọn

- **Bó hẹp chiều ngang trên laptop (`style.css:1107, 1130, 1133`)**:
  - `.org-layout` chia `minmax(0, 1fr)` và cột phải `minmax(340px, 420px)`. Ở màn `1440px`, vùng sơ đồ còn `~954px`.
  - Công ty hiện có **4 khối** (`eng`, `data`, `quality`, `product` — `roles.ts:57-63`), nên `--teams: 4` chia 4 cột với `gap: 20px` → mỗi cột khối rộng `~223px`.
  - Bên trong mỗi khối, `.team-members` có `padding-left: 26px` → thẻ nhân viên chỉ còn **`~197px`**.
  - Ở độ rộng `197px`, `.card-header` nhồi Avatar + Tên vai trò + Mã `AG-xx` + 4 nút công cụ (`gate`, `playbook`, `focus`, `0/1`) → tên vai trò bị cắt cụt, các công cụ chật chội. Khi chuyển sang chế độ `Chi tiết`, 4 cột giãn cao bất cân xứng.
- **Tầng trên quá nặng (`app.js:746-749`)**:
  - `#row-0` (`ceo-node`) và `#row-1` (`AG-01` + `Gemini auditor`) chiếm tới 2 tầng dọc tĩnh trước khi tới 4 khối làm việc chính, làm tăng nhu cầu cuộn dọc.
- **Chế độ `Gọn` (mặc định) thiếu thao tác (`style.css:1154-1159`)**:
  - Ẩn hoàn toàn `.card-footer` (`Chạy riêng khung này`, `Chỉ thị`) và `.queue` (`display: none`). Để gửi chỉ thị riêng hoặc xem hàng đợi của 1 nhân sự, người dùng buộc phải chuyển toàn bộ 16 thẻ sang `Chi tiết` (gây nhảy layout) hoặc bấm mở Drawer.
- **Cột phải (`org-side`) không thu gọn được & Nút duyệt kế hoạch bị chôn sâu**:
  - Không có nút thu gọn/mở rộng cột phải để cho sơ đồ 4 khối dùng trọn `100%` chiều rộng khi cần quan sát.
  - Trong `#plan-panel` (`app.js:896-925`), khi kế hoạch ở trạng thái `awaiting_approval`, khối `[data-part="plan-actions"]` (chứa cấu hình thư mục/GitHub và nút `Duyệt kế hoạch: giao việc`) nằm ở **cuối cùng** sau toàn bộ cây Epic/Subtask. Kế hoạch nhiều epic buộc CEO phải cuộn hết mới thấy nút duyệt.

### 2.3. Luồng duyệt (Hộp duyệt `#inbox` & Duyệt kế hoạch) — Chưa tối ưu cho quyết định tốc độ cao

- **Hai Drawer chồng lên nhau (`index.html:146-153`)**:
  - Khi CEO đang mở `#inbox` để duyệt và bấm "Chi tiết" trên một task, `#drawer` mở đè lên `#inbox` (cùng class `.drawer`, cùng vị trí bên phải, 2 `.backdrop` xếp chồng). Khi đóng `#drawer` cần cẩn thận để không mất ngữ cảnh đang duyệt trong `#inbox`.
- **Thiếu thanh quyết định tập trung & xem trước nhanh ngay trong Hộp duyệt (`app.js:1173-1275`)**:
  - Khác với màn duyệt Auto Video đã có bố cục tập trung + thanh quyết định dính đáy, `#inbox` của Công ty AI là danh sách dọc dài, mỗi mục tự chứa `<textarea>` + 5 nút (`Duyệt`, `Yêu cầu sửa`, `Từ chối`, `Bỏ qua`, `Chi tiết`).
  - Khi duyệt kết quả (`checkpoint_final`), CEO chỉ thấy danh sách tên file + số dòng (`rv-changes`) và đuôi log kiểm tra; muốn xem nội dung spec/diff thật phải mở `#drawer` → tab `Kết quả` → mở `<details>`.
- **Phím tắt bị "tàng hình" và chưa nhất quán (`app.js:1285-1302`)**:
  - Code đã hỗ trợ `J`/`K` chuyển mục và `⌘↵` duyệt, nhưng **không có bất kỳ gợi ý phím tắt nào hiển thị trên UI**.
  - `⌘↵` chỉ tìm `[data-action="approve"]`, không khớp với `[data-action="plan-approve"]` khi mục đầu tiên trong Hộp duyệt là duyệt kế hoạch.
- **Duyệt kế hoạch bị tách đôi**:
  - Trong `#inbox` (`app.js:1235`), `planProjectBlock(state.plan, false)` là **chỉ đọc**; muốn đổi thư mục/repo GitHub phải bấm "Xem cây việc" để đóng `#inbox` và nhảy sang `#plan-panel`.

### 2.4. Các view phụ (Dòng chảy, Tiến độ, Năng lực vị trí, Sản phẩm, Hội thoại AI)

| View | Vấn đề hiện tại (kèm vị trí mã) | Tác động |
|---|---|---|
| **Dòng chảy** (`#view-flow`, `app.js:1454-1489`) | 6 cột cố định + 5 mũi tên `.flow-arrow` ở giữa; cột `Mục tiêu` rỗng vẫn chiếm 1/6 chiều rộng sau khi kế hoạch đã duyệt; không duyệt nhanh được ngay tại cột `Chờ duyệt`; không lọc theo khối (team). | Chật ngang ở 1280–1440px, phải chuyển view hoặc mở drawer mới duyệt được. |
| **Tiến độ / Gantt** (`#view-timeline`, `app.js:1506-1597`) | `.tl-toolbar` có 5 nhóm nút, riêng nhóm `Nhân sự` trải **17 nút chip** (`Tất cả` + `AG-01…16`) chiếm 2–3 dòng; bộ lọc trạng thái trong `.tl-toolbar` trùng lắp với `.filters` trên `.viewbar`; luôn hiện cả nhân sự không có lượt chạy nào. | Thanh công cụ chiếm gần nửa màn hình, bảng Gantt nhiều hàng rỗng khó đọc đường găng. |
| **Năng lực vị trí** (`#view-roles`, `app.js:2890-2935`) | Cột `Bị trả về` gộp 4 số `TK · RV · KT · CEO` trong 1 ô khó so sánh; bảng không sắp xếp (sort) được; thiếu nút lọc nhanh "Có bài học chờ duyệt". | Khó phát hiện nhanh vị trí nào đang rớt nhiều nhất hoặc có bài học cần duyệt. |
| **Sản phẩm** (`#view-artifacts`, `app.js:1718-1781`) | Khung xem trước (`<pre class="art-content">`) chỉ hiện text thuần, kể cả file `.md` và `Hướng dẫn chạy` (dù `miniMarkdown` đã có sẵn ở `app.js:2773`!); thiếu nút **Sao chép** nội dung. | Đọc tài liệu spec/brief/guide dạng Markdown thô khó nhìn; muốn copy phải bôi đen thủ công. |
| **Hội thoại AI** (`#view-talk`, `app.js:1849-1940`) | Mọi tin trả lời của AI (`.talk-reply`) đều bung hết chiều cao, không có nút thu gọn/mở tất cả phân đoạn; `#talk-search` không báo có bao nhiêu lượt khớp; `.talk-toolbar` dài vì có câu giải thích dài ở cuối. | Với task 10–15 lượt gọi, cuộn tìm nội dung rất mất thời gian. |

### 2.5. Responsive điện thoại (`<= 720px`) & A11y

- **Điện thoại (`style.css:1949-1955`)**: Trang Công ty AI mới chỉ có 5 dòng vá cho `<= 720px` (tắt sticky topbar, font input 16px, min-height 40px). Khi mở trên điện thoại `390px` (ví dụ bấm link từ Telegram về duyệt task), người dùng phải cuộn qua `.topbar` + `.telemetry` + `.steer-bar` + `.viewbar` mới tới nội dung. Chưa có thanh hành động duyệt nổi hoặc bố cục gọn cho mobile.
- **A11y**:
  - Các `<section id="view-*">` chưa có `role="tabpanel"` và `aria-labelledby` nối với `.tab` tương ứng.
  - Khi mở chồng `#drawer` trên `#inbox` (hoặc `#modal` trên `#drawer`), cần chuẩn hoá thứ tự `z-index` rõ ràng giữa 3 tầng: `inbox` < `drawer` / `role-drawer` < `modal`.

### 2.6. Nợ kỹ thuật Frontend (Cực kỳ quan trọng cần biết trước khi sửa)

1. **`style.css` 2.000 dòng với 5 lớp ghi đè chồng lên nhau**:
   - Base (`1–736`) → Pass 2 (`748–1103`) → Org tree pass (`1104–1210`) → Unslop pass (`1580–1770`) → Patches (`1945–2000`).
   - Có nhiều rule mâu thuẫn nhau giữa các lớp (ví dụ `.card::before` ở dòng 962 bị `display: none` ở dòng 1711; `.done-banner` có `radial-gradient` ở dòng 837 rồi bị xoá ở dòng 1703; `.avatar` có `hsl` gradient ở dòng 990 rồi bị đè xám ở dòng 1719) và dùng `!important` (`state-pill`, `auditor`, `eng-badge`).
   - **Rủi ro**: Nếu sửa trực tiếp ở giữa `style.css`, rất dễ bị lớp sau ghi đè hoặc vô tình phá vỡ giao diện của 5 tab khác.
2. **Bug hiệu năng âm thầm: `MutationObserver` + `setInterval(1000)` (`app.js:3129-3165`)**:
   - Mỗi giây, `setInterval` cập nhật `textContent` của tất cả `.elapsed[data-since]` và `.run-clock`.
   - Việc đổi `textContent` tạo `childList` mutation trên `document.body`, kích hoạt `MutationObserver` gọi `enhanceA11y(document)` quét toàn bộ DOM **mỗi giây một lần** (và mỗi khi stream `pre.live` đẩy chunk chữ mới!).
3. **`team-toggle` dựng lại toàn bộ 16 thẻ (`app.js:2312-2318`)**:
   - Bấm thu gọn 1 khối gọi `renderOrg()` (xây lại toàn bộ HTML `#row-0..3` và chạy `updateCard` cho cả 16 nhân sự), thay vì chỉ toggle class `.collapsed` trên `.team[data-team]` và gọi `scheduleEdges()`.
4. **`app.js` 3.200 dòng nguyên khối**:
   - Tất cả state, render 6 view, 3 drawer, modal, SSE, drag-drop, SVG nằm chung 1 file → dễ xung đột và khó kiểm soát tác động phụ khi nâng cấp nhiều hạng mục.

---

## 3. Lộ trình đề xuất nâng cấp (Ưu tiên P0 → P3)

Mỗi giai đoạn có thể triển khai, kiểm thử và nghiệm thu độc lập. **Ưu tiên làm P0 và P1 trước** vì mang lại cải thiện rõ rệt nhất cho trải nghiệm hàng ngày của CEO.

---

### Giai đoạn P0 — Dọn nền CSS cô lập, giảm tải Above-the-fold & Vá hiệu năng DOM

**Mục tiêu**: Giải phóng tối thiểu 120–160px chiều cao phía trên màn hình trên laptop, xoá trùng lặp thông tin, vá 2 điểm nghẽn DOM, và thiết lập file `company.css` cô lập hoàn toàn để các giai đoạn sau sửa an toàn.

#### P0.1. Tạo `src/dashboard/public/company.css` cô lập riêng cho Công ty AI
- Nhúng `<link rel="stylesheet" href="company.css" />` ngay sau `style.css` trong `index.html` (CHỈ ở `index.html`, không đụng các file `.html` khác).
- Mọi CSS mới/chỉnh sửa cho trang Công ty AI đặt hoàn toàn trong `company.css`, gắn scope rõ ràng (hoặc dùng class tiền tố `co-` cho component mới), không dùng `!important` mới trừ khi bất khả kháng để ghi đè 3 rule `!important` cũ (`state-pill`, `auditor`, `eng-badge`).

#### P0.2. Tinh gọn `.topbar` thành 2 tầng gọn gàng & Loại bỏ trùng lặp badge
- Giữ `.app-nav` ở hàng trên cùng (mỏng, không chiếm nhiều padding dọc), hoặc đặt gọn theo chuẩn thống nhất với các trang khác.
- Ẩn dòng mô tả `.topbar-sub` trên màn hình `< 1440px` (hoặc đưa vào tooltip của tiêu đề `h1`), giảm chiều cao `.topbar` xuống `<= 84px` trên desktop.
- **Một nguồn sự thật cho "Chờ bạn duyệt" trên topbar**:
  - Giữ `#review-badges` (gồm `Đang thẩm định` + `Chờ bạn duyệt`) là điểm nhấn chính ở `.controls`.
  - Chuyển nút `#approve-all-btn` **vào bên trong đầu Hộp duyệt (`#inbox`)** (ngay thanh công cụ tab `Chờ bạn duyệt`) thay vì đặt trên `.topbar` — vừa tránh bấm nhầm khi chưa xem, vừa đỡ chật topbar.
  - Đưa 3 nút `Tạm dừng / Dừng / Đặt lại` gọn hơn: giữ `Tạm dừng` lộ rõ, gom `Dừng` và `Đặt lại` vào nhóm phụ hoặc rút ngắn nhãn trên màn nhỏ (`< 1100px`) thành icon + tooltip.
- **Tích hợp `Model đang dùng` vào `.telemetry`**:
  - Gỡ `<details class="models-panel">` đứng lẻ loi giữa `.telemetry` và `.steer-bar` (`index.html:66`).
  - Thay bằng một nút nhỏ `Model` (icon `settings` hoặc `info`) nằm ngay cạnh cụm `.engines` trong `.telemetry`; bấm vào mở modal bảng `Model đang dùng` (tái sử dụng `openModal` + dữ liệu `/api/models`).

#### P0.3. Thu gọn `.steer-bar` thành thanh ngữ cảnh (Contextual Steer)
- Thay vì luôn chiếm 1 hàng lớn ở mọi view:
  - Khi **chưa có chỉ thị nào** (`directives.length === 0`): hiển thị gọn thành 1 nút/ô nhập thu gọn nằm cùng hàng hoặc 1 nút `+ Chỉ thị cả đội` trên `.viewbar` (hoặc chỉ hiện `.steer-bar` ở 2 view điều hành là `org` và `flow`, ẩn ở `roles`, `artifacts`, `talk` giống cách `#filters` đang ẩn).
  - Khi **đã có chỉ thị đang hiệu lực**: hiện dải chip chỉ thị gọn + nút `+ Thêm chỉ thị` mở ô nhập ngay tại chỗ (hoặc modal nhỏ).

#### P0.4. Vá 2 điểm nghẽn hiệu năng DOM trong `app.js`
1. **Gỡ `MutationObserver` quét toàn trang mỗi giây (`app.js:3148-3165`)**:
   - Gắn trực tiếp `tabindex="0" role="button"` trong các template HTML có `data-action="open-drawer"` (chỉ có ~4 chỗ: `.current`, `.subtask`, `.flow-card`, `.rv-item`, `.bar`) và gắn `aria-label` trực tiếp cho các nút chỉ có icon.
   - Bỏ `new MutationObserver(... enhanceA11y(document))` trên `document.body`.
2. **Tối ưu `team-toggle` (`app.js:2312-2318`)**:
   - Chỉ toggle class `.collapsed` trên `.team[data-team="${ds.team}"]`, cập nhật `aria-expanded` và icon `chev-down`/`chev-up` + chữ `(${members.length} nhân sự)` tại nút bấm, rồi gọi `scheduleEdges()` — không gọi `renderOrg()`.

**Tiêu chí hoàn thành P0**:
- Chiều cao tổng phần chrome phía trên `<main>` giảm tối thiểu 120px ở viewport `1440×900` khi đang có dự án chạy.
- Không còn `<details class="models-panel">` đứng lẻ; nút `Model` mở modal hiển thị đúng bảng `/api/models`.
- Không còn `MutationObserver` chạy mỗi giây khi đang có task chạy; thu gọn/mở khối không gây nháy hay mất state của các thẻ khác.
- 5 tab khác không có bất kỳ thay đổi giao diện nào.

---

### Giai đoạn P1 — Nâng cấp Sơ đồ tổ chức (`#view-org`) & Cột phải Kế hoạch

**Mục tiêu**: Giải quyết triệt để tình trạng thẻ nhân viên bị bó chật `197px`, giúp CEO thao tác nhanh ngay ở chế độ Gọn và duyệt kế hoạch không cần cuộn dài.

#### P1.1. Cho phép thu gọn/mở rộng cột phải (`.org-side`) & Chỉnh tỷ lệ lưới 4 khối
- Thêm nút **Thu gọn / Mở rộng bảng Kế hoạch** ở góc phải `.org-toolbar` (lưu trạng thái vào `localStorage`, mặc định mở khi `plan.status === "awaiting_approval"` hoặc `"drafting"`).
- Khi cột phải thu gọn: `.org-layout` chuyển sang `1fr`, 4 khối được hưởng toàn bộ chiều rộng (`~320px/thẻ` ở `1440px` thay vì `197px`).
- Khi cột phải đang mở ở màn `1280px–1520px`:
  - Giảm chiều rộng cột phải về `minmax(320px, 360px)` và giảm `.team-members` `padding-left` từ `26px` xuống `18px`, `gap` giữa 4 cột từ `20px` xuống `14px` → tăng thêm ~25–35px chiều rộng thực cho mỗi thẻ nhân viên.
  - Ở màn `< 1360px` khi cột phải đang mở, cho `.level-teams` chuyển sang **2 cột × 2 hàng** (`repeat(2, minmax(0, 1fr))`) thay vì ép 4 cột xuống dưới `200px`! (Và ẩn `.edges-tree` ở ngưỡng này tương ứng như rule `max-width: 1100px` cũ).

#### P1.2. Tinh giản tầng trên sơ đồ (`#row-0`, `#row-1`)
- Gộp thông tin `#ceo-node` (hiện đang chiếm nguyên 1 tầng riêng và trùng lặp với topbar) và `Gemini auditor` vào một **dải điều phối gọn ở đỉnh sơ đồ** cùng hàng với thẻ `AG-01`:
  - Trái: thẻ `CEO` gọn (chỉ 1 hàng nhỏ: `CEO · Chờ duyệt / Chỉ thị`).
  - Giữa: thẻ `AG-01 AI Product Lead` (Sếp).
  - Phải: thẻ `Gemini · Thẩm định độc lập` (hiển thị luôn số bước Gemini đang thẩm định từ `inboxData().reviewingCount`, bấm vào mở thẳng Hộp duyệt tab `Đang thẩm định`!).
- Giảm `margin-bottom` của `.level-boss` từ `44px` xuống `28px` → kéo toàn bộ 4 khối làm việc lên cao hơn ~90–110px.

#### P1.3. Làm giàu chế độ thẻ `Gọn` (Compact) mà không tăng chiều cao
- Trong `.org.compact .card`:
  - **Không nhồi 4 nút công cụ vào dòng tên thẻ** khi thẻ hẹp: chỉ giữ cố định badge trạng thái + `gate` (nếu đang bật) + `lesson-dot` (nếu có bài học chờ duyệt); các nút `Playbook`, `Tập trung`, `Chỉ thị`, `Chạy riêng` hiện trên một **hàng thao tác nhanh khi hover/focus thẻ** (hoặc trong menu nhỏ `…` ở góc phải thẻ).
  - Hiển thị 1 dòng ngắn nếu nhân sự có hàng đợi (`+2 task chờ`), bấm vào mở Drawer hoặc chuyển nhanh task.
  - Đảm bảo bấm vào vùng thân thẻ ở chế độ Gọn: nếu có task → mở Task Drawer; nếu nhân sự đang rảnh → mở Role Drawer (Playbook) hoặc hiện nút giao việc nhanh thay vì bấm không có phản ứng gì!

#### P1.4. Cố định thanh duyệt kế hoạch (`sticky footer`) trong `#plan-panel`
- Tách `#plan-panel` thành bố cục flex cột:
  1. **Header cố định**: Tiêu đề kế hoạch + badge trạng thái + tóm tắt số Epic/Subtask (`3 epic · 11 subtask`) + nút thu gọn/mở toàn bộ lý do.
  2. **Thân cuộn độc lập**: Mục tiêu + Cây Epic/Subtask (bấm vào từng Subtask highlight luôn nhân sự phụ trách trên sơ đồ bên trái).
  3. **Chân dính đáy (`position: sticky; bottom: 0`)** khi `plan.status === "awaiting_approval"`: chứa khối cấu hình thư mục/GitHub (có thể thu gọn thành 1 dòng tóm tắt nếu đã hợp lệ, bấm để mở sửa) + ô góp ý + 2 nút `Duyệt kế hoạch: giao việc` / `Từ chối & lập lại`. CEO không bao giờ phải cuộn xuống tận đáy để duyệt nữa.

**Tiêu chí hoàn thành P1**:
- Ở `1440×900`, tên 16 vị trí đọc rõ, không bị ép dưới `210px/thẻ`; có nút thu gọn/mở cột phải mượt mà và vẽ lại SVG đường nối chính xác (`scheduleEdges`).
- Bấm vào thẻ `Gemini · Thẩm định độc lập` mở đúng tab `Đang thẩm định` của Hộp duyệt.
- Ở chế độ Gọn, CEO có thể gửi chỉ thị riêng, mở Playbook, tập trung hoặc chạy riêng 1 khung mà không cần chuyển cả 16 thẻ sang chế độ Chi tiết.
- Khi có kế hoạch `awaiting_approval`, nút `Duyệt kế hoạch` luôn nhìn thấy ngay lập tức ở đáy `#plan-panel`.

---

### Giai đoạn P2 — Nâng cấp Luồng duyệt tập trung (Hộp duyệt `#inbox` + Task Drawer)

**Mục tiêu**: Biến Hộp duyệt thành công cụ ra quyết định nhanh, tự tin, ít phải chuyển qua lại giữa nhiều drawer (tiệm cận độ mượt của màn duyệt Auto Video nhưng giữ nguyên cấu trúc dữ liệu Công ty AI).

#### P2.1. Bố cục duyệt tập trung (Master–Detail hoặc Focus Card) cho `#inbox`
- Nâng cấp `#inbox` từ drawer hẹp 1 cột sang **hộp thoại duyệt rộng (`width: min(960px, 94vw)`)** khi ở màn hình desktop (`>= 960px`), chia 2 vùng:
  - **Cột trái (~300px)**: Danh sách các mục trong tab đang chọn (`Chờ bạn duyệt` / `Đang thẩm định` / `Để sau`), mục đang chọn đánh dấu rõ ràng (đồng bộ với phím `J`/`K`). Đầu cột trái có nút `Duyệt tất cả (N)` (chỉ hiện khi `N >= 2`, chuyển từ topbar xuống đây).
  - **Cột phải (linh hoạt)**: Chi tiết đầy đủ của **1 mục đang chọn**, gồm:
    - Với **Task ở `checkpoint_final`**: Verdict chips (`Build/test`, `Gemini`, `Claude chốt`) + Cảnh báo đỏ (nếu có) + Danh sách file thay đổi + **Tab xem nhanh tại chỗ** (`Tóm tắt & Log` | `Thiết kế` | `Bài làm Muse` | `Nhật ký kiểm tra`) tải lười qua `/api/tasks/:id/detail` — CEO **không cần mở chồng `#drawer`** để đọc output trước khi bấm Duyệt!
    - Với **Task ở `checkpoint_idea`**: Toàn bộ `checkpointBrief` hiển thị bằng `miniMarkdown` dễ đọc thay vì cắt cụt ở 420 ký tự (`app.js:1178`).
    - Với **Kế hoạch (`awaiting_approval`)**: Cho phép **chỉnh sửa trực tiếp** `planProjectBlock(state.plan, true)` ngay trong Hộp duyệt + xem nhanh danh sách Epic/Subtask mà không cần nhảy qua `#plan-panel`.
  - **Thanh quyết định dính đáy (sticky footer)** ở cột phải: ô nhập phản hồi + nút `Duyệt (⌘↵)`, `Yêu cầu sửa`, `Từ chối`, `Để sau`, và nút `Mở đầy đủ` (khi thật sự cần vào `#drawer` để gán lại/xem call log).
- **Hiển thị gợi ý phím tắt ngay trên UI**:
  - Hiện gọn ở footer/header Hộp duyệt: `J / K chuyển mục · ⌘↵ duyệt · Esc đóng` (ẩn trên màn hình cảm ứng `pointer: coarse`).
  - Sửa handler `⌘↵` (`app.js:1288-1296`) để hỗ trợ cả `[data-action="approve"]` lẫn `[data-action="plan-approve"]`.
  - Sau khi duyệt/từ chối xong 1 mục, tự động chọn mục tiếp theo (và giữ thanh cuộn gọn).

#### P2.2. Chuẩn hoá tầng Overlay & Cải thiện Task Drawer (`#drawer`)
- Quy định rõ bậc `z-index` trong `company.css`:
  - Topbar: `30`
  - Inbox dialog: `50` (backdrop `49`)
  - Task Drawer & Role Drawer: `60` (backdrop `59`)
  - Modal xác nhận / Engine queue / Models: `70` (backdrop `69`)
  - Toast: `80`
- Trong `#drawer` tab `Kết quả` (`drawerOutput`, `app.js:2069`):
  - Thêm nút **Sao chép** nhỏ ở từng `<summary>` của block output (giống `talk-copy`, nhớ `e.preventDefault()` để không làm đóng/mở `<details>`).
  - Render Markdown bằng `miniMarkdown` (kèm nút chuyển `Văn bản gốc / Định dạng`) cho các khối văn bản như `Bản ý tưởng`, `Bối cảnh chung`, `Thiết kế kỹ thuật`.

**Tiêu chí hoàn thành P2**:
- CEO có thể duyệt từ đầu đến cuối danh sách 5 task + 1 kế hoạch chỉ bằng `J`/`K` và `⌘↵` ngay trong `#inbox`, xem được đầy đủ log kiểm tra / bài làm Muse / cấu hình dự án mà không cần mở chồng `#drawer`.
- Nhập phản hồi bằng bộ gõ tiếng Việt (Telex/VNI) không bị ngắt khi SSE cập nhật trạng thái task khác.

---

### Giai đoạn P3 — Nâng cấp 5 View phụ, Mobile Pass & Tách module JS (tuỳ chọn theo nhu cầu)

Có thể làm từng hạng mục độc lập:

#### P3.1. View `Dòng chảy` (`#view-flow`)
- Tự động thu gọn cột `Mục tiêu` thành một thanh hẹp (hoặc ẩn) khi không có kế hoạch đang `drafting` / `awaiting_approval` / `failed`, nhường chiều rộng cho 5 cột làm việc chính.
- Gỡ 5 cột `.flow-arrow` chiếm chỗ ngang; thay bằng chỉ số bước gọn ở tiêu đề cột (`1. Phân tích → 2. Kỹ thuật…`).
- Thêm bộ lọc theo **Khối** (Tất cả / Kỹ thuật / Dữ liệu & AI / Chất lượng / Sản phẩm) ngay đầu view.
- Trên các thẻ nằm ở cột `Chờ duyệt`, thêm nút nhỏ `Duyệt nhanh` mở thẳng mục đó trong Hộp duyệt (hoặc Drawer).

#### P3.2. View `Tiến độ` (`#view-timeline`)
- Thay dải 17 nút chip nhân sự trong `.tl-toolbar` (`app.js:1509-1520`) bằng:
  - Toggle **"Chỉ hiện nhân sự có hoạt động"** (bật mặc định → ẩn các hàng trống, giảm từ 16 hàng xuống 5–8 hàng thực chạy).
  - Dropdown / Popover lọc nhân sự (hoặc lọc theo 5 khối) thay vì 17 nút trải 3 dòng.
- Hợp nhất bộ lọc trạng thái: ẩn hàng `.filters` toàn cục khi ở tab `timeline` (hoặc giữ 1 chỗ duy nhất trong `.tl-toolbar`) để tránh 2 bộ lọc mâu thuẫn nhau.

#### P3.3. View `Năng lực vị trí` (`#view-roles`)
- Thêm nút lọc nhanh ở đầu bảng: `Tất cả (16)` | `Có bài học chờ duyệt (N)` | `Có task bị trả về`.
- Cho phép bấm tiêu đề cột để sắp xếp (theo `Xong / tổng`, `Qua ngay lần đầu`, `Tổng bị trả về`, `Thời gian làm`).
- Tách nhẹ chỉ số `TK · RV · KT · CEO` bằng tag số có tooltip riêng từng loại (chỉ tô đậm số `> 0`, số `0` làm mờ `--text-muted`) để quét bằng mắt nhanh hơn nhiều.

#### P3.4. View `Sản phẩm` (`#view-artifacts`) & `Hội thoại AI` (`#view-talk`)
- **Sản phẩm**:
  - Thêm nút **Sao chép** cạnh nút `Tải về` ở `.art-head`.
  - Với `Hướng dẫn chạy` (`kind === "guide"`) và các file `.md` / `brief` / `spec`, mặc định hiển thị bằng `miniMarkdown` kèm nút chuyển `Xem nguyên văn` (`<pre>`).
- **Hội thoại AI**:
  - Thêm nút **Thu gọn / Mở tất cả phân đoạn** và hiện bộ đếm `Khớp N/M lượt` khi `#talk-search` có từ khoá.
  - Gỡ câu giải thích dài ở cuối `.talk-toolbar` (chuyển vào tooltip hoặc trạng thái rỗng).
  - Với các câu trả lời quá dài (`> 40 dòng`), kẹp chiều cao tối đa kèm nút `Xem toàn bộ` để việc cuộn qua nhiều lượt trong 1 task nhẹ nhàng hơn.

#### P3.5. Mobile Pass cho Công ty AI (`<= 720px`)
- Trong `company.css` (`@media (max-width: 720px)`):
  - Thu gọn `.telemetry` thành 1 dòng tóm tắt (`Tiến độ % · Đang chạy · Chờ duyệt · Lỗi`) có thể bấm để bung chi tiết engine.
  - Ẩn nút `Đường nối`, `Kiểu thẻ Gọn/Chi tiết` trên điện thoại (mặc định luôn hiển thị thẻ dạng danh sách dọc 1 cột gọn gàng).
  - `#inbox`, `#drawer`, `#role-drawer` chiếm `100vw` và `100dvh`, thanh quyết định dính đáy có padding an toàn `env(safe-area-inset-bottom)`.
  - Nếu có mục đang chờ duyệt (`waitingCount > 0`), hiện một thanh nút cố định gọn ở đáy màn hình điện thoại: `Chờ bạn duyệt (N) → Mở hộp duyệt`.

#### P3.6. Tách module `app.js` (Tuỳ chọn — làm sau khi UI ổn định hoặc làm song song)
- Không dùng bundler, dùng ES Modules gốc trình duyệt (`<script type="module" src="company/main.js"></script>`):
  - `company/state.js` (trạng thái, hằng số, nhãn tiếng Việt)
  - `company/org.js` (sơ đồ tổ chức, thẻ, SVG edges, cột phải kế hoạch & rebalance)
  - `company/inbox.js` (hộp duyệt tập trung + phím tắt)
  - `company/drawer.js` (task drawer, role drawer, modal, focus trap)
  - `company/views.js` (flow, timeline, roles, artifacts, talk)
  - `company/main.js` (SSE, event delegation, khởi động)
- Lưu ý: khi tách sang ES modules, nhớ cập nhật lệnh kiểm tra cú pháp (`node --check src/dashboard/public/company/*.js`) và đảm bảo không phá vỡ global helper từ `common.js` (`$`, `$$`, `esc`, `ico`, `post`, `toast`, `fmtDur`, `elapsed`, `liveEvents`…).

---

## 4. Quy trình kiểm thử bắt buộc cho AI thực thi

Sau mỗi giai đoạn (P0, P1, P2, P3), AI thực thi **phải** chạy đủ các bước kiểm tra sau:

1. **Cú pháp & Kiểu & Test repo**:
   - `node --check src/dashboard/public/app.js` (và các file JS mới nếu tách module).
   - `npx tsc -p . --noEmit` (nếu có chạm file `.ts`).
   - `npx vitest run` (chạy test liên quan; chạy cả bộ trước khi commit).
2. **Chạy thử với dữ liệu giả & Chụp kiểm chứng bằng Playwright**:
   - Khởi động server mock: `MOCK_DELAY_MS=1200 npm run dashboard`.
   - Kiểm tra cả 2 theme (`dark` và `light`) ở 3 kích thước:
     - Desktop rộng: `1440×900`
     - Laptop nhỏ: `1280×800`
     - Điện thoại: `390×844`
   - Kiểm tra không có lỗi console (`pageerror` / `console.error`), không có tràn ngang (`document.documentElement.scrollWidth <= window.innerWidth`).
3. **Kiểm tra chất lượng thiết kế (`impeccable`)**:
   - Chụp DOM đã render ra thư mục tạm rồi chạy `npx impeccable detect --json <dir>` (theo hướng dẫn ở `docs/dashboard-ui.md`) để đảm bảo không phát sinh vi phạm mới (cỡ chữ `< 12px`, tương phản, glow/gradient, emoji icon).
4. **Kiểm tra tương tác cốt lõi**:
   - Gõ tiếng Việt (mô phỏng `compositionstart`/`compositionend`) trong ô tìm kiếm và ô phản hồi khi SSE đang đẩy event mới → không mất chữ, không mất focus.
   - Mở Hộp duyệt (`#inbox`) → điều hướng `J`/`K`, duyệt bằng `⌘↵`, nhấn `Esc` đóng đúng tầng overlay.
   - Bấm mở 1 tab khác (ví dụ `/video` hoặc `/trends`) kiểm tra nhanh xác nhận **không bị ảnh hưởng CSS**.
5. **Cập nhật tài liệu**:
   - Nếu có thay đổi quy ước UI của Công ty AI (ví dụ thêm `company.css` hoặc phím tắt mới trong Hộp duyệt), cập nhật ngắn gọn 1–2 dòng vào `docs/dashboard-ui.md` và cập nhật trạng thái trong `PLAN.md` khi được yêu cầu.

---

# PHẦN B — ĐÁNH GIÁ & ĐỀ XUẤT NÂNG CẤP VAI TRÒ 16 VỊ TRÍ QUA PLAYBOOK

> **Nguồn khảo sát**: Toàn bộ 16 file `playbooks/AG-01.md` … `playbooks/AG-16.md`, cấu hình vai trò tại `src/org/roles.ts`, cơ chế nạp và chèn prompt tại `src/org/playbooks.ts`, kiểm tra theo vai trò tại `src/verify/roleChecks.ts` và bộ test `test/roles.test.ts`.
> **Nguyên tắc giữ nguyên**: Không đổi mã vị trí cũ (`AG-01`…`AG-16`), giữ nguyên cấu trúc 5 khối / 3 tầng, giữ nguyên 6 tiêu đề chuẩn (`## Năng lực`, `## Khi thiết kế`, `## Khi viết code`, `## Khi review`, `## Không làm`, `## Bài học`) và giữ nguyên vị trí chèn `withRole` ở cuối prompt trước `VERDICT_INSTRUCTION`.

---

## 5. Đánh giá tổng thể hệ thống Playbook & Cơ chế vận hành

### 5.1. Điểm mạnh cần bảo toàn
- **Phân mảnh theo bước (`STAGE_SECTIONS` ở `src/org/playbooks.ts:32-38`)**: Mỗi bước chỉ nhận đúng các mục cần thiết (`implementation` chỉ nhận `code + lessons`, `review` chỉ nhận `review + lessons`) → tiết kiệm ngữ cảnh, tránh nhiễu.
- **Áp dụng tức thì**: `loadPlaybook` đọc lại theo `mtimeMs`, kết hợp cơ chế `lessons.ts` (CEO duyệt bài học từ task bị trả về) giúp công ty tích luỹ kinh nghiệm thật.
- **Nội dung thực chiến cao**: Nhiều quy tắc được rút trực tiếp từ lỗi thật (build iOS Simulator cụ thể ở `AG-01/14`, chống data leakage theo thời gian ở `AG-04/11`, chống giao diện AI slop ở `AG-06/16`, atomic write ở `AG-03`, IDOR/path traversal ở `AG-15`).

### 5.2. 5 vấn đề mang tính hệ thống cần xử lý

1. **Lặp quy tắc chung ở 8/16 file nhưng lại thiếu ở các file còn lại**:
   - Hai quy tắc chung của bước viết code (*"Chỉ viết đúng phần spec yêu cầu; sửa file có sẵn thì chỉ đổi dòng cần thiết…"* và *"Spec mơ hồ: chọn cách đơn giản nhất và ghi giả định ngắn trước dòng `FILE:` đầu tiên"*) và quy tắc review (*"Mỗi dòng thay đổi truy ngược được về yêu cầu…"*) đang bị sao chép thủ công vào `AG-03, AG-04, AG-05, AG-06, AG-07, AG-11, AG-13, AG-14`, nhưng lại **thiếu** ở `AG-08, AG-10, AG-15, AG-16`.
   - **Đề xuất**: Chuyển 2–3 quy tắc kỷ luật chung này vào `PROMPTS` chung của `src/orchestrator/pipeline.ts` (bước `implementation` và `review`), rồi rút gọn các dòng lặp khỏi từng playbook để mỗi playbook tập trung 100% vào chuyên môn riêng.
2. **Bước `ideation` không nhận `lessons` (`src/org/playbooks.ts:33`)**:
   - Hiện `STAGE_SECTIONS.ideation = ["skills", "boundaries"]`. Với các vai trò nặng về định hướng/phân tích như `AG-02`, `AG-12`, `AG-16`, bài học CEO đã duyệt không đi vào bước `ideation`.
   - **Đề xuất**: Cân nhắc đổi thành `ideation: ["skills", "boundaries", "lessons"]` (lưu ý: `test/roles.test.ts:66` đang assert `expect(STAGE_SECTIONS.ideation).not.toContain("lessons")` — chỉ đổi nếu đồng ý cập nhật test này; nếu muốn giữ `ideation` nhẹ thì giữ nguyên và ghi rõ bài học hướng về `design`/`code`/`review`).
3. **11/16 file đang để trống mục `## Bài học`**:
   - Chỉ 5 file có bài học ban đầu (`AG-01, AG-05, AG-07, AG-10, AG-14`) và hầu hết chỉ xoay quanh 1 dự án iOS/Xcode cũ (`VocabApp`). Các vị trí làm việc thường xuyên như `AG-13`, `AG-06`, `AG-08`, `AG-03`, `AG-15`, `AG-11` chưa có bài học nền.
4. **Phân bổ `checks` và `modelTier` trong `src/org/roles.ts` có vài điểm hở**:
   - `AG-06` (Frontend / 3D UI): `checks: ["stubs", "secrets"]` — **thiếu `tests`** (nên cân nhắc thêm `tests` nếu dự án web có logic TS/JS; `checkTests` chỉ cảnh báo `warn` khi ghi file code mà không có file test).
   - `AG-08` (QA Lead): `checks: ["tests"]` — **thiếu `stubs` và `secrets`** (dễ lọt test rỗng hoặc key thật trong fixture/test).
   - `AG-07` (Automation Ops) và `AG-10` (Release Manager): chỉ có `["secrets"]` — nên bổ sung `stubs` để chặn script/cấu hình còn `TODO: implement`.
   - `AG-11` (Data Lead): đang `modelTier: "standard"`, trong khi vai trò tương đương là `AG-05` (Tech Lead) dùng `strong`. Nếu chạy dự án nặng về dữ liệu/AI, nên cân nhắc nâng `AG-11` lên `strong` (tốn thêm quota Claude mạnh cho bước thiết kế/review của `AG-11`).
5. **Chồng chéo ranh giới & Khoảng trống năng lực**:
   - **Chồng chéo `AG-02` ↔ `AG-09`**: Cả hai đều nhắc viết "dữ liệu mẫu / bộ từ vựng theo cấp độ".
   - **Chồng chéo `AG-16` ↔ `AG-06`**: Lặp gần như toàn bộ danh sách chống AI slop; `AG-16` viết mock HTML/CSS rồi `AG-06` viết lại từ đầu gây lãng phí 2 vòng code.
   - **Khoảng trống Mobile đa nền tảng ở `AG-14`**: Tên là `iOS / Mobile Developer` nhưng 100% playbook là Swift/SwiftUI/Xcode — nếu gặp dự án Android/Flutter/React Native sẽ bị áp sai quy tắc.
   - **Khoảng trống AI/LLM Engineering ở khối Dữ liệu & AI (`AG-11`, `AG-04`) và Bảo mật AI (`AG-15`)**: `AG-04` mới chỉ có ML cổ điển, chưa có prompt evaluation, golden dataset, structured output/JSON schema, fallback/retry cho ứng dụng LLM; `AG-15` chưa có prompt injection & sanitize output LLM.

---

## 6. Đánh giá chi tiết từng vị trí (AG-01 → AG-16) & Đề xuất điều chỉnh

Mức ưu tiên điều chỉnh: **Nên nâng cấp** (có lỗ hổng/chồng chéo rõ) · **Tinh chỉnh nhẹ** (nền đã tốt, bổ sung sắc nét hơn).

### Khối 1: Điều hành

| Mã & Vị trí | Mức | Đánh giá hiện trạng (`playbooks/` + `roles.ts`) | Đề xuất điều chỉnh cụ thể |
|---|---|---|---|
| **AG-01 · Product Lead** *(Tier 1 · standard · checks: `[]`)* | **Nên nâng cấp** | Playbook rất sát thực tế (đã có luật chặn thiếu file đầu vào do người cung cấp, bài học gom file hỏng cùng lúc và simulator cụ thể). Tuy nhiên chưa có quy tắc định cỡ subtask (tránh subtask quá to vượt giới hạn đọc file hoặc quá nhỏ gãy verify), và chưa phân định rõ khi nào giao `AG-16` vs `AG-06` hay `AG-02` vs `AG-09`. | 1. Thêm vào `## Khi thiết kế`: nguyên tắc phân định ranh giới (`AG-16` chỉ xuất token/spec, không lặp công việc code của `AG-06`; `AG-02` nghiên cứu & yêu cầu, `AG-09` viết nội dung/copy/tài liệu; dự án nhỏ không cần tách quá nhiều subtask hình thức).<br>2. Thêm quy tắc **định cỡ subtask**: mỗi subtask nên gói gọn trong 1 cụm file liên quan, có đầu ra tự kiểm chứng được.<br>3. Thực thi hạng mục chặn cứng file đầu vào trong code (`PLAN.md` mục 2) để khớp với dòng 14 của `AG-01.md`. |

### Khối 2: Kỹ thuật (`eng`, Trưởng nhóm `AG-05`)

| Mã & Vị trí | Mức | Đánh giá hiện trạng (`playbooks/` + `roles.ts`) | Đề xuất điều chỉnh cụ thể |
|---|---|---|---|
| **AG-05 · Tech Lead** *(Tier 2 · strong · checks: `stubs, secrets`)* | **Tinh chỉnh nhẹ** | Một trong những playbook sắc nét nhất: hợp đồng dữ liệu trước khi vào file, test tái hiện lỗi trước khi sửa, chống trừu tượng hoá thừa. Chỉ hơi thiếu ranh giới ở dự án nhỏ (tránh giành viết nghiệp vụ của `AG-13`/`AG-06`) và mới có 1 bài học Swift. | 1. Thêm vào `## Không làm`: không tự viết lại nghiệp vụ chi tiết thuộc subtask của `AG-13`/`AG-14`/`AG-06`; ở task tích hợp chỉ viết lớp nối và test tích hợp.<br>2. Bổ sung `## Bài học`: luôn đối chiếu tên trường/kiểu dữ liệu giữa API backend và client frontend trước khi ký duyệt tích hợp. |
| **AG-13 · Backend Developer** *(Tier 3 · standard · checks: `tests, stubs, secrets`)* | **Tinh chỉnh nhẹ** | Rất đầy đủ (REST, validation, parameterized SQL, transaction, timeout dịch vụ ngoài, phân trang, tách nghiệp vụ khỏi HTTP). Thiếu quy tắc về **atomic write / idempotency / concurrency** cho file/DB và structured logging không lộ PII; `## Bài học` trống. | 1. Thêm vào `## Khi viết code`: ghi file dữ liệu quan trọng qua file tạm rồi đổi tên (atomic write); thao tác tạo/cập nhật nhạy cảm chú ý idempotency và tránh race condition; không log token/PII.<br>2. Bổ sung 1–2 bài học nền (vd: xử lý lỗi mạng/timeout trả mã lỗi rõ thay vì 500 chung chung; không phụ thuộc thứ tự chạy test khi dùng chung file/DB). |
| **AG-14 · iOS / Mobile Developer** *(Tier 3 · standard · checks: `tests, stubs, secrets, ios_destination`)* | **Nên nâng cấp** | Xuất sắc cho iOS/SwiftUI/Xcode (có 3 bài học rất đắt giá). Nhưng tên vị trí là `iOS / Mobile Developer` trong khi **100% nội dung chỉ là Swift/SwiftUI/Xcode** → sẽ áp nhầm nếu dự án là Android (Kotlin/Gradle) hoặc Flutter/React Native. | 1. Tách `## Năng lực` / `## Khi thiết kế` / `## Khi viết code` thành: **(a) Quy tắc chung cho Mobile** (tách logic thuần khỏi UI để unit test không cần emulator, quản lý state rõ ràng, accessibilityLabel, không hard-code kích thước màn hình) và **(b) Nhánh iOS/SwiftUI** (giữ nguyên toàn bộ quy tắc Xcode/Simulator/Identifiable hiện có) + **(c) Nhánh Android/Cross-platform** (build & test bằng Gradle/Flutter/Jest tương ứng).<br>2. Giữ nguyên `ios_destination` check (đã tự bỏ qua nếu không có file `.swift`/`.pbxproj`). |
| **AG-06 · Frontend / 3D UI** *(Tier 3 · standard · checks: `stubs, secrets`)* | **Nên nâng cấp** | Dài nhất trong 16 file (38 dòng) và lặp lại phần lớn checklist thị giác của `AG-16`. Thiếu quy tắc cho **ứng dụng web tương tác/realtime** (giữ focus, không cắt bộ gõ tiếng Việt IME `isComposing`, không làm mất trạng thái cuộn/nhập khi cập nhật live). Thiếu check `tests` trong `roles.ts`. | 1. Rút gọn phần quy tắc thị giác trùng với `AG-16` xuống 3–4 gạch đầu dòng cốt lõi (bám token của `AG-16`, chống AI slop, tương phản 4.5:1, tabular-nums).<br>2. Bổ sung vào `## Khi viết code`: khi re-render dữ liệu live (SSE/polling), không ghi đè ô đang nhập và tôn trọng `isComposing` (bộ gõ tiếng Việt); tách logic xử lý state/format thành hàm thuần để unit test được.<br>3. Cân nhắc thêm `"tests"` vào `checks` trong `roles.ts` (chỉ cảnh báo `warn` nếu sửa file `.ts`/`.js` mà không kèm test). |

### Khối 3: Dữ liệu & AI (`data`, Trưởng nhóm `AG-11`)

| Mã & Vị trí | Mức | Đánh giá hiện trạng (`playbooks/` + `roles.ts`) | Đề xuất điều chỉnh cụ thể |
|---|---|---|---|
| **AG-11 · Data Lead** *(Tier 2 · standard · checks: `stubs, secrets`)* | **Nên nâng cấp** | Tốt về luồng dữ liệu, schema chung, seed cố định, chống rò rỉ dữ liệu thời gian. Nhưng tên khối là **Dữ liệu & AI** mà `AG-11` chưa đề cập kiến trúc pipeline **LLM/AI** (hợp đồng prompt ↔ JSON schema, golden eval set, fallback khi API lỗi/quá hạn mức). `## Bài học` trống. | 1. Bổ sung vào `## Năng lực` & `## Khi thiết kế`: định nghĩa hợp đồng cho cả pipeline dữ liệu truyền thống lẫn pipeline AI/LLM (schema đầu ra bắt buộc, bộ test mẫu cố định/golden set, chính sách fallback & giới hạn chi phí/tốc độ).<br>2. Cân nhắc nâng `modelTier` từ `standard` lên `strong` nếu khối Dữ liệu & AI thường xuyên làm kiến trúc hệ thống phức tạp. |
| **AG-03 · Data Engineer** *(Tier 3 · standard · checks: `tests, stubs, secrets`)* | **Tinh chỉnh nhẹ** | Rất tốt (idempotent, atomic write, validate mã thoát 1, backward-compatible schema). Thiếu lưu ý về xử lý dữ liệu lớn (streaming/batch) và mã hoá UTF-8/BOM với dữ liệu tiếng Việt; `## Bài học` trống. | 1. Thêm vào `## Khi viết code`: đọc/ghi rõ encoding `utf-8` (xử lý BOM nếu nhập CSV từ Excel); với tập dữ liệu lớn xử lý theo lô/stream thay vì nạp hết vào RAM.<br>2. Bổ sung bài học nền về không dùng dữ liệu mạng thật trong fixture và kiểm tra số dòng vào/ra/bị loại. |
| **AG-04 · Data Scientist** *(Tier 3 · standard · checks: `tests, stubs, secrets`)* | **Nên nâng cấp** | Chuẩn mực về ML/thống kê (baseline trước, walk-forward, calibration, hàm thuần deterministic). Nhưng **thiếu hoàn toàn mảng AI/LLM ứng dụng** (chấm điểm/phân loại bằng LLM, rubric đánh giá, golden dataset, kiểm tra tính ổn định đầu ra và fallback). `## Bài học` trống. | 1. Bổ sung nhánh **AI/LLM ứng dụng** vào `## Năng lực`, `## Khi thiết kế`, `## Khi viết code`: thiết kế rubric chấm điểm rõ ràng, ép structured output (JSON schema), kiểm thử bằng bộ mẫu cố định (golden dataset) với mock response trong unit test, không gọi API thật khi chạy test.<br>2. Giữ nguyên toàn bộ phần ML/thống kê hiện có. |

### Khối 4: Chất lượng & Phát hành (`quality`, Trưởng nhóm `AG-08`)

| Mã & Vị trí | Mức | Đánh giá hiện trạng (`playbooks/` + `roles.ts`) | Đề xuất điều chỉnh cụ thể |
|---|---|---|---|
| **AG-08 · QA Lead** *(Tier 2 · standard · checks: `tests` · gated)* | **Nên nâng cấp** | Độc lập, sắc sảo (ánh xạ tiêu chí → test, giá trị biên, cấm `sleep`, cấm assert yếu). Tuy nhiên trong `roles.ts`, `checks` thiếu `stubs` và `secrets`; playbook chưa nhắc kiểm tra trạng thái race/concurrency và tương thích ngược (regression trên tính năng cũ). | 1. Cập nhật `roles.ts`: đổi `checks` của `AG-08` thành `["tests", "stubs", "secrets"]`.<br>2. Thêm vào `## Khi thiết kế` & `## Khi review`: với dự án sửa trên codebase có sẵn, bắt buộc chạy bộ test cũ để chứng minh không gây hồi quy (regression); với ứng dụng web/API, kiểm tra cả lỗi console và mã lỗi HTTP.<br>3. Bổ sung quy tắc chung "chỉ viết test/gia cố đúng phạm vi" (đã có) + kiểm tra tính cô lập môi trường (dùng thư mục tạm `tmpdir`, dọn sạch sau test). |
| **AG-15 · Security Engineer** *(Tier 3 · strong · checks: `secrets, stubs` · gated)* | **Tinh chỉnh nhẹ** | Rất mạnh về bảo mật web/server truyền thống (OWASP, IDOR, path traversal, SSRF, allowlist, hash mật khẩu). Thiếu mảng **bảo mật ứng dụng AI/LLM** và rà soát lỗ hổng phụ thuộc; `## Bài học` trống. | 1. Bổ sung vào `## Năng lực` & `## Khi review`: phòng chống prompt injection khi đưa dữ liệu người dùng vào prompt AI, không cho output của AI chạy thẳng vào shell/`eval`/`innerHTML` mà không qua validate/allowlist.<br>2. Thêm kiểm tra quyền truy cập tệp nhạy cảm (`.env`, `data/`, credential) và rà soát dependency mới thêm vào. |
| **AG-07 · Automation Ops** *(Tier 3 · standard · checks: `secrets`)* | **Nên nâng cấp** | Tốt về bash an toàn và GitHub Actions. Nhưng thiếu mảng **triển khai & vận hành (Deployment/Runtime)** như Docker, healthcheck, `.env.example`, script kiểm tra điều kiện môi trường trước khi chạy. Thiếu check `stubs` trong `roles.ts`. | 1. Cập nhật `roles.ts`: đổi `checks` thành `["secrets", "stubs"]`.<br>2. Bổ sung vào `## Năng lực` & `## Khi thiết kế`: đóng gói môi trường chạy (Dockerfile multi-stage, `.dockerignore`, script khởi động có healthcheck), kiểm tra biến môi trường bắt buộc và báo lỗi rõ ngay lúc khởi động nếu thiếu. |
| **AG-10 · Release Manager** *(Tier 3 · standard · checks: `secrets` · gated)* | **Tinh chỉnh nhẹ** | Rõ ràng về semver, changelog, đồng bộ số phiên bản, kế hoạch rollback, build Debug & Release. Phạm vi hơi hẹp cho dự án nội bộ; thiếu check `stubs` trong `roles.ts`. | 1. Cập nhật `roles.ts`: đổi `checks` thành `["secrets", "stubs"]`.<br>2. Bổ sung vào `## Khi review`: đối chiếu `README.md` / hướng dẫn chạy (lệnh cài đặt, lệnh chạy, biến môi trường) khớp 100% với code thực tế của bản phát hành; kiểm tra không còn file rác/log/data cục bộ bị commit nhầm. |

### Khối 5: Sản phẩm & Tăng trưởng (`product`, Trưởng nhóm `AG-12`)

| Mã & Vị trí | Mức | Đánh giá hiện trạng (`playbooks/` + `roles.ts`) | Đề xuất điều chỉnh cụ thể |
|---|---|---|---|
| **AG-12 · Product Manager** *(Tier 2 · standard · checks: `[]`)* | **Tinh chỉnh nhẹ** | Tốt về user story, cắt phạm vi ("Không làm lần này"), tiêu chí Given/When/Then. Thiếu quy chuẩn đầu ra bàn giao cho khối Kỹ thuật để `AG-05`/`AG-13`/`AG-06` đọc là làm được ngay; `## Bài học` trống. | 1. Thêm vào `## Khi thiết kế`: chuẩn hoá tài liệu bàn giao sang khối Kỹ thuật (luồng người dùng chính, danh sách trạng thái ngoại lệ/lỗi nghiệp vụ, bảng tiêu chí nghiệm thu đánh số để QA và Tech Lead tham chiếu 1-1). |
| **AG-16 · UX/UI Designer** *(Tier 3 · standard · checks: `[]`)* | **Nên nâng cấp** | Có tư duy thẩm mỹ rõ ràng (hướng 4 dòng, chống AI slop, lưới 4px, bo góc lồng nhau, WCAG AA, 44pt). Điểm yếu: chồng chéo với `AG-06` khi tự viết mock HTML/CSS rồi `AG-06` code lại; thiếu hướng dẫn về responsive (desktop + mobile) và phân cấp mật độ thông tin. | 1. Làm rõ hợp đồng bàn giao trong `## Khi thiết kế` & `## Không làm`: ưu tiên xuất **design tokens (`tokens.css`/`tokens.json`) + đặc tả bố cục/trạng thái** (rỗng, đang tải, lỗi, desktop & mobile); chỉ xuất file HTML mock riêng khi mục tiêu yêu cầu prototype độc lập, tránh làm trùng công việc của `AG-06`.<br>2. Thêm quy tắc **mật độ & above-the-fold**: không xếp quá nhiều thanh công cụ tĩnh phía trên nội dung chính, không lặp cùng một chỉ số/nút ở nhiều vùng trên cùng một màn hình. |
| **AG-02 · Market Researcher** *(Tier 3 · light · checks: `[]`)* | **Tinh chỉnh nhẹ** | Tốt về tách dữ kiện/giả định, bảng so sánh đối thủ, cấm bịa số liệu. Chồng chéo ranh giới "dữ liệu mẫu (bộ từ vựng)" với `AG-09`; chưa có giới hạn độ gọn để tránh báo cáo quá dài làm phình ngữ cảnh task sau. | 1. Chốt ranh giới trong `## Không làm`: không viết copy sản phẩm hoàn chỉnh hay bộ nội dung học dài (giao `AG-09`); chỉ cung cấp dữ kiện nghiên cứu, chân dung người dùng, tiêu chí phân loại và 3–5 ví dụ minh hoạ.<br>2. Thêm vào `## Khi viết code`: đầu ra ngắn gọn, dạng bảng/JSON cấu trúc, có mục tóm tắt 5 dòng ở đầu để task kế tiếp đọc nhanh. |
| **AG-09 · Content & SEO** *(Tier 3 · light · checks: `[]`)* | **Tinh chỉnh nhẹ** | Rất tốt về microcopy UI, SEO, tài liệu hướng dẫn chạy được nguyên văn, cấm ngôn từ sáo rỗng. Chồng chéo nhẹ với `AG-02` ở dữ liệu mẫu; `## Bài học` trống. | 1. Chốt rõ trong `## Năng lực`: phụ trách toàn bộ nội dung hiển thị cho người dùng cuối (microcopy UI, nội dung học/dữ liệu mẫu có cấu trúc khớp schema, tài liệu hướng dẫn sử dụng, metadata SEO).<br>2. Thêm vào `## Khi review`: đối chiếu tên nút/nhãn trong tài liệu hướng dẫn khớp đúng với chữ đang hiển thị trên giao diện thật. |

---

## 7. Đề xuất nâng cấp cơ chế kiểm tra vai trò (`roleChecks.ts`) & Cấu hình (`roles.ts`)

1. **Cập nhật `checks` trong `src/org/roles.ts`** (an toàn, không đổi mã vị trí hay số lượng 16 vị trí):
   - `AG-08` (QA Lead): `["tests"]` → `["tests", "stubs", "secrets"]`
   - `AG-07` (Automation Ops): `["secrets"]` → `["secrets", "stubs"]`
   - `AG-10` (Release Manager): `["secrets"]` → `["secrets", "stubs"]`
   - `AG-06` (Frontend / 3D UI): cân nhắc `["stubs", "secrets"]` → `["stubs", "secrets", "tests"]` (mức `warn`, không chặn cứng nếu task chỉ sửa HTML/CSS thuần vì `isCodeFile` không tính `.html`/`.css`).
2. **Đề xuất thêm 1 role check mới (tuỳ chọn ở đợt sau): `json_valid`**:
   - Áp dụng cho `AG-02`, `AG-03`, `AG-09`, `AG-16` (các vị trí thường xuất file `.json`): tự động `JSON.parse()` mọi file `.json` vừa ghi trong lượt đó, báo `fail` ngay nếu lỗi cú pháp JSON (rất nhẹ, 0 phụ thuộc ngoài, tránh tốn 1 vòng review chỉ vì thiếu dấu phẩy JSON).
3. **Chuyển quy tắc kỷ luật chung khỏi 8 file playbook về `src/orchestrator/pipeline.ts`**:
   - Gom 2 dòng lặp *"Chỉ viết đúng phần spec yêu cầu…"* và *"Spec mơ hồ: chọn cách đơn giản nhất…"* vào `PROMPTS.implementation`, và dòng *"Mỗi dòng thay đổi truy ngược được về yêu cầu…"* vào `PROMPTS.review_gemini` / `PROMPTS.review_claude`.
   - Giúp cả 16 vị trí áp dụng đồng nhất và làm 16 file `playbooks/AG-*.md` gọn hơn, tập trung 100% vào chuyên môn từng vai trò.

---

## 8. Quy trình kiểm thử bắt buộc khi sửa Playbook / Roles

Khi một AI khác triển khai các đề xuất ở **Phần B**, bắt buộc chạy:
1. `npx tsc -p . --noEmit` — đảm bảo sạch kiểu sau khi sửa `src/org/roles.ts` / `src/verify/roleChecks.ts` / `src/orchestrator/pipeline.ts`.
2. `npx vitest run test/roles.test.ts` — kiểm tra bắt buộc:
   - Đủ đúng 16 file `playbooks/AG-01.md`…`AG-16.md`.
   - Mọi file đều có `> Tóm tắt:` và đủ các tiêu đề `##` nằm trong `SECTION_HEADINGS` (không sai chính tả tiêu đề gây rớt mục âm thầm).
   - Các test về `withRole`, `formatGuidance`, `runRoleChecks`, `team-aware planning` đều qua.
3. Chạy toàn bộ bộ test `npx vitest run` trước khi commit.
4. Mở tab **Năng lực vị trí** trên giao diện Công ty AI kiểm tra nhanh hiển thị `miniMarkdown`, badge `Kiểm tra riêng` và `Model` của cả 16 vị trí.
