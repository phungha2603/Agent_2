# PLAN1 — Đánh giá & Đề xuất nâng cấp Tab "Xu hướng" (`/trends`)

> **Mục đích tài liệu**: Báo cáo rà soát hiện trạng và lộ trình chỉnh sửa/nâng cấp chi tiết cho **tab "Xu hướng"** (gồm cả backend tích hợp, báo cáo/Telegram và giao diện `/trends`) — viết dưới dạng đặc tả để một AI khác có thể đọc và triển khai trực tiếp mà không cần khảo sát lại từ đầu.
> **Ngày lập**: 2026-12-06
> **Phạm vi**: **CHỈ** tab "Xu hướng" (`/trends`, `src/integrations/trend*.ts`, `src/scripts/trendReport.ts`, route `/api/trends*` và badge `trends` trong `src/dashboard/server.ts`, `src/dashboard/public/trends.*`, `test/trendRadar.test.ts`). **KHÔNG** đụng đến các tab khác (Công ty AI, Auto Content SEO, Auto Video, Luồng nghiệp vụ, Nguồn GitHub) và **KHÔNG** đụng đến mã của công cụ Python ngoài repo (`/Users/phungha/AI-agent/trend-radar`).

---

## 1. Phạm vi & Ràng buộc cứng (Bắt buộc tuân thủ khi triển khai)

1. **Cô lập phạm vi tuyệt đối**:
   - **Được sửa / tạo mới**:
     - Backend & CLI: `src/integrations/trendRadar.ts`, `src/integrations/trendReport.ts`, `src/integrations/trendSlots.ts`, `src/scripts/trendReport.ts`, `src/config.ts` (chỉ hàm `buildTrendRadarDeps` nếu cần thêm env tuỳ chọn), `src/dashboard/server.ts` (chỉ phần route `/api/trends*`, listener `trends?.on(...)`, và thêm key `trends` trong `/api/nav-badges`).
     - Frontend: `src/dashboard/public/trends.html`, `src/dashboard/public/trends.js`, và file CSS mới tách riêng `src/dashboard/public/trends.css` (nhúng sau `style.css` **chỉ** trong `trends.html`).
     - Test: `test/trendRadar.test.ts` (bổ sung test cho các thay đổi mới).
   - **Không đụng**: `index.html`, `company.*`, `company/*.js`, `seo.*`, `video.*`, `flows.*`, `github.*`, `src/integrations/video/*`, `src/integrations/contentSeo.ts`, `src/orchestrator/*`, `src/dashboard/telegram.ts`.
   - **Hạn chế tối đa sửa `style.css` và `common.js`**: Vì 6 trang dùng chung. Không xoá hay sửa selector đang dùng ở trang khác trong `style.css` (đặc biệt `.gh-*`, `.seo-table`). Nếu cần thêm icon Lucide mới (ví dụ `bookmark`), chỉ bổ sung key vào `ICONS` trong `common.js` (không đổi icon/hàm cũ).
   - **Ranh giới với công cụ ngoài repo**: Mọi luật thu tin, gom chủ đề, trọng số chấm điểm (`config/scoring.json`) và `classify.maxBatchesPerRun` nằm ở `/Users/phungha/AI-agent/trend-radar`. Báo cáo này chỉ xử lý phần dashboard; chỗ nào cần phối hợp với công cụ sẽ được đánh dấu rõ `[Ngoài repo]`.
2. **Tuân thủ quy ước thiết kế & mã của repo** (`AGENTS.md`, `docs/dashboard-ui.md`):
   - Hướng thị giác **"bàn dựng phim"**: nền xám than (`--bg`, `--card-bg`, `--panel`), **một màu nhấn hổ phách** `--accent` (chữ nhấn dùng `--accent-ink` để đủ tương phản ở cả dark & light theme).
   - Font: `Be Vietnam Pro` cho giao diện, `JetBrains Mono` (`--mono`) + `font-variant-numeric: tabular-nums` cho điểm số, thời gian, bộ đếm và cột số trong bảng.
   - Icon chỉ qua `ico(name)` trong `common.js` (HTML tĩnh dùng `<span data-ico="…">`). **Cấm**: emoji làm icon, glow, gradient màu nền, viền dày một bên (`border-left` màu nổi), chữ in hoa giãn (`letter-spacing`), cỡ chữ `< 12px`.
   - Thuần HTML/CSS/JS (không framework, không thêm bước build); TypeScript target ES2022 (không dùng `findLast`), lỗi người dùng ném `UserError` (HTTP 400), ghi file dữ liệu qua `writeFileAtomic`.
   - Chữ giao diện & thông báo bằng **tiếng Việt**; tên biến, hàm, class CSS, commit bằng **tiếng Anh**.
3. **Bảo toàn các năng lực đã làm tốt hiện tại**:
   - Cập nhật thời gian thực qua SSE (`/api/events?topic=trends`) và tự đồng bộ lại khi reconnect (`liveEvents`).
   - Khung trang dựng một lần để ô tìm kiếm không mất chữ/focus khi SSE đẩy cập nhật.
   - Cơ chế lọc sạch dữ liệu từ web mở (`sanitizeTopics`: kiểm tra kiểu, giới hạn độ dài, chỉ nhận link `https://`, chống XSS qua `esc()`).
   - Cơ chế hẹn giờ 2 mốc/ngày theo giờ Việt Nam (`TRENDRADAR_SLOTS=09:00,21:00`) kèm chạy bù khi mở dashboard (`catchUpAt`, `BOOT_GRACE_MS`, `COVER_MS`, retry 3 lần cách 10 phút).
   - Cơ chế chạy an toàn khi không có hoặc hết quota Gemini (`apply --skip`, giữ nguyên các lô đã trả lời).

---

## 2. Đánh giá hiện trạng (Audit kèm bằng chứng mã nguồn & dữ liệu thực tế)

### 2.1. Backend, Hẹn giờ, Báo cáo & Telegram

1. **Thiếu nút / API dừng lượt thu đang chạy (`stopRun`) dù nền đã viết sẵn**:
   - **Bằng chứng**: `src/integrations/trendRadar.ts:196, 332, 402, 409` đã quản lý `this.abort = new AbortController()` và xử lý `signal.aborted` (`error = "Đã dừng."`), thậm chí `stopped(r)` ở dòng 112 kiểm tra đúng chuỗi `"Đã dừng."`. Tuy nhiên `TrendRadarService` **không có phương thức `stopRun()`** và `src/dashboard/server.ts:455-461` **không có route `POST /api/trends/stop`** (trong khi tab Content SEO đã có `POST /api/contentseo/run/stop` ở `server.ts:469`).
   - **Tác động**: Một lượt thu thật mất ~4 phút (và timeout `collect` lên tới 15 phút). Nếu mạng chậm hoặc `agy` bị treo giữa chừng, người dùng không có cách nào dừng lượt thu ngoài việc tắt toàn bộ dashboard.

2. **Lỗi logic trong `tick()`: bắn báo cáo cuối ngày khi lượt 21:00 vẫn đang chạy**:
   - **Bằng chứng**: Comment ở `src/integrations/trendRadar.ts:99` ghi rõ *"The end-of-day report goes out this long after the day's last slot, once that run has finished"*, nhưng code ở dòng `314-317` lại **không kiểm tra `!this.current`**:
     ```ts
     if (this.reportedDate !== this.today() && this.now() >= this.reportAt()) {
       this.reportedDate = this.today();
       this.emit("report", this.report(), formatReport(this.report()));
     }
     ```
   - **Tác động**: Nếu máy mở lúc 21:27 (chạy bù lúc 21:29) hoặc lượt 21:00 phải retry lúc 21:28, đến 21:30 `tick()` vẫn gửi báo cáo Telegram trong khi lượt 21:00 chưa xong → báo cáo thiếu dữ liệu cuối ngày và báo sai `"Lỡ 1 mốc"`.

3. **Tin Telegram báo cáo cuối ngày bị cắt cụt mất ngày mới nhất và mất toàn bộ cảnh báo; CLI `--send` không `await flush()`**:
   - **Bằng chứng**:
     - `src/dashboard/telegram.ts:33` giới hạn `MAX_BODY_CHARS = 600` (dùng chung toàn hệ thống, không nên phá vỡ các tab khác).
     - `formatReport()` (`src/integrations/trendReport.ts:121-125`) xuất 7 dòng cho 7 ngày (mỗi dòng ~95–115 ký tự ≈ 700–800 ký tự) rồi mới nối phần `Cảnh báo:` ở **cuối cùng**.
     - Khi `server.ts:296` gọi `phone?.(title, body, "/trends")` lúc 21:30, phần thân vượt 600 ký tự nên **bị cắt mất 2–3 ngày gần nhất (bao gồm chính hôm nay!) và mất sạch mọi dòng `Cảnh báo:`**.
     - Ngoài ra, `src/scripts/trendReport.ts:46-47` gọi `send("Xu hướng · Báo cáo", text, "/trends")` rồi in ngay `console.log("Đã gửi Telegram.")` mà **không gọi `await send.flush()`** (`telegram.ts:188`).

4. **Trần cứng 5 lô phân loại (`slice(0, 5)`) mâu thuẫn với cảnh báo tăng `maxBatchesPerRun`**:
   - **Bằng chứng**: `src/integrations/trendReport.ts:99` cảnh báo *"mỗi lượt chỉ phân loại tối đa 120 chủ đề, cân nhắc tăng `classify.maxBatchesPerRun`"*. Nhưng ở `src/integrations/trendRadar.ts:386`, dashboard đang cắt cứng `batches.slice(0, 5)`.
   - **Tác động**: Nếu chủ repo tăng `classify.maxBatchesPerRun` bên công cụ lên 6–8 lô để phân loại hết 200 chủ đề trên tab, dashboard sẽ âm thầm bỏ qua từ lô thứ 6 trở đi mà không báo gì.

5. **`sanitizeTopics()` bỏ hoàn toàn `scoreParts` dù công cụ đã tính sẵn**:
   - **Bằng chứng**: Theo `SPEC.md` và `docs/plan-trend-radar-workflow.md:78, 237`, mỗi `Topic` trong `topics.json` đều có `scoreParts: { recency, breadth, velocity, audience, penalty }`. Tuy nhiên `TrendTopic` và `sanitizeTopics()` ở `src/integrations/trendRadar.ts:20-37, 162-179` không đọc trường này.
   - **Tác động**: Người dùng không biết **vì sao** một chủ đề đứng top hay bị điểm thấp (do mới, do nhiều nguồn, do tăng tốc, do hợp 18–40, hay do bị phạt `×0.7` vì chỉ có 1 nguồn). Đây là dữ liệu quan trọng nhất để thực hiện bước **C3** (đánh giá và chỉnh trọng số `config/scoring.json`).

6. **Hai lỗi nhỏ ở `buildReport()` và `init()`**:
   - **Cách tính `missed` (`src/integrations/trendReport.ts:73`)**: `Math.max(0, expected - good.length)` chỉ đếm tổng số lượt thành công trong ngày mà không gắn theo mốc giờ. Nếu người dùng bấm tay **"Thu ngay" 2 lần buổi sáng** rồi tắt máy cả tối bỏ lỡ mốc 21:00, báo cáo vẫn tính `missed = 0`.
   - **Run bị treo khi restart (`src/integrations/trendRadar.ts:220-222`)**: `init()` đánh dấu các lượt chưa có `endedAt` thành `ok: false` trong bộ nhớ nhưng không ghi lại `runs.json` ra đĩa cho tới lượt chạy kế tiếp.

7. **Thiếu tích hợp cảnh báo trên thanh điều hướng & thiếu nút gọi `/api/trends/check`**:
   - `src/dashboard/server.ts:477`: `/api/nav-badges` chỉ trả `{ company, video, seo }`, bỏ trống `trends` dù `common.js:124` đã dựng `<span data-badge="trends">`.
   - `src/dashboard/server.ts:461`: đã có route `POST /api/trends/check`, nhưng `trends.js` không có nút nào gọi nó (muốn chạy lại `check` sau khi sửa `config/sources.json` phải khởi động lại dashboard).

---

### 2.2. Giao diện, UX & Hiệu năng Frontend (`trends.html`, `trends.js`, `style.css`)

1. **Phụ thuộc chéo CSS sang tab khác & chưa tách file CSS riêng**:
   - **Bằng chứng**: `trends.js:52-55, 95, 164, 173, 182` đang dùng trực tiếp class của trang Nguồn GitHub (`.gh-filters`, `.gh-search`, `.gh-chips`, `.gh-chip`) và trang Auto Content SEO (`.seo-table`), còn CSS riêng của `/trends` mới có 28 dòng ghép ở cuối `style.css:1971-1998`.
   - **Rủi ro**: Chỉnh sửa CSS ở `/github` hoặc `/seo` có thể làm vỡ giao diện `/trends`, ngược lại muốn nâng cấp `/trends` phải sửa vào `style.css` dùng chung của 6 trang.
   - **Thiếu `tabular-nums`**: `.tr-score` (`style.css:1977`) và các cột số trong bảng Số đo / Nguồn / Lượt thu chưa có `font-variant-numeric: tabular-nums`.

2. **Hiệu năng DOM & mất trạng thái khi SSE cập nhật (`trends.js:62-65, 105-136`)**:
   - Mỗi lần gõ 1 ký tự trong `#tr-search` (không `debounce`, không kiểm tra `isComposing` cho bộ gõ tiếng Việt Telex/VNI) và mỗi lần SSE phát event `trends` (đổi bước `collect/cluster/classify/apply` hoặc xong mỗi lô `agy`), `renderList()` dựng lại toàn bộ `innerHTML` của **200 thẻ `<li class="tr-topic">`** cùng lúc.
   - **Hệ quả trực tiếp**: Nếu người dùng đang mở `<details class="tr-items">` để đọc danh sách bài báo của một chủ đề trong lúc nền đang chạy thu tin, SSE cập nhật sẽ **đóng sập toàn bộ `<details>` đang mở**.

3. **Thiếu bộ lọc thiết yếu, thiếu sắp xếp & không lưu cấu hình lọc**:
   - Hiện mới chỉ lọc theo `category`, `fitOnly` (`audienceFit >= 2`), `hideSensitive`, và chuỗi tìm kiếm trong `title + summary + keywords` (`trends.js:29-38`).
   - **Thiếu**:
     - Lọc theo **xu hướng** (`Mới` / `Tăng` / `Ổn định` / `Giảm`) — trong khi câu hỏi hàng ngày quan trọng nhất là *"hôm nay có gì Mới hoặc đang Tăng?"*.
     - Lọc theo **trạng thái phân loại** (`Đã phân loại` / `Chưa phân loại`) — hiện ~46.5% chủ đề trên tab đang là "Chưa phân loại" trộn lẫn vào danh sách.
     - Lọc **Đa nguồn (`>= 2 nguồn`)** để loại nhanh tin lẻ 1 báo, và tìm kiếm mở rộng sang `sources` / `angles`.
     - **Sắp xếp**: hiện cứng theo `score` giảm dần; chưa cho đổi sang `Mới cập nhật (lastSeenAt)` hoặc `Nhiều nguồn nhất`.
     - **Nhớ bộ lọc**: tải lại trang mất hết lựa chọn (ví dụ người dùng thường bật sẵn `Ẩn tin nhạy cảm` và `Hợp 18–40`). Thiếu nút `Đặt lại bộ lọc`.

4. **Thẻ chủ đề chưa phục vụ tốt cho việc ra quyết định & lấy ý tưởng**:
   - **Không có thao tác tiếp theo**: Theo `docs/plan-trend-radar.md:16`, mục tiêu chính của tab là làm nguồn ý tưởng. Hiện trên thẻ chủ đề (`trends.js:122-133`) không có nút **Sao chép ý tưởng** (copy nhanh tiêu đề + tóm tắt + góc khai thác + link gốc), không có nút sao chép từng `angle`, và không có nút **Ghim (Bookmark)** để đánh dấu các chủ đề hay trong ngày.
   - **`audienceReason` không đọc được trên điện thoại**: `trends.js:119` nhét `audienceReason` vào thuộc tính `title="..."` (chỉ hiện khi hover chuột).
   - **Thiếu thông tin ngữ cảnh**: Không hiển thị `scoreParts`, không hiển thị `keywords`, không hiển thị `lastSeenAt` (chỉ có `firstSeenAt` ở dòng `129`), không báo có bao nhiêu tin nhạy cảm đang bị ẩn khi bật `hideSensitive`.

5. **Thanh trạng thái & 3 khối vận hành ở đáy trang chưa tối ưu**:
   - Khi đang thu tin (`d.current !== null`, `trends.js:80`): chỉ hiện dòng chữ tĩnh, **không có bộ đếm thời gian đã chạy** (`elapsed(run.startedAt)`), **không thấy tiến trình 4 bước** (`Thu tin → Gom → Phân loại → Áp dụng`), và **không có nút Dừng**.
   - Thiếu **dải tóm tắt nhanh (KPI strip)** ở đầu trang (Tổng chủ đề · Mới · Đã phân loại % · Nguồn tốt) để nắm tình trạng trong 2 giây mà không cần mở 3 `<details>`.
   - Bảng `Tình trạng nguồn` (`trends.js:173-175`) sắp xếp theo bảng chữ cái `feedId` → khi 1–2 nguồn bị lỗi trong 26 nguồn, phải quét cả bảng mới thấy thay vì đẩy nguồn lỗi lên đầu.
   - Bảng `Các lượt thu gần đây` (`trends.js:182-189`) thiếu cột **Thời lượng** (`fmtDur(endedAt - startedAt)`).
   - Khi có lỗi nguồn hoặc cảnh báo trong `Số đo theo ngày`, các khối `<details>` liên quan vẫn đóng kín.

6. **Mobile (`<= 640px`) & A11y**:
   - Trên màn hình `390px`, cụm 11 chip lĩnh vực (`.gh-chips`) xuống 3–4 dòng, cộng thêm `.topbar` + `.tr-status` + ô tìm kiếm + 2 chip lọc khác chiếm quá nhiều chiều cao trước khi thấy chủ đề đầu tiên.
   - `#tr-count` chưa có `aria-live="polite"`; ô tìm kiếm chưa có phím `Esc` xoá nhanh.

---

### 2.3. Ghi nhận từ dữ liệu chạy thật (`data/trendradar/runs.json` & bước C3)

- Lượt chạy thật đầu tiên (`2026-12-06T10:35:04Z → 10:39:07Z`, thời lượng `4m03s`): 26/26 nguồn thành công, `200` chủ đề hiển thị (`200` mới), `3/3` lô `agy`.
- Bản ghi đầu tiên chạy trước khi thêm các trường `classifiedTopics`, `feedsTotal`, `feedsOk`, nên ở bảng Số đo ngày 06/12 hiện `—` cho 2 cột đó (tự có số ở lượt sau).
- **Quan sát trọng tâm cho bước C3** (`PLAN.md` mục 1): `cluster` sinh ~988 chủ đề, tab hiển thị top 200, nhưng mỗi lượt chỉ phân loại tối đa 120 chủ đề (3 lô × 40) → ~46.5% chủ đề trên tab chưa phân loại.
  - Phần thuộc dashboard (làm ở P0.3): nới trần `.slice(0, 5)` để sẵn sàng khi tăng `maxBatchesPerRun`, giữ `scoreParts` để đánh giá trọng số.
  - `[Ngoài repo]`: việc tăng `classify.maxBatchesPerRun` hoặc chỉnh trọng số `config/scoring.json` chỉ thực hiện sau khi đủ 3 ngày đo và chủ repo chốt.

---

## 3. Lộ trình đề xuất nâng cấp (Ưu tiên P0 → P3)

Mỗi giai đoạn có thể triển khai, kiểm thử và nghiệm thu độc lập. **Ưu tiên làm P0 và P1 trước** vì vá các lỗi vận hành thực tế (không dừng được lượt thu, cắt cụt Telegram, đóng sập `<details>`, thiếu lọc/sắp xếp) và thiết lập nền CSS cô lập.

---

### Giai đoạn P0 — Vá lỗi vận hành Backend, Telegram & Cô lập nền CSS (`trends.css`)

**Mục tiêu**: Đảm bảo vận hành tin cậy (dừng được lượt chạy, báo cáo 21:30 đúng lúc và không bị cắt cụt trên Telegram, giữ `scoreParts`) và tách hoàn toàn CSS của `/trends` khỏi `style.css`.

#### P0.1. Thêm `stopRun()` và API `POST /api/trends/stop` + ghi lại `runs.json` khi phục hồi run treo
- Trong `src/integrations/trendRadar.ts`:
  - Thêm phương thức `stopRun(): { stopped: boolean }`: nếu `!this.current` ném `UserError("Không có lượt thu nào đang chạy.")`; ngược lại gọi `this.abort?.abort()`, trả `{ stopped: true }`. (Nhánh `catch` ở `finish()` đã ghi `error: "Đã dừng."`, phát `change` & `finished`, và `stopped(r)` đã loại nó khỏi số lần retry).
  - Trong `init()` (`trendRadar.ts:220-222`): nếu có ít nhất 1 bản ghi trong `this.runs` thiếu `endedAt` được vá lại, ghi lại `runs.json` qua `writeFileAtomic` (bọc `try/catch` an toàn).
- Trong `src/dashboard/server.ts`:
  - Thêm route `app.post("/api/trends/stop", route(async (_req, res) => ok(res, needTrends().stopRun())));` ngay sau `/api/trends/check`.

#### P0.2. Sửa `tick()` chờ lượt đang chạy & Chống cắt cụt báo cáo Telegram
- Trong `src/integrations/trendRadar.ts:314`:
  - Đổi điều kiện gửi báo cáo cuối ngày thành:
    ```ts
    if (!this.current && this.reportedDate !== this.today() && this.now() >= this.reportAt()) {
    ```
    Để nếu lượt 21:00 đang chạy dở lúc 21:30 thì đợi phút sau khi lượt đó kết thúc mới gửi báo cáo (đúng như comment ở dòng 99).
- Trong `src/integrations/trendReport.ts`:
  - Giữ nguyên `formatReport(report)` (đầy đủ 7 ngày cho CLI `npm run trends:report` và tương thích test cũ).
  - Thêm hàm `formatTelegramReport(report: TrendReport, maxChars = 560): string`:
    - Đặt phần **`Cảnh báo:` lên đầu** (nếu có) để không bao giờ bị cắt mất.
    - Liệt kê các ngày **mới nhất trước** (hôm nay → hôm qua → ...), dừng thêm dòng khi sắp chạm `maxChars` (chừa đủ lề dưới ngưỡng `MAX_BODY_CHARS = 600` của `telegram.ts`).
  - Trong `trendRadar.ts:316`: phát `this.emit("report", rep, formatTelegramReport(rep))` (vẫn đảm bảo chứa ngày hiện tại và các cảnh báo; cập nhật test `daily report` nếu cần).
- Trong `src/scripts/trendReport.ts:46`:
  - Dùng `formatTelegramReport(report)` khi gửi `--send` và **bắt buộc `await send.flush();`** trước khi `console.log("Đã gửi Telegram.")`.

#### P0.3. Giữ `scoreParts` trong `TrendTopic` & Nới giới hạn lô phân loại
- Trong `src/integrations/trendRadar.ts`:
  - Bổ sung vào `TrendTopic`:
    ```ts
    scoreParts?: { recency: number; breadth: number; velocity: number; audience: number; penalty: number };
    ```
  - Trong `sanitizeTopics()`: đọc và chuẩn hoá `t.scoreParts` (chỉ nhận khi là object có 5 số hữu hạn `recency, breadth, velocity, audience, penalty`, làm tròn 2 chữ số thập phân hoặc giữ nguyên số hữu hạn). Không bắt buộc có mặt để tương thích dữ liệu cũ.
  - Ở `classify()` (`trendRadar.ts:386`): nâng trần bảo vệ từ `.slice(0, 5)` lên `MAX_CLASSIFY_BATCHES = 10` (hoặc đọc từ `deps.maxBatches ?? 10`).

#### P0.4. Tạo `src/dashboard/public/trends.css` cô lập riêng cho tab Xu hướng
- Nhúng `<link rel="stylesheet" href="trends.css" />` ngay sau `style.css` **chỉ** trong `src/dashboard/public/trends.html`.
- Tạo các class riêng mang tiền tố `tr-` trong `trends.css` cho toàn bộ bộ lọc (`.tr-filters`, `.tr-search`, `.tr-chips`, `.tr-chip`, `.tr-select`), bảng số liệu (`.tr-table` với `font-variant-numeric: tabular-nums` và căn phải các cột số), thanh KPI (`.tr-kpis`), thanh trạng thái (`.tr-status`, `.tr-stepper`), và thẻ chủ đề (`.tr-topic`, `.tr-score` có `tabular-nums`).
- Trong `trends.js`, thay toàn bộ `.gh-filters`, `.gh-search`, `.gh-chips`, `.gh-chip`, `.seo-table` bằng class `.tr-*` tương ứng. **Không xoá** rule cũ trong `style.css` để tránh rủi ro ảnh hưởng trang khác.

**Tiêu chí hoàn thành P0**:
- Gọi `POST /api/trends/stop` khi đang chạy dừng tiến trình con và ghi `ok: false, error: "Đã dừng."`; khi rảnh trả HTTP 400.
- `tick()` lúc 21:30 không bắn `report` khi `current` đang chạy; ngay khi `current` xong ở tick tiếp theo mới bắn `report`.
- `formatTelegramReport()` với báo cáo 7 ngày + 3 cảnh báo có độ dài `<= 580` ký tự, luôn chứa đủ cảnh báo và số liệu ngày hôm nay.
- `sanitizeTopics()` giữ nguyên `scoreParts` hợp lệ và bỏ qua `scoreParts` sai kiểu/thiếu trường.
- `trends.html` không còn phụ thuộc class `.gh-*` hay `.seo-table`; 5 tab khác không đổi 1 pixel nào.

---

### Giai đoạn P1 — Nâng cấp Thanh trạng thái, Bộ lọc, Sắp xếp & Bảo toàn DOM (`trends.js`)

**Mục tiêu**: Biến `/trends` thành màn hình theo dõi nhanh, mượt, không giật DOM khi SSE chạy, lọc đúng thứ người dùng cần mỗi sáng/tối.

#### P1.1. Thanh trạng thái trực tiếp + Nút Dừng & Kiểm tra cấu hình + Dải KPI 4 ô
- **Thanh `.tr-status`**:
  - Khi đang chạy (`d.current`): hiển thị badge `Đang thu`, **tiến trình 4 bước gọn** (`1. Thu tin → 2. Gom → 3. Gemini (answered/batches) → 4. Áp dụng`), **đồng hồ đã chạy** (`elapsed(run.startedAt)`, cập nhật mỗi giây bằng 1 `setInterval` nhẹ chỉ cập nhật đúng `#tr-elapsed`, tự dừng khi không có `current`), và đổi cụm nút hành động sang nút **Dừng** (`data-action="tr-stop"`, style `.btn-danger` hoặc `.btn-ghost`).
  - Khi rảnh: hiện `Dữ liệu lúc ...`, `Lần thu tới ... (mốc 09:00, 21:00)`, `Model: ...`, nút phụ **Kiểm tra cấu hình** (`data-action="tr-check"` gọi `POST /api/trends/check` và toast kết quả), và nút chính **Thu ngay** (`data-action="tr-run"`).
- **Dải KPI gọn (`.tr-kpis`, 4 ô số `tabular-nums`)** nằm ngay dưới `.tr-status`:
  1. `Chủ đề trên tab`: `all.length` (phụ: số chủ đề `>= 2 nguồn`).
  2. `Mới / Đang tăng`: `${newCount} mới · ${upCount} tăng` (bấm vào lọc nhanh theo `Mới`!).
  3. `Đã phân loại`: `${classifiedCount}/${all.length} (${pct}%)` (tô cảnh báo nhẹ nếu `< 50%`).
  4. `Nguồn tin`: `${okFeeds}/${totalFeeds} tốt` (tô đỏ `--red-soft` nếu có nguồn lỗi; bấm vào cuộn xuống và mở hộp `Tình trạng nguồn`).

#### P1.2. Hệ thống lọc & sắp xếp đầy đủ (lưu vào `localStorage`)
- Lưu cấu hình lọc người dùng (`fitOnly`, `hideSensitive`, `multiSourceOnly`, `sort`) vào `localStorage` dưới key `trends-prefs-v1` (không lưu ô tìm kiếm `q` để lần mở sau luôn thấy toàn cảnh).
- Thanh lọc `.tr-filters` chia 2 hàng gọn gàng:
  - **Hàng 1 (Tìm kiếm + Sắp xếp + Bộ lọc trạng thái)**:
    - Ô tìm kiếm `#tr-search`: gắn `debounce(..., 180)` và tôn trọng bộ gõ tiếng Việt (`compositionstart` / `compositionend`, bỏ qua `input` khi `isComposing === true`). Tìm trên: `title`, `summary`, `keywords`, `angles`, `sources`. Nhấn `Esc` khi focus để xoá nhanh.
    - Dropdown sắp xếp `#tr-sort`:
      - `score`: Điểm độ nóng (mặc định)
      - `recent`: Mới cập nhật (`lastSeenAt` giảm dần)
      - `sources`: Nhiều nguồn nhất (`sources.length` giảm dần, hòa thì theo `score`)
    - Cụm lọc nhanh:
      - Xu hướng (`state.trend`): `Mọi xu hướng` | `Mới` | `Tăng` | `Giảm` (dạng chip nhỏ hoặc select gọn).
      - Phân loại (`state.classified`): `Tất cả` | `Đã phân loại` | `Chưa phân loại`.
  - **Hàng 2 (Chip lĩnh vực + Cờ nhanh + Đặt lại)**:
    - Chip lĩnh vực (giữ nguyên đếm số lượng theo `all`, chỉ hiện lĩnh vực có `> 0` chủ đề).
    - Cờ bật/tắt: `Hợp 18–40` · `Đa nguồn (≥2)` · `Ẩn nhạy cảm` (khi bật và có tin bị ẩn, hiện số lượng nhỏ trong ngoặc hoặc ở dòng `#tr-count`) · `Đã ghim (N)` (nối với P2.2).
    - Nút `Đặt lại` (chỉ hiện khi đang có ít nhất 1 bộ lọc/tìm kiếm khác mặc định).

#### P1.3. Bảo toàn trạng thái `<details>` khi SSE cập nhật & Phân trang "Xem thêm"
- Duy trì `state.openTopics = new Set()` (lắng nghe sự kiện `toggle` với capture trên `#tr-list` để cập nhật `topic.id` nào đang mở/đóng `<details class="tr-items">`). Khi `renderList()` vẽ lại, gắn sẵn thuộc tính `open` cho các `topic.id` có trong `state.openTopics` → không bao giờ bị đóng sập khi SSE đẩy sự kiện mới.
- Phân trang mềm phía client: mặc định hiển thị `PAGE_SIZE = 40` chủ đề đầu tiên (`state.limit = 40`, reset về `40` khi đổi bộ lọc). Nếu `topics.length > state.limit`, hiển thị thanh cuối danh sách: `Đang hiện 40 / 185 chủ đề` + nút `Xem thêm 40` + nút `Hiện tất cả`.

**Tiêu chí hoàn thành P1**:
- Gõ tiếng Việt Telex/VNI vào `#tr-search` không bị mất dấu, không giật khung hình.
- Mở `<details class="tr-items">` của 1 chủ đề, giả lập nhận SSE `trends` mới → `<details>` vẫn giữ nguyên trạng thái mở.
- Khi đang thu tin, đồng hồ đếm tăng từng giây, tiến trình 4 bước đổi đúng theo `run.step`, bấm `Dừng` dừng được lượt chạy.
- Bấm `Kiểm tra cấu hình` gọi `/api/trends/check` và hiển thị kết quả tức thì.

---

### Giai đoạn P2 — Làm giàu thẻ chủ đề (C3 & Lấy ý tưởng) + Nâng cấp bảng vận hành & Nav Badge

**Mục tiêu**: Phục vụ trực tiếp 2 nhu cầu cốt lõi của chủ repo: (1) đánh giá chất lượng chấm điểm ở bước C3 và (2) chọn & sao chép ý tưởng nhanh sang quy trình làm nội dung.

#### P2.1. Hiển thị `scoreParts`, `audienceReason`, `lastSeenAt` và `keywords` trên thẻ chủ đề
- **Điểm số `.tr-score`**:
  - Giữ hiển thị số to gọn (`Math.round(t.score)` với `tabular-nums`), nhưng `title` (tooltip) hiển thị công thức rõ ràng nếu có `t.scoreParts`:
    `Độ mới: 32.1 · Độ rộng: 15.0 · Tăng tốc: 6.0 · 18–40: 25.0 · Hệ số: ×1.0` (hoặc `×0.7 (1 nguồn)`).
  - Bên trong phần mở rộng `<details class="tr-items">` của thẻ, thêm 1 dòng nhỏ `.tr-score-breakdown` in rõ 5 thành phần điểm và `audienceReason` (nếu có) — giúp **trên điện thoại cũng đọc được đầy đủ lý do chấm điểm và lý do 18–40** mà không cần hover!
- **Thời gian & Từ khoá**:
  - Ở dòng `<summary>` của `<details class="tr-items">`: hiển thị cả thời gian cập nhật gần nhất (`cập nhật 14:20` / `2 giờ trước`) lẫn `thấy lần đầu ...`.
  - Nếu có `t.keywords.length`, hiển thị tối đa 5 từ khoá dạng chip siêu gọn (`.tr-kw`, cỡ chữ `12px`), bấm vào một từ khoá sẽ điền ngay vào ô tìm kiếm `#tr-search` để lọc các chủ đề liên quan.
- **Nhấn mạnh chủ đề nhạy cảm**:
  - Thẻ có `t.sensitive === true` thêm class `.is-sensitive` (giảm độ tương phản nền nhẹ + badge đỏ rõ, **không** dùng viền dày một bên hay gradient màu).

#### P2.2. Thao tác nhanh trên từng chủ đề: Sao chép ý tưởng & Ghim (cô lập trong `/trends`)
- Góc phải tiêu đề thẻ chủ đề (`.tr-head`) thêm 2 nút icon gọn (`>= 28px`, có `title` và `aria-label`):
  1. **Sao chép ý tưởng** (`ico("copy")`): copy vào clipboard đoạn văn bản có cấu trúc gọn để dán ngay vào Auto Video / Auto Content SEO / chat:
     ```text
     Chủ đề: <title>
     Tóm tắt: <summary>
     Góc khai thác:
     - <angle 1>
     - <angle 2>
     Nguồn: <url 1>, <url 2> (tối đa 3 link đầu)
     ```
     Kèm `toast("Đã sao chép ý tưởng chủ đề.")`.
  2. **Ghim** (`ico("star")` — đã có sẵn trong `common.js:87`): bật/tắt ghim `topic.id` lưu vào `localStorage` (`trends-pinned-v1`, tự dọn ID không còn trong dữ liệu mới hoặc giữ tối đa 100 ID gần nhất). Kết nối với chip lọc `Đã ghim (N)` ở P1.2.
- Trên mỗi dòng góc khai thác trong `.tr-angles`: thêm nút copy nhỏ (`ico("copy")`) khi hover/focus (luôn hiện trên màn cảm ứng) để copy riêng 1 góc khai thác kèm tiêu đề.

#### P2.3. Nâng cấp 3 khối vận hành cuối trang & Badge trên thanh điều hướng
- **Bảng `Tình trạng nguồn`**:
  - Sắp xếp **nguồn lỗi (`!f.ok`) lên đầu bảng**, sau đó mới theo `feedId`.
  - Nếu có nguồn lỗi (`bad > 0`), tự động mở sẵn `<details>` này ở lần tải đầu tiên (trừ khi người dùng đã bấm đóng).
- **Bảng `Các lượt thu gần đây`**:
  - Bổ sung cột **Thời lượng** tính từ `endedAt - startedAt` bằng `fmtDur(...)` trong `common.js`.
  - Hiển thị thêm cột/ghi chú ngắn `Nguồn` (`feedsOk/feedsTotal`) nếu bản ghi có trường này.
- **Bảng `Số đo theo ngày`**:
  - Nếu có `warnings.length > 0`, tự động mở sẵn `<details>` này ở lần tải đầu tiên.
  - Khi một dòng có `classifiedShare === null` nhưng `topics !== null` (bản ghi từ phiên bản cũ trước 06/12), gắn tooltip ngắn `"Lượt chạy trước khi bật ghi nhận tỉ lệ phân loại"`.
- **Badge trên thanh điều hướng (`/api/nav-badges` ở `src/dashboard/server.ts:475-478`)**:
  - Thêm phương thức `attentionCount(): number` trên `TrendRadarService`: trả về số vấn đề cần chú ý (ví dụ: `0` khi bình thường; đếm số nguồn đang lỗi + `+1` nếu `lastCheck?.ok === false` hoặc lượt chạy gần nhất `ok === false`).
  - Trong `/api/nav-badges`: trả thêm `trends: trends ? trends.attentionCount() : 0`.

**Tiêu chí hoàn thành P2**:
- Mở chi tiết bất kỳ chủ đề nào thấy đủ `scoreParts` (khi `topics.json` có) và `audienceReason` trên cả desktop lẫn mobile.
- Bấm `Sao chép ý tưởng` copy đúng nội dung sạch; bấm `Ghim` giữ trạng thái sau khi reload trang và lọc đúng bằng chip `Đã ghim`.
- Nguồn lỗi nằm ngay dòng đầu bảng `Tình trạng nguồn`; `Các lượt thu gần đây` có cột `Thời lượng`.
- Khi giả lập 1 nguồn lỗi hoặc lượt chạy lỗi, `/api/nav-badges` trả `trends > 0` và hiện chấm số trên tab `Xu hướng`.

---

### Giai đoạn P3 — Mobile Pass, A11y & Chuẩn hoá phép tính `missed`

#### P3.1. Mobile Pass (`<= 640px` trong `trends.css`)
- Ẩn dòng mô tả dài `.topbar-sub` trên màn hình `< 720px` (chỉ áp dụng trong `trends.css`, không chạm trang khác).
- Dải KPI `.tr-kpis` chuyển sang lưới `2 × 2` gọn gàng.
- Hàng chip lĩnh vực `#tr-cats` trên mobile chuyển thành dải cuộn ngang 1 hàng (`display: flex; flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none`) → giảm chiều cao bộ lọc trên `390×844` từ ~220px xuống ~44px.
- Nút thao tác và input giữ `min-height: 40px`, font input `16px` tránh iOS Safari tự zoom.
- Đảm bảo không tràn ngang (`scrollWidth <= innerWidth`) trên `390×844`.

#### P3.2. A11y & Phím tắt nhẹ
- Gắn `aria-live="polite"` cho `#tr-count` để thông báo số kết quả lọc.
- Mọi nút chỉ có icon (`Sao chép`, `Ghim`, `Đặt lại`) có `aria-label` tiếng Việt rõ ràng; nút `Ghim` có `aria-pressed="true|false"`.
- Nhấn `Esc` trong `#tr-search` khi có chữ → xoá từ khoá và vẽ lại danh sách.

#### P3.3. Tính `missed` theo từng mốc giờ trong `buildReport()`
- Trong `src/integrations/trendReport.ts`:
  - Thay vì `Math.max(0, expected - good.length)`, với mỗi mốc giờ `slotMs` đã qua trong ngày (từ `slotTimes`), kiểm tra xem có ít nhất một lượt `ok` nào trong `finished` nằm trong khoảng `[slotMs - COVER_MS, nextBoundary]` hay không (trong đó `COVER_MS = 3 * 3_600_000` dùng chung hằng số với `trendRadar.ts`, còn `nextBoundary` là mốc kế tiếp hoặc cuối ngày).
  - Mốc nào không có lượt `ok` phủ được tính là `missed++`.
  - Bổ sung test case mới trong `test/trendRadar.test.ts`: bấm tay 2 lần buổi sáng (08:30, 10:00) nhưng bỏ lỡ mốc 21:00 → `expected: 2, missed: 1` (trước đây sai thành `0`).

---

## 4. Quy trình kiểm thử bắt buộc cho AI thực thi

Sau mỗi giai đoạn (P0, P1, P2, P3), AI thực thi **phải** chạy đủ các bước kiểm tra sau:

1. **Kiểm tra kiểu, cú pháp & unit test**:
   - `npx tsc -p . --noEmit` (phải sạch 0 lỗi).
   - `node --check src/dashboard/public/trends.js` (và `common.js` nếu có thêm icon).
   - `npx vitest run test/trendRadar.test.ts` (phải qua toàn bộ test cũ + test mới bổ sung cho `stopRun`, `tick` khi `current` đang chạy, `formatTelegramReport`, `sanitizeTopics` giữ `scoreParts`, `attentionCount`, và phép tính `missed` theo mốc).
   - Trước khi commit: chạy cả bộ `npx vitest run` (lưu ý 5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox theo `AGENTS.md`).

2. **Kiểm tra trực quan & tương tác bằng Playwright**:
   - Chạy dashboard (có thể dùng dữ liệu thật nếu `TRENDRADAR_DIR` đã cấu hình, hoặc mock endpoint `/api/trends` trong script kiểm tra).
   - Kiểm tra cả 2 theme (`dark` và `light`) ở 3 kích thước:
     - Desktop rộng: `1440×900`
     - Laptop nhỏ: `1280×800`
     - Điện thoại: `390×844`
   - Xác nhận:
     - Không có `pageerror` hay `console.error`.
     - Không có tràn ngang (`document.documentElement.scrollWidth <= window.innerWidth`).
     - Gõ bộ gõ tiếng Việt (`compositionstart` / `compositionend`) trong `#tr-search` không mất chữ.
     - Mở `<details class="tr-items">` rồi nhận sự kiện SSE `trends` → `<details>` không bị đóng lại.
     - Bấm `Sao chép ý tưởng`, `Ghim`, đổi bộ lọc & reload trang → bộ lọc và ghim được giữ nguyên.
     - Mở nhanh `/github` và `/seo` xác nhận **không bị ảnh hưởng CSS**.

3. **Kiểm tra chuẩn thiết kế (`impeccable`)**:
   - Chụp DOM đã render của `/trends` ra thư mục tạm rồi chạy `npx impeccable detect --json <dir>` (theo `docs/dashboard-ui.md`) để đảm bảo không phát sinh vi phạm mới (cỡ chữ `< 12px`, tương phản, glow/gradient, emoji icon).

4. **Cập nhật tài liệu (chỉ khi đã triển khai xong)**:
   - Cập nhật ngắn gọn mục `/trends` trong `docs/dashboard-ui.md` (ghi nhận `trends.css`, bộ lọc/ghim, nút Dừng & Kiểm tra cấu hình).
   - Nếu sửa giờ gửi báo cáo hiển thị trong sơ đồ `/flows` (`trend-radar.html` đang còn ghi `23:30` cũ thay vì `21:30`), chỉ cập nhật khi được yêu cầu (vì thuộc phạm vi `/flows`).
   - Cập nhật trạng thái ngắn gọn trong `PLAN.md` theo đúng quy ước của file đó.
