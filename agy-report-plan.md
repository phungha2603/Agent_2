# Auto Video `/video`: nâng cấp giao diện, lộ trình chi tiết (việc 20 của PLAN.md)

CEO chốt ngày 2026-12-09: làm đủ 6 giai đoạn A–F dưới đây với các mặc định ở mục 1. Báo cáo gốc là [agy-report.md](agy-report.md); chỉ đọc nó để hiểu bối cảnh. **Chỗ nào báo cáo gốc khác file này thì làm theo file này.**

Đường dẫn tắt: `video.js`, `video.css`, `video.html`, `style.css`, `common.js` đều nằm trong `src/dashboard/public/`. Số dòng ghi trong file này đo lúc lập (2026-12-09) và sẽ xê dịch khi sửa: tìm bằng Grep tên hàm, rồi Read có `offset`/`limit` (`video.js` dài 2.304 dòng, `style.css` dài 1.990 dòng).

---

## 1. Quyết định đã chốt

| # | Quyết định | Lý do |
|---|---|---|
| Q1 | Mọi CSS mới của `/video` nằm trong file mới `video.css`, nạp sau `style.css`. **Không sửa `style.css`.** | `style.css` dùng chung cho 7 trang. `company.css`, `trends.css`, `fbpredict.css` đã làm cùng cách. |
| Q2 | Các luật `.vid-*` cũ vẫn để trong `style.css`, chưa gom sang `video.css`. CEO xem lại sau giai đoạn F. | Gom lại thì phải đổi thứ tự áp dụng CSS của hàng trăm luật. Rủi ro cao mà người dùng không thấy khác gì. |
| Q3 | **Không làm**: dải 4 ô số (KPI), chế độ "Danh sách gọn", ô sắp xếp, ô lọc theo kiểu dựng, nút `‹ 1/N ›` trong Màn duyệt. | Kho mới có 14 video. Cả 4 con số KPI đã có ở khối "Cần bạn xử lý", ở bộ đếm trên chip lọc và ở khung hàng đợi. Màn duyệt đã tự sang việc tiếp theo. Làm khi kho vượt khoảng 40 video. |
| Q4 | Có nút "Ẩn đã dừng", **bật sẵn** khi chưa có lựa chọn cũ. Lựa chọn lọc nhớ ở `localStorage` khoá `vid-prefs-v1`. | 9/14 video đang ở trạng thái "Đã dừng". |
| Q5 | Bấm "Chi tiết" mở **Ngăn chi tiết** `#vid-detail` ở bên phải, có tab. Thẻ không còn bung ra cả lưới. Video chờ duyệt vẫn mở Màn duyệt toàn màn hình như cũ. | Bung thẻ (`.vid-job.open`, `grid-column: 1 / -1`) làm cả lưới nhảy và đổ ra một cột rất dài. |
| Q6 | **Nhật ký** mỗi video làm lại thành danh sách chữ to, rõ (mục C4). Chỉ sửa phía giao diện. | CEO yêu cầu thêm ngày 2026-12-09. Máy chủ chỉ gửi 40 dòng gần nhất (`progress.slice(-40)` trong `snapshot()` ở `src/integrations/video/service.ts`); **giữ nguyên** con số này. |
| Q7 | Nút hành động chính trên thẻ và trong khối "Cần bạn xử lý" dùng lớp mới `.btn-cta`: nền `--accent-tint`, chữ `--accent-ink`. Không dùng nền `--accent` đặc. | Giữ nguyên tắc "một màu nhấn mỗi màn hình" của commit `45578a5`: nền hổ phách đặc chỉ dành cho nút "+ Video giải thích" và nút quyết định trong Màn duyệt. |
| Q8 | Lỗi cần sửa: B1, B3, B4, B5, B7 của báo cáo, cộng **B9** (báo cáo bỏ sót). B2 được chữa ở giai đoạn D. **Bỏ B6**: gán `disabled` cho `div` không có tác dụng, còn nút thì được bật lại trong `finally`. | Đã đối chiếu từng lỗi với mã. |
| Q9 | Chỉ commit/push khi CEO bảo. Xong mỗi giai đoạn thì báo CEO: đã làm gì, tiêu chí nào qua, ảnh chụp ở đâu. | CEO sẽ tự kiểm. |

## 2. Không được làm

- Không sửa `style.css`, `common.js`, các trang khác (`index`, `seo`, `trends`, `fbpredict`, `flows`, `github`, `company/*`), backend (`src/integrations/video/*`, `src/dashboard/server.ts`).
- Không làm các mục ở Q3.
- Không đổi `id` hay `data-k` của các ô trong biểu mẫu tạo video, vì `FORM_KEYS` và `DRAFT_KEYS` (khoảng dòng 1757 của `video.js`) đọc theo `id`. Không đổi tên các khoá lưu: `vid-form` và `vid-from-trend` (`localStorage`), `vid-drafts` (`sessionStorage`).
- Giữ nguyên **từng chữ** của `esc(st.runnerUp.name)` và `esc(st.runnerUp.why)` trong `filmStyleBlock`: `test/videoHardening.test.ts` (khoảng dòng 450) đọc thẳng `video.js` để tìm hai chuỗi này.
- Không thêm thư viện npm. Không dùng `MutationObserver`. Không dùng `!important`.
- Không dùng emoji hay ký tự làm icon (kể cả `⚠`, `◐`, `▶`): icon chỉ qua `ico(name)` của `common.js`. Không glow, không gradient màu, không viền một bên, chữ ≥ 12px (`docs/dashboard-ui.md`).
- **Không khởi động lại dashboard thật** (cổng 4000; cổng 4100 là cổng chia sẻ của nó). Kiểm giao diện bằng bản thử ở mục 4.
- Không commit, không push khi CEO chưa bảo.

## 3. Luật chung

- Làm đúng thứ tự A → B → C → D → E → F. Giai đoạn trước qua hết tiêu chí mới sang giai đoạn sau. Trong giai đoạn, làm theo thứ tự các bước.
- Sau **mỗi bước** sửa `video.js`, chạy:
  ```sh
  node --check src/dashboard/public/video.js
  npx tsc -p . --noEmit
  npx vitest run test/videoHardening.test.ts
  ```
  Cả ba phải sạch.
- Chữ hiển thị viết tiếng Việt. Tên biến, tên hàm, tên class viết tiếng Anh. Comment chỉ để giải thích lý do khó thấy, viết tiếng Anh.
- Dữ liệu nào đưa vào HTML cũng phải qua `esc()`. Thuộc tính `href` chỉ nhận URL `http(s)` đã `esc()`.
- Phần tử bấm được mà không phải `<button>` hay `<a>` thì phải có `role="button" tabindex="0"` ngay trong template (`docs/dashboard-ui.md`).
- **Thứ tự áp dụng CSS.** `video.css` nạp sau `style.css`, nên hai luật có cùng độ ưu tiên thì luật trong `video.css` thắng. Nhưng `style.css` có nhiều luật độ ưu tiên cao hơn, ví dụ `.vid-job.open .vid-cover`, `.vid-cover.short img`, `.vid-rv-grid.final.short`, `.vid-job:has(.vid-menu[open])`. Muốn đè chúng thì dùng selector có id (`#vid-jobs …`, `#vid-review …`, `#vid-detail …`) hoặc thêm class.
- Khối `@media` không làm tăng độ ưu tiên. Một luật không nằm trong `@media` ở `video.css` sẽ đè cả luật cùng selector nằm trong `@media` của `style.css`. Khi đè luật desktop mà vẫn muốn giữ hành vi trên điện thoại, viết lại phần điện thoại trong `@media` của `video.css`.
- Tầng chồng (z-index) hiện có: `.vid-review` và `.vid-settings` là 60, backdrop của chúng là 55. Ngăn chi tiết dùng 60/55. Hộp thoại tạo video dùng 70/65 (tầng "modal" trong `docs/dashboard-ui.md`). Toast là 80.
- Đọc file theo đoạn, sửa bằng Edit nhỏ, không đọc lại file vừa sửa (`AGENTS.md`, mục "Làm việc tiết kiệm").

## 4. Bản thử để kiểm giao diện

**Mục đích.** Xem giao diện trên bản sao dữ liệu, chạy agent giả, cổng **4200**, không đụng dashboard thật. Nếu cổng 4200 đang bận thì chọn một cổng khác từ 4200 trở lên; tuyệt đối không dùng 4000 hay 4100.

**Dựng bản sao.** Đặt trong thư mục nháp (scratchpad) của phiên, không đặt trong repo. Thay `$S` bằng đường dẫn tuyệt đối.
```sh
S=<scratchpad>/vtrial && mkdir -p $S/data/video
cp /Users/phungha/Agent_2/data/video/{jobs,series,voice-settings}.json $S/data/video/
cd /Users/phungha/Agent_2 && node -e '
const fs = require("fs"), path = require("path");
const S = process.argv[1];
const raw = JSON.parse(fs.readFileSync("data/video/jobs.json", "utf8"));
const list = Array.isArray(raw) ? raw : raw.jobs;
const cp = (id, f) => { if (!f) return; const src = path.join("data/video/jobs", id, f), dst = path.join(S, "data/video/jobs", id, f); if (!fs.existsSync(src)) return; fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };
for (const j of list) cp(j.id, j.thumbnail);
const col = list.find((j) => j.engine === "collab" && j.scenes?.length);
for (const s of col?.scenes ?? []) cp(col.id, s.image);
const fr = list.find((j) => j.stage === "final_review");
if (fr) cp(fr.id, fr.output);
' "$S"
cd $S && DASHBOARD_PORT=4200 MOCK_DELAY_MS=1200 /Users/phungha/Agent_2/node_modules/.bin/tsx /Users/phungha/Agent_2/src/dashboard/server.ts
```
- Dashboard chạy ở thư mục nháp không có `.env`, nên mọi provider là agent giả, không cần mật khẩu và không mở cổng chia sẻ.
- Bản sao chỉ gồm ảnh bìa (khoảng 19 MB), ảnh các cảnh của một video `collab` và file phim của video đang `final_review` (khoảng 69 MB). **Chép file, không symlink** thư mục `jobs/` thật: bản thử có thể xoá file.
- Chạy nền. Xong thì tắt, rồi xoá thư mục nháp.

**Kịch bản kiểm bằng Playwright.** Viết file `<scratchpad>/vcheck.mjs`, không commit. Dùng Playwright 1.65 có sẵn trong `node_modules`:
```js
import { chromium } from "/Users/phungha/Agent_2/node_modules/playwright/index.mjs";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => localStorage.setItem("dash-theme", "dark")); // "light" for the light theme
// Keep the fixture: block live updates (the page then loads once through /api/video).
await page.route("**/api/events?topic=video", (r) => r.abort());
// Turn the copied jobs into every state the UI has to show.
await page.route("**/api/video", async (r) => { const res = await r.fetch(); const d = await res.json(); patchSnapshot(d); await r.fulfill({ response: res, json: d }); });
// Record POSTs instead of running them.
const posts = [];
await page.route("**/api/video/**", (r) => (r.request().method() === "POST" ? (posts.push([r.request().url(), r.request().postData()]), r.fulfill({ json: { ok: true } })) : r.continue()));
await page.goto("http://127.0.0.1:4200/video");
```
`patchSnapshot(d)` sửa trên bản sao trong bộ nhớ, để có đủ các trạng thái mà dữ liệu thật đang thiếu:
- Giữ nguyên video đang `final_review` (`vid-1796806181630-naqz`).
- Một video `styled` có `script` đang `stopped` → `stage = "script_review"`.
- Video `collab` đã chép ảnh cảnh → `stage = "image_review"`. Thêm `imageChecks` cho 2 cảnh: một cảnh `{ scene: 2, ok: false, note: "Có chữ" }`, một cảnh `{ scene: 5, ok: true, mismatch: "Lệch lời đọc" }`.
- Một video `stopped` → `stage = "failed"`, `failedStage = "producing"`, `error = "Lỗi ở bước producing: thử"`, `sceneErrors = [{ scene: 3, error: "Muse không trả về video" }]`, `retryFrom = [{ stage: "producing", label: "Dựng lại" }]`.
- Một video `stopped` khác → `stage = "producing"`, `d.running = <id của nó>`, `work = { done: 4, total: 12 }`, `phase = { text: "Claude dựng phim", at: <5 phút trước> }`. Nối vào `progress` các dòng mẫu sau:
  - 13 dòng `Cảnh n/13: giọng đọc…`;
  - một dòng `⚠ Còn 3 điểm cần xem ở kịch bản`;
  - một dòng có link: `Đã đọc https://vietnamnet.vn/abc.html (5.000 ký tự).`;
  - một dòng `Chạy lại.`;
  - một dòng có ngày hôm trước, để kiểm vạch chia ngày.
- Thêm vào `progress` của video `failed` một dòng `Lỗi ở bước producing: claude CLI exited with code 1`.

**Kiểm bằng số liệu trước, ảnh chụp sau.** Dùng `page.evaluate` để đo. Các hàm trong `video.js` là hàm toàn cục (trang nạp bằng `<script>` thường), nên gọi được `openReview(id)`, `renderVideo()`, `state`. Mỗi giai đoạn chụp tối đa 2 ảnh, lưu vào thư mục nháp, ghi đường dẫn tuyệt đối khi báo CEO.

---

## 5. Giai đoạn A — `video.css` và sửa lỗi (rủi ro thấp)

### A1. Tạo `video.css` và nối vào trang
- Tạo `src/dashboard/public/video.css`. Dòng đầu: `/* Auto Video (/video) only, loaded after style.css by video.html. */`.
- Trong `video.html`, thêm `<link rel="stylesheet" href="video.css" />` ngay sau dòng `style.css`.

### A2. B1: header của Màn duyệt
- **Lỗi.** `renderReview` (khoảng dòng 1737) bọc `.vid-rv-left` trong `<span data-rv-slot="meta">`. Vì vậy các luật `.vid-rv-left { margin-left: auto }`, `.vid-rv-left + .btn-square`, `.vid-rv-head > .muted` không còn bắt trúng phần tử nào.
- **Sửa ở `video.js`.** Thêm `class="vid-rv-meta"` cho span đó (giữ nguyên `data-rv-slot` và `data-slot-key`).
- **Sửa ở `video.css`.**
  - Desktop:
    - `.vid-rv-meta { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }`
    - `.vid-rv-meta .vid-rv-left { margin-left: 0; }`
    - `.vid-rv-head .btn-square { margin-left: 8px; }`
  - Trong `@media (max-width: 720px)`:
    - `.vid-rv-head .btn-square { margin-left: auto; }` (nút đóng nằm góc phải hàng đầu);
    - `.vid-rv-meta { order: 4; flex: 1 1 100%; margin-left: 0; }`.
- **Tiêu chí xong.** Đo trên bản thử, mở Màn duyệt của video `final_review` (ở bản thử có 2 video chờ duyệt nên hiện "còn N việc chờ"):
  - ở khổ 1440: cạnh phải của `.vid-rv-meta` cách cạnh trái nút đóng ≤ 12px;
  - ở khổ 390: nút đóng nằm ở hàng đầu, sát phải; `h2` và `.vid-rv-meta` mỗi phần tử một hàng.

### A3. B3: phân biệt 3 AI trong khung bàn luận
- **Lỗi.** `.vid-turn.who-claude/gemini/muse` (`style.css` khoảng dòng 1378–1380) có độ ưu tiên cao hơn `.vid-turn` ở dòng 1618, nên mỗi AI còn một viền trái 1px có màu riêng. Như vậy là viền một bên, trái quy ước.
- **Sửa ở `video.css`.**
  - Xoá màu viền trái: `.vid-turn.who-claude, .vid-turn.who-gemini, .vid-turn.who-muse { border-left-color: var(--card-border); }`.
  - Thêm chấm 6px trước tên AI, giống `.talk-msg .talk-head b::before` (`style.css` khoảng dòng 1624): `.vid-turn b::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; background: var(--text-muted); }`.
  - Mỗi AI một màu chấm: `.vid-turn.who-claude b::before { background: var(--eng-claude); }`, và tương tự cho `gemini`, `muse`. Ba biến này có sẵn ở `style.css:642–643`, có cả màu cho theme sáng.
- **Tiêu chí xong.** `getComputedStyle` cho thấy `border-left-color` bằng ba cạnh còn lại; `::before` của `.vid-turn.who-claude b` có màu khác `.who-gemini`.

### A4. B4: menu "Thêm"
- **Sửa ở `video.js`, `renderJobCard`.** Đổi nội dung `<summary>` của `.vid-menu` từ `${ico("download")}Thêm` thành `Thao tác${ico("chev-down")}`. Giữ nguyên `aria-label`.
- **Đóng menu khi bấm ra ngoài hoặc bấm một mục.** Ở đầu listener `click` toàn cục (khoảng dòng 2226), **trước** dòng `if (!btn || …) return;`, thêm:
  ```js
  for (const m of document.querySelectorAll(".vid-menu[open]"))
    if (!m.contains(e.target) || e.target.closest(".vid-menu-list a, .vid-menu-list button")) m.open = false;
  ```
  Bấm vào chính `<summary>` thì để trình duyệt tự đóng/mở như bình thường.
- **Phím Esc.** Trong listener `keydown`, nhánh `Escape`: nếu đang có `.vid-menu[open]` thì đóng hết rồi `return`, trước mọi nhánh khác.
- **Sửa ở `video.css`.** `.vid-menu-list { left: auto; right: 0; }`.
- **Tiêu chí xong.** Ở bản thử:
  - mở menu của thẻ ở cột phải: `getBoundingClientRect().right` của `.vid-menu-list` ≤ `innerWidth`;
  - bấm ra ngoài thì `open === false`;
  - bấm "MP4" thì menu đóng;
  - nhấn Esc thì menu đóng.

### A5. B5: dùng thẻ bằng bàn phím
- **Sửa ở `renderJobCard`.**
  - `div.vid-cover` thêm `role="button" tabindex="0" aria-label="Mở chi tiết: <tiêu đề đã esc>"`.
  - `b.vid-title` thêm `role="button" tabindex="0"`.
- **Sửa ở listener `keydown`.** Ở đầu listener, thêm: nếu phím là `Enter` hoặc `" "`, và `e.target` khớp `[role="button"][data-action^="vid-"]` nhưng không phải `BUTTON`, thì `e.preventDefault(); e.target.click(); return;`.
- **Tiêu chí xong.** Focus vào ảnh bìa, nhấn Enter: thẻ mở ra (ở giai đoạn A vẫn là `vid-toggle`; từ giai đoạn C sẽ mở ngăn chi tiết).

### A6. B7: dòng phụ trên topbar ở điện thoại
- **Sửa ở `video.css`.** `@media (max-width: 720px) { .topbar-sub { display: none; } }`.
- **Tiêu chí xong.** Ở khổ 390, `.topbar-sub` có `display: none`.

### A7. B9 (lỗi mới): giá trị ô nhập bị mang sang video kế tiếp
- **Lỗi.** Duyệt xong, `reviewNext` gọi `openReview(next)`. Nhưng `renderReview` (khoảng dòng 1730–1752) lấy giá trị mọi `[data-k]` của video **cũ** rồi gán vào video **mới**. Mục bị mang sang gồm ô "Vẽ lại cảnh N" và ghi chú ảnh `note-N`, lựa chọn đăng (`yt`, `fb-on`, `privacy`, `publish-at`), và cả vị trí đang phát của trình phát (`time`).
- **Sửa.** Ngay trước dòng `box.dataset.job = job.id;`, thêm `const sameJob = box.dataset.job === job.id;`. Chỉ chạy vòng khôi phục `kept` và dòng đặt `currentTime = time` khi `sameJob`.
- **Tiêu chí xong.** Ở bản thử, chạy bằng `page.evaluate`:
  1. `openReview(<id image_review>)`;
  2. gõ "abc" vào `[data-k="note-0"]`;
  3. `openReview(<id final_review>)`, rồi `openReview(<id image_review>)` lần nữa;
  4. `[data-k="note-0"]` **không** còn "abc", và giá trị mặc định của các ô vẫn đúng.

**Giai đoạn A xong khi** ba lệnh ở mục 3 sạch, các tiêu chí A2–A7 qua, và `git status` chỉ cho thấy `video.html`, `video.js` và `video.css` (mới) bị đổi.

---

## 6. Giai đoạn B — trang chính (rủi ro trung bình)

### B1. Thanh công cụ và thứ tự các khối
- **Thứ tự mới** trong template ở đầu `renderVideo` (khoảng dòng 140–247): thanh công cụ → `#vid-todo` → `#vid-create` (giai đoạn E sẽ chuyển nó thành hộp thoại) → `#vid-queue-panel` → khung "Video" → `#vid-perf` → `#vid-series-panel`.
- **Thanh công cụ** (`.vid-toolbar`):
  - Bên trái: `+ Video giải thích` (`btn-primary`) và `+ Phim AI dài tập` (`btn`).
  - Bên phải, gom trong `<span class="vid-toolbar-right">` có `margin-left: auto`:
    - `#vid-health`, có `data-tab="config"`;
    - nút mới `<button class="btn btn-ghost" id="vid-models-btn" data-action="vid-settings" data-tab="models">`;
    - nút `Cài đặt` (`data-tab="config"`).
- **Chữ của `#vid-health`** (khoảng dòng 331): `<i class="vid-dot"></i>${ready}/${services.length} dịch vụ`, cộng ` · ${missing} chưa nối` nếu có (giữ class `.ok`/`.off`). Chấm màu xanh khi đủ dịch vụ, màu hổ phách khi có dịch vụ chưa nối.
- **Gỡ `<details id="vid-models">` khỏi trang chính.** Thay bằng `<div id="vid-models" class="vid-models"></div>`, đặt trong ngăn Cài đặt, trong một khối mới `<div class="vid-settings-voices" data-settings-sec="models">`, ngay sau khối Kết nối.
- **Sửa `renderModels`.**
  - Bỏ `<summary>` và dãy chip. Phần đầu khối thành `<div class="panel-title">Model đang dùng <span class="muted small">${rows.length} bước · ${used.length} model</span></div>`; bảng và dòng ghi chú cuối giữ nguyên.
  - Đặt chữ cho nút: `$("#vid-models-btn").textContent = \`Model (${used.length})\``.
- **Action `vid-settings`.** Nhận `ds.tab`. Ở giai đoạn B, mở ngăn xong thì cuộn tới `[data-settings-sec="${ds.tab}"]`; giai đoạn E sẽ đổi thành chuyển tab.
- **Tiêu chí xong.**
  - `document.querySelector("#view-video #vid-models") === null`.
  - Bấm nút Model: ngăn Cài đặt mở, phần "Model đang dùng" nằm trong khung nhìn của ngăn.
  - Ở khổ 1440, thanh công cụ nằm trên một hàng.

### B2. Khối "Cần bạn xử lý" (`renderTodo`)
- **Thêm hàm dùng chung `vidHow(job, d)`** (dùng cho thẻ, khối "Cần bạn xử lý" và ngăn chi tiết), lấy từ logic của `jobChips`:
  - `styled` → `Phim phong cách · ${job.styled.name || "AI đang chọn"}`;
  - `collab` có `seriesId` → `Phim dài tập`;
  - `collab` không có `seriesId` → `AI phối hợp`;
  - `lumreels` → `LumReels · ${templateId}`;
  - còn lại → `Giải thích`.
- **Dòng của mỗi mục.** Dưới tiêu đề thêm `<div class="muted small">${esc(vidHow(j, d))}</div>`. Dòng lỗi rút gọn (nếu có) giữ nguyên.
- **Nút.** Mục chờ duyệt đổi lớp `btn-primary` thành `btn-cta`. Mục lỗi thêm lớp `btn-cta is-err`.
- **CSS ở `video.css`.**
  - `.btn-cta { background: var(--accent-tint); color: var(--accent-ink); border: 1px solid color-mix(in srgb, var(--accent-ink) 55%, transparent); }`;
  - `.btn-cta:hover { background: color-mix(in srgb, var(--accent) 22%, transparent); }`;
  - `.btn-cta.is-err { background: transparent; color: var(--red-soft); border-color: color-mix(in srgb, var(--red) 45%, var(--card-border)); }`;
  - viền khung khối: `.vid-todo { border-color: color-mix(in srgb, var(--accent) 45%, var(--card-border)); }` (đang là màu cứng `#f5a524`).
- **Tiêu chí xong.** `getComputedStyle` của nút chờ duyệt có `background-color` khác `--btn-bg` và chữ bằng `--accent-ink`. Kiểm cả theme sáng.

### B3. Hàng đợi (`renderVideoQueue`)
- **Dòng của video đang chạy.**
  - Thêm class `is-running` cho dòng.
  - Dưới dòng chữ, thêm thanh tiến độ: `<div class="vid-q-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Tiến độ"><span style="width:${pct}%"></span></div>`.
  - Cách tính `pct`: có `work` thì `round(done / total × 100)`; không có thì `round(chỉ số bước hiện tại trong job.flow / số bước × 100)`.
  - Thêm một dòng `muted small` một hàng (cắt bằng `text-overflow: ellipsis`): dòng nhật ký mới nhất, `job.progress.at(-1)?.text`, bỏ ký tự `⚠` ở đầu.
  - Thêm `j.progress.at(-1)?.text` vào `key` của khung để khung vẽ lại khi có dòng nhật ký mới.
- **CSS.** Thanh cao 4px, nền `var(--track)`, phần đã chạy màu `var(--blue)` (cùng màu với bước đang chạy trên `.vid-steps`). Dòng trạng thái dùng `font-variant-numeric: tabular-nums`.
- **Tiêu chí xong.** Ở bản thử, video đang chạy có `.vid-q-bar` với `aria-valuenow="33"` (4/12).

### B4. Thẻ video nằm ngang, ảnh bìa đúng tỷ lệ
- **Cấu trúc mới của `renderJobCard`.** Ở giai đoạn B vẫn dùng `vid-toggle` và vẫn giữ `.vid-job-body`; giai đoạn C mới bỏ.
  ```html
  <div class="vid-cover ${format}" data-action="vid-toggle" data-job role="button" tabindex="0" aria-label="Mở chi tiết: …">
    <img …> | <span class="vid-cover-ph">${ico("clapper")}<span>${tên bước}</span></span>
  </div>
  <div class="vid-tile-info">
    <div class="vid-tile-top">${vidBadge(...)}<span class="vid-flags">…</span><time class="vid-date">dd/mm</time></div>
    <b class="vid-title" data-action="vid-toggle" data-job role="button" tabindex="0" title="<tiêu đề đầy đủ>">…</b>
    <div class="vid-meta" title="…">${vidHow} · ${VID_FMT} · ${VID_DUR}</div>
    ${chưa xong ? renderSteps(job) : ""}
    <div class="small vid-status" data-live="status">…</div>
    <div class="vid-actions">…</div>
  </div>
  <div class="vid-job-body">…như cũ…</div>
  ```
- **Chi tiết từng phần.**
  - **Bỏ `.vid-cover-badge`** khỏi thẻ video. Thẻ phim dài tập (`renderSeriesCard`) **giữ nguyên**.
  - **"Chưa xong"** nghĩa là `stage` không phải `approved`, `published` hay `stopped`.
  - **Phần tử `data-live="status"` luôn có mặt**, vì `renderVideo` vá vào nó. Khi rỗng thì ẩn bằng `.vid-status:empty { display: none; }`.
  - **`.vid-flags`**: chữ 12px màu `--text-dim`, nối bằng ` · `. Gồm các nhãn có điều kiện: `Tiếng Anh`, `${n} cảnh lỗi` (thêm class màu `--red-soft`), `Có gói SEO`, `Đã lên YouTube`, `Đã lên Facebook`.
  - **Ngày**: lấy từ `createdAt`, dạng `dd/mm`, font `--mono`.
  - **Xoá `jobChips`** vì không còn ai dùng.
  - **Nút hành động**, theo thứ tự:
    1. Video chờ duyệt: `btn-cta` với chữ `VID_NEED`.
    2. Video lỗi: `btn-cta is-err` "Xử lý lỗi" (`vid-toggle` ở giai đoạn B).
    3. "Chi tiết".
    4. Menu "Thao tác".
- **CSS ở `video.css`.** Chỉ áp cho `#vid-jobs`, không đụng `#vid-series`.
  ```css
  #vid-jobs { grid-template-columns: repeat(auto-fill, minmax(400px, 1fr)); gap: 14px; }
  #vid-jobs .vid-job { flex-direction: row; align-items: stretch; }
  #vid-jobs .vid-cover { flex: 0 0 auto; width: 96px; aspect-ratio: 9 / 16; align-self: flex-start; }
  #vid-jobs .vid-cover.square { width: 112px; aspect-ratio: 1; }
  #vid-jobs .vid-cover.long { width: 148px; aspect-ratio: 16 / 9; }
  #vid-jobs .vid-cover img { object-fit: cover; background: none; }
  #vid-jobs .vid-tile-info { flex: 1 1 auto; min-width: 0; }
  #vid-jobs .vid-actions { margin-top: auto; }
  ```
  - `.vid-title`: 14px, `font-weight: 600`, tối đa 2 dòng (`display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden`).
  - `.vid-meta`: một dòng, `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`, 12px, màu `--text-dim`.
  - `.vid-tile-top`: `display: flex; align-items: center; gap: 8px`; `.vid-date` có `margin-left: auto`.
  - `.vid-cover-ph`: cột, căn giữa, màu chữ `#a1a1a6`.
  - Thẻ đang mở ở giai đoạn B (`.vid-job.open`): phần thân vẫn rơi xuống dưới, rộng 100% (`flex-wrap: wrap`). Đây là trạng thái tạm, chỉ cần không vỡ.
  - Điện thoại (`max-width: 560px`): `#vid-jobs { grid-template-columns: minmax(0, 1fr); }`, ảnh bìa rộng 84px.
- **Tiêu chí xong.**
  - Ảnh bìa của video 9:16 có `object-fit: cover`, và `img.getBoundingClientRect()` có rộng/cao khớp khung `.vid-cover` (lệch ≤ 1px).
  - Số cột thẻ: 2 ở khổ 1280, 3 ở khổ 1440, 1 ở khổ 390 (đếm số giá trị `offsetTop` khác nhau của hàng đầu).
  - Tiêu đề dài không vượt 2 dòng.
  - Video `approved` không có `.vid-steps`.
  - Thẻ phim dài tập vẫn giữ ảnh bìa và nhãn như cũ.

### B5. Bộ lọc: "Ẩn đã dừng", tìm theo tên phong cách, nhớ lựa chọn
- **Thêm vào `state`** thuộc tính `hideStopped`.
- **Hai hàm mới**, đặt cạnh `readJsonStore`:
  ```js
  const VID_PREFS = "vid-prefs-v1";
  function loadVidPrefs() {
    const p = readJsonStore(localStorage, VID_PREFS);
    state.filter = VID_FILTERS.some(([k]) => k === p.filter) ? p.filter : "all";
    state.hideStopped = typeof p.hideStopped === "boolean" ? p.hideStopped : true;
  }
  function saveVidPrefs() { writeJsonStore(localStorage, VID_PREFS, { filter: state.filter, hideStopped: state.hideStopped }); }
  ```
  Gọi `loadVidPrefs()` ngay trước dòng `loadVideo();` ở cuối file. Không lưu ô tìm kiếm.
- **`vidVisible`.** Một video bị ẩn khi `state.hideStopped && state.filter !== "stopped" && j.stage === "stopped"`. Chuỗi được tìm gồm thêm `j.styled?.name` và `j.lumreels?.templateId`.
- **`renderFilter`.**
  - Sau các chip, thêm nút `<button class="filter vid-hide-stopped" data-action="vid-hide-stopped" aria-pressed="…">Ẩn đã dừng</button>`. Nút đang bật thì có `${ico("check")}` đứng trước chữ.
  - Thêm `<div class="muted small vid-filter-note" id="vid-filter-note"></div>` vào khung `#vid-filter`, vẽ một lần cùng ô tìm kiếm.
- **Cuối `renderVideo`.** Đếm số video đang hiện (`shown`) và tổng (`total`).
  - Nếu `shown < total`: `#vid-filter-note` ghi `Đang hiện ${shown}/${total} video.` kèm nút `<button class="btn btn-small-inline" data-action="vid-filter-reset">Hiện tất cả</button>`.
  - Nếu bằng nhau: để rỗng.
  - Dòng `.vid-none` giữ chữ "Không có video nào khớp bộ lọc."
- **Action.**
  - `vid-filter` và `vid-hide-stopped` (đảo `state.hideStopped`) gọi `saveVidPrefs()` rồi `renderVideo()`.
  - `vid-filter-reset` đặt `filter = "all"`, `q = ""`, `hideStopped = false`, xoá chữ trong `#vid-search`, rồi gọi `saveVidPrefs()` và `renderVideo()`.
- **Ô tìm kiếm.** Trong listener `input` (khoảng dòng 2250), thay lời gọi `renderVideo()` bằng `renderVideoSoon()`; khai báo `const renderVideoSoon = debounce(() => state.video && renderVideo(), 150);` (`debounce` có sẵn ở `common.js:48`).
- **Tiêu chí xong.**
  - Lần đầu mở trang (đã xoá khoá `vid-prefs-v1`): không thẻ nào `stopped` hiện ra; nút "Ẩn đã dừng" có `aria-pressed="true"`; `#vid-filter-note` ghi đúng số.
  - Bấm chip "Đã dừng": hiện đủ các video đã dừng.
  - Chọn "Đã duyệt", tắt "Ẩn đã dừng", rồi tải lại trang: vẫn đúng hai lựa chọn đó.
  - Gõ `chalkboard` vào ô tìm kiếm: chỉ còn video có phong cách Chalkboard.

**Giai đoạn B xong khi** ba lệnh ở mục 3 sạch, các tiêu chí B1–B5 qua, có ảnh chụp trang chính ở khổ 1440 theme tối và khổ 1440 theme sáng.

---

## 7. Giai đoạn C — Ngăn chi tiết và nhật ký mới (rủi ro cao: kiểm từng nút)

### C1. Khung ngăn chi tiết, mở và đóng
- **Template.** Trong template của `renderVideo`, cạnh ngăn Cài đặt, thêm:
  ```html
  <div id="vid-detail-backdrop" class="backdrop" data-action="vid-detail-close" hidden></div>
  <aside id="vid-detail" class="drawer vid-detail" hidden role="dialog" aria-modal="true" aria-labelledby="vid-detail-title"></aside>
  ```
  Thêm hai phần tử này vào lệnh `document.body.append(...)` (khoảng dòng 293).
- **`state`** thêm `detail: null` (id video), `detailTab: "overview"`, `logIssues: false`.
- **Hàm mới.**
  - `syncNoScroll()`: bật class `vid-noscroll` cho `body` khi một trong các khung `#vid-review`, `#vid-settings`, `#vid-detail`, `#vid-create` đang hiện (`#vid-create` từ giai đoạn E). Thay **cả ba chỗ** đang tự bật/tắt class này: `openReview`/`closeReview` và action `vid-settings`/`vid-settings-close`.
  - `openDetail(id, tab)`:
    1. lưu `detailOpener = document.activeElement`;
    2. đặt `state.detail = id`, `state.detailTab = tab || "overview"`;
    3. xoá `box.dataset.job` để ngăn vẽ lại từ đầu;
    4. gọi `renderDetail()`;
    5. bỏ `hidden` của ngăn và backdrop, gọi `syncNoScroll()`, focus `#vid-detail-title`.
  - `closeDetail()`:
    1. dừng mọi `<video>` trong ngăn;
    2. đặt `state.detail = null`, ẩn ngăn và backdrop, `innerHTML = ""`, xoá các `dataset` (`job`, `struct`, `live`);
    3. gọi `syncNoScroll()`, trả focus cho `detailOpener` nếu nó còn trong trang.
  - `trapTab(e, root)`: tách từ đoạn giữ focus trong Màn duyệt (khoảng dòng 2263–2271) thành hàm dùng chung.
- **Listener `keydown`**, thứ tự xử lý:
  1. Phần tử `role="button"` (A5).
  2. `Escape`: menu → Màn duyệt → hộp thoại tạo video (giai đoạn E) → ngăn chi tiết → ngăn Cài đặt. Đóng khung trên cùng rồi `return`.
  3. `Tab`: giữ focus trong khung trên cùng đang mở. Thứ tự ưu tiên: Màn duyệt → hộp thoại tạo video → ngăn chi tiết.
  4. Các phím riêng của Màn duyệt (⌘↵, Space, J, K): giữ nguyên, chỉ chạy khi Màn duyệt mở.
- **Các chỗ phải mở ngăn thay cho bung thẻ.**
  - Ảnh bìa, tiêu đề và nút "Chi tiết" trên thẻ đổi `data-action` thành `vid-detail`.
  - Nút "Xử lý lỗi" trên thẻ: `vid-detail` với `data-tab="overview"`.
  - Video `approved`/`published` có `output`: thêm nút `<button class="btn btn-small-inline" data-action="vid-detail" data-tab="publish" data-job>Chia sẻ</button>` sau nút "Chi tiết".
  - `vid-open` (nút "Xử lý lỗi" trong khối "Cần bạn xử lý"): gọi `openDetail(ds.job, "overview")`. Không còn đổi bộ lọc.
  - `openLinkedJob`: video không chờ duyệt thì gọi `openDetail(id)`.
  - `openReview`: nếu ngăn chi tiết đang mở thì gọi `closeDetail()` trước.
  - Xoá nhánh `vid-toggle` trong `videoAction`.
- **CSS.**
  - `.vid-detail { width: min(720px, 100vw); z-index: 60; }`
  - `#vid-detail-backdrop { z-index: 55; }`
  - Ở `@media (max-width: 720px)`: ô nhập trong `#vid-detail` có cỡ chữ 16px; nút trong `#vid-detail` cao tối thiểu 40px (giống khối "Phone pass" của `style.css` khoảng dòng 1884).
- **Tiêu chí xong.**
  - Bấm "Chi tiết": ngăn mở. Toạ độ `getBoundingClientRect()` của mọi thẻ trước và sau khi mở **bằng nhau**.
  - Esc đóng ngăn, focus trở lại nút "Chi tiết".
  - Tab và Shift+Tab không thoát ra khỏi ngăn.
  - `/video?job=<id approved>` mở ngăn chi tiết; `/video?job=<id final_review>` mở Màn duyệt.

### C2. Nội dung ngăn và cách vẽ lại
- **`renderDetail()`.** Gọi ngay sau `renderReview()` trong `renderVideo` (khoảng dòng 367, trước các vòng lặp thẻ và trước lệnh `return` sớm), và gọi trong `openDetail`. Khung xử lý, theo đúng cách thẻ đang làm ở `renderVideo` (khoảng dòng 389–421):
  ```js
  const job = state.video?.jobs.find((j) => j.id === state.detail);
  if (!job) { closeDetail(); return toast("Video này không còn trong danh sách."); }
  const { progress, phase, work, updatedAt, stageTimes, ...rest } = job;
  const struct = JSON.stringify([rest, d.running === job.id, d.config]);
  const live = JSON.stringify([progress.length, progress.at(-1)?.text, phase, work, d.queued.indexOf(job.id), d.eta?.[job.id] ?? null, stageTimes]);
  const same = box.dataset.job === job.id;
  ```
  - **Cùng video, `struct` không đổi, `live` đổi:** chỉ vá `[data-live="status"]`, `[data-live="log"]` (mục C4) và `[data-live="times"]`.
  - **Ngược lại, vẽ lại cả ngăn:**
    1. nếu `same`, lưu giá trị mọi `[data-k]` và `scrollTop` của `.drawer-body`;
    2. vẽ lại `innerHTML`;
    3. khôi phục giá trị và `scrollTop` (chỉ khi `same`);
    4. áp tab đang chọn;
    5. gọi `fillOpenLazy(box)` và `fillOpenShare(box)`;
    6. cuộn nhật ký xuống cuối;
    7. ghi lại `dataset.job`, `dataset.struct`, `dataset.live`.
  - **Đổi tab không vẽ lại.** Cả 4 khung tab đều nằm sẵn trong DOM, chỉ bật/tắt `hidden`. Nhờ vậy chữ đang gõ không mất.
- **Phần đầu ngăn.**
  - `.drawer-head` gồm: `vidBadge`; dòng `muted small` ghi `vidHow · khung · thời lượng · ngày tạo`; tiêu đề `<h2 class="drawer-title" id="vid-detail-title" tabindex="-1">`; dòng `<div class="small" data-live="status">`; nút đóng `vid-detail-close`.
  - Dưới đầu ngăn là hàng `.vid-dt-actions`, gồm: nút `btn-cta` "`VID_NEED`" mở Màn duyệt (nếu video đang chờ duyệt); `vidQuickActions(job, d)`; `vidRunTools(job)`.
- **Thanh tab.** `<div class="drawer-tabs" role="tablist">` chứa các nút `<button class="tab" role="tab" data-action="vid-detail-tab" data-tab="…" aria-selected>`. **Tab nào không có nội dung thì không hiện**; tab đang chọn bị ẩn thì quay về `overview`.

  | Tab | Chữ | Hiện khi | Nội dung |
  |---|---|---|---|
  | `overview` | Tổng quan | luôn hiện | Video chờ duyệt: dòng `.vid-card-hint` như cũ. Có `output`: khung `.vid-media` (trình phát và ảnh bìa, lấy từ nhánh thứ ba của `jobBody`). Sau đó: hộp lỗi `job.error`, `sceneErrors`, `retryFrom` (chuyển từ `renderJobCard`), `<div class="vid-dt-steps">${renderSteps(job)}</div>`, `jobSettings(job)` để mở sẵn (thêm tham số `open`), `usageBlock(job)`. |
  | `publish` | Xuất bản & chia sẻ | không chờ duyệt, và `stage` là `approved`/`published` hoặc (`failed`/`stopped` có `output`) | Link đã đăng YouTube/Facebook kèm lượt xem và nút "Cập nhật lượt xem" (hàm `post(...)` của `jobBody`), `shareBlock`, `renderVidSeo`, `publishBlock`. |
  | `script` | Kịch bản & AI | có `job.script`, hoặc `collab.debateCount`, hoặc `styled.review.rounds.length` | `collabStatus`, `filmReviewBlock`, `renderScript` (không bọc `<details>`), `lazyBlock` bản nghiên cứu, `lazyBlock` bàn luận. |
  | `log` | Nhật ký | luôn hiện | Mục C4. |

- **Action `vid-detail-tab`.** Đặt `state.detailTab`, bật/tắt `hidden` của các khung và `aria-selected` của các tab. Khi chuyển sang `publish`: nếu `details[data-share]` đang đóng thì gán `open = true`; listener `toggle` có sẵn sẽ tự gọi `fillShare`.
- **CSS.**
  - `.vid-dt-steps .vid-steps li span { visibility: visible; }`: trong ngăn thì nhãn của mọi bước đều hiện.
  - `.vid-detail .vid-media.short video { height: auto; max-height: 60vh; }`.
- **Rút `jobBody`.** Sau bước này `jobBody` chỉ còn được `renderReview` gọi cho `image_review`. Đổi tên thành `imageReviewView(job, d)`, chỉ giữ nhánh `image_review`. Nhánh `script_review` và nhánh `final_review` của nó đã không ai dùng.
- **Sửa thẻ trong `renderVideo`.**
  - Xoá `.vid-job-body` khỏi `renderJobCard`.
  - Trong vòng vẽ thẻ, xoá các dòng dùng `dataset.open`, dòng `classList.toggle("open")` và phần vá nhật ký của thẻ (thẻ không còn nhật ký).
  - Giữ phần vá `[data-live="status"]`.

### C3. Nối các action vào ngăn (phần rủi ro nhất)
- **`videoAction`, dòng tìm `card`** (khoảng dòng 1831). Thứ tự tìm: Màn duyệt của video đó → **ngăn chi tiết của video đó** → thẻ:
  ```js
  const dt = $("#vid-detail");
  const card = ds.job ? (rv && !rv.hidden && rv.dataset.job === ds.job ? rv : dt && !dt.hidden && dt.dataset.job === ds.job ? dt : document.querySelector(`[data-vjob="${CSS.escape(ds.job)}"]`)) : null;
  ```
- **Chia sẻ và highlight** (khoảng dòng 1907 và 1923). Đổi `document.querySelector(\`details[data-share]…\`)` thành `(card ?? document).querySelector(…)`.
- **Danh sách phải kiểm trong ngăn**, ở bản thử, có chặn POST như mục 4. Mỗi dòng phải có POST đúng địa chỉ và thân đúng giá trị vừa gõ:
  - [ ] Lưu gói SEO: gõ tiêu đề mới, bấm Lưu, thân POST có tiêu đề đó.
  - [ ] Sinh gói xuất bản, chọn một phương án tiêu đề, "Chép bài đăng" (`vid-seo-regen`, `vid-seo-title`, `vid-copy-post`).
  - [ ] Đăng và đăng nhanh: bản thử chưa nối YouTube nên nút bị tắt, kèm dòng báo.
  - [ ] Mở tab "Xuất bản & chia sẻ": `details[data-share]` tự mở và hiện "Chưa bật chia sẻ…" **bên trong ngăn**.
  - [ ] Chạy lại cả video, chạy lại từ bước, chạy lại một cảnh (video `failed`).
  - [ ] Tạm dừng, Tiếp tục, Huỷ, Xoá (POST đúng địa chỉ; có `confirm` thì nhận bằng `page.on("dialog", d => d.accept())`).
  - [ ] Các link tải về (MP4, Kịch bản, Giọng đọc, Phụ đề, Nội dung đăng) có `href` đúng.
  - [ ] "Đánh dấu đã duyệt" của video `stopped` từng tới bước xem video.
  - [ ] "Mở màn duyệt" từ ngăn: ngăn đóng, Màn duyệt mở.
- **Vẽ lại khi có dữ liệu mới.** Đang mở ngăn của video A, gõ chữ vào ô tiêu đề SEO, chuyển sang tab `publish`. Sau đó dùng `page.evaluate` thêm một dòng vào `state.video.jobs[A].progress` rồi gọi `renderVideo()`: tab vẫn là `publish`, chữ vẫn còn. Tiếp theo đổi `state.video.jobs[A].seo.at` để buộc vẽ lại cả ngăn, gọi `renderVideo()`: tab và chữ vẫn còn (ô SEO có khoá theo `seo.at` nên chữ có thể về giá trị mới; chỉ cần không lỗi và tab giữ nguyên).

### C4. Nhật ký mới (yêu cầu của CEO: rõ ràng, chữ to, dễ đọc)

**Thiết kế.** Thay `<pre class="live vid-log">` bằng một danh sách. Mỗi dòng có hai cột: **giờ** (có giây, font `--mono`, màu nhạt) và **nội dung** (chữ 14px, dòng cao 1,55).
- Các dòng `Cảnh n/m: …` liền nhau gộp thành một dòng.
- Cảnh báo và lỗi có icon và nền màu nhẹ.
- Link rút gọn thành tên miền.
- Phần đầu dòng trước dấu `:` in đậm.
- Có vạch chia theo ngày và theo lần "Chạy lại".
- Video đang chạy thì dòng cuối có nhãn "đang làm".

Phía trên danh sách là thanh công cụ nhỏ: số dòng, nút lọc "Chỉ cảnh báo và lỗi (N)", nút "Chép". Ví dụ (dữ liệu thật của video `naqz`):
```
Nhật ký · 40 dòng gần nhất          [Chỉ cảnh báo và lỗi (2)] [Chép]
┌──────────────────────────────────────────────────────────────────┐
│ 09/12                                                            │
│ 09:16:57  Lần 3: Claude duyệt kịch bản…                          │
│ 09:19:15  (!) Claude chưa duyệt sau 3 lần — bạn xem ghi chú…     │ ← nền vàng nhạt
│ 09:23:27  Cảnh 1–13/13: giọng đọc…                               │ ← 13 dòng gộp lại
│ 09:23:47  Claude dựng phim phong cách "Engineering Briefing…"    │
│ 10:00:05  Máy đo vị trí chữ suốt phim: không chỗ nào ra ngoài…   │
│ ─── Chạy lại · 10:40:12 ───────────────────────────────────────  │
│ 10:40:12  Đã đọc vietnamnet.vn/… (5.000 ký tự).                  │ ← link mở tab mới
│ 10:41:03  Gemini · vòng 1 · cảnh 2 (6.3 giây): Khi máy quay…     │ ← phần trước ":" in đậm
│ 10:44:30  Claude sửa 7 lỗi · vòng 1/4…        đang làm           │ ← dòng cuối, màu hổ phách
└──────────────────────────────────────────────────────────────────┘
```
(`(!)` là `ico("alert")`; ký tự `⚠` của máy chủ bị bỏ khi hiển thị.)

**Hàm mới trong `video.js`**, đặt cạnh `stageTimesBlock`:
- `logTime(iso)`: giờ dạng `HH:MM:SS` (`toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })`).
- `logEntries(progress)`: gộp các dòng `Cảnh n/m: <phần còn lại>` liền nhau khi `m` giống nhau, phần còn lại giống hệt nhau và số cảnh tăng đúng 1:
  ```js
  const LOG_SCENE = /^Cảnh (\d+)\/(\d+): (.+)$/;
  function logEntries(progress) {
    const out = [];
    for (const p of progress) {
      const m = p.text.match(LOG_SCENE);
      const g = out[out.length - 1]?.group;
      if (m && g && g.total === m[2] && g.rest === m[3] && Number(m[1]) === g.to + 1) {
        g.to = Number(m[1]);
        out[out.length - 1].end = p.at;
        continue;
      }
      out.push({ at: p.at, end: null, text: p.text, group: m ? { from: Number(m[1]), to: Number(m[1]), total: m[2], rest: m[3] } : null });
    }
    return out;
  }
  ```
  Dòng gộp hiển thị `Cảnh ${from}–${to}/${total}: ${rest}`. Thuộc tính `title` của dòng ghi khoảng giờ `logTime(at)–logTime(end)`.
- `logKind(text)`: `err` khi text bắt đầu bằng `Lỗi` hoặc `⚠ LỖI`; `warn` khi bắt đầu bằng `⚠`; `rerun` khi bắt đầu bằng `Chạy lại`; còn lại là chuỗi rỗng. Với `err` và `warn`, bỏ `⚠` và khoảng trắng ở đầu trước khi hiển thị.
- **Đổi mã bước thành tên bước.** Với text bắt đầu bằng `Lỗi ở bước <mã>`, thay `<mã>` bằng `vidStepLabel(<mã>, job.engine)`. Ví dụ `producing` → "Dựng phim" với phim phong cách.
- `logTextHtml(text)`: tách text theo regex `/https?:\/\/[^\s)"'<>]+/g`. Phần không phải link thì `esc()`. Phần link: bỏ dấu `.,;:` ở cuối, rồi tạo `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(url)}">${esc(nhãn)}</a>`. Nhãn là `Google News` khi `hostname === "news.google.com"`; còn lại là `hostname` bỏ `www.`, cộng thêm `/…` nếu đường dẫn dài hơn `/`. Bọc `new URL()` trong `try`.
- **In đậm phần đầu dòng.** Nếu text khớp `/^([^:\n]{2,48}): ([\s\S]+)$/` và phần đầu không chứa `http`, hiển thị `<b>${logTextHtml(đầu)}</b>: ${logTextHtml(sau)}`.
- `logItemsHtml(job, d)`: trả về chuỗi các `<li>`:
  - Vạch ngày: `<li class="vid-log-day">dd/mm</li>`, đặt trước dòng đầu tiên và mỗi khi ngày đổi.
  - Dòng `rerun`: `<li class="vid-log-sep"><span>${text đã esc} · ${logTime}</span></li>`.
  - Dòng thường: `<li class="vid-log-row ${kind}" title="…"><time datetime="${at}">${logTime(at)}</time><span class="vid-log-text">${kind ? ico("alert") : ""}${nội dung}</span></li>`.
  - Dòng cuối, khi `d.running === job.id`: thêm class `is-now` và `<span class="vid-log-now">đang làm</span>` ở cuối dòng.
- `logBlock(job, d)`: thanh công cụ cộng danh sách.
  - Thanh công cụ là `.vid-log-bar`, gồm:
    - `Nhật ký · ${n} dòng gần nhất`, có `title="Máy chủ gửi 40 dòng gần nhất"` khi `n === 40`;
    - nút `filter` `data-action="vid-log-issues"` có `aria-pressed`, chữ "Chỉ cảnh báo và lỗi (N)", bị tắt (`disabled`) và đổi chữ thành "Không có cảnh báo" khi N = 0;
    - nút `btn btn-small-inline` `data-action="vid-log-copy"` chữ "Chép".
  - Danh sách: `<ol class="vid-log${state.logIssues ? " only-issues" : ""}" data-live="log">${logItemsHtml(job, d)}</ol>`.
- **Action.**
  - `vid-log-issues`: đảo `state.logIssues`, bật/tắt class `only-issues` của `.vid-log` trong ngăn và `aria-pressed`. Không vẽ lại.
  - `vid-log-copy`: chép `job.progress.map((p) => \`${logTime(p.at)}  ${p.text}\`).join("\n")` bằng `navigator.clipboard.writeText`. Lỗi thì dùng `prompt(...)` giống `vid-copy-post`. Xong báo toast "Đã chép nhật ký".
- **Vá khi có dòng mới.** Trong nhánh "chỉ `live` đổi" của `renderDetail`:
  1. ghi nhớ `atEnd = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 24`;
  2. gán `ol.innerHTML = logItemsHtml(job, d)`;
  3. nếu `atEnd` thì `ol.scrollTop = ol.scrollHeight`;
  4. cập nhật số N và số dòng trên thanh công cụ (đặt `data-live="log-count"` cho phần tử chứa số).
- **Thời gian từng bước.** Tab "Nhật ký" có thêm khối thời gian từng bước, đặt **trên** nhật ký. Đổi `stageTimesBlock` để trả về khối luôn mở, không dùng `<details>`: `<div class="vid-dt-times" data-live="times"><div class="panel-sub">Thời gian từng bước: máy chạy …, chờ bạn …</div><div class="vid-times">…</div></div>`. Sau giai đoạn C, chỉ ngăn chi tiết dùng hàm này.
- **CSS ở `video.css`.** Đè `.vid-log { max-height: 220px; white-space: pre-wrap }` của `style.css`:
  ```css
  .vid-log { list-style: none; margin: 0; padding: 0; max-height: calc(100vh - 300px); overflow-y: auto; white-space: normal; border: 1px solid var(--card-border); border-radius: var(--radius-sm); background: var(--card-bg-2); }
  .vid-log-row { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: 12px; padding: 7px 12px; border-bottom: 1px solid var(--row-line); font-size: 14px; line-height: 1.55; color: var(--text); }
  .vid-log-row time { font-family: var(--mono); font-size: 12.5px; color: var(--text-dim); font-variant-numeric: tabular-nums; padding-top: 2px; }
  .vid-log-text { overflow-wrap: anywhere; }
  .vid-log-text b { font-weight: 600; }
  .vid-log-text .ico { margin-right: 6px; vertical-align: -2px; }
  .vid-log-row.warn { background: color-mix(in srgb, var(--yellow) 8%, transparent); }
  .vid-log-row.warn .ico { color: var(--yellow-soft); }
  [data-theme="light"] .vid-log-row.warn .ico { color: #92600a; }
  .vid-log-row.err { background: color-mix(in srgb, var(--red) 9%, transparent); }
  .vid-log-row.err .vid-log-text { color: var(--red-soft); }
  .vid-log-row.is-now time, .vid-log-now { color: var(--accent-ink); }
  .vid-log-now { margin-left: 8px; font-size: 12px; white-space: nowrap; }
  .vid-log-day { position: sticky; top: 0; z-index: 1; padding: 4px 12px; font-family: var(--mono); font-size: 12px; color: var(--text-dim); background: var(--card-bg-2); border-bottom: 1px solid var(--card-border); }
  .vid-log-sep { padding: 6px 12px; font-size: 12px; color: var(--text-dim); border-bottom: 1px dashed var(--card-border); }
  .vid-log.only-issues .vid-log-row:not(.warn):not(.err), .vid-log.only-issues .vid-log-sep { display: none; }
  .vid-log-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .vid-log-bar > :first-child { margin-right: auto; }
  @media (max-width: 560px) { .vid-log-row { grid-template-columns: 60px minmax(0, 1fr); gap: 8px; padding: 6px 10px; } }
  ```
  Ở cả hai theme, kiểm độ tương phản của chữ trong dòng `warn` và `err` (≥ 4,5:1).
- **Tiêu chí xong**, trên video `producing` của bản thử:
  - 13 dòng `Cảnh n/13` hiện thành **một** dòng `Cảnh 1–13/13: giọng đọc…`.
  - Dòng `⚠ …` có class `warn`, có `svg.ico`, và chữ hiển thị không còn ký tự `⚠`.
  - Dòng có link hiện "vietnamnet.vn/…", và `href` là link đầy đủ.
  - Dòng `Chạy lại.` thành `.vid-log-sep`. Có `.vid-log-day` ở dòng đầu và ở chỗ đổi ngày.
  - Dòng cuối có `.is-now` và chữ "đang làm".
  - `getComputedStyle(.vid-log-text).fontSize === "14px"`.
  - Bấm "Chỉ cảnh báo và lỗi": chỉ còn dòng `warn`/`err`.
  - Video `failed`: dòng lỗi có class `err` và ghi "Lỗi ở bước Dựng phim" (không còn `producing`).
  - Thêm một dòng bằng `page.evaluate` rồi `renderVideo()`: dòng mới xuất hiện, danh sách vẫn cuộn ở cuối.

**Giai đoạn C xong khi** ba lệnh ở mục 3 sạch, mọi ô trong danh sách C3 được đánh dấu, các tiêu chí C1 và C4 qua, `document.querySelector(".vid-job-body, .vid-job.open") === null`, và có ảnh chụp ngăn chi tiết đang ở tab "Nhật ký" (khổ 1440, theme tối).

---

## 8. Giai đoạn D — Màn duyệt (rủi ro trung bình)

### D1. Mỗi cột cuộn riêng trên màn rộng
- **`renderReview`.** Thêm class `is-cols` cho `.vid-rv-body` khi `stage` là `script_review` hoặc `final_review`. Màn duyệt ảnh vẫn cuộn chung một khối.
- **CSS ở `video.css`.**
  ```css
  @media (min-width: 1101px) {
    .vid-rv-body.is-cols { overflow: hidden; display: flex; flex-direction: column; }
    .vid-rv-body.is-cols > .vid-rv-grid { flex: 1; min-height: 0; grid-template-rows: minmax(0, 1fr); align-items: stretch; }
    .vid-rv-body.is-cols > .vid-rv-grid > * { min-height: 0; overflow-y: auto; position: static; }
    .vid-rv-grid.final.short { grid-template-columns: minmax(280px, 340px) minmax(0, 1.15fr) minmax(300px, 380px); }
  }
  ```
  - Bố cục `final.long` có 2 hàng: đặt `grid-template-rows: auto minmax(0, 1fr)`. Cột phải vẫn trải `grid-row: 1 / span 2` như luật cũ.
  - Hiện chưa có video 16:9 nào, nên với bố cục này chỉ cần không vỡ.
- **Tiêu chí xong.** Ở khổ 1280×800, Màn duyệt `final_review`:
  - `scrollWidth <= clientWidth` của `.vid-review`;
  - cột giữa và cột phải cuộn độc lập (gán `scrollTop` cho cột này thì cột kia đứng yên);
  - đáy của `<video>` nằm trong khung nhìn.

### D2. Cột trái chỉ còn trình phát (chữa B2)
- **`reviewFinalView`.**
  - Cột `.vid-rv-player` chỉ giữ: `<video>`, `.vid-monitor-bar`, nút "Ghi chú tại giây đang xem", và một dòng tóm tắt `<div class="vid-rv-sum small" data-rv-slot="sum">`.
  - Chuyển sang tab 1 của cột phải (D3): `data-rv-slot="ailook"`, `filmReviewBlock`, `data-rv-slot="usage"`, `data-rv-slot="aifix"`, dòng "Claude sửa thêm". **Giữ nguyên tên các `data-rv-slot`**, vì `patchReviewSlot` tìm theo tên và tìm trong cả Màn duyệt.
- **Hàm `reviewSummary(job)`.** Nối bằng ` · ` các phần có dữ liệu:
  - trạng thái Gemini xem phim (cùng cách tính `state` trong `filmReviewBlock`);
  - `âm thanh ${lufs} LUFS` nếu có `styled.mix`;
  - `rea-video: ${n}% AI` nếu có `aiLook`.
  
  Trong `renderReview`, vá dòng tóm tắt cùng lúc với `ailook`: `patchReviewSlot(box, "sum", aiLookKey, reviewSummary(job))`, và đặt `slotKey` cho slot này sau khi vẽ lại cả màn (giống các slot khác, khoảng dòng 1742–1747).
- **CSS.** Khung trình phát luôn tối nên dùng màu cố định cho cả hai theme:
  - `.vid-rv-player .btn { background: #1c1c1f; color: #e4e4e7; border-color: #2a2a2d; }`
  - `.vid-rv-player .btn:hover { background: #26262a; }`
  - `.vid-rv-sum { color: #a1a1a6; }`
- **Tiêu chí xong.** Ở theme sáng, tỷ lệ tương phản chữ/nền của nút trong `.vid-rv-player` ≥ 4,5:1, và `.vid-rv-player` không còn chứa `.vid-ailook`.

### D3. Cột phải chia tab, "Góp ý chung" lên đầu
- **`state.rvTab`.** Mặc định `"check"`. Đặt lại về `"check"` mỗi khi Màn duyệt chuyển sang video khác (`!sameJob` ở A7).
- **`final_review`**, cột `.vid-rv-side`:
  - `<div class="drawer-tabs" role="tablist">` với 2 tab:
    - `check`: "Góp ý & kiểm tra";
    - `publish`: "Xuất bản", thêm ` <span class="muted">(chưa có gói)</span>` khi `!job.seo`.
  - Hai khung `<section data-rv-panel="check|publish">`, cùng nằm sẵn trong DOM, chỉ bật/tắt `hidden`.
  - Khung `check`, theo thứ tự: nhãn và ô "Góp ý chung" (`data-k="fb"`) **đầu tiên**, rồi `filmReviewBlock`, slot `ailook`, slot `aifix`, slot `usage`, dòng "Claude sửa thêm", khối "Toàn bộ ghi chú Claude xem bản dựng".
  - Khung `publish`: ảnh bìa, `renderVidSeo`, `publishBlock`.
- **`script_review`**, cột `.vid-rv-side`:
  - Tab `check`: "Góp ý & phong cách". Ô "Góp ý chung" đầu tiên, rồi `collabStatus`, `filmStyleBlock`, `issues`, `notes`, `music`.
  - Tab `research`: "Nghiên cứu & token". Gồm `lazyBlock` bản nghiên cứu và slot `usage`.
- **Action `vid-rv-tab`.** Đặt `state.rvTab`, bật/tắt `hidden` và `aria-selected`. Không vẽ lại. Sau mỗi lần vẽ lại cả Màn duyệt thì áp lại `state.rvTab`.
- **Lưu ý.** Phím ⌘↵ đọc `[data-k="fb"]`; ô này vẫn nằm trong DOM khi tab bị ẩn nên vẫn đọc được. Hàm giữ focus lọc theo `offsetParent`, nên phần tử trong tab ẩn tự bị bỏ qua.
- **Tiêu chí xong.**
  - Gõ chữ vào "Góp ý chung", chuyển sang tab "Xuất bản", nhấn ⌘↵: POST `final` có `action: "revise"` và `feedback` chứa đúng chữ đã gõ.
  - Chuyển tab nhiều lần, chữ vẫn còn.
  - Ở khổ 1280, ô "Góp ý chung" nằm trong khung nhìn khi vừa mở màn.

### D4. Tô sáng cảnh đang phát
- **`reviewFinalView`.** Mỗi `.vid-rv-scene` thêm `data-from="${from.toFixed(2)}"` và `data-to="${to.toFixed(2)}"`, với `to = job.styled?.spans?.[i]?.end ?? from + (a.durationSec ?? 0)`.
- **Listener `timeupdate`** (khoảng dòng 1456). Sau khi cập nhật timecode, tìm hàng có `from <= t < to`. Nếu hàng đó chưa có `.is-playing` thì bỏ class này ở hàng khác và gắn cho hàng đó. Nếu `state.rvFollow` bật thì gọi `scrollIntoView({ block: "nearest", behavior: <"auto" nếu prefers-reduced-motion, không thì "smooth"> })`.
- **Đầu cột giữa.** Thêm `<div class="vid-rv-main-head"><span class="panel-sub">${n} cảnh</span><button class="filter" data-action="vid-rv-follow" aria-pressed="false">Theo dõi cảnh đang phát</button></div>`. `state.rvFollow` mặc định `false`.
- **CSS.** `.vid-rv-scene.is-playing { border-color: var(--accent-ink); background: color-mix(in srgb, var(--accent) 8%, var(--card-bg-2)); }`. `.vid-rv-scene` đã có viền 1px nên đổi màu viền không làm xê dịch bố cục.
- **Tiêu chí xong.** Đặt `currentTime` bằng `data-from` của cảnh 3 cộng 0,1 rồi phát xong: đúng một hàng có `.is-playing`, và đó là cảnh 3.

### D5. Ô góp ý từng cảnh thu gọn
- **Tách `sceneNoteInput(i)` thành hai hàm.**
  - `sceneNoteButton(i)`: `<button class="btn btn-small-inline vid-sfb-open" data-action="vid-sfb-open" data-i="${i}" aria-expanded="false">${ico("pencil")}Góp ý</button>`, đặt ở **cuối** `.vid-rv-scene-head`, có `margin-left: auto`.
  - `sceneNoteInput(i)`: ô `input` như cũ, thêm thuộc tính `hidden`, vẫn nằm ở cuối cảnh.
  
  Dùng cho cả `reviewScriptView` và `reviewFinalView`.
- **Action `vid-sfb-open`.** Bỏ `hidden` của ô, focus vào ô, ẩn nút.
- **Hàm `revealSceneNotes(box)`.** Mọi ô `[data-k^="sfb-"]` có chữ thì hiện ô và ẩn nút. Gọi sau vòng khôi phục `kept` trong `renderReview`.
- **Đếm số góp ý cảnh.** Trong `reviewFooter` (cho `script_review` và `final_review`), thêm `<span class="muted small" id="vid-rv-sfb-n"></span>` ngay sau nút "Yêu cầu sửa"/"Sửa kịch bản". Hàm `syncSceneNoteCount()` đếm số ô `sfb-` có chữ; có thì ghi `+${n} góp ý cảnh`, không thì để rỗng. Gọi hàm này:
  - trong listener `input` khi `e.target` khớp `#vid-review [data-k^="sfb-"]`;
  - sau mỗi lần vẽ lại cả Màn duyệt.
- **Tiêu chí xong.**
  - Vừa mở màn: không ô `sfb-` nào hiện.
  - Bấm "Góp ý" ở cảnh 2: ô hiện ra và có focus.
  - Gõ chữ: chân màn ghi "+1 góp ý cảnh".
  - Buộc vẽ lại (`box.dataset.key = ""; box.dataset.structKey = ""; renderReview()`): ô vẫn hiện, chữ vẫn còn.

### D6. Màn duyệt ảnh
- **`imageReviewView`** (tên mới của `jobBody`, xem C2). Ở đầu, thêm thanh:
  ```html
  <div class="vid-img-bar">
    <span>${job.scenes.length} ảnh · ${flagged + off} cảnh báo · <b id="vid-img-redo-n">0</b> cảnh đánh dấu vẽ lại</span>
    <button class="filter" data-action="vid-img-only" aria-pressed="false">Chỉ xem ảnh cần sửa</button>
    <button class="btn btn-small-inline" data-action="vid-img-clear">Bỏ đánh dấu tất cả</button>
  </div>
  ```
- **Hàm `syncRedoCount()`.** Đếm số ô `#vid-review [data-k^="redo-"]` đang được đánh dấu. Ghi số đó vào `#vid-img-redo-n`, và đổi chữ nút `[data-act="redo"]` ở chân màn thành `Vẽ lại các cảnh đã đánh dấu (${n})`. Gọi hàm này:
  - sau khi vẽ lại cả màn;
  - trong listener `change` khi ô `redo-` đổi;
  - trong nhánh `note-` của listener `input` (nhánh này tự đánh dấu ô vẽ lại, không phát sự kiện `change`).
- **Action.**
  - `vid-img-only`: bật/tắt class `only-marked` trên `.vid-imgs` và `aria-pressed`.
  - `vid-img-clear`: bỏ đánh dấu mọi ô `redo-` rồi gọi `syncRedoCount()`.
- **CSS.** `.vid-imgs.only-marked .vid-img:not(:has(input[data-k^="redo-"]:checked)) { display: none; }`.
- **Tiêu chí xong.**
  - Bản thử có 2 ảnh được đánh dấu sẵn: thanh ghi 2, nút ở chân màn ghi "(2)".
  - Bấm "Chỉ xem ảnh cần sửa": chỉ còn 2 thẻ ảnh.
  - Bấm "Bỏ đánh dấu tất cả": số về 0.

**Giai đoạn D xong khi** ba lệnh ở mục 3 sạch, các tiêu chí D1–D6 qua, và phím tắt vẫn chạy đúng: Space phát/dừng, J/K nhảy cảnh, Esc đóng, ⌘↵ duyệt khi không có góp ý và yêu cầu sửa khi có, Shift+⌘↵ luôn duyệt (kiểm bằng `page.keyboard` và danh sách POST). Có ảnh chụp Màn duyệt `final_review` ở khổ 1280×800.

---

## 9. Giai đoạn E — hộp thoại tạo video và ngăn Cài đặt có tab (rủi ro thấp–trung bình)

### E1. Hộp thoại tạo video
- **Template.**
  - Chuyển `#vid-create` ra khỏi `.vid-grid`, giữ nguyên id.
  - Dựng thành hộp thoại: `<section id="vid-create" class="vid-create-modal" role="dialog" aria-modal="true" aria-labelledby="vid-create-title" hidden>`, đi kèm `<div id="vid-create-backdrop" class="backdrop" data-action="vid-create-close" hidden></div>`. Thêm cả hai vào `document.body.append(...)`.
  - **Phần đầu:** `<h2 id="vid-create-title">Tạo video</h2>`, hai nút tab `vid-create` với `data-what="explainer"` ("Video giải thích") và `data-what="series"` ("Phim AI dài tập"), nút đóng `vid-create-close`.
  - **Phần thân** (cuộn được): hai form như cũ. Bỏ `.panel-title` của từng form vì tab đã ghi tên.
  - **Phần chân** (cố định ở đáy): `<span class="small" id="vid-create-count"></span>`, `<span class="muted small" id="vid-create-sum"></span>`, một khoảng đệm, nút `Đóng`, nút `btn-primary` `#vid-explainer-go` (`data-action="vid-explainer"`) và nút `btn-primary` `#vid-series-go` (`data-action="vid-series-create"`, chữ "Tạo phim (Claude dựng nhân vật)"). Hai nút chính chỉ hiện một, theo tab đang chọn.
  - Xoá hai khối `.decision-row` chứa nút gửi nằm trong form. Các action này đọc ô theo id, không cần nút nằm trong form.
- **Hàm.**
  - `openCreate(what)`: lưu `createOpener`, hiện hộp thoại và chọn tab, gọi `syncCreateFoot()` và `syncNoScroll()`, rồi focus `#vid-topic` hoặc `#vid-premise`.
  - `closeCreate()`: ẩn hộp thoại, gọi `syncNoScroll()`, trả focus.
  - Action `vid-create` gọi `openCreate(ds.what)`. Bỏ kiểu bấm lần hai để đóng.
  - `vid-create-close` gọi `closeCreate()`. Esc đóng hộp thoại (xem thứ tự ở C1). Tab giữ focus trong hộp thoại bằng `trapTab`.
  - **Nháp vẫn được giữ:** `saveDrafts()` vẫn chạy theo `input`.
- **`applyTrendHandoff`.** Thay đoạn tự bật `box.hidden` và `scrollIntoView` bằng `openCreate("explainer")`, rồi gán `$("#vid-create .vid-more").open = true`.
- **Chân hộp thoại.** Hàm `syncCreateFoot()` cập nhật:
  - Đếm: `n` là số dòng không rỗng của `#vid-topic`.
    - `n = 0`: "Nhập chủ đề, mỗi dòng một video".
    - `n > 20`: "Tối đa 20 chủ đề mỗi lần", chữ màu `--red-soft`.
    - Còn lại: `${n} video sẽ xếp hàng · tối đa 20`.
  - Chữ nút `#vid-explainer-go`: `n > 1` thì `Xếp ${n} video vào hàng đợi`, không thì `Xếp vào hàng đợi`.
  - `#vid-create-sum`: `<tên kiểu dựng> · ${VID_FMT[aspect]} · ${VID_DUR[duration]}` (tab series: `Phim dài tập · khung · thời lượng/tập`).
  - Gọi hàm này: trong listener `input` khi gõ `#vid-topic`; trong listener `change` khi đổi `#vid-engine`, `#vid-aspect`, `#vid-duration`, `#vid-series-format`, `#vid-series-duration`; cuối `syncVideoEngine`; trong `openCreate`.
- **Bớt chữ dày đặc.** Giữ nguyên mọi id.
  - `#vid-collab`: thay đoạn dài bằng một dòng: "Claude, Gemini và Muse bàn và viết; bạn duyệt kịch bản, ảnh và video." Thêm `<details class="vid-hint-more"><summary>Xem luồng chạy</summary>…đoạn cũ, giữ nguyên chữ…</details>`.
  - `#vid-auto-approve`: nhãn thành `<span><b>Tự duyệt kịch bản</b><span class="muted small">Chạy thẳng tới bước xem video. Dừng báo lỗi nếu Claude chưa duyệt hoặc hai AI chưa cùng ý phong cách.</span></span>`.
  - `#vid-source-photos`: nhãn thành `<b>Dùng ảnh thật</b>` cộng dòng phụ "Ảnh từ link nguồn, ảnh chụp tiêu đề báo, ảnh Wikimedia Commons. Ảnh báo có bản quyền: YouTube vẫn có thể báo vi phạm."
  - Đoạn cuối của `#vid-styled` (bắt đầu bằng "Hình, nhạc, phụ đề…") chuyển vào `<details class="vid-hint-more"><summary>Lưu ý về phim phong cách</summary>…</details>`.
  - Thêm tiêu đề nhóm nhỏ `<div class="vid-group-title">`: "Chủ đề và kiểu dựng" (trước `#vid-topic`), "Khung hình và giọng" (trước hàng `vid-row` đầu tiên).
- **Nhãn `<summary>` của "Tuỳ chọn thêm".** Hàm `syncMoreBadge()`: nếu `#vid-music-mood`, `#vid-sources`, `#vid-notes` có chữ hoặc `#vid-ref-file` có file, thì nối thêm ` · có ${danh sách}` vào chữ `<summary>`, ví dụ "· có tài liệu, ghi chú". Gọi hàm này khi các ô đó thay đổi, sau `restoreDrafts`, và sau `applyTrendHandoff`.
- **CSS.**
  - `.vid-create-modal { position: fixed; z-index: 70; top: 5vh; left: 50%; transform: translateX(-50%); width: min(760px, 94vw); max-height: 90vh; display: flex; flex-direction: column; background: var(--card-bg); border: 1px solid var(--card-border); border-radius: 14px; box-shadow: var(--shadow-lg); }`.
  - `#vid-create-backdrop { z-index: 65; }`.
  - Phần đầu và chân có viền 1px. Phần thân có `overflow-y: auto; padding: 16px 20px`.
  - `.vid-engine-card.on { border-color: var(--accent-ink); background: var(--accent-tint); box-shadow: none; }`.
  - `.vid-engine-card:focus-visible { outline-color: var(--accent); }`.
  - `.vid-check > span { display: flex; flex-direction: column; gap: 2px; }`.
  - Ở `@media (max-width: 720px)`: hộp thoại phủ cả màn (`inset: 0; top: 0; left: 0; transform: none; width: 100%; max-height: none; border-radius: 0`); ô nhập 16px; nút cao tối thiểu 40px.
- **Tiêu chí xong.**
  - Bấm "+ Video giải thích": hộp thoại mở. `window.scrollY` và toạ độ thẻ đầu tiên không đổi.
  - Esc đóng hộp thoại và focus trở lại nút vừa bấm.
  - Gõ 3 dòng chủ đề: chân hộp thoại ghi "3 video sẽ xếp hàng"; bấm nút gửi tạo ra 3 POST `/api/video/explainer`.
  - Đóng hộp thoại rồi tải lại trang: nháp vẫn còn.
  - `FORM_KEYS.concat(DRAFT_KEYS).every((k) => document.getElementById(k))` trả về `true`.
  - Đặt `localStorage["vid-from-trend"] = JSON.stringify({ topic: "Thử", sources: "https://a.vn/x", at: Date.now() })` rồi tải lại trang: hộp thoại mở ở tab "Video giải thích", kiểu "Phim phong cách", ô nguồn đã điền, "Tuỳ chọn thêm" đang mở.

### E2. Ngăn Cài đặt có 4 tab
- **Template của `#vid-settings`.**
  - Thêm `<div class="drawer-tabs" role="tablist">` ngay sau `.drawer-head`, gồm 4 tab: `config` "Kết nối", `models` "Model đang dùng", `voices` "Giọng đọc", `storage` "Dung lượng".
  - Bọc từng khối có sẵn vào `<section data-set-panel="…">`: khối Kết nối (`#vid-config` và dòng ghi chú), khối `data-settings-sec="models"` (từ B1), khối Giọng đọc, khối Dung lượng.
  - Mỗi lúc chỉ một khung hiện.
- **`state.settingsTab`.** Mặc định `"config"`.
- **Action `vid-settings`.** Đọc `ds.tab` (nếu có), mở ngăn và chuyển tab. Bỏ đoạn cuộn tạm của B1. Thêm action `vid-settings-tab`.
- **Khung Kết nối.** Chia danh sách dịch vụ thành 3 nhóm, mỗi nhóm có tiêu đề `panel-sub` kèm số: "Đang chạy được (X)", "Chưa nối (Y)", "Để sau (Z)".
- **Hàm `hintHtml(s)`.** Bọc tên biến `.env` và lệnh trong `<code>`:
  ```js
  const hintHtml = (s) => esc(s)
    .replace(/\b([A-Z][A-Z0-9_]{3,}(?:=[^\s,;()&]*)?)/g, "<code>$1</code>")
    .replace(/(npm run [\w:.-]+(?: -- \w+)?)/g, "<code>$1</code>");
  ```
  Dùng cho các dòng gợi ý của dịch vụ và cho dòng cuối "Sửa .env xong thì tắt và chạy lại npm run dashboard." (`npm run dashboard` cũng thành `<code>`).
- **CSS.** Các khối trong tab không cần `margin-top` của `.vid-settings-voices`. Thanh trượt giọng đọc xếp thành lưới 3 cột trên màn rộng, 1 cột trên điện thoại.
- **Tiêu chí xong.**
  - Bấm `#vid-health`: tab Kết nối. Bấm nút Model: tab Model. Bấm Cài đặt: tab Kết nối.
  - Trong khung Kết nối có ít nhất một `code`, chữ bắt đầu bằng `VIDEO_` hoặc `YOUTUBE_`.
  - Đổi tab không làm mất chữ đang gõ ở ô "Tên giọng".

**Giai đoạn E xong khi** ba lệnh ở mục 3 sạch và các tiêu chí E1–E2 qua.

---

## 10. Giai đoạn F — kiểm tổng thể và tài liệu

### F1. Lệnh
```sh
node --check src/dashboard/public/video.js
npx tsc -p . --noEmit
npx vitest run test/video.test.ts test/videoEnglish.test.ts test/videoTools.test.ts test/videoHardening.test.ts test/styledUsage.test.ts
npx vitest run
```
Lệnh cuối chạy cả bộ (khoảng 816 test). 5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox (`AGENTS.md`). Bộ test phải qua hết.

### F2. Kiểm giao diện trên bản thử
- **Ảnh chụp.** Tối đa 6 ảnh, lưu ở thư mục nháp:
  1. trang chính 1440×900, theme tối;
  2. trang chính 1440×900, theme sáng;
  3. Màn duyệt `final_review` 1280×800;
  4. ngăn chi tiết, tab Nhật ký, 1440×900;
  5. trang chính 390×844;
  6. Màn duyệt 390×844.
- **Đo ở khổ 390×844**, trên cả trang chính, ngăn chi tiết, Màn duyệt và hộp thoại tạo video:
  - `document.documentElement.scrollWidth <= 390`;
  - mọi nút trong `#view-video`, `#vid-detail`, `#vid-review`, `#vid-create` cao ≥ 40px;
  - ô nhập có cỡ chữ ≥ 16px.
- **Cỡ chữ nhỏ nhất ≥ 12px**, đo ở cả hai theme, trong `#view-video`, `#vid-detail`, `#vid-review`, `#vid-settings`, `#vid-create`.
- **Impeccable.**
  - Chạy `npx impeccable detect --json src/dashboard/public/`.
  - Lưu `await page.content()` của từng trạng thái đã chụp vào một thư mục nháp, rồi chạy `detect` trên thư mục đó. Không chạy `detect <url>`: kết nối SSE làm nó treo.
  - Chỉ được còn các báo nhầm đã biết ghi ở `docs/dashboard-ui.md`.

### F3. Tài liệu
- **`docs/dashboard-ui.md`.**
  - Dòng "lớp CSS mới nằm cuối `style.css`" sửa thành: trang nào có CSS riêng thì lớp mới nằm ở file của trang đó (`company.css`, `trends.css`, `fbpredict.css`, `video.css`).
  - Dòng "thẻ video mặc định thu gọn…" sửa lại cho khớp: chi tiết mở ở ngăn bên phải; duyệt chỉ làm trong Màn duyệt.
  - Thêm **một** gạch đầu dòng cho trang `/video`:
    - CSS riêng ở `video.css`, nạp sau `style.css`; các lớp `.vid-*` cũ vẫn ở `style.css`, chưa gom;
    - Ngăn chi tiết `#vid-detail` có 4 tab, cả 4 khung nằm sẵn trong DOM, vá trạng thái và nhật ký tại chỗ;
    - hộp thoại tạo video ở tầng modal;
    - Màn duyệt: mỗi cột cuộn riêng từ khổ 1101px, cột phải có tab, ô góp ý từng cảnh thu gọn;
    - nhật ký là danh sách (gộp dòng `Cảnh n/m`, cảnh báo và lỗi có icon, link rút gọn, 40 dòng gần nhất);
    - lựa chọn lọc nhớ ở `vid-prefs-v1`, "Ẩn đã dừng" bật sẵn.
- **`docs/auto-video.md`.** Dòng 11 (mục "Màn hình và dữ liệu") đang ghi "Thẻ video chỉ vá nhật ký, dòng trạng thái và chặng con…". Sửa thành: thẻ chỉ vá dòng trạng thái, ngăn chi tiết vá dòng trạng thái, nhật ký và thời gian từng bước. Grep thêm các chữ "thẻ video", "Chi tiết" trong file đó, chỗ nào tả giao diện cũ thì sửa.
- Chỉ ghi trạng thái hiện hành, không ghi nhật ký phiên làm việc.

### F4. Báo CEO và cập nhật PLAN.md
- **Báo CEO** gồm: danh sách file đã đổi, kết quả các lệnh ở F1, đường dẫn tuyệt đối của các ảnh chụp, và những gì CEO cần tự xem. CEO cần xem: nhật ký ở tab "Nhật ký" của một video có nhiều dòng; thẻ 9:16; Màn duyệt trên laptop.
- **Sửa dòng 20 của `PLAN.md`:** trạng thái `Chờ chốt`, cột "đang chờ gì" ghi "CEO xem giao diện trên dashboard thật (khởi động lại khi không có video chạy), rồi bảo commit; sau đó quyết Q2 (gom `.vid-*` cũ)". Sửa ngày "Cập nhật lần cuối".
- **Đánh dấu `[x]`** ở bảng Tiến độ (mục 12).

---

## 11. Chỗ phải dừng và hỏi CEO

- Một tiêu chí không đạt được mà muốn đạt thì phải làm một việc mục 2 cấm (sửa `style.css`, sửa backend, đổi id của biểu mẫu…).
- Một test có sẵn hỏng, và muốn cho nó qua thì phải sửa chính test đó.
- Dữ liệu thật có trạng thái mà file này không nhắc tới, và giao diện mới hiển thị sai trạng thái đó.
- Xong giai đoạn F: chờ CEO xem giao diện trên dashboard thật rồi bảo commit, sau đó quyết Q2.

## 12. Tiến độ

| Giai đoạn | Việc | Xong |
|---|---|---|
| A | `video.css`; sửa B1, B3, B4, B5, B7, B9 | [x] |
| B | Thanh công cụ, chuyển `#vid-models` vào Cài đặt, khối "Cần bạn xử lý", hàng đợi, thẻ ngang, bộ lọc | [x] |
| C | Ngăn chi tiết, nối các action vào ngăn, nhật ký mới | [x] |
| D | Màn duyệt: cột cuộn riêng, trình phát, tab, cảnh đang phát, góp ý cảnh, màn duyệt ảnh | [x] |
| E | Hộp thoại tạo video, ngăn Cài đặt 4 tab | [x] |
| F | Kiểm tổng thể, tài liệu, báo CEO | [x] |
