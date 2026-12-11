# Báo cáo rà soát & đề xuất nâng cấp hệ thống FbPredict (`/fbpredict`)

> **Phạm vi:** Chỉ áp dụng cho hệ thống **FbPredict** trong repo dashboard (`src/integrations/fbPredict.ts`, phần FbPredict của `src/config.ts` và `src/dashboard/server.ts`, `src/dashboard/public/fbpredict.html`, `src/dashboard/public/fbpredict.js`, `src/dashboard/public/fbpredict.css`, `test/fbPredict.test.ts`, và phần mô tả FbPredict ở `docs/dashboard-ui.md`, `docs/architecture.md`). **Không đụng** bất kỳ tab/hệ thống nào khác (`/`, `/seo`, `/video`, `/flows`, `/trends`, `/github`), không sửa `style.css`, `common.js`, `trendRadar.ts`, `trendSlots.ts`, và **không sửa** repo công cụ Python bên ngoài (`/Users/phungha/AI-agent/footpredict-maxwell`).
>
> **Ngày lập:** 2026-12-11 · **Cơ sở khảo sát:** Toàn bộ mã nguồn FbPredict (`fbPredict.ts` 829 dòng, `fbpredict.js` 378 dòng, `fbpredict.css` 97 dòng, `fbpredict.html` 40 dòng, `server.ts` đoạn 333–336 & 508–520, `config.ts` đoạn 440–455, `test/fbPredict.test.ts` 366 dòng — 12/12 test qua), hợp đồng `SPEC.md` & `SPEC-API.md`, và dữ liệu chạy thật ngày 2026-12-11 (`data/fbpredict/runs.json` 8 lượt chạy; `predictions.json` 47.051 dòng / 32 trận sắp đá; `backtest.json` 2.248 dòng / 18 ô; `ledger.json` 9.474 dòng / 187 kèo gồm 174 mở + 13 kết toán).

---

## 1. Tóm tắt đánh giá

Hệ thống FbPredict đã nối xong luồng dữ liệu thật với FootPredict Maxwell (kể cả API-Football: nhãn phạt góc Hiệp 1, tự lưu kèo 1xBet, tin đội hình/chấn thương, đề xuất `Nên đánh` / `Cân nhắc` / `Bỏ`, lượt lấy đội hình trước giờ bóng lăn) và giữ ranh giới tốt giữa công cụ Python (tính toán) với dashboard (lập lịch và hiển thị).

Tuy nhiên, qua rà soát mã nguồn và đối chiếu trên dữ liệu vận hành thật ngày 2026-12-11, hệ thống đang có **5 nhóm vấn đề lớn** cần khắc phục và nâng cấp:

1. **Lỗi logic, lập lịch & tính nhất quán dữ liệu ở Backend (10 điểm có thật):**
   - Bộ đếm giờ không khởi động nếu `FBPREDICT_SLOTS=off` dù vẫn bật `FBPREDICT_LINEUP_LEAD`; `FBPREDICT_LINEUP_LEAD=""` làm lỗi khởi động dashboard.
   - `lineupTries` chỉ lưu trong RAM, không dọn trận cũ, mất sau khi khởi động lại dashboard và vẫn chạy lượt trước trận thừa ngay cả khi mọi trận cùng giờ đá đã có đội hình chính thức.
   - Huỷ kèo (`voidQuote`) chỉ cập nhật `ledger.json` mà không gỡ kèo đó khỏi `c.quotes` của `predictions.json`, khiến ô trận tiếp tục hiện đề xuất (`Cân nhắc` / `Bỏ`) của một kèo đã bị huỷ.
   - Cắt cứng mọi chuỗi thời gian ISO ở 20 ký tự (`text(..., 20)`) dễ gây `Invalid Date` nếu có mili-giây/offset; bỏ qua `budgetExhausted`, `unmapped`, `lineups`, `injuries` từ `api-pull` và bỏ qua `pmfLogLossTest` từ `backtest.json`.
2. **Nghẽn băng thông SSE & lãng phí render DOM:**
   - File `predictions.json` thật đã dài **47.051 dòng** (~500 KB–1 MB khi nối cùng `ledger.json` và `backtest.json`), nhưng mỗi bước trong lượt chạy (`update → api → settle → predict → backtest`) lại broadcast **toàn bộ snapshot** qua SSE 5–6 lần liên tiếp dù dữ liệu trận chưa hề đổi.
   - Mở trang `/fbpredict` gọi `GET /api/fbpredict` **2 lần liền nhau** (`loadFb()` + SSE `open`).
   - Bấm mở 1 ô kèo làm `renderList()` xoá và vẽ lại DOM của toàn bộ 32 trận, gây mất focus bàn phím, giật cuộn và xoá dữ liệu người dùng đang nhập trong biểu mẫu.
3. **Lỗi thực tế & vi phạm chuẩn giao diện ở Frontend (11 điểm):**
   - Vi phạm quy tắc `docs/dashboard-ui.md` ("không viền một bên"): `.fb-advice` dùng `border-left: 3px solid`.
   - Thanh tiến trình (`fb-stepper`) không có bước `backtest` khi lượt ngày tự chạy backtest (làm giao diện trông như đứng hình 1–2 phút), không phân biệt bước đã xong (`is-done`) và không hiện thời gian đã chạy.
   - Nút `Huỷ` kèo không có xác nhận (thao tác huỷ không hoàn tác được) và bị khoá `disabled` vĩnh viễn nếu API lỗi; `localStorage.getItem` không bọc `try/catch`; xoá trắng ô `Mốc` bị ép về `0` và tính nhầm EV mốc `0`.
   - Khi ô có đề xuất `Bỏ` (`a.side === null`), toàn bộ giá `1xbet` đã thu tự động bị ẩn khỏi thẻ trận; bảng sổ kèo cắt cứng ở 200 dòng (dữ liệu thật đã **187 kèo** — sẽ bắt đầu mất hiển thị ngay cuối tuần này!).
4. **Quá tải chiều dọc & thiếu công cụ lọc/điều hướng:**
   - 32 trận × bảng 3×2 (~12.800 px) xếp một cột phẳng, đẩy Backtest, Sổ kèo và Lượt chạy tụt sâu xuống đáy trang.
   - Mới chỉ có bộ lọc 3 giải; thiếu hoàn toàn dải 4 ô KPI, thanh tab chuyển khu vực, lọc theo ngày / đề xuất (`Nên đánh` / `Cân nhắc`) / loại cược / hiệp / tìm đội, phân nhóm theo ngày, và tối ưu hiển thị mobile.
5. **Thiếu thao tác vận hành nhanh & khả năng theo dõi lộ trình T3:**
   - Chưa bấm tay chạy nhanh lượt `lineup` (`api-pull → predict`) trước giờ bóng lăn; chưa hỗ trợ chạy `backtest --ablation`; bảng lượt chạy bỏ trống toàn bộ số liệu API-Football (`requests`, `quotes`, `lineups`, `unmapped`); sổ kèo chưa cho thấy tiến độ từng ô hướng tới ngưỡng `30` kèo của mốc T3 (`PLAN.md` việc 4) và chưa có cổng đọc tùy chọn `data/report.json` (sắp có ở Goal 9).

**Mục tiêu nâng cấp:** Vá sạch toàn bộ lỗi nền, giảm >99% băng thông SSE trong lúc chạy, chuyển trang `/fbpredict` sang cấu trúc gọn — sắc nét — dễ quét theo đúng ngôn ngữ thiết kế **"bàn dựng phim"** (`docs/dashboard-ui.md`), đồng thời giữ nguyên 100% nguyên tắc công cụ Python là nguồn chân lý duy nhất cho xác suất, giá hợp lý và kết toán.

---

## 2. Rà soát chi tiết lỗi & hạn chế hiện tại

### 2.1. Backend, cấu hình & hợp đồng dữ liệu (`fbPredict.ts`, `config.ts`, `server.ts`)

| Mã | Vị trí trong code | Mức | Vấn đề thực tế |
|---|---|---|---|
| **B1** | `src/integrations/fbPredict.ts:520–523` | Cao | **Hẹn giờ lấy đội hình chết ngầm khi tắt lịch hằng ngày:** `init()` chỉ tạo `setInterval` khi `this.deps.slots.length > 0`. Nếu đặt `FBPREDICT_SLOTS=off` nhưng vẫn giữ `FBPREDICT_LINEUP_LEAD=25`, `tick()` không bao giờ chạy, dù `snapshot().nextLineupAt` vẫn hiển thị giờ lấy đội hình trên UI. |
| **B2** | `src/integrations/fbPredict.ts:490, 694–715` | Cao | **3 lỗi ở lịch lấy đội hình `lineupTries` / `lineupDue()`:** (1) Lần thử đầu (`!tried`) không kiểm tra `matches.some(m => m.lineups?.basis !== "lineups")`, nên dù lượt chạy trước đó đã lấy đủ đội hình chính thức của cả khung giờ đá, bộ hẹn giờ vẫn chạy thừa thêm 1 lượt. (2) `lineupTries` không bao giờ xoá giờ đá đã qua → tích luỹ vô hạn trong RAM. (3) Không khôi phục trạng thái từ `this.runs` khi khởi động lại dashboard → nếu restart ở T-15p (sau lần thử T-25p), máy tự bắn lại thêm 1 lượt nữa (thành 3 lượt thay vì 2). |
| **B3** | `src/integrations/fbPredict.ts:621–649, 789–805` | Cao | **Kèo đã `void` còn "bóng ma" trên thẻ trận & kèo mới nhập bị lệch pha:** `maxwell odds-add` chỉ ghi `data/ledger.json`, không ghi lại `data/predictions.json`. Do đó sau khi gọi `voidQuote(id)`, kèo đã huỷ vẫn nằm trong `cell.quotes` của `predictions.json` và tiếp tục hiển thị khung đề xuất (`Cân nhắc` / `Nên đánh` / `Bỏ`) trên thẻ trận cho tới tận lượt `predict` sau. Ngược lại, kèo mới nhập tay không có mặt trong `cell.quotes` nên thẻ trận không phản ánh ngay kèo vừa nhập. |
| **B4** | `src/config.ts:449–453` | Trung bình | **Sập khởi động nếu `FBPREDICT_LINEUP_LEAD=` để trống trong `.env`:** `process.env.FBPREDICT_LINEUP_LEAD ?? "25"` giữ nguyên `""`, ép sang `Number("") === 0`, vi phạm `> 10` và ném lỗi (khác với `FBPREDICT_SLOTS=""` vốn tự rơi về mặc định `"08:00"`). Ngoài ra chưa chấp nhận `"none"` đồng bộ với `parseSlots`. |
| **B5** | `src/integrations/fbPredict.ts:509–516` | Trung bình | **Không kiểm tra kiểu mảng khi đọc `runs.json`:** Nếu `data/fbpredict/runs.json` chứa JSON hợp lệ nhưng không phải mảng (vd. `{}` hoặc `null`), dòng `for (const r of this.runs)` ném `TypeError` làm hỏng `init()`. |
| **B6** | `src/integrations/fbPredict.ts:285, 318, 361, 371, 407, 434, 437, 442` | Trung bình | **Cắt chuỗi thời gian ISO ở 20 ký tự (`text(..., 20)`):** Chuỗi chuẩn `2026-12-11T02:58:17Z` đúng 20 ký tự; chỉ cần có mili-giây (`.123Z`, 24 ký tự) hoặc múi giờ (`+00:00`, 25 ký tự) là bị cắt cụt thành chuỗi hỏng (`Invalid Date` trên UI). (Bên `trendRadar.ts:166` dùng giới hạn `30`). |
| **B7** | `src/integrations/fbPredict.ts:414–452` | Thấp | **`sanitizeLedger` thiếu kiểm tra phạm vi giải cho `quotes`:** Khác với `predictions` (dòng 351) và `summary` (dòng 456), vòng lặp `quotes` không lọc `FB_LEAGUES.includes(league)`, nên nếu có mã giải lạ sẽ tạo `LEAGUES[q.league] === undefined`. |
| **B8** | `src/integrations/fbPredict.ts:784` & `379–408` | Trung bình | **Đánh rơi số liệu vận hành quan trọng từ công cụ:** (1) `apiPull()` bỏ qua `budgetExhausted`, `unmapped` (cảnh báo đội mới lên hạng chưa ánh xạ trong `config/teams.json`), `lineups`, `injuries`, và `quotes.rejected`. (2) `sanitizeBacktest()` bỏ qua `pmfLogLossTest` (kết quả trên 3 mùa test riêng biệt `2324–2526`), `today`, `dataThrough` và `minEdge`. |
| **B9** | `src/integrations/fbPredict.ts:807–828` & `557–568` | Thấp | **Thông báo quá thời gian mờ nhạt & gọi `check()` chồng nhau:** Khi `execFile` chạm `timeout`, `err.code` là `null` nên báo lỗi chung chung thay vì ghi rõ lệnh quá thời gian; `check()` không gộp lời gọi đang chạy (`in-flight promise`), bấm liên tiếp sẽ tạo nhiều tiến trình Python song song. |
| **B10** | `src/dashboard/server.ts:514` & `fbPredict.ts:571, 756` | Trung bình | **Thiếu lệnh chạy nhanh `lineup` và `backtest --ablation` qua API:** `/api/fbpredict/run` chỉ nhận `"daily"` và `"backtest"`, không cho người dùng bấm tay chạy riêng lượt `lineup` (`api-pull → predict`, mất ~5–10 giây) trước giờ bóng lăn, và chưa hỗ trợ tuỳ chọn `ablation: true` cho `backtest`. |

### 2.2. Frontend, CSS & Trải nghiệm sử dụng (`fbpredict.js`, `fbpredict.css`, `fbpredict.html`)

| Mã | Vị trí trong code | Mức | Vấn đề thực tế |
|---|---|---|---|
| **F1** | `fbpredict.css:54–60` | Cao | **Vi phạm quy ước giao diện (`docs/dashboard-ui.md:9`):** `.fb-advice` dùng `border-left: 3px solid` (viền nhấn một bên — bị cấm trong hệ thống "bàn dựng phim"). Cần thay bằng khung viền đều 4 cạnh + chấm màu `6px` trước nhãn (`::before`), đồng bộ với `.vid-turn` của `video.css`. |
| **F2** | `fbpredict.js:93–95` | Cao | **Stepper bị trống khi lượt ngày tự chạy `backtest` & thiếu tiến độ:** Khi lượt `daily` chạm bước `backtest` (dòng 769 của `fbPredict.ts`), danh sách bước trên UI không có `"backtest"`, khiến toàn bộ stepper không sáng bước nào suốt 1–2 phút. Ngoài ra stepper không đánh dấu bước đã hoàn thành (`is-done` + `ico("check")`) và không có bộ đếm thời gian đang chạy (`elapsed`). |
| **F3** | `fbpredict.js:127–178` | Cao | **Ẩn giá `1xbet` khi đề xuất là `Bỏ` & dễ gây lẫn lộn giá `Avg` với `1xbet`:** (1) Khi `advice.verdict === "skip"`, `a.side` là `null` → 4 ô không có `c.market` (Hiệp 1 và Phạt góc) không hiển thị bất kỳ giá hay mốc `1xbet` nào trên thẻ trận dù đã tự thu sẵn từ API-Football. (2) Ở 2 ô có cả `c.market` (`Avg`) lẫn `c.quotes[0]` (`1xbet`), 2 dòng đầu hiện `ev` chưa tính đội hình theo `Avg`, còn khối đề xuất bên dưới lại hiện `evLineup` theo `1xbet` (thậm chí ở mốc khác) — dễ gây hiểu nhầm con số mâu thuẫn. |
| **F4** | `fbpredict.js:290–299` | Cao | **Sổ kèo cắt cứng ở 200 dòng (sắp tràn ngay tuần này!):** `quotes.slice(0, 200)` không báo có bao nhiêu kèo bị ẩn, không phân trang, không có bộ lọc. Dữ liệu thật ngày 11/12 đã có **187 kèo** (và tăng ~120–180 kèo mỗi tuần) → ngay vòng đấu 12–13/12, các kèo đã kết toán cũ nhất sẽ âm thầm biến mất khỏi bảng! |
| **F5** | `fbpredict.js:337–340` | Cao | **Nút `Huỷ` kèo không có xác nhận & bị kẹt `disabled` khi lỗi:** Huỷ kèo là thao tác không hoàn tác được (`id_conflict`), nhưng 1 click là huỷ ngay. Nếu `post(...)` trả `null` (vd. công cụ đang chạy), `btn.disabled = true` không bao giờ được gỡ lại. Tương tự, các nút `fb-run`, `fb-backtest`, `fb-stop`, `fb-check` không khoá tạm khi đang gửi request. |
| **F6** | `fbpredict.js:29` | Trung bình | **Rủi ro trắng trang do `localStorage`:** `JSON.parse(localStorage.getItem(FILTER_KEY) || "{}")` không bọc `try/catch` và spread thẳng vào `state` (có thể ghi đè `data`/`sig` hoặc ném `SyntaxError` làm hỏng cả trang). |
| **F7** | `fbpredict.js:344–357` | Trung bình | **Lỗi ô nhập `Mốc` rỗng & thiếu kiểm `line == null`:** Khi người dùng xoá trắng ô `Mốc`, `Number("")` ra `0` và âm thầm tính EV cho mốc `0` (có sẵn ở kèo chấp). Hàm `lineText(null, "away")` (dòng 35) cũng không chặn `null`. So sánh `l.line === line` nên dùng `Math.abs(l.line - line) < 1e-9`. |
| **F8** | `fbpredict.js:77–83, 227–254` | Cao | **Mở 1 ô kèo phá huỷ toàn bộ DOM 32 trận:** `state.open` nằm trong `sig` của `renderList()`, nên mỗi lần bấm mở/đóng 1 ô kèo là vẽ lại cả ~3.000 nút DOM, mất focus bàn phím, giật vị trí cuộn, và khi SSE báo lượt chạy xong sẽ xoá sạch số đang gõ dở trong form nhập kèo. |
| **F9** | `fbpredict.js:305–312` | Trung bình | **Bảng `Các lượt chạy gần đây` ẩn toàn bộ số liệu API & file lỗi:** `runs.json` đã lưu `api: { requests, quotes, labels, failed, error }` và `failedFiles`, nhưng bảng chỉ hiện `Bắt đầu | Loại | Kết quả | Thời gian | Số trận`. |
| **F10** | `fbpredict.js:113–114` | Thấp | **Ghi chú cứng mùa giải & nối chuỗi SVG mong manh:** Câu `"Trên 7 mùa 2019/20–2025/26, mô hình chưa tốt hơn kèo thị trường..."` viết cứng thay vì đọc từ `state.data.backtest`, và dùng `.replace("</svg>", "</svg><span>")` để bọc thẻ `<span>`. |
| **F11** | `fbpredict.css:33, 90–97` | Trung bình | **Trải nghiệm mobile phải cuộn ngang liên tục:** `.fb-grid { min-width: 560px }` khiến màn hình điện thoại (`375–430px`) phải kéo ngang ở từng thẻ trong 32 thẻ trận; chưa có chế độ xem 1 hiệp hoặc xếp chồng gọn. |

### 2.3. Hiệu năng truyền tải SSE & dữ liệu thực tế

Đo trên dữ liệu vận hành thật ngày 2026-12-11:
- `predictions.json`: **47.051 dòng** (32 trận × 6 ô × ~11 mốc thang kèo × 2 cửa).
- `ledger.json`: **9.474 dòng** (187 kèo; trần `MAX_QUOTES = 2000`, tương đương vài MB sau vài tháng).
- `backtest.json`: **2.248 dòng** (18 ô).

Hiện tại có **2 điểm nghẽn trực tiếp**:
1. **SSE phát toàn bộ snapshot ở mọi lần đổi bước (`server.ts:333`):** Một lượt `daily` đổi `run.step` 4–5 lần (`update → api → settle → predict → backtest`), mỗi lần gọi `emit("change")` → `broadcast("fbpredict", fbPredict.snapshot())`. Toàn bộ dữ liệu 32 trận + sổ kèo + backtest (~500 KB–1 MB JSON) bị tuần tự hoá và đẩy đi lặp lại 5–6 lần dù các file dữ liệu chỉ được `reload()` đúng **1 lần** ở `finish()`. Khi sổ kèo đạt 1.000–2.000 dòng, nguy cơ chạm `MAX_SSE_BACKLOG_BYTES` trên kết nối chậm (Tailscale/di động) là rất thực tế.
2. **Gọi đúp `/api/fbpredict` ngay khi mở trang (`fbpredict.js:377–378`):** `loadFb()` chạy ngay lúc nạp script, sau đó ~20 ms `EventSource` bắn sự kiện `open` và `liveEvents(..., loadFb)` lại gọi `loadFb()` lần thứ hai.

### 2.4. Điểm nghẽn thông tin & quy trình dùng hằng ngày (32 trận & mốc T3)

- **Cuộn dọc ~12.800 px:** 32 trận sắp đá xếp phẳng đẩy `Độ tin cậy (backtest)`, `Sổ kèo` và `Lượt chạy` xuống tận đáy trang.
- **Không lọc ra được "việc cần xem ngay":** Mục đích mở tab trước giờ bóng lăn là xem **(a) trận hôm nay / sắp đá**, **(b) ô nào có `Nên đánh` hoặc `Cân nhắc`**, và **(c) trận nào vừa có đội hình chính thức**. Hiện tại người dùng phải tự soi mắt qua 192 ô của 32 trận.
- **Mù tiến độ T3 (`PLAN.md` việc 4):** Quy tắc `advice` chỉ bật `Nên đánh` (hoặc khoá `Bỏ` theo sổ kèo) khi một ô tích đủ `30` kèo đã kết toán có `pick` (`bootstrap.minBets = 30`). Hiện bảng tổng hợp sổ kèo chỉ hiện số `picks` thô, chưa làm nổi bật tiến độ `picks/30` và chưa sẵn sàng đọc `data/report.json` (CLV so giá đóng cửa, bảng ngưỡng `minEdge`) khi Goal 9 hoàn tất.

---

## 3. Kiến trúc & bố cục đề xuất sau nâng cấp

### 3.1. Kiến trúc đồng bộ SSE nhẹ (giảm >99% băng thông lúc chạy)

```text
[FbPredictService]
  ├── dataRev (tăng +1 CHỈ khi reload() nạp lại predictions / backtest / ledger / report)
  ├── emit("status")  ──► SSE event "fbpredict-status" (~2 KB: rev, ready, sample, api,
  │                       slots, nextRunAt, nextLineupAt, check, current, runs)
  └── emit("change")  ──► dùng lại khi dataRev đổi (hoặc client thấy status.rev !== state.rev
                          thì tự gọi GET /api/fbpredict 1 lần duy nhất)

[Trình duyệt /fbpredict]
  ├── Lần đầu mở trang: gọi GET /api/fbpredict đúng 1 lần (SSE open lần đầu KHÔNG gọi đúp)
  ├── Khi nhận "fbpredict-status": cập nhật ngay thanh trạng thái, stepper, nút, bảng Lượt chạy
  │   → Nếu payload.rev !== state.data.rev: gọi loadFb() để lấy dữ liệu mới nhất
  └── Khi mất kết nối rồi SSE open lại: gọi loadFb() để đồng bộ phần bỏ lỡ
```

*(Lưu ý: vẫn giữ nguyên chữ ký `GET /api/fbpredict` trả đủ `FbPredictSnapshot` kèm trường `rev`, và giữ sự kiện `"change"` trên `FbPredictService` để không làm vỡ bất kỳ test hay caller nào.)*

### 3.2. Sơ đồ bố cục giao diện `/fbpredict`

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ [Status Bar]  E0 tới 06/12 · D1 tới 06/12 · I1 tới 07/12 · Dự đoán 09:58      │
│               Lượt kế tiếp 08:00 · Đội hình 01:05                             │
│               [↻ Cập nhật ngay (accent)] [⚡ Lấy đội hình] [⚗ Backtest ▾] [✓] │
│   (Khi đang chạy: thay dòng giờ bằng Stepper có dấu ✓ đã xong + bộ đếm 0:42)  │
├─────────────────┬─────────────────┬────────────────────┬───────────────────────┤
│ Trận sắp đá     │ Đáng chú ý      │ Sổ kèo (tới T3)    │ Dữ liệu & Đội hình    │
│       32        │   0 đánh · 14   │  187 (13 kết toán) │    2/32 có đội hình   │
│ 1 hôm nay·12 T7 │ bấm để lọc ngay │ Lãi -6,12 · 8 pick │ API: 48 req · 0 lỗi   │
├─────────────────┴─────────────────┴────────────────────┴───────────────────────┤
│ [Cảnh báo lỗi nếu có]  [Ghi chú backtest gọn 1 dòng, sinh động từ dữ liệu]     │
├────────────────────────────────────────────────────────────────────────────────┤
│ [Trận sắp đá (32)]  [Sổ kèo (187)]  [Độ tin cậy (18)]  [Lượt chạy (8)]         │
├────────────────────────────────────────────────────────────────────────────────┤
│ TAB "TRẬN SẮP ĐÁ":                                                             │
│  Hàng 1: [Tất cả 32] [Premier League 10] [Bundesliga 9] [Serie A 13]           │
│          [Mọi ngày ▾] [Hôm nay] [3 ngày tới]             [Tìm đội bóng...]     │
│  Hàng 2: [Mọi đề xuất ▾: Tất cả / Nên đánh / Cân nhắc / Có kèo nhà cái]        │
│          [Mọi loại cược ▾] [Hiệp: Cả 2 | Hiệp 1 | Cả trận]  [✓ Có đội hình]    │
│                                                    Đang hiện 12/32 trận [Đặt lại]│
│  ── Thứ Sáu, 11/12 (1 trận) ────────────────────────────────────────────────── │
│  ┌──────────────────────────────────────────────────────────────────────────┐  │
│  │ Hamburg – Schalke 04   Bundesliga · T6, 11/12 02:30   [● Đội hình 02:05] │  │
│  │ Tin đội hình... (rút gọn gọn gàng)                                       │  │
│  │ ┌──────────────┬─────────────────────────────┬─────────────────────────┐ │  │
│  │ │ Loại cược    │ Hiệp 1                      │ Cả trận                 │ │  │
│  │ │ Kèo chấp     │ Chủ -0.25 1.99 · Khách 2.02 │ ...                     │ │  │
│  │ │              │ 1xBet 0: 1.66 / 2.09        │                         │ │  │
│  │ │              │ ● Cân nhắc Chủ 0 @1.66 +7,5%│                         │ │  │
│  │ │              │ [Chỉ so baseline] [1 kèo]   │                         │ │  │
│  │ └──────────────┴─────────────────────────────┴─────────────────────────┘ │  │
│  │   → Bấm 1 ô: mở/đóng thang mốc TẠI CHỖ (không vẽ lại 32 trận),           │  │
│  │     bấm dòng thang mốc tự điền Mốc vào form, giữ nháp khi SSE về, Esc đóng│  │
│  └──────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Đề xuất chỉnh sửa & nâng cấp chi tiết (7 gói triển khai)

### Gói 1 — Sửa toàn bộ lỗi Backend, Lập lịch, Sanitizer & Tính nhất quán dữ liệu

**Tệp sửa:** `src/config.ts` (chỉ hàm `buildFbPredictDeps`), `src/integrations/fbPredict.ts`.

1. **Sửa `buildFbPredictDeps()` (`src/config.ts:449–453`, vá B4):**
   - Đổi:
     ```ts
     const rawLead = (process.env.FBPREDICT_LINEUP_LEAD ?? "").trim().toLowerCase();
     const lead = rawLead === "" ? "25" : rawLead;
     const lineupLeadMin = lead === "off" || lead === "none" || lead === "0" ? undefined : Number(lead);
     ```
   - Giữ nguyên thông báo lỗi khi giá trị ngoài khoảng `(LINEUP_RETRY_MIN + 1)..180`.

2. **Sửa khởi động timer & lập lịch lấy đội hình (`src/integrations/fbPredict.ts`, vá B1, B2):**
   - Trong `init()` (dòng 520):
     - Bọc đọc `runs.json` bằng `const parsed = JSON.parse(...); this.runs = Array.isArray(parsed) ? parsed : [];` (vá B5).
     - Khôi phục `this.lineupTries` sơ bộ từ `this.runs` (với các lượt `kind === "lineup"` trong 3 giờ gần nhất có `kickoffs?: string[]` — lưu thêm `kickoffs?: string[]` vào `FbRun` khi chạy lượt `lineup` để sau khi restart không chạy lại cùng khung giờ đá).
     - Đổi điều kiện bật timer thành `if (this.deps.slots.length || this.deps.lineupLeadMin)`.
   - Trong `tick()` (dòng 678):
     - Dọn các khoá quá hạn trong `this.lineupTries`: `for (const k of this.lineupTries.keys()) if (Date.parse(k) <= this.now()) this.lineupTries.delete(k);`.
   - Trong `lineupDue()` (dòng 704–710):
     - Thêm dòng đầu vòng lặp: `if (!matches.some((m) => m.lineups?.basis !== "lineups")) continue;` — nếu mọi trận của giờ đá đó đã có đội hình chính thức rồi thì bỏ qua luôn, không cần gọi API thừa.
     - Giữ nguyên logic lần 1 tại `ko - lead * 60_000` và lần 2 (retry) tại `ko - LINEUP_RETRY_MIN * 60_000` khi vẫn còn trận chưa có đội hình chính thức (bảo đảm test `fetches the official line-ups before kickoff...` ở `test/fbPredict.test.ts:247` tiếp tục qua).

3. **Vá tính nhất quán kèo `void` giữa `ledger.json` và `predictions.json` (`src/integrations/fbPredict.ts`, vá B3):**
   - Trong `reload()` (dòng 801–804): sau khi `sanitizePredictions(p)` và `sanitizeLedger(l)`, dựng `const voidIds = new Set(this.ledger.quotes.filter((q) => q.status === "void").map((q) => q.id));`.
   - Nếu `this.predictions && voidIds.size > 0`: lọc bỏ mọi phần tử có `voidIds.has(q.id)` khỏi `cell.quotes` của mọi trận/ô. Nhờ vậy ngay khi bấm `Huỷ`, bóng ma đề xuất của kèo đó biến mất tức thì khỏi thẻ trận mà không cần chạy lại `predict`!
   - Trong `voidQuote(id)` (dòng 621–625): tìm `const found = this.ledger.quotes.find((q) => q.id === id);` — nếu không thấy hoặc `this.sample` thì ném `UserError("Không có kèo mang mã này.")`; nếu `found.status === "void"` thì ném `UserError("Kèo này đã được huỷ trước đó.")`.

4. **Vá Sanitizer & `exec()` (`src/integrations/fbPredict.ts`, vá B6, B7, B8, B9):**
   - Nâng giới hạn độ dài mọi trường thời gian ISO (`takenAt`, `fetchedAt`, `kickoffUtc`, `generatedAt`, `evaluatedAt`, `settledAt`) từ `20` lên `30` ký tự.
   - Trong `sanitizeLedger`: kiểm tra `(FB_LEAGUES as readonly string[]).includes(league)` cho mỗi `quote` (bỏ qua dòng ngoài phạm vi 3 giải).
   - Trong `sanitizeBacktest`: bổ sung đọc các trường có sẵn trong `backtest.json`:
     - `today: text(doc.today, 10)`, `minEdge: num(doc.minEdge) ?? 0`, `dataThrough: Object.fromEntries(FB_LEAGUES.map((l) => [l, text(through[l], 10) || null]))`.
     - Trong từng `FbBacktestCell`: thêm `pmfLogLossTest: { n: number; model: number; baseline0: number; baseline1: number } | null`.
   - Trong `check()`: lưu `private checkInFlight: Promise<FbPredictSnapshot["check"]> | null = null;` để gộp các lời gọi `check()` song song.
   - Trong `exec()`: khi `err` có `(err as { killed?: boolean }).killed === true && !signal?.aborted`, trả `error: "Quá thời gian chờ (" + Math.round(timeoutMs / 60_000) + " phút)."` thay vì lỗi Node thô.

---

### Gói 2 — Tối ưu truyền tải SSE & Chống gọi trùng API

**Tệp sửa:** `src/integrations/fbPredict.ts`, `src/dashboard/server.ts` (chỉ đoạn `fbPredict` dòng 333–336), `src/dashboard/public/fbpredict.js`.

1. **Thêm `dataRev` và `statusSnapshot()` trong `FbPredictService`:**
   - Thêm thuộc tính `private dataRev = 0;` — chỉ tăng `this.dataRev += 1` trong `reload()` khi nội dung đọc từ đĩa xong.
   - Thêm trường `rev: number` vào `FbPredictSnapshot` (trả `this.dataRev`).
   - Thêm phương thức `statusSnapshot()` trả đối tượng nhẹ (~1–2 KB):
     ```ts
     export interface FbPredictStatusPatch {
       rev: number;
       dir: string;
       ready: boolean;
       sample: boolean;
       slots: string[];
       api: boolean;
       nextRunAt: string | null;
       nextLineupAt: string | null;
       check: FbPredictSnapshot["check"];
       current: FbRun | null;
       runs: FbRun[];
     }
     ```
   - Phân tách hai tín hiệu trên `EventEmitter`:
     - Khi đổi bước chạy (`run.step = ...`), bắt đầu chạy (`startRun`), hoặc xong `check()`: phát `this.emit("status")` (không gửi lại 47k dòng `predictions`).
     - Khi xong `finish()` hoặc `oddsAdd()` (đã gọi `reload()` và tăng `dataRev`): phát `this.emit("status")` và `this.emit("change")`.

2. **Cập nhật SSE trong `src/dashboard/server.ts` (chỉ đoạn `fbPredict`):**
   - Thay vì broadcast cả snapshot ở mọi lần đổi bước:
     ```ts
     fbPredict?.on("status", debounced(250, () => broadcast("fbpredict", fbPredict.statusSnapshot()), "fbpredict"));
     ```
   - Khi `fbpredict.js` nhận sự kiện SSE `"fbpredict"`:
     - Nếu `state.data` đã có và `patch.rev === state.data.rev`: trộn trực tiếp các trường trạng thái (`current`, `runs`, `check`, `nextRunAt`, `nextLineupAt`, `ready`, `sample`, `api`, `slots`) vào `state.data` và chỉ vẽ lại phần trạng thái / thông báo / lượt chạy — **KHÔNG gọi HTTP và KHÔNG đụng DOM danh sách trận!**
     - Nếu `state.data` chưa có hoặc `patch.rev !== state.data.rev`: gọi `loadFb()` một lần để lấy `GET /api/fbpredict` đầy đủ.

3. **Chống gọi đúp khi mở trang (`fbpredict.js`):**
   - Dùng cờ `let sseOpenedOnce = false;` và `let loading = false;` (nếu đang `loadFb()` thì gộp). Lần `open` đầu tiên của `EventSource` ngay lúc vừa mở trang sẽ **không** gọi lại `loadFb()` nếu lần tải đầu tiên vừa chạy/đang chạy; các lần `open` sau (reconnect khi mất mạng) mới gọi `loadFb()` để đồng bộ.

---

### Gói 3 — Mở rộng vận hành: Lượt `lineup` bấm tay, `backtest --ablation`, Telemetry `api-pull` & Cổng đọc `report.json`

**Tệp sửa:** `src/integrations/fbPredict.ts`, `src/dashboard/server.ts` (chỉ dòng 514).

1. **Cho phép chạy tay lượt `lineup` và `backtest --ablation`:**
   - Mở rộng `FbRun`: thêm trường tùy chọn `ablation?: boolean` và `kickoffs?: string[]`.
   - Mở rộng `startRun(trigger = "manual", kind: FbRun["kind"] = "daily", opts?: { ablation?: boolean; kickoffs?: string[] })`:
     - Nếu `kind === "lineup"` và `!this.apiReady()`: ném `UserError("Chưa cấu hình API_FOOTBALL_KEY hoặc công cụ chưa có bước API-Football.")`.
     - Trong `pipeline()`: khi `run.kind === "backtest"`, chạy `["backtest", ...(run.ablation ? ["--ablation"] : [])]`, và tăng timeout cho `--ablation` lên `25 * 60_000` (25 phút; SPEC ghi ablation lâu hơn ~2,5 lần).
   - Trong `src/dashboard/server.ts:514`:
     ```ts
     app.post("/api/fbpredict/run", route(async (req, res) => {
       const rawKind = req.body?.kind;
       const kind = rawKind === "backtest" || rawKind === "lineup" ? rawKind : "daily";
       ok(res, { run: needFb().startRun("manual", kind, { ablation: req.body?.ablation === true }) });
     }));
     ```

2. **Lưu đầy đủ số liệu từ `api-pull` (`src/integrations/fbPredict.ts:163, 784`):**
   - Mở rộng `FbRun["api"]` (mọi trường mới đều tùy chọn để tương thích tuyệt đối với `runs.json` cũ và `test/fbPredict.test.ts:204`):
     ```ts
     api?: {
       requests: number;
       quotes: number;
       labels: number;
       failed: number;
       lineups?: number;
       injuries?: number;
       budgetExhausted?: boolean;
       unmapped?: string[];
       rejected?: number;
       error?: string;
     };
     ```
   - Trong `apiPull()`: đọc thêm `lineups: num(pulled.lineups) ?? 0`, `injuries: num(pulled.injuries) ?? 0`, `budgetExhausted: pulled.budgetExhausted === true`, `unmapped: (Array.isArray(pulled.unmapped) ? pulled.unmapped : []).map((s) => text(s, 80)).filter(Boolean).slice(0, 20)`, `rejected: list(obj(pulled.quotes)?.rejected).length`.
   - Lưu ý giữ nguyên hợp đồng `attentionCount()` (`test/fbPredict.test.ts:216` yêu cầu `attentionCount() === 0` khi chỉ bước `api-pull` lỗi). Các cảnh báo `api.error`, `budgetExhausted`, `unmapped` hiển thị nổi bật ngay trong khung thông báo và bảng Lượt chạy trên trang.

3. **Cổng đọc tùy chọn `data/report.json` (sẵn sàng cho Goal 9 / mốc T3 mà không cần sửa lại backend):**
   - Theo hợp đồng `docs/plan-company-report-rescore-tests.md` mục 3.2, khi Goal 9 hoàn tất, công cụ sẽ có `data/report.json` (`schemaVersion: 1`, `generatedAt`, `minEdge`, `minBets`, `sharpBook`, `cells`, `thresholds`, `calibration`, `vsSharp`).
   - Thêm hàm thuần `sanitizeReport(raw: unknown): FbPredictSnapshot["report"]` trong `fbPredict.ts` và đọc `readJson(at("report"))` song song trong `reload()`. Nếu file chưa tồn tại → trả `null` (không gây lỗi, không tốn tài nguyên). Khi file xuất hiện sau Goal 9, tab Sổ kèo tự động hiển thị thêm bảng **CLV so giá đóng cửa (1xBet / Pinnacle)** và bảng **Độ nhạy theo ngưỡng `minEdge`** phục vụ quyết định T3!

---

### Gói 4 — Chuẩn hoá thiết kế & Vá toàn bộ lỗi Frontend (`fbpredict.css`, `fbpredict.js`)

**Tệp sửa:** `src/dashboard/public/fbpredict.css`, `src/dashboard/public/fbpredict.js`.

1. **Vá vi phạm thiết kế viền một bên (F1):**
   - Trong `fbpredict.css`, xoá `border-left: 3px solid ...` khỏi `.fb-advice`, `.fb-advice-bet`, `.fb-advice-consider`.
   - Thay bằng khung bo góc 4 cạnh đều (`border: 1px solid var(--card-border); border-radius: 6px; padding: 5px 8px; background: var(--card-bg);`) kèm chấm trạng thái `6px` bằng `.fb-advice-head::before` (`--green` cho `bet`, `--yellow-soft` cho `consider`, `--text-muted` cho `skip`), và viền nhẹ theo màu cho `bet` (`color-mix(in srgb, var(--green) 40%, var(--card-border))`) / `consider` (`color-mix(in srgb, var(--yellow) 40%, var(--card-border))`). Đảm bảo tương phản sạch cả 2 chế độ `dark` và `light`.

2. **Nâng cấp thanh tiến trình `fb-stepper` (F2):**
   - Tính danh sách bước chuẩn cho mọi trường hợp:
     - `run.kind === "backtest"` → `["backtest"]`
     - `run.kind === "lineup"` → `["api", "predict"]`
     - `run.kind === "daily"` → `[ "update", ...(d.api ? ["api"] : []), "settle", "predict", ...(run.step === "backtest" ? ["backtest"] : []) ]`
   - Tính chỉ số `activeIdx = list.indexOf(run.step)`:
     - Bước trước `activeIdx` mang class `.is-done` + `ico("check")` (màu `--green` hoặc `--text-soft`).
     - Bước hiện tại mang class `.is-active` + `ico("dot")` (màu `--accent-ink`).
     - Bước sau mang `ico("circle")` (màu `--text-dim`).
   - Thêm bộ đếm thời gian đã chạy `<span class="fb-elapsed fb-num" data-since="...">` cập nhật mỗi 1 giây khi `state.data.current` đang chạy (dùng hàm `elapsed()` có sẵn ở `common.js:17`, tự dừng `setInterval` khi chạy xong).

3. **Hiển thị rõ ràng giá `1xbet` & `Avg` trên từng ô kèo (F3):**
   - Chuẩn hoá nguồn giá ưu tiên hiển thị trong `cellHtml`:
     - Dòng 1–2 (Mốc cân của mô hình hoặc mốc thị trường `Avg`): luôn hiển thị **giá hợp lý mô hình** (`fair`) rõ ràng, cột thẳng hàng (`tabular-nums`).
     - Nếu có `c.quotes` (vd. `1xbet` tự thu từ API) hoặc `c.market` (`Avg`), hiển thị 1 dòng gọn **Giá nhà cái đang xét** ngay trên khung đề xuất:
       - Ví dụ: `1xbet (mốc 0): Chủ 1.66 · Khách 2.09` (hoặc `Thị trường Avg (-0.75): Chủ 1.85 · Khách 2.02`).
       - Như vậy ngay cả khi `advice.verdict === "skip"` (`Bỏ`), người dùng vẫn thấy ngay kèo `1xbet` trên thẻ trận mà không cần bấm mở từng ô!
     - Khi ô có `evLineup` khác `ev`, đánh dấu gọn `(đã tính đội hình)` cạnh EV của khung đề xuất để người dùng không bị nhầm giữa EV gốc và EV sau tin đội hình.
     - Tránh trùng thông tin: nếu kèo `1xbet` chưa có trong `c.quotes` (do vừa nhập tay từ form và chưa chạy lại `predict`), hiển thị một dòng nhỏ lấy từ `quotesOf(m, market, period)` kèm nhãn `vừa lưu · chạy Dự đoán để cập nhật đề xuất`.

4. **Sửa toàn bộ lỗi nhỏ về an toàn & tương tác (F5, F6, F7, F10):**
   - **Đọc `localStorage` an toàn (F6):** viết hàm `loadPrefs()` bọc `try/catch` (giống `trends.js:51–67`), chỉ nhận các khoá hợp lệ (`league`, `date`, `advice`, `market`, `period`, `onlyLineups`, `tab`, `ledgerStatus`, `ledgerLeague`, `ledgerPicksOnly`).
   - **Xác nhận huỷ kèo & khoá nút an toàn (F5):**
     - Nút `fb-void` dùng xác nhận 2 bước ngay trên nút (bấm lần 1 đổi nhãn thành `Chắc chắn huỷ?` trong 4 giây, bấm lần 2 mới gọi API; hoặc `window.confirm` có nêu rõ tên trận + mốc + giá).
     - Mọi action gọi API (`fb-run`, `fb-lineup`, `fb-backtest`, `fb-backtest-ablation`, `fb-stop`, `fb-check`, `fb-void`) bọc trong `try { btn.disabled = true; ... } finally { btn.disabled = false; }` để không bao giờ kẹt `disabled` khi API lỗi.
   - **Sửa `onInput` & `lineText` (F7):**
     - `lineText(line, side)`: thêm `if (line == null || !Number.isFinite(Number(line))) return "—";`.
     - `onInput`: kiểm tra `const rawLine = form.elements.line.value.trim(); if (!rawLine) { out.textContent = ""; return; }`; so khớp mốc bằng `Math.abs(l.line - line) < 1e-9`; hiển thị thêm `Giá hợp lý` của cửa tương ứng ngay bên cạnh EV live để dễ so sánh (vd. `Chủ: EV +4,2% (hợp lý 1.84)`).
   - **Làm sạch `renderNotes()` (F10):**
     - Đổi cách bọc HTML sang hàm trợ giúp `noteHtml(icon, html, tone)` không dùng `.replace("</svg>", ...)`.
     - Sinh câu tóm tắt backtest động từ `d.backtest` (lấy `evalSeasons[0]`–`evalSeasons.at(-1)`, đếm số ô có `vsMarket` mà `model <= market` để mô tả chính xác theo thực tế dữ liệu).
     - Hiện cảnh báo riêng nếu `last?.api?.budgetExhausted` ("Hết ngân sách API-Football của lượt này; lượt sau sẽ lấy tiếp") hoặc `last?.api?.unmapped?.length` ("Có N đội từ API-Football chưa ánh xạ trong `config/teams.json`: ...").

---

### Gói 5 — Tái cấu trúc luồng UI: Dải 4 ô KPI, 4 Tab phân khu & Bộ lọc đa chiều

**Tệp sửa:** `src/dashboard/public/fbpredict.js`, `src/dashboard/public/fbpredict.css`.

1. **Thanh thao tác đầu trang gọn (`.fb-status`):**
   - Giữ thông tin độ tươi dữ liệu 3 giải (`E0`, `D1`, `I1` — tô vàng `--yellow-soft` nếu giải nào cũ hơn `staleDataDays` ngày so với hôm nay), giờ dự đoán, giờ hẹn kế tiếp, giờ lấy đội hình kế tiếp.
   - Cụm nút bên phải:
     - `Cập nhật ngay` (`.btn-primary`, `ico("refresh")`)
     - `Lấy đội hình` (`.btn-ghost`, `ico("zap")`, chỉ hiện khi `d.api === true` — gọi `/api/fbpredict/run` với `{ kind: "lineup" }`, tooltip: "Chạy nhanh API-Football + Dự đoán để lấy đội hình & kèo mới nhất")
     - `Kiểm tra cấu hình` (`.btn-ghost`, `ico("check")`)
     - *(Nút `Chạy backtest` và `Chạy backtest (ablation)` đặt gọn ngay trong đầu tab **Độ tin cậy (Backtest)** để thanh đầu trang không bị chật nút!)*

2. **Dải 4 ô KPI (`.fb-kpis`, 4 cột desktop / 2×2 mobile — đồng bộ kiểu `.tr-kpis` ở `/trends`):**
   - **Ô 1 — Trận sắp đá:** tổng số trận; dòng phụ `X hôm nay · Y ngày mai` (hoặc số ngày phủ lịch). Bấm → chuyển tab `Trận sắp đá` và đặt bộ lọc về mặc định.
   - **Ô 2 — Ô đáng chú ý:** tổng số ô trên toàn bộ trận sắp đá có `verdict === "bet"` hoặc `"consider"` (tô `--green` nếu có `Nên đánh`, `--accent-ink` nếu có `Cân nhắc`); dòng phụ `A Nên đánh · B Cân nhắc`. Bấm → chuyển tab `Trận sắp đá` và tự bật lọc `Đáng chú ý (Nên đánh + Cân nhắc)`!
   - **Ô 3 — Sổ kèo tích luỹ:** số kèo chưa huỷ (`187`); dòng phụ `13 đã kết toán · Lãi -6,12đv` (hoặc số ô đạt mốc `≥ 30` kèo cho T3). Bấm → chuyển thẳng sang tab `Sổ kèo`.
   - **Ô 4 — Đội hình & Lượt gần nhất:** số trận đã có tin `lineups` / `injuries` (vd. `2 đội hình · 5 chấn thương`), dòng phụ hiện trạng thái lượt gần nhất (`48 API req · 0 lỗi` hoặc `Có lỗi — xem ngay` tô `--red-soft`). Bấm → lọc trận có tin đội hình (hoặc mở tab `Lượt chạy` nếu lượt gần nhất lỗi).

3. **Thanh 4 Tab chính (`.fb-tabs`, `role="tablist"`, nhớ qua `localStorage`):**
   - `Trận sắp đá (N)` — mặc định.
   - `Sổ kèo (M)` — luôn tiếp cận bằng 1 click thay vì cuộn 12.800 px!
   - `Độ tin cậy (18)` — bảng backtest + nút chạy Backtest / Ablation.
   - `Lượt chạy (K)` — lịch sử chạy + thống kê API-Football + kết quả `check`.
   - *(Đổi tab không vẽ lại các tab đang ẩn, giữ nguyên bộ lọc và vị trí thao tác.)*

4. **Bộ lọc đa chiều & Phân nhóm theo ngày trong tab `Trận sắp đá`:**
   - **Hàng 1:** Chip lọc giải (`Tất cả`, `Premier League`, `Bundesliga`, `Serie A` kèm bộ đếm động) + Ô tìm đội bóng `#fb-search` (dùng `debounce(..., 150)` từ `common.js`, tìm theo tên đội nhà/khách không phân biệt hoa thường).
   - **Hàng 2:**
     - Lọc ngày: `Mọi ngày` · `Hôm nay` · `Hôm nay & ngày mai` · `3 ngày tới` (tính theo ngày Việt Nam hoặc `match.date` so với `d.predictions.today`).
     - Lọc đề xuất: `Mọi đề xuất` · `Đáng chú ý (Nên đánh + Cân nhắc)` · `Chỉ Nên đánh` · `Có kèo nhà cái` (lọc giữ lại trận có ít nhất 1 ô khớp, đồng thời làm mờ nhẹ các ô không khớp trong trận đó để mắt bắt ngay ô mục tiêu!).
     - Lọc loại cược: `Cả 3 loại` · `Kèo chấp` · `Tài/Xỉu bàn` · `Tài/Xỉu góc` (chỉ hiện các hàng tương ứng trong lưới).
     - Lọc hiệp: `Cả 2 hiệp` · `Hiệp 1` · `Cả trận` (rất hữu ích cả trên desktop lẫn mobile — thu bảng còn 1 cột dữ liệu, bỏ cuộn ngang!).
     - Toggle nhanh: `Chỉ trận có đội hình/chấn thương`.
     - Góc phải: dòng đếm `Đang hiện X/Y trận` + nút `Đặt lại` (chỉ hiện khi khác mặc định).
   - **Phân nhóm theo ngày thi đấu:** Nhóm danh sách trận theo `m.date` (vd. `Thứ Sáu, 11/12 · 1 trận`, `Thứ Bảy, 12/12 · 14 trận`, ...), đánh dấu nhãn `Đã/đang đá` (màu `--text-dim`) nếu `kickoffUtc && Date.parse(kickoffUtc) <= Date.now()`, và làm nổi nhẹ khung trận có ô `Nên đánh` hoặc đã có đội hình chính thức (`basis === "lineups"`).
   - **Responsive mobile (`≤ 720px`):** Khi đang chọn `Cả 2 hiệp` trên màn hình hẹp `≤ 640px`, chuyển mỗi hàng loại cược sang dạng xếp dọc (nhãn loại cược ở trên, 2 ô `Hiệp 1` / `Cả trận` xếp thành 2 khối dọc gọn) thay vì ép `min-width: 560px` phải cuộn ngang.

---

### Gói 6 — Nâng cấp thao tác chuyên sâu: Chi tiết ô tại chỗ, Sổ kèo (lọc + phân trang + tiến độ T3), Backtest & Lượt chạy

**Tệp sửa:** `src/dashboard/public/fbpredict.js`, `src/dashboard/public/fbpredict.css`.

1. **Mở/đóng chi tiết ô tại chỗ & giữ nháp biểu mẫu (vá F8):**
   - Tách `state.open` ra khỏi `sig` của `renderList()`. Khi bấm một ô `.fb-cell-btn`:
     - Gỡ `.is-open` / `aria-expanded="false"` ở ô cũ và xoá `<tr class="fb-detail-row">` cũ trực tiếp trên DOM (không vẽ lại 32 trận!).
     - Chèn `<tr class="fb-detail-row">` mới ngay sau `<tr>` của ô vừa bấm, đặt `.is-open` / `aria-expanded="true"`, và giữ focus chuẩn cho bàn phím.
     - Nhấn `Esc` đóng ô đang mở và trả focus về đúng nút `.fb-cell-btn` đó.
   - Lưu nháp form vào `state.drafts[key] = { line, a, b, book }` mỗi khi `onInput` chạy; xoá `state.drafts[key]` sau khi submit thành công. Khi dữ liệu mới về từ SSE phải vẽ lại danh sách, form tự khôi phục đúng số người dùng đang gõ dở!
   - **Nâng cấp bảng thang mốc trong `detailHtml`:**
     - Bấm vào bất kỳ dòng mốc nào trong bảng (`<tr class="fb-ladder-row" data-action="fb-pick-line" data-line="...">`) sẽ tự điền `line` vào `<input name="line">` của form bên dưới, chạy lại tính EV live, và focus vào ô `Giá` đầu tiên.
     - Đánh dấu rõ bằng tag nhỏ trên cột Mốc: `Cân` (`mainLine`), `Avg` (`c.market.line`), tên nhà cái (`c.quotes` khớp mốc), và nếu mốc đó có giá nhà cái/thị trường thì hiện thêm cột gọn `Giá & EV` ngay trên dòng đó.

2. **Nâng cấp tab `Sổ kèo` (vá F4 + hỗ trợ mốc T3):**
   - **Bảng tổng hợp 18 ô (`summary`):**
     - Thêm bộ lọc nhanh theo giải và toggle `Chỉ hiện ô đã có kết toán`.
     - Thêm cột **`Tiến độ T3`** (số `picks / 30` kèm thanh tiến độ mỏng 4px, tô xanh khi đạt ≥ 30 kèo chọn để kích hoạt kiểm định thống kê cho `advice`).
     - Tô màu rõ ràng cột `Lãi` / `ROI` (`--green` khi dương, `--red-soft` khi âm) và so sánh `Log-loss: mô hình / nhà cái` (tô xanh nếu `model < market`, đỏ dịu nếu `model > market`).
   - **Khối báo cáo CLV & Ngưỡng (khi `d.report` khác `null` — sẵn sàng cho Goal 9):**
     - Hiển thị bảng `thresholds` (`minEdge` vs `picks`, `settled`, `ROI`, `CLV Sharp`) và cột `CLV (1xBet / Pinnacle)` theo ô; khi chưa có `report.json` thì ẩn hoàn toàn (không gây nhiễu).
   - **Danh sách kèo chi tiết (`quotes`):**
     - Bộ lọc: `Trạng thái` (`Tất cả` / `Đang mở` / `Đã kết toán` / `Không có KQ` / `Đã huỷ`), `Giải`, `Loại cược`, checkbox `Chỉ kèo mô hình chọn (pick)`, và ô tìm tên đội.
     - Phân trang tăng dần: mặc định hiện `50` dòng đầu + dòng thông báo `Đang hiện X / Y kèo` + nút `Xem thêm 50 kèo` (xử lý dứt điểm lỗi cắt cứng ở 200 dòng!).

3. **Nâng cấp tab `Độ tin cậy (Backtest)`:**
   - Thanh đầu tab: dòng mô tả động theo `evalSeasons` / `testSeasons` / `generatedAt` + 2 nút hành động: `Chạy backtest` (`.btn-ghost`, `ico("flask")`) và `Chạy backtest (ablation)` (`.btn-ghost`, có tooltip giải thích thời gian ~2–4 phút để đo đóng góp từng cơ chế).
   - Bộ lọc nhanh theo giải (`Tất cả` / `E0` / `D1` / `I1`) và loại cược.
   - Bổ sung vào bảng 18 ô (có sẵn từ `backtest.json` sau Gói 1):
     - Cột `3 mùa test` (`pmfLogLossTest.model` so với `baseline1`) để thấy tính ổn định gần đây.
     - Cột `Hiệu chuẩn (ECE)` (số càng nhỏ càng khớp xác suất thật).
     - Cột `Cơ chế` (liệt kê `shots_blend`, `spread_scale`, `dispersion` đang bật, kèm mức cải thiện `gain` nếu đã chạy `--ablation`).

4. **Nâng cấp tab `Lượt chạy & Hệ thống` (vá F9):**
   - Hiển thị thẻ trạng thái kiểm tra cấu hình (`d.check`: thời điểm kiểm tra, trạng thái OK/lỗi, danh sách `problems`, thư mục `FBPREDICT_DIR`, lịch chạy `slots`, trạng thái `API-Football`).
   - Nâng cấp bảng `Các lượt chạy gần đây`: bổ sung cột **`API-Football`** (`48 req · +18 kèo · 2 đội hình` + cảnh báo đỏ/vàng nếu `failed > 0`, `budgetExhausted`, `unmapped`, hoặc `api.error`) và cột **`Ghi chú / File lỗi`** (`failedFiles`).

---

### Gói 7 — Mở rộng bộ Test & Cập nhật tài liệu

**Tệp sửa:** `test/fbPredict.test.ts`, `docs/dashboard-ui.md` (chỉ dòng `/fbpredict`), `docs/architecture.md` (chỉ dòng `integrations/fbPredict.ts`).

1. **Bổ sung test trong `test/fbPredict.test.ts` (giữ nguyên toàn bộ 12 test cũ xanh 100%):**
   - `init()` bật timer khi `slots: []` nhưng có `lineupLeadMin` (kiểm vá B1).
   - `lineupDue()` bỏ qua khung giờ đá mà mọi trận đã có `lineups.basis === "lineups"`, dọn `lineupTries` cũ, và không chạy trùng sau restart nhờ `kickoffs` lưu trong `runs.json` (kiểm vá B2).
   - `voidQuote()` loại ngay kèo đã huỷ khỏi `predictions.matches[...].markets[...].quotes` trong `snapshot()` và từ chối huỷ lại kèo đã `void` (kiểm vá B3).
   - `sanitizePredictions` / `sanitizeLedger` giữ nguyên timestamp ISO dài 24–25 ký tự (có mili-giây / offset), lọc bỏ `quote` có mã giải ngoài phạm vi, và `sanitizeBacktest` giữ `pmfLogLossTest` (kiểm vá B6, B7, B8).
   - `startRun("manual", "lineup")` chạy đúng `["api-pull", "predict"]` và báo `UserError` khi không có API; `startRun("manual", "backtest", { ablation: true })` truyền `["backtest", "--ablation"]` (kiểm Gói 3).
   - `apiPull()` lưu đủ `lineups`, `injuries`, `budgetExhausted`, `unmapped`, `rejected` vào `run.api` (kiểm Gói 3).
   - `statusSnapshot()` và `rev`: đổi bước trong lượt chạy phát `"status"` với cùng `rev`; chỉ tăng `rev` khi `reload()` chạy xong (kiểm Gói 2).
   - `buildFbPredictDeps()` trong `test/fbPredict.test.ts` (hoặc test nhỏ cho `FBPREDICT_LINEUP_LEAD=""` → `25`, `"none"` → `undefined`) (kiểm vá B4).
   - `sanitizeReport()` đọc đúng mẫu `report.json` và trả `null` khi không có file hoặc sai `schemaVersion` (kiểm Gói 3).

2. **Cập nhật tài liệu ngắn gọn sau khi hoàn tất:**
   - `docs/dashboard-ui.md` (đúng dòng mô tả `/fbpredict`): cập nhật dải 4 ô KPI, 4 tab phân khu, bộ lọc, mở ô tại chỗ, sổ kèo có lọc/phân trang và bỏ viền một bên.
   - `docs/architecture.md` (đúng dòng `integrations/fbPredict.ts`): ghi thêm `statusSnapshot`/`rev`, lượt `lineup` bấm tay, `backtest --ablation`, lọc kèo `void` và đọc tùy chọn `report.json`.

---

## 5. Ranh giới tệp được sửa & tệp KHÔNG được đụng

| Tệp | Hành động | Ghi chú |
|---|---|---|
| `src/integrations/fbPredict.ts` | **Sửa** | Gói 1, 2, 3 (vá B1–B9, `dataRev`/`statusSnapshot`, `lineup` thủ công, `--ablation`, `sanitizeReport`) |
| `src/config.ts` | **Sửa nhỏ (3 dòng)** | Chỉ trong `buildFbPredictDeps()` (vá B4: `FBPREDICT_LINEUP_LEAD=""` và `"none"`) |
| `src/dashboard/server.ts` | **Sửa nhỏ (~8 dòng)** | Chỉ dòng 333 (SSE `status`) và dòng 514 (`kind: "lineup"` & `ablation`) của khối FbPredict |
| `src/dashboard/public/fbpredict.css` | **Sửa** | Gói 4, 5, 6 (bỏ viền một bên, KPI, tabs, bộ lọc, nhóm ngày, mobile, sổ kèo, backtest) |
| `src/dashboard/public/fbpredict.js` | **Sửa** | Gói 2, 4, 5, 6 (SSE nhẹ, chống double-fetch, vá F2–F10, 4 tab, lọc đa chiều, patch DOM tại chỗ, giữ nháp, sổ kèo, backtest, lượt chạy) |
| `src/dashboard/public/fbpredict.html` | **Giữ nguyên hoặc sửa rất nhỏ** | Kiểm lại `<meta>` / tiêu đề nếu cần; không cần đổi khung topbar |
| `test/fbPredict.test.ts` | **Sửa / thêm test** | Gói 7 (giữ 12 test cũ + bổ sung test cho mọi bản vá & tính năng mới) |
| `docs/dashboard-ui.md`, `docs/architecture.md` | **Cập nhật đúng 1 dòng mỗi file** | Sau bước cuối cùng |
| `src/dashboard/public/style.css` | **KHÔNG ĐỤNG** | Dùng chung cho toàn dashboard |
| `src/dashboard/public/common.js` | **KHÔNG ĐỤNG** | Đã có đủ mọi icon Lucide (`refresh`, `zap`, `flask`, `check`, `stop`, `alert`, `info`, `scale`, `search`, `x`, `plus`, `dot`, `circle`, `chev-down`...) và `debounce`, `elapsed`, `fmtDur`, `liveEvents` |
| `src/integrations/trendRadar.ts`, `trendSlots.ts` | **KHÔNG ĐỤNG** | Dùng chung với tab Xu hướng; mọi thay đổi ở lại trong `fbPredict.ts` |
| `src/dashboard/public/{index,seo,video,trends,flows,github}.*`, `flow-diagrams/*` | **KHÔNG ĐỤNG** | Yêu cầu rõ: không động hệ thống khác |
| `/Users/phungha/AI-agent/footpredict-maxwell/*` | **KHÔNG ĐỤNG** | Repo công cụ Python riêng (quản theo `SPEC.md` / `SPEC-API.md` và Công ty AI) |

---

## 6. Lộ trình triển khai cho AI thực thi

Triển khai tuần tự 6 bước; kiểm tra tiêu chí xong của từng bước trước khi sang bước kế tiếp. **Không sửa file ngoài danh sách ở Mục 5.**

### Bước 1 — Vá lỗi Backend, Lập lịch, Sanitizer & Mở rộng lệnh chạy (Gói 1 + Gói 3)
- Sửa `buildFbPredictDeps()` ở `src/config.ts` (B4).
- Sửa `src/integrations/fbPredict.ts`: vá B1, B2, B3, B5, B6, B7, B8, B9; thêm hỗ trợ `kind: "lineup"` thủ công, `ablation: true`, lưu đầy đủ `run.api`, thêm `sanitizeReport()`.
- Sửa `POST /api/fbpredict/run` ở `src/dashboard/server.ts` (dòng 514).
- **Tiêu chí xong:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/fbPredict.test.ts` qua toàn bộ 12/12 test hiện có (không đổi `attentionCount()` khi `apiExit: 3`).

### Bước 2 — Tối ưu SSE nhẹ theo `dataRev` (Gói 2)
- Thêm `dataRev`, `rev` trong `FbPredictSnapshot`, `statusSnapshot()`, phát `"status"` khi đổi bước/check và `"change"` khi `reload()` xong trong `src/integrations/fbPredict.ts`.
- Nối `fbPredict?.on("status", ...)` vào SSE `"fbpredict"` ở `src/dashboard/server.ts:333`.
- Cập nhật phần nhận SSE và chống gọi đúp `loadFb()` ở cuối `src/dashboard/public/fbpredict.js`.
- **Tiêu chí xong:** `npx tsc -p . --noEmit` sạch; `node --check src/dashboard/public/fbpredict.js` qua; `npx vitest run test/fbPredict.test.ts` xanh.

### Bước 3 — Chuẩn hoá CSS & Vá toàn bộ lỗi nền Frontend (Gói 4)
- Sửa `fbpredict.css`: thay `border-left: 3px solid` ở `.fb-advice` bằng chấm màu `6px` + viền 4 cạnh; thêm CSS cho `.fb-stepper li.is-done`, `.fb-kpis`, `.fb-tabs`, `.fb-filters`, `.fb-day-head`, `.fb-progress`, responsive mobile `≤ 720px` và `≤ 640px` (hỗ trợ cả `dark` và `light`).
- Sửa `fbpredict.js`: bọc `loadPrefs()` bằng `try/catch`; nâng cấp `fb-stepper` (đủ bước `backtest`, `is-done`, đồng hồ `elapsed`); hiển thị rõ giá `1xbet`/`Avg` trên ô kể cả khi `skip`; sửa `fb-void` (xác nhận 2 bước + `try/finally` cho mọi nút API); sửa `onInput` ô mốc rỗng & `lineText(null)`; làm sạch `renderNotes()` sinh động từ `backtest` và báo `budgetExhausted`/`unmapped`.
- **Tiêu chí xong:** `node --check src/dashboard/public/fbpredict.js` qua; kiểm tra nhanh không còn `border-left: 3px` hay emoji làm icon trong `fbpredict.{html,js,css}`.

### Bước 4 — Dựng Dải 4 ô KPI, 4 Tab phân khu, Bộ lọc đa chiều & Nhóm theo ngày (Gói 5)
- Tái cấu trúc khung `#view-fb` trong `fbpredict.js`: Status bar (thêm nút `Lấy đội hình` khi `d.api`) → Dải 4 ô KPI bấm lọc được → Khối Notes → Thanh 4 Tab (`Trận sắp đá`, `Sổ kèo`, `Độ tin cậy`, `Lượt chạy`).
- Dựng bộ lọc đa chiều cho tab `Trận sắp đá` (Giải, Ngày, Đề xuất, Loại cược, Hiệp, Đội hình, Tìm tên đội có `debounce(150)`, nút `Đặt lại`, lưu vào `localStorage`), phân nhóm trận theo ngày và gắn nhãn `Đã/đang đá`.
- **Tiêu chí xong:** `node --check src/dashboard/public/fbpredict.js` qua; mọi nút/chip có `aria-pressed` hoặc `aria-selected` đầy đủ, chữ ≥ 12px.

### Bước 5 — Chi tiết ô tại chỗ, Lưu nháp, Sổ kèo phân trang + T3, Backtest & Lượt chạy (Gói 6)
- Tách `state.open` khỏi `renderList()`: mở/đóng `<tr class="fb-detail-row">` trực tiếp trên DOM, hỗ trợ `Esc` đóng + trả focus; lưu/khôi phục `state.drafts[key]`; bấm dòng trong thang mốc tự điền vào form nhập kèo; đánh dấu dòng `Cân` / `Avg` / nhà cái.
- Nâng cấp tab `Sổ kèo`: lọc trạng thái/giải/loại cược/chỉ `pick`/tìm đội, phân trang `Xem thêm 50 kèo` (bỏ cắt cứng 200), thêm cột `Tiến độ T3 (picks/30)`, và tự hiện khối CLV/Ngưỡng nếu `d.report` khác `null`.
- Nâng cấp tab `Độ tin cậy`: nút `Chạy backtest` & `Chạy backtest (ablation)`, bộ lọc giải/loại cược, thêm cột `3 mùa test`, `ECE`, `Cơ chế`.
- Nâng cấp tab `Lượt chạy`: thẻ trạng thái `check` + cột `API-Football` và `File lỗi`.
- **Tiêu chí xong:** `node --check src/dashboard/public/fbpredict.js` qua; chạy thử kiểm tra thiết kế `npx impeccable detect --json src/dashboard/public/fbpredict.html` (nếu có) không còn cảnh báo viền một bên hay cỡ chữ < 12px.

### Bước 6 — Bổ sung Test, Kiểm tra toàn bộ & Cập nhật tài liệu (Gói 7)
- Viết bổ sung toàn bộ ca test mới vào `test/fbPredict.test.ts` (theo danh sách Gói 7).
- Cập nhật đúng 1 đoạn ngắn ở `docs/dashboard-ui.md` (dòng `/fbpredict`) và `docs/architecture.md` (dòng `integrations/fbPredict.ts`).
- Chạy kiểm tra tổng:
  1. `npx tsc -p . --noEmit` — 0 lỗi kiểu.
  2. `node --check src/dashboard/public/fbpredict.js` — 0 lỗi cú pháp.
  3. `npx vitest run test/fbPredict.test.ts` — 100% test xanh.
  4. `git diff --stat` — xác nhận **chỉ** các tệp nằm trong bảng Mục 5 được sửa, không đụng bất kỳ tab/hệ thống nào khác.

---

## 7. Checklist nghiệm thu cuối cùng

- [ ] `FBPREDICT_SLOTS=off` + `FBPREDICT_LINEUP_LEAD=25` vẫn khởi động timer lấy đội hình; `FBPREDICT_LINEUP_LEAD=""` tự nhận mặc định `25`.
- [ ] `lineupDue()` không chạy thừa khi cả khung giờ đá đã có đội hình chính thức; dọn trận quá giờ khỏi `lineupTries`; không chạy trùng sau restart.
- [ ] Huỷ một kèo làm kèo đó biến mất ngay khỏi ô trận (không còn bóng ma đề xuất); có bước xác nhận trước khi huỷ; không kẹt nút `disabled` khi API lỗi.
- [ ] SSE trong lúc chạy chỉ gửi gói trạng thái nhẹ (~1–2 KB) và không gọi đúp `GET /api/fbpredict` khi vừa mở trang.
- [ ] Stepper hiển thị đúng cả bước `backtest` trong lượt ngày, đánh dấu bước đã xong (`✓`) và hiện bộ đếm thời gian đang chạy.
- [ ] Có thể bấm chạy nhanh `Lấy đội hình` (`lineup`) và `Chạy backtest (ablation)`; bảng Lượt chạy hiện đầy đủ số liệu API-Football (`requests`, `quotes`, `lineups`, `unmapped`, `budgetExhausted`).
- [ ] Không còn `border-left: 3px solid` ở `.fb-advice`; tương phản rõ ở cả giao diện tối và sáng; chữ ≥ 12px; không dùng emoji làm icon.
- [ ] Có dải 4 ô KPI, 4 tab phân khu, bộ lọc đa chiều + nhóm theo ngày + tìm đội cho 32 trận sắp đá, và hiển thị gọn trên mobile `≤ 640px`.
- [ ] Mở/đóng ô chi tiết không vẽ lại toàn bộ danh sách trận, không làm mất chữ đang gõ khi SSE cập nhật, bấm dòng thang mốc tự điền vào form, nhấn `Esc` đóng được.
- [ ] Sổ kèo có bộ lọc, phân trang `Xem thêm` (không cắt cứng ở 200 dòng), hiển thị tiến độ `picks/30` cho T3, và sẵn sàng hiển thị `data/report.json` khi Goal 9 xong.
- [ ] `npx tsc -p . --noEmit`, `node --check src/dashboard/public/fbpredict.js`, và `npx vitest run test/fbPredict.test.ts` đều xanh; `git diff --stat` không chạm bất kỳ hệ thống nào ngoài FbPredict.
