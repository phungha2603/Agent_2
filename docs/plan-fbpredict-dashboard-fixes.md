# FbPredict: vá lỗi, SSE nhẹ, giao diện gọn và đọc `report.json` ở tab `/fbpredict` (việc 27)

> Chi tiết của việc 27 trong [PLAN.md](../PLAN.md). Nguồn: báo cáo rà soát [agy-report.md](../agy-report.md) (mã B1–B10, F1–F11). Claude Code đã kiểm từng điểm trên mã, trên SPEC và trên dữ liệu thật; EGM đã soát (2026-12-11) và CEO đã chốt 4 điểm sau soát. **Sonnet chỉ làm theo file này, không cần đọc `agy-report.md`.** Mỗi lượt đọc §1–§3, mục của giai đoạn mình, §9 và §10.
> Trạng thái: **sẵn sàng giao giai đoạn 1.** Người làm: Sonnet, mỗi giai đoạn một lượt. Claude Code kiểm giữa các giai đoạn (§8) và chạy cả bộ test ở cuối.
> Repo công cụ: `/Users/phungha/AI-agent/footpredict-maxwell/` (dưới đây gọi là "repo công cụ"). Chỉ đọc.

## 1. Quyết định đã chốt (CEO, 2026-12-11)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | 4 giai đoạn nối tiếp, chia theo cách mã được đưa lên chạy: **1** số liệu của lượt lấy đội hình (chỉ `fbPredict.ts`, gấp); **2** vá lỗi còn lại và SSE nhẹ; **3** giao diện gọn; **4** bước `report` và đọc `report.json`. Giai đoạn sau chỉ bắt đầu khi giai đoạn trước qua tiêu chí xong | Lượt lấy đội hình đầu tiên khi máy mở là 20:35 ngày 12/12; số liệu của nó chỉ được ghi nếu máy chủ đã chạy mã giai đoạn 1. Sửa JS/CSS không cần khởi động lại nên không phải gấp |
| D2 | **Không** làm nút hay API "Lấy đội hình" bấm tay (B10, phần lineup). `/api/fbpredict/run` giữ nguyên, không nhận `kind: "lineup"`. Lượt bấm tay không ghi `kickoffs` | Mỗi lượt `api-pull` tốn 19–48 lần gọi API-Football. Lượt tự động trước trận chưa chạy thật lần nào; xem nó chạy trước đã |
| D3 | Phần `report.json` (giai đoạn 4) **chỉ bắt đầu sau commit "C0: report contract"** ở repo công cụ. Hợp đồng là `SPEC-API.md` mục 30 của repo công cụ (C0 chép từ mục 3.2 của [plan-company-report-rescore-tests.md](plan-company-report-rescore-tests.md)); test dựa trên `tests/golden/report.json` của C0. Chưa có file `data/report.json` thì trang không hiện gì | Trước khi Goal 9 của việc 19 viết xong lệnh `report`, file này không tồn tại nên làm sớm không cho thấy thêm gì. Viết theo bản nháp thì dễ phải sửa lại |
| D4 | Tiến độ "kèo chọn đã kết toán / ngưỡng" lấy ngưỡng từ `report.minBets`. **Không viết cứng số 30** | T3 (việc 4) chính là chỉnh `bootstrap.minBets`. Mọi luật thuộc công cụ |
| D5 | Giao diện là **bản gọn**, trên cả trang. Không làm: lọc theo loại cược, lọc theo hiệp, bấm dòng thang mốc để tự điền biểu mẫu, dải ô số, chọn ngày, ô tìm đội, bản nháp biểu mẫu. Con số đáng xem (ô Nên đánh, Cân nhắc, trận có tin đội hình) đặt ngay trên chip lọc | Các điều khiển này trùng nhau (nhãn tab có số, nhóm theo ngày, lọc giải). 186/187 kèo trong sổ do API tự thêm, chỉ 1 kèo nhập tay |
| D6 | **Không** so mốc bằng `Math.abs(...) < 1e-9`. **Không** làm `backtest --ablation` (B10, phần ablation): không nút, không tham số, không cột "Cơ chế" | Mốc là bội số 0,25, biểu diễn nhị phân chính xác. Trang không hiện `gain`; lượt hằng ngày ghi đè `backtest.json` trong ≤ 7 ngày; lượt ablation giữ máy bận ~5 phút, có thể làm trễ lượt lấy đội hình |
| D7 | Trang được đếm, cộng, so sánh và định dạng số công cụ đã ghi. Trang **không tự ước lượng** xác suất, CLV, ROI, ngưỡng hay độ tin cậy của giá. Ngoại lệ có sẵn: EV khi đang gõ giá | Nguyên tắc của tab (`docs/plan-fbpredict.md`) |
| D8 | Không commit. Claude Code chạy cả bộ test rồi hỏi CEO | `AGENTS.md` |
| D9 | Lượt lấy đội hình 25 phút trước giờ đá **luôn chạy**, kể cả khi một lượt trước đã lấy đủ đội hình. Không thêm điều kiện bỏ qua lượt nào | Lượt đó còn chụp giá kèo sát giờ đá, là nguồn giá đóng cửa cho CLV (việc 4, việc 19). Ảnh chụp đã lỡ thì không lấy lại được. Lần thử lại 10 phút trước giờ đá đã có điều kiện riêng (`fbPredict.ts:709`) |

## 2. Số đo làm căn cứ (dữ liệu thật, 2026-12-11)

- `predictions.json`: 32 trận, 1,39 MB (454 KB khi viết gọn). `ledger.json`: 187 kèo (174 đang mở, 13 đã kết toán; đều 1xBet; 186 do API tự thêm, 1 nhập tay), 126 KB viết gọn. `backtest.json`: 22 KB viết gọn.
- Mỗi lần SSE phát cả gói ~600 KB; một lượt hằng ngày phát khoảng 7 lần, tức khoảng 4 MB cho mỗi tab đang mở.
- Bảng sổ kèo cắt ở 200 dòng (F4); sổ đã có 187. Số kèo vào sổ mỗi ngày từ 07/12 tới 11/12: 25, 64, 80, 6, 12.
- `sanitizeLedger` dừng ở `MAX_QUOTES` = 2000 theo thứ tự trong file (`fbPredict.ts:452`) rồi mới xếp mới nhất lên đầu (`:477`): khi sổ quá 2000 kèo, trang mất kèo **mới nhất**.
- 174 khối giá kèo trong `cell.quotes`: 109 ghi "Bỏ" (`advice.side` null, nên thẻ trận không hiện giá 1xBet nào) và 65 ghi "Cân nhắc". Không trận sắp đá nào có `cell.market`.
- `advice.ev` = EV của cửa tốt nhất, tính bằng `evLineup` khi cửa có khoá này (SPEC-API mục 26, bước 1). `sides()` bỏ hẳn khoá `evLineup` khi không có số (`fbPredict.ts:248`).
- `runs.json`: 8 lượt, đều `daily`. Lượt `lineup` chưa chạy thật lần nào.
- Giờ đá sắp tới, **giờ Việt Nam** (số trong ngoặc là số trận cùng giờ):
  - 12/12: 02:30, 02:45, 21:00, 21:30 (4), 22:00 (3);
  - 13/12: 00:00, 00:30 (2), 02:45, 18:30, 21:00 (4), 21:30, 23:30 (2);
  - 14/12: 00:00, 01:30, 02:00, 02:45; 15/12: 00:30, 02:45, 03:00.
  - Máy thường mở khoảng 8–23 giờ, nên lượt lấy đội hình đầu tiên khi máy mở là **20:35 ngày 12/12** (cho trận 21:00).
- Backtest thật: `evalSeasons` 7 mùa 2019/20–2025/26, `testSeasons` 3 mùa 2023/24–2025/26. Trang hiện chưa hiện `gain` ở đâu.
- API-Football: mỗi lượt `api-pull` dừng khi đã gọi 600 lần hoặc khi hạn mức ngày còn ≤ 300 (`config/ext.json` của repo công cụ: `maxRequests`, `dailyReserve`).
- Mọi icon cần dùng đã có trong `common.js`: `refresh`, `flask`, `check`, `stop`, `alert`, `info`, `scale`, `x`, `plus`, `dot`, `circle`, `chev-down`.

## 3. Phạm vi file và luật git

| File | GĐ1 | GĐ2 | GĐ3 | GĐ4 |
|---|---|---|---|---|
| `src/integrations/fbPredict.ts` | Có | Có | — | Có |
| `test/fbPredict.test.ts` (được thêm tuỳ chọn cho helper `fakeTool`, `service`, `runOnce`, giữ mặc định cũ; ngoại lệ duy nhất là chuỗi `unmapped` ở mục 4.2. Giữ 12 test cũ, chỉ sửa dòng kỳ vọng khi file này ghi rõ) | Có | Có | — | Có |
| `src/config.ts` (chỉ hàm `buildFbPredictDeps`), `.env.example` (chỉ đoạn chú thích `FBPREDICT_LINEUP_LEAD`) | — | Có | — | — |
| `src/dashboard/server.ts` (chỉ dòng 333, `fbPredict?.on("change", …)`) | — | Có | — | — |
| `src/dashboard/public/fbpredict.js`, `fbpredict.css` | — | Có | Có | Có |
| `docs/dashboard-ui.md` (dòng `/fbpredict`), `docs/architecture.md` (dòng `integrations/fbPredict.ts`) | — | — | Có | Có |

Mọi file khác **không** sửa, kể cả `fbpredict.html`, `style.css`, `common.js`, `trendRadar.ts`, `trendSlots.ts`, trang khác, `flow-diagrams/`, `PLAN.md`, các file `docs/` khác, và repo công cụ.

**Luật git** (cây làm việc đang có file CEO sửa dở, chưa commit):
- Không `git checkout`, `git stash`, `git restore`, `git reset`, `git clean` với bất kỳ file nào ngoài cột của giai đoạn mình.
- Đầu mỗi giai đoạn, ghi mốc vào thư mục scratchpad của phiên (`$SP` dưới đây), không ghi vào repo. `EXCL` là các file của giai đoạn, mỗi file một phần tử dạng `':(exclude)<đường dẫn>'`:

```sh
EXCL=(':(exclude)data' ':(exclude)src/integrations/fbPredict.ts' ':(exclude)test/fbPredict.test.ts')   # ví dụ của GĐ1
{ git status --porcelain --untracked-files=all -- . "${EXCL[@]}"; git diff -- . "${EXCL[@]}" | shasum; } > "$SP/fb27-base.txt"
```

- Tiêu chí "đúng phạm vi" của mỗi giai đoạn: chạy lại đúng lệnh trên vào `$SP/fb27-now.txt`, rồi `diff "$SP/fb27-base.txt" "$SP/fb27-now.txt"` không in gì.

Dashboard phục vụ `public/` thẳng từ đĩa, nên sửa JS/CSS có hiệu lực ngay khi tải lại trang, kể cả khi máy chủ còn chạy mã cũ. Vì vậy **JS mới phải chịu được máy chủ cũ**: trường mới (`rev`, `report`, `reportCmd`, các trường mới của `run.api`…) có thể vắng mặt, nên luôn dùng `?.` và giá trị mặc định.

Viết test cùng lúc với từng thay đổi, không dồn về cuối. Test mới đặt trong `test/fbPredict.test.ts`, theo kiểu sẵn có (`fakeTool`, `service`, `runOnce`). Lưu ý: `npx tsc -p . --noEmit` chỉ kiểm `src/` (`tsconfig.json` chỉ gồm `src`); test được kiểm khi `vitest` chạy.

## 4. Giai đoạn 1: số liệu của lượt lấy đội hình (gấp)

File: `src/integrations/fbPredict.ts`, `test/fbPredict.test.ts`. Không sửa gì khác, kể cả những lỗi thấy được trong lúc làm (chúng thuộc giai đoạn 2).

### 4.1 Mỗi lượt `lineup` ghi các giờ đá nó phục vụ (B2, phần ghi)

- `FbRun` thêm `kickoffs?: string[]`.
- `startRun(trigger, kind, opts: { kickoffs?: string[] } = {})`: nếu `opts.kickoffs?.length` thì `run.kickoffs = [...opts.kickoffs]`.
- `tick()` (`fbPredict.ts:685`): đổi `this.startRun("timer", "lineup")` thành `this.startRun("timer", "lineup", { kickoffs: due.kickoffs })`. Không đổi gì khác trong `tick()` và `lineupDue()`.
- **Test:** trong test cũ `fetches the official line-ups before kickoff, and once more when they were not out yet`, sửa dòng `expect(await done).toMatchObject({ kind: "lineup", trigger: "timer", ok: true });` thành `…({ kind: "lineup", trigger: "timer", ok: true, kickoffs: ["2026-12-05T15:00:00Z"] })`. Đây là dòng kỳ vọng duy nhất của test cũ được sửa ở mục này.

### 4.2 Số liệu `api-pull` (B8, phần API)

- `FbRun["api"]` thêm các trường tuỳ chọn: `lineups?: number; injuries?: number; budgetExhausted?: boolean; unmapped?: string[]`.
- Trong `apiPull()`, nhánh `r.code === 0` ghi thêm:
  - `lineups: num(pulled.lineups) ?? 0`;
  - `injuries: num(pulled.injuries) ?? 0`;
  - `budgetExhausted: pulled.budgetExhausted === true`;
  - `unmapped`: nếu `Array.isArray(pulled.unmapped)` thì lấy các phần tử là chuỗi, mỗi chuỗi qua `text(s, 80)`, bỏ chuỗi rỗng, tối đa 20; ngược lại `[]`. (Theo SPEC-API dòng 98, `lineups` và `injuries` là số file availability nhận được, không phải số trận.)
- Không đổi `attentionCount()`.
- **Test:**
  - Trong `fakeTool`, chuỗi JSON của nhánh `api-pull)` đổi `"unmapped": []` thành `"unmapped": ["E0:999:New Team FC"]`.
  - Trong test cũ `pulls from API-Football between update and settle…`, sửa dòng `expect(run).toMatchObject({ ok: true, api: { requests: 81, quotes: 12, labels: 27, failed: 1 } });` thành `…api: { requests: 81, quotes: 12, labels: 27, failed: 1, lineups: 0, injuries: 2, budgetExhausted: false, unmapped: ["E0:999:New Team FC"] } }`.

### Tiêu chí xong giai đoạn 1

1. `npx tsc -p . --noEmit` sạch.
2. `npx vitest run test/fbPredict.test.ts` qua (12 test, hai dòng kỳ vọng đã sửa như trên).
3. Đúng phạm vi theo luật git ở §3 (`EXCL` = `data`, `fbPredict.ts`, `fbPredict.test.ts`).
4. Báo lại cho Claude Code: danh sách thay đổi, kết quả 3 lệnh trên, chỗ nào làm khác file này và vì sao.

**Sau giai đoạn 1 (CEO):**
- Hạn: qua tiêu chí trước **18:00 ngày 12/12**. Quá 18:00 mà chưa qua thì không khởi động lại; lượt đội hình đầu tiên vẫn chạy theo mã cũ, chỉ thiếu số liệu.
- Trước khi khởi động lại: `git diff -- src/integrations/fbPredict.ts test/fbPredict.test.ts > "$SP/fb27-gd1.patch"`.
- Khởi động lại dashboard **trước 20:30 ngày 12/12**, theo luật giờ đá ở §10.
- Nếu dashboard không lên: `git apply -R "$SP/fb27-gd1.patch"` rồi khởi động lại.

## 5. Giai đoạn 2: vá lỗi còn lại và SSE nhẹ

File: cột GĐ2 của bảng §3.

### 5.1 `FBPREDICT_LINEUP_LEAD` để trống (B4) — `src/config.ts`, `buildFbPredictDeps`

Thay dòng 449–450:

```ts
const raw = (process.env.FBPREDICT_LINEUP_LEAD ?? "").trim().toLowerCase();
const lead = raw === "" ? "25" : raw;
const lineupLeadMin = /^(off|none|0)$/.test(lead) ? undefined : Number(lead);
```

- Giữ nguyên phần kiểm khoảng (11–180) và câu báo lỗi.
- `.env.example`: trong đoạn chú thích `FBPREDICT_LINEUP_LEAD`, đổi "off = no such runs" thành "empty = 25; off, none or 0 = no such runs".
- **Test:** theo mẫu `test/companyModels.test.ts`: `vi.stubEnv`, `afterEach(() => vi.unstubAllEnvs())`, `await import("../src/config.js")`. Stub `FBPREDICT_DIR=/tmp/x` và `FBPREDICT_SLOTS=""` (vì `config.ts` nạp `.env` thật). Kiểm: `""` → 25; `"none"` → `undefined`; `"off"` → `undefined`; `"5"` → ném lỗi.

### 5.2 `init()` (B5, B1, B2 phần khởi động lại) — `fbPredict.ts`

- **B5:** đọc `runs.json` xong thì `this.runs = Array.isArray(parsed) ? parsed.filter((r) => obj(r)) : []`.
- **B1:** bật bộ hẹn giờ (`this.timer = setInterval(…)`) khi `this.deps.slots.length || (this.deps.lineupLeadMin && this.deps.apiPull)`, thay cho điều kiện chỉ có `slots.length`.
- **B2, khởi động lại:** sau khi đọc `runs.json`, dựng lại `this.lineupTries`: với mỗi lượt `r` có `kind === "lineup"` và `kickoffs`, với từng `k` trong đó mà `Date.parse(k) > this.now()`: lấy `prev = this.lineupTries.get(k)`, đặt `{ n: (prev?.n ?? 0) + 1, at: Math.max(prev?.at ?? 0, Date.parse(r.startedAt)) }`.

### 5.3 Dọn `lineupTries` — `tick()`

- Đầu `tick()`, ngay sau dòng kiểm `closed`/`ready`: xoá mọi khoá `k` của `this.lineupTries` có `Date.parse(k) <= this.now()`.
- Không thêm điều kiện nào khác vào `lineupDue()` (D9).

**Test (B1, B2):**
- (a) Bộ hẹn giờ chạy khi không có giờ hằng ngày:
  - `fakeTool({ api: true })`; chép `predictions.fixture.json` và `backtest.fixture.json` vào `data/` như dòng 248–251 của test lineup cũ;
  - `service(tool.dir, { slots: [], apiPull: true, lineupLeadMin: 25, now: () => Date.parse("2026-12-05T14:36:00Z") })`;
  - `vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })`; `await svc.init()`; `vi.advanceTimersByTime(60_000)` → `svc.snapshot().current?.kind === "lineup"`;
  - bọc trong `try { … } finally { vi.useRealTimers() }`, rồi `await svc.idle()` và `svc.close()`.
- (b) Khởi động lại sau lần thử đầu:
  - tạo `dataDir = mkdtempSync(…)`, ghi `dataDir/runs.json` = `[{ id: "run-1", kind: "lineup", trigger: "timer", startedAt: "2026-12-05T14:36:00.000Z", endedAt: "2026-12-05T14:37:00.000Z", ok: true, kickoffs: ["2026-12-05T15:00:00Z"] }]`;
  - cùng `fakeTool` và dữ liệu như (a); `service(tool.dir, { dataDir, apiPull: true, lineupLeadMin: 25, now: () => Date.parse("2026-12-05T14:40:00Z") })`, `await svc.init()`;
  - `svc.snapshot().nextLineupAt === "2026-12-05T14:50:00.000Z"` (lần thử lại), không phải `14:35`.
- (c) `runs.json` không phải mảng (`{"x":1}`) hoặc có phần tử rác (`[1, null, {…hợp lệ}]`) → `init()` không ném lỗi, `snapshot().runs` chỉ còn phần tử là object.
- Test lineup cũ phải vẫn qua (với dòng đã sửa ở 4.1).

### 5.4 Kèo đã huỷ còn trên thẻ trận (B3) — `reload()`, `voidQuote()`

- Cuối `reload()`: lấy `voidIds` = `id` của các kèo trong `this.ledger.quotes` có `status === "void"`. Nếu có `this.predictions`, bỏ khỏi `cell.quotes` của mọi trận, mọi ô, những phần tử có `id` thuộc `voidIds`.
- `voidQuote(id)`:
  - kèo không có hoặc đang là dữ liệu mẫu → giữ câu "Không có kèo mang mã này.";
  - kèo đã `void` → `UserError("Kèo này đã huỷ rồi.")`.
- **Test:**
  - Đặt `data/predictions.json` có ô `ah.ft` mang `quotes: [{ id: "q-x", book: "1xbet", takenAt: "2026-12-04T07:00:00Z", line: -0.5, prices: { home: 1.9, away: 1.95 }, margin: 0.03, sides: [side("home"), side("away")], pick: null }]`.
  - Đặt `data/ledger.json` (`schemaVersion: 1`) có kèo `q-x` đang mở với đủ `id`, `league: "E0"`, `market: "ah"`, `period: "ft"`, `line: -0.5`, `matchId` của trận đó, `status: "open"`.
  - `init` → ô có `q-x`. `voidQuote("q-x")` → ô không còn `q-x`. Gọi lần nữa → lỗi chứa "đã huỷ".

### 5.5 Sanitizer (B7, B8 phần backtest, trần `MAX_QUOTES`)

- **B7:** trong vòng lặp `quotes` của `sanitizeLedger`, bỏ dòng có `league` ngoài `FB_LEAGUES`.
- **Trần `MAX_QUOTES`:** bỏ dòng `if (quotes.length >= MAX_QUOTES) break;` (`:452`). Sắp xếp mới nhất lên đầu như dòng 477, rồi mới `.slice(0, MAX_QUOTES)`.
- **B8, backtest:** `FbBacktestCell` thêm `pmfLogLossTest: { n: number; model: number; baseline0: number; baseline1: number } | null`: đủ 4 số thì có, thiếu thì `null`. Không thêm trường nào khác của `backtest.json`.
- Không đổi độ dài các trường thời điểm (`text(…, 20)`): SPEC quy định dạng `...Z` 20 ký tự và dữ liệu thật đúng như vậy (B6 không làm).
- **Test:**
  - Kèo `league: "SP1"` trong sổ bị bỏ.
  - Sổ có 2001 kèo hợp lệ, `takenAt` tăng dần theo thứ tự trong file → kết quả có 2000 kèo và kèo đầu là kèo cuối của file.
  - Thêm `pmfLogLossTest: { n: 100, model: 1.9, baseline0: 2, baseline1: 1.95 }` vào ô đầu của `BACKTEST`: được giữ; ô thứ hai không có thì là `null`.

### 5.6 Quá thời gian chờ và `check()` chồng nhau (B9)

- Trong `exec()`: khi `err && (err as { killed?: boolean }).killed && !signal?.aborted`, đặt `error` = `` `Quá thời gian chờ (${Math.round(timeoutMs / 60_000)} phút).` ``; `code` giữ là 1.
- `check()`: chuyển thân hàm cũ sang `private async runCheck()`, rồi:

```ts
private checkInFlight: Promise<FbPredictSnapshot["check"]> | null = null;
check() { return (this.checkInFlight ??= this.runCheck().finally(() => { this.checkInFlight = null; })); }
```

- **Test:** `await svc.check()`; đếm số dòng `check` trong `tool.calls()` (= n). Rồi `await Promise.all([svc.check(), svc.check()])` → số dòng `check` là n + 1. Phần quá thời gian chờ không cần test.

### 5.7 SSE chỉ gửi trạng thái (`rev`) — `fbPredict.ts`, `server.ts:333`, `fbpredict.js`

Sửa luôn việc trang gọi `/api/fbpredict` hai lần khi mở.

- `private dataRev = 0;`, tăng thêm 1 ở cuối `reload()`. `reload()` chỉ được gọi ở `init()`, cuối `oddsAdd()` và trong `finish()`, nên trong lúc một lượt chạy `rev` không đổi.
- Tách kiểu, giữ kiểu hiện có ở chỗ ghi `…`:

```ts
export interface FbPredictStatus { rev: number; ready: boolean; sample: boolean; slots: string[]; api: boolean; nextRunAt: string | null; nextLineupAt: string | null; check: …; current: FbRun | null; runs: FbRun[] }
export interface FbPredictSnapshot extends FbPredictStatus { dir: string; predictions: …; backtest: …; ledger: … }
```

  `statusSnapshot(): FbPredictStatus`. `snapshot()` = `{ ...this.statusSnapshot(), dir, predictions, backtest, ledger }`.
- Giữ nguyên mọi chỗ `this.emit("change")`. Giữ tên sự kiện SSE `fbpredict` (đổi tên thì phải sửa `topicOf` ở `server.ts:195`).
- `server.ts:333`: đổi `fbPredict.snapshot()` thành `fbPredict.statusSnapshot()`. `GET /api/fbpredict` giữ nguyên, vẫn trả `snapshot()`.
- `fbpredict.js`:
  - Bỏ lời gọi `loadFb()` ở dòng cuối. Trang chỉ tải khi SSE mở (`liveEvents(…, loadFb)`), như `trends.js:562`.
  - Trình xử lý sự kiện `fbpredict` nhận `s`: nếu `!state.data || s.rev !== state.data.rev` → `loadFb()`; ngược lại `Object.assign(state.data, s)` rồi `render()`.
  - `loadFb()` có cờ `loading`; gọi trong lúc đang tải thì đặt `again = true`, tải xong thì tải thêm một lần.
- **Test:**
  - `statusSnapshot()` không có khoá `predictions`; `JSON.stringify(svc.statusSnapshot()).length < 20_000` sau một lượt hằng ngày trên `fakeTool()`.
  - Lắng nghe `change` trong một lượt hằng ngày, ghi `statusSnapshot().rev` mỗi lần: các lần phát trước lần cuối giữ nguyên `rev` ban đầu; lần phát cuối (sau `reload()` trong `finish()`) bằng `rev` ban đầu + 1.
  - `addQuote` cũng tăng `rev`.

### 5.8 Giao diện: lỗi nhỏ — `fbpredict.js`, `fbpredict.css`

1. **F1** (`fbpredict.css` dòng 54–61):
   - Bỏ mọi `border-left`. `.fb-advice` dùng `border: 1px solid var(--card-border); border-radius: 6px; padding: 4px 8px;`.
   - Thêm chấm 6px trước nhãn, theo mẫu `.vid-turn b::before` ở `video.css:10`: `.fb-advice > b::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; background: var(--text-muted); }`. `bet` dùng `var(--green)`, `consider` dùng `var(--yellow-soft)`.
   - Không dùng `color-mix` (`fbpredict.css` chưa dùng nó).
2. **F2** (stepper trong `renderStatus`):
   - Danh sách bước: `backtest` → `["backtest"]`; `lineup` → `["api", "predict"]`; `daily` → `["update", ...(d.api ? ["api"] : []), "settle", "predict", ...(run.step === "backtest" ? ["backtest"] : [])]`.
   - Bước đứng trước bước hiện tại có class `is-done` và `ico("check")`; bước hiện tại `is-active` và `ico("dot")` kèm `aria-current="step"`; bước sau `ico("circle")`. Mẫu: `stepList` ở `trends.js:236–243`.
   - Thêm `<span class="fb-stat">Đã chạy <b id="fb-elapsed">…</b></span>`, cập nhật mỗi giây bằng `elapsed(run.startedAt)` của `common.js`, theo mẫu `ticker`/`tickElapsed` ở `trends.js:245–273`: chỉ một `setInterval`, dừng khi hết lượt chạy.
   - CSS: `.fb-stepper li.is-done { color: var(--text-soft); }`.
3. **F3** (`cellHtml`, `adviceHtml`):
   - Khi khối giá của ô (`pricedOf(c)`) là kèo nhà cái (`priced.block.book` có giá trị), luôn hiện một dòng giá **trước** khối đề xuất, kể cả khi đề xuất là "Bỏ". Ví dụ `1xbet: Chủ -0.25 1.99 · Khách +0.25 2.02`: mỗi cửa có giá thì in `SIDES[s]`, `lineText(block.line, s)` và `price(...)`. Class `fb-quote-line fb-num`, cỡ chữ 12px, màu `--text-soft`.
   - `adviceHtml`: nếu `block.sides?.some((s) => s.evLineup != null)` (so lỏng `!=`, vì khoá vắng mặt khi không có số), thêm sau EV chữ ` (đã tính tin đội hình)`, class `fb-dim`.
   - Kèo trong `quotesOf(m, market, period)` mà `id` chưa có trong `c.quotes` (tức vừa lưu tay sau lượt Dự đoán gần nhất): lấy kèo có `takenAt` lớn nhất trong số đó, thêm dòng `fb-dim` "Kèo {book} mốc {line} vừa lưu: đề xuất có sau lượt Dự đoán kế tiếp".
4. **F4** (`renderLedger`):
   - Bỏ `slice(0, 200)`. Dùng `state.ledgerShown` (mặc định 50).
   - Dưới bảng hiện `Đang hiện X/Y kèo` và nút `Xem thêm 50 kèo` (`data-action="fb-more"`), theo mẫu "Xem thêm" ở `trends.js:384–389` (`.tr-more`). Nút này tăng `ledgerShown` rồi gọi `renderLedger()` trực tiếp, vì `render()` chỉ vẽ lại sổ khi `sig` đổi.
5. **F5** (nút huỷ kèo và các nút gọi API):
   - `fb-void`: `if (!confirm(\`Huỷ kèo ${nhà} – ${khách} · ${ô} · mốc ${mốc}? Không hoàn tác được.\`)) return;` trước khi gọi API, theo mẫu `confirm()` của `video.js:2397`.
   - Viết `async function act(btn, fn)`: đặt `btn.disabled = true`, chạy `fn` trong `try`; trong `finally`, nếu `btn.isConnected` thì `btn.disabled = false`.
   - Mọi nút gọi API (`fb-run`, `fb-backtest`, `fb-stop`, `fb-check`, `fb-void`) và nút gửi biểu mẫu đi qua `act`.
6. **F6** (prefs):
   - Viết `readJson`/`loadPrefs()`/`savePrefs()` bọc `try/catch`, theo `trends.js:51–67`. Thay dòng `...JSON.parse(localStorage.getItem(FILTER_KEY) || "{}")` của `state`.
   - Chỉ nhận khoá đã biết. Giai đoạn 2 chỉ có `league`: `""` hoặc một khoá của `LEAGUES`; giá trị khác thì bỏ. Không spread thẳng vào `state`. Giữ khoá `localStorage` là `fb-filter`.
7. **F7** (biểu mẫu kèo):
   - `lineText(line, side)`: `line == null` → `"—"`.
   - `onInput`: ô Mốc rỗng (`value.trim() === ""`) → xoá ô kết quả rồi thoát.
   - Bên cạnh EV hiện giá hợp lý của cửa đó, lấy `fair` của cửa trong dòng thang `row` cùng mốc (số công cụ ghi, trang không tự tính): `Chủ: EV +4,2% (giá hợp lý 1.84)`.
   - Giữ phép so `===` khi tìm dòng thang (D6).
8. **F9** (`renderRuns`): thêm 2 cột.
   - `API-Football`:
     - có `run.api` và không có `api.error` → `{requests} lần gọi · +{quotes} kèo`, nối ` · {lineups} file đội hình` chỉ khi `typeof run.api.lineups === "number"` (lượt cũ không có trường này);
     - nối thêm cảnh báo khi có: `failed > 0` → "{n} yêu cầu lỗi"; `budgetExhausted` → "hết hạn mức"; `unmapped?.length` → "{n} đội chưa ánh xạ";
     - có `api.error` → chữ lỗi, class `fb-bad`;
     - không có `run.api` → "—".
   - `Ghi chú`: `run.failedFiles` nối bằng dấu phẩy.
9. **F10** (`renderNotes`):
   - Viết `note(icon, html)` trả `<p class="fb-note">${ico(icon)}<span>${html}</span></p>`. Bỏ cách `.replace("</svg>", …)`.
   - Câu về backtest (icon `scale`), sinh từ `d.backtest`, thay câu viết cứng "Trên 7 mùa…":
     - mùa đổi từ `"1920"` sang `"2019/20"`; `{n}` = `evalSeasons.length`, `{đầu}`/`{cuối}` = phần tử đầu/cuối của `evalSeasons`;
     - đếm K ô có `vsMarket` và X ô có `vsMarket.model < vsMarket.market`;
     - K = 0: bỏ câu; X = 0: "Trên {n} mùa {đầu}–{cuối}, log-loss của mô hình chưa thấp hơn kèo thị trường ở ô nào trong {K} ô có kèo để so"; X > 0: "Trên {n} mùa {đầu}–{cuối}, log-loss của mô hình thấp hơn kèo thị trường ở {X}/{K} ô có kèo để so";
     - không có backtest thì bỏ câu này. Giữ nguyên câu giải thích "Nên đánh" / "Cân nhắc".
   - Ghi chú về lượt chạy: `failedFiles` đọc từ `daily = d.runs.find((r) => r.kind === "daily")` (lượt `lineup` đẩy lượt hằng ngày khỏi vị trí đầu). Lỗi của lượt gần nhất vẫn đọc `d.runs[0]` như cũ.
   - Ghi chú API (icon `alert`), đọc từ `apiRun = d.runs.find((r) => r.api && !r.api.error)`: `apiRun.api.budgetExhausted` → "Lượt {loại} lúc {giờ} hết hạn mức API-Football, các chặng sau bị bỏ"; `apiRun.api.unmapped?.length` → "Có {n} đội từ API-Football chưa có trong `config/teams.json` của công cụ: …" (in phần tên sau dấu `:` thứ hai, tối đa 5 tên).

### Tiêu chí xong giai đoạn 2

1. `npx tsc -p . --noEmit` sạch.
2. `npx vitest run test/fbPredict.test.ts test/companyModels.test.ts` qua.
3. `node --check src/dashboard/public/fbpredict.js` qua.
4. `grep -n "border-left" src/dashboard/public/fbpredict.css` không ra gì.
5. `git diff -- src/dashboard/server.ts` chỉ đổi dòng 333.
6. Đúng phạm vi theo luật git ở §3 (cột GĐ2).
7. Báo lại cho Claude Code như giai đoạn 1.

**Sau giai đoạn 2 (CEO):** trước khi giao giai đoạn 2, Claude Code đã chép các file của cột GĐ2 vào `$SP/fb27-before-gd2/` (giữ đường dẫn); nếu dashboard không lên sau khởi động lại thì chép ngược các file đó về. Khởi động lại dashboard theo luật giờ đá ở §10, rồi tải lại tab. Tab mở từ trước sẽ nhận gói trạng thái thay cho gói đầy đủ, nên phải tải lại.

## 6. Giai đoạn 3: giao diện gọn

File: `fbpredict.js`, `fbpredict.css`, hai dòng tài liệu. Không cần khởi động lại máy chủ.

Làm theo `docs/dashboard-ui.md`: icon chỉ qua `ico()`; không emoji, glow, gradient, viền một bên; chữ ≥ 12px; số dùng `fb-num` / `--mono`. Tên class mới đặt `.fb-*` trong `fbpredict.css`.

### 6.1 Khung trang (vẽ một lần, ở lần gọi `render()` đầu tiên)

```
#fb-status       thanh trạng thái: ngày dữ liệu 3 giải, giờ dự đoán, lượt kế tiếp, giờ lấy đội hình | khi chạy: stepper + "Đã chạy"
                 nút: Cập nhật ngay (btn-primary) · Kiểm tra cấu hình · Dừng (khi chạy). Nút backtest chuyển vào tab Độ tin cậy.
#fb-notes
#fb-tabs         .tabs role=tablist: Trận sắp đá (N) · Sổ kèo (M) · Độ tin cậy (C) · Lượt chạy
#fb-pane-matches #fb-filters, #fb-list
#fb-pane-ledger  #fb-ledger-head, #fb-summary, #fb-ledger
#fb-pane-backtest
#fb-pane-runs    #fb-check-card, #fb-runs
```

- N = `predictions.matches.length`; M = số kèo có `status !== "void"`; C = `backtest.cells.length`. Không có dữ liệu thì bỏ số trong ngoặc.
- Dấu "khung đã vẽ" là `$("#fb-tabs")` (thay cho `$("#fb-list")` hiện nay).
- Tab: dùng class `.tab` của `style.css` (trang đã nạp file này) cho các `button role="tab"`, cộng một luật trong `fbpredict.css`: `.fb-tabs .tab[aria-selected="true"] { color: var(--text); font-weight: 600; }` và `.fb-tabs .tab[aria-selected="true"]::after { transform: scaleX(1); }`.
  - Mỗi tab có `id`, `aria-controls` trỏ tới khung của nó; mỗi khung có `role="tabpanel"` và `aria-labelledby`.
  - Phím ← → và `tabIndex` 0/-1 theo mẫu `flows.js:19–31`.
  - Cả 4 khung nằm sẵn trong DOM; đổi tab chỉ bật/tắt `hidden`, không vẽ lại.
- Bỏ các `<details>` cũ.

### 6.2 Vẽ lại theo từng khu

- Mỗi lần `render()`: luôn vẽ `#fb-status`, `#fb-notes`, số trên nhãn tab, `#fb-check-card`, `#fb-runs` (đều nhỏ).
- Ba khu còn lại có khoá riêng trong `state.keys`, chỉ vẽ lại khi khoá đổi:
  - `dataKey` = `d.rev ?? d.predictions?.generatedAt` (máy chủ cũ không có `rev`);
  - `#fb-list`: `dataKey` + các lọc của tab Trận;
  - `#fb-summary` và `#fb-ledger`: `dataKey` + các lọc của tab Sổ kèo + `state.ledgerShown`;
  - `#fb-pane-backtest`: `dataKey` + chip giải của tab đó.
- Bỏ `state.sig`.
- **Không vẽ lại khi đang gõ:** nếu `document.activeElement` là `input` nằm trong `#fb-list`, `renderList()` chỉ đặt `state.listStale = true` rồi thoát. Lắng nghe `focusout` trên `#fb-list`: khi `state.listStale` và `e.relatedTarget` nằm ngoài `#fb-list` thì đặt lại cờ và gọi `renderList()`. Lý do: lượt lấy đội hình xong 25 và 10 phút trước giờ đá, cũng là lúc hay nhập giá.

### 6.3 Tab "Trận sắp đá": lọc, nhóm theo ngày, điện thoại

- **Một hàng chip** (`button.fb-chip` có `aria-pressed`), vẽ một lần; khi dữ liệu về chỉ cập nhật con số:
  - chip giải: giữ như cũ, thêm `aria-pressed`;
  - `Nên đánh · {A} ô` và `Cân nhắc · {B} ô`: A, B = số ô mà `pricedOf(c)?.block.advice?.verdict` là `bet` / `consider`. Hai chip bật/tắt độc lập; không bật chip nào = mọi đề xuất;
  - `Có tin đội hình · {L} trận`: L = số trận có `m.lineups`;
  - bên phải: "Đang hiện X/Y trận" và nút "Đặt lại" (`ico("x")`), chỉ hiện khi khác mặc định, theo mẫu `isDefault` và `#tr-reset` ở `trends.js` (dòng 90, 149, 323).
- **Lọc đề xuất:** giữ trận có ít nhất một ô có `verdict` thuộc các chip đang bật; các ô không khớp trong trận đó thêm class `is-faded` (`opacity: .5`).
- **Prefs** (`fb-filter`), chỉ nhận đúng các khoá và giá trị sau, sai thì dùng mặc định:
  - `league`: `""` hoặc khoá của `LEAGUES`;
  - `advice`: mảng con của `["bet", "consider"]`;
  - `onlyNews`: boolean;
  - `tab`: `"matches" | "ledger" | "backtest" | "runs"`;
  - `ledgerStatus`: `"all" | "open" | "settled" | "no_result" | "void"`;
  - `ledgerLeague`, `btLeague`: `""` hoặc khoá của `LEAGUES`;
  - `ledgerPicked`, `onlySettledCells`: boolean.
- **Nhóm theo ngày:**
  - Khung đổi từ `<ol id="fb-list">` thành `<div id="fb-list">`. Trạng thái rỗng đổi từ `<li class="fb-empty">` thành `<p class="fb-empty">`.
  - Mỗi ngày: `<section class="fb-day"><h2 class="fb-day-head">Thứ Bảy, 12/12 · 9 trận</h2><ol class="fb-list">…</ol></section>`. Tiêu đề trận đổi từ `h2.fb-title` thành `h3.fb-title` (giữ class).
  - Tên ngày: thêm tham số vào `dayText` (`fbpredict.js:42`) để có `weekday: "long"`; không viết hàm mới.
  - Trận có `kickoffUtc <= now` thêm thẻ "Đã/đang đá" (`fb-dim`).
- **Điện thoại (F11)**, trong `@media (max-width: 720px)` sẵn có (`fbpredict.css:90`):
  - bỏ `min-width: 560px` của `.fb-grid`;
  - mỗi hàng loại cược xếp dọc: tên loại cược ở trên, hai ô Hiệp 1 / Cả trận xếp chồng;
  - mỗi `td.fb-cell` mang `data-period="Hiệp 1"` / `"Cả trận"` và hiện nhãn qua `td.fb-cell::before { content: attr(data-period) }` chỉ trong media query đó;
  - hàng chi tiết (`fb-detail-row`) vẫn rộng hết.
- **Mở ô tại chỗ (F8):**
  - Bấm một ô: đặt `aria-expanded="false"` và gỡ `is-open` của ô cũ, xoá `tr.fb-detail-row` cũ; nếu là ô khác thì chèn `detailHtml` sau `<tr>` của ô đó và đặt `is-open` / `aria-expanded="true"`. Không gọi `renderList()`.
  - `Esc` trong khung chi tiết: đóng và trả focus về nút ô.
  - `renderList()` (khi dữ liệu đổi) vẫn mở lại ô đang mở nếu trận còn trong danh sách.

### 6.4 Tab "Sổ kèo"

1. **Dòng đầu** (`#fb-ledger-head`): `{M} kèo · {S} đã kết toán · lãi {tổng profit của ledger.summary}`.
2. **Bảng tổng hợp** (`#fb-summary`, từ `ledger.summary`): giữ các cột hiện có; thêm nút bật/tắt "Chỉ ô đã có kết toán" (`aria-pressed`, ẩn dòng có `settled === 0`); cột Lãi và ROI dùng `.fb-good` khi > 0, `.fb-bad` khi < 0; log-loss dùng `.fb-good` khi `model < market`.
3. **Danh sách kèo** (`#fb-ledger`):
   - Lọc: chip Trạng thái (Tất cả / Đang mở / Đã kết toán / Không có KQ / Đã huỷ), chip Giải, nút bật/tắt "Chỉ kèo mô hình chọn" (`evaluation.pick` khác null). Không có lọc loại cược (D5).
   - Phân trang 50 của 5.8 mục F4; đổi lọc thì trả về 50.

### 6.5 Tab "Độ tin cậy"

- **Đầu tab:** dòng mô tả: `{n} mùa đánh giá {đầu}–{cuối} · {m} mùa test {đầu}–{cuối} · tính lúc {generatedAt}`; nút `Chạy backtest` (`ico("flask")`, `data-action="fb-backtest"`), tắt (`disabled`) khi đang có lượt chạy.
- **Lọc:** chip giải.
- **Thêm 2 cột:** `Mùa test`: `pmfLogLossTest.model` / `baseline1` (`n`), 4 chữ số; `ECE`: `calibration.ece`, 4 chữ số.

### 6.6 Tab "Lượt chạy"

- **Thẻ cấu hình:** lần kiểm tra lúc nào, OK hay lỗi, `problems`, `dir`, lịch `slots`, API-Football bật/tắt.
- **Bảng lượt chạy:** giữ hai cột `API-Football` và `Ghi chú` của giai đoạn 2; cột Loại thêm giờ đá phục vụ khi lượt có `kickoffs` (giờ Việt Nam, nối bằng dấu phẩy).

### 6.7 Tài liệu

- `docs/dashboard-ui.md`: viết lại dòng `/fbpredict` cho đúng bố cục mới: thanh trạng thái, 4 tab, chip lọc có số, nhóm theo ngày, mở ô tại chỗ và không vẽ lại khi đang gõ, sổ kèo có lọc và "Xem thêm", xếp dọc trên điện thoại, prefs ở `fb-filter`.
- `docs/architecture.md`: sửa dòng `integrations/fbPredict.ts`: `statusSnapshot`/`rev` cho SSE, lọc kèo `void` khỏi ô, `lineupTries` dựng lại từ `runs[].kickoffs`, bộ hẹn giờ chạy cả khi chỉ có lượt lấy đội hình.
- Mỗi file chỉ sửa đúng dòng đó.

### Tiêu chí xong giai đoạn 3

1. `npx tsc -p . --noEmit` sạch; `npx vitest run test/fbPredict.test.ts` qua; `node --check src/dashboard/public/fbpredict.js` qua.
2. `grep -nE "font-size: ?(1[01]|[0-9])(\.[0-9]+)?px" src/dashboard/public/fbpredict.css` không ra gì.
3. `grep -n "border-left" src/dashboard/public/fbpredict.css` không ra gì.
4. Viết mỗi chuỗi tạo chip/nút bật tắt và mỗi tab trên một dòng; rồi `grep -n 'class="fb-chip' src/dashboard/public/fbpredict.js | grep -v aria-pressed` và `grep -n 'role="tab"' src/dashboard/public/fbpredict.js | grep -v aria-selected` không ra gì.
5. `grep -n "fb-kpi\|state.drafts\|isComposing\|ablation" src/dashboard/public/fbpredict.js` không ra gì (D5, D6).
6. Đúng phạm vi theo luật git ở §3 (cột GĐ3).
7. Báo lại cho Claude Code như giai đoạn 1.

## 7. Giai đoạn 4: bước `report` và đọc `report.json` (sau C0)

**Điều kiện bắt đầu** (kiểm trước, thiếu một điều thì dừng và báo Claude Code):
- `git -C /Users/phungha/AI-agent/footpredict-maxwell log --oneline | grep "C0: report contract"` ra một dòng;
- `SPEC-API.md` của repo công cụ có mục 30;
- có file `tests/golden/report.json` trong repo công cụ.

**Hợp đồng:** `SPEC-API.md` mục 30 của repo công cụ. Nếu mục 30 khác những gì mục này dùng (tên khoá, kiểu, tập `reason`), liệt kê chỗ khác rồi **dừng**, chờ Claude Code sửa file này.

### 7.1 Bước `report` trong lượt hằng ngày — `fbPredict.ts`

- `private reportReady()` = có file `maxwell/report.py`. `FbPredictStatus` thêm `reportCmd: boolean` = `this.ready() && this.reportReady()`.
- `FbStep` thêm `"report"`; `STEP_TIMEOUT_MS.report = 2 * 60_000`.
- Trong `pipeline()` của lượt `daily`, sau `step("predict", …)` và trước phần backtest: nếu `this.reportReady()` thì `await this.reportStep(run, signal)`.
- `reportStep` xử lý lỗi y như `apiPull()` (`fbPredict.ts:777–786`). Lỗi của bước này không làm lượt chạy thất bại, trừ khi bị dừng hoặc gặp khoá:
  - đặt `run.step = "report"`, phát `change`, `const r = await this.exec(["report"], STEP_TIMEOUT_MS.report, signal)`;
  - `signal.aborted` → ném `new Error("Đã dừng.")`;
  - `r.code === 4` → ném lỗi khoá như `apiPull`;
  - `r.code !== 0` và `obj(obj(r.json)?.error)?.code !== "usage"` → `run.reportError = \`mã ${r.code}${r.error ? \`: ${r.error}\` : ""}\`.slice(0, 300)`, rồi đi tiếp;
  - `usage` → không ghi gì, đi tiếp.
- `FbRun` thêm `reportError?: string`. Không tính vào `attentionCount()`. Không chạy `report` ở lượt `lineup`, lượt `backtest` hay khi nhập kèo.

### 7.2 `sanitizeReport` — `fbPredict.ts`

- `reload()` đọc thêm `at("report")`, chỉ khi **không** phải dữ liệu mẫu; dữ liệu mẫu → `report: null`. `FbPredictSnapshot` thêm `report: FbReport | null`.
- Kiểu, chỉ giữ những gì trang dùng:

```ts
type FbReportReason = "no_pick" | "no_odds" | "no_kickoff" | "not_started" | "no_close" | "no_line" | "no_later_price";
interface FbReport {
  generatedAt: string; minEdge: number; minBets: number | null; sharpBook: string;
  quotes: { id: string; clvBook: number | null; clvSharp: number | null; reason: FbReportReason | null }[];
  cells: { league: string; market: FbMarket; period: FbPeriod;
           clv: { n: number; book: number | null; beat: number | null; sharpN: number; sharp: number | null; sharpLow: number | null; sharpHigh: number | null } }[];
}
```

- Cả `report` là `null` khi: `schemaVersion !== 1`; `generatedAt` không phải chuỗi; `minEdge` không phải số; `sharpBook` rỗng; `quotes` hoặc `cells` không phải mảng; hoặc một dòng `cells` thiếu `clv`, hay `clv.n`/`clv.sharpN` không phải số. Lệch hợp đồng thì không hiện gì, không hiện nửa vời.
- Dòng `quotes`: bỏ dòng có `id` không khớp `ID_RE` hoặc `reason` ngoài tập trên; tối đa `MAX_QUOTES`. Dòng `cells`: bỏ dòng có giải, loại cược, hiệp ngoài phạm vi; tối đa 18. `generatedAt` qua `text(…, 20)`, `sharpBook` qua `text(…, 32)`, số qua `num`.
- **Test:**
  - Chép từ `tests/golden/report.json` của repo công cụ (chỉ đọc) các khoá đầu file, 3 dòng `quotes` (một có `reason` null, một `not_started`, một lý do khác; thiếu loại nào thì dựng tay một dòng) và 2 dòng `cells`, giữ nguyên giá trị, thành hằng `REPORT` trong test.
  - `sanitizeReport(REPORT)` giữ đúng các trường của kiểu trên; dòng có `reason: "lạ"` bị bỏ; `cells` thiếu `clv` → `null`; `schemaVersion: 2` → `null`.
  - `fakeTool` thêm tuỳ chọn `report?: boolean; reportExit?: number`. `report: true` tạo `maxwell/report.py` và ghi `REPORT` thành `report.fixture.json` trong thư mục công cụ giả; nhánh `report)` của `py` chép file đó vào `data/report.json` rồi in `{"ok": true, "command": "report"}`. `reportExit` khác 0 thì in `{"ok": false, "command": "report", "error": {"code": "<usage khi reportExit là 2, ngược lại data>", "message": "report lỗi"}}` rồi thoát mã đó.
  - Lượt hằng ngày: `report` nằm ngay sau `predict` trong `tool.calls()`; `snapshot().report` khác `null`.
  - Công cụ không có `report.py` → không gọi `report`, `report` là `null`.
  - `reportExit: 3` → `run.ok === true`, `run.reportError` chứa "report lỗi". `reportExit: 2` → `run.ok === true`, không có `reportError`.

### 7.3 Giao diện cho `report`

- Stepper (`daily`): thêm `"report"` sau `predict` khi `d.reportCmd`. `STEPS.report = "Báo cáo sổ kèo"`.
- `renderNotes`: `daily?.reportError` → ghi chú (icon `alert`) "Bước báo cáo sổ kèo lỗi (…); dự đoán vẫn dùng được". Cột `Ghi chú` của bảng lượt chạy cũng hiện nó.
- Tab Sổ kèo, chỉ khi `d.report`:
  - dòng đầu thêm: `· báo cáo lúc {generatedAt} · ngưỡng EV {minEdge}`;
  - bảng tổng hợp thêm cột "Kèo chọn đã kết toán": `picks / minBets` của dòng `ledger.summary` kèm thanh mỏng 4px (`.fb-progress > span` rộng theo tỉ lệ, tối đa 100%; `--green` khi đạt, `--accent` khi chưa). `minBets` null thì chỉ in `picks` (D4);
  - bảng tổng hợp thêm hai cột nối theo giải + loại cược + hiệp từ `report.cells`: "CLV giá nhà cái" = `clv.book` · thắng giá đóng `clv.beat` · `n`; "CLV {sharpBook}" = `clv.sharp [sharpLow; sharpHigh]` · `sharpN`. Tiêu đề lấy từ `report.sharpBook`, không viết cứng tên nhà cái;
  - danh sách kèo thêm cột **CLV** nối theo `id`: có số → `{clvBook} · {sharpBook} {clvSharp}`; không có số → lý do bằng chữ: `no_pick` "mô hình không chọn cửa", `no_odds` "không có ảnh chụp kèo", `no_kickoff` "không rõ giờ đá", `not_started` "trận chưa đá", `no_close` "chưa có giá đóng cửa", `no_line` "giá đóng cửa không có mốc này", `no_later_price` "chưa có giá mới hơn lúc vào sổ".
- Thẻ cấu hình (tab Lượt chạy): thêm "lệnh `report` có/không".
- Tài liệu: thêm vào dòng `integrations/fbPredict.ts` của `docs/architecture.md` "bước `report` khi có `maxwell/report.py`", và vào dòng `/fbpredict` của `docs/dashboard-ui.md` "cột CLV và tiến độ kèo chọn khi có `report.json`".

### Tiêu chí xong giai đoạn 4

Như giai đoạn 3 (mục 1, 3, 6, 7), cộng: `git diff -- src/dashboard/server.ts` không có gì mới so với sau giai đoạn 2.

**Sau giai đoạn 4 (CEO):** như sau giai đoạn 2 (bản sao các file cột GĐ4 ở `$SP/fb27-before-gd4/`), khởi động lại dashboard theo luật giờ đá, rồi tải lại tab.

## 8. Claude Code kiểm sau mỗi giai đoạn

0. Trước khi giao mỗi giai đoạn: đưa cho Sonnet đường dẫn `$SP`; trước GĐ2 và GĐ4 thì chép thêm các file của cột đó vào `$SP/fb27-before-gd<n>/` (giữ đường dẫn) để quay lại được.
1. Chạy lại các lệnh của tiêu chí xong; đọc `git diff` của các file trong phạm vi, đối chiếu với file này; chỗ lệch thì sửa hoặc giao lại trước khi sang giai đoạn kế.
2. Kiểm trên dashboard thật, sau khi CEO khởi động lại hoặc chỉ cần tải lại trang (sửa JS/CSS): mở `/fbpredict` bằng trình duyệt tự động (Playwright hoặc Chrome DevTools).
   - **Không** bấm "Cập nhật ngay", "Chạy backtest", "Lưu vào sổ kèo"; ở hộp xác nhận huỷ kèo luôn chọn **Huỷ bỏ**.
   - Mọi giai đoạn: trang hiện, console không lỗi.
   - GĐ2: sổ kèo hiện 50 dòng, "Xem thêm 50 kèo" tăng lên 100; ô có kèo 1xBet ghi "Bỏ" vẫn hiện dòng giá; bảng lượt chạy có cột API-Football; bấm nút huỷ kèo thì hiện hộp xác nhận; khi có ô có `evLineup` thì EV có chữ "(đã tính tin đội hình)".
   - GĐ3: đổi tab không tạo lại phần tử `#fb-list` (so tham chiếu trước/sau); ← → chuyển tab; bấm chip đổi `aria-pressed` và "Đang hiện X/Y"; "Đặt lại" hiện khi khác mặc định; trận nhóm theo ngày; ở khổ 390px không cuộn ngang và chữ ≥ 12px; mở một ô, gõ vào ô Mốc, rồi (focus vẫn ở ô đó) chạy `state.keys = {}; render()` trong console: ô vẫn giữ số, và vẽ lại khi focus rời danh sách; `Esc` đóng ô và trả focus.
   - GĐ4 (khi đã có `report.json` thật): cột CLV hiện số hoặc lý do; tiêu đề cột theo `sharpBook`.
   - Cuối GĐ3: chụp 1 ảnh khổ desktop; lưu DOM rồi chạy `npx impeccable detect --json` trên thư mục đó. Không chạy `detect <url>` (SSE làm nó treo).
3. Cuối GĐ3 và cuối GĐ4: chạy cả bộ `npx vitest run` (ngoài sandbox), báo kết quả, hỏi CEO có commit không.
4. **Không** mở một dashboard thứ hai trỏ vào cùng `FBPREDICT_DIR` để thử: bộ hẹn giờ của nó sẽ chạy bù một lượt thật (`api-pull` tốn hạn mức) và tranh khoá `data/.lock` với dashboard đang chạy.

## 9. Không làm

- Không sửa repo công cụ. Không chạy lệnh thật của công cụ (`api-pull`, `update`, `predict`, `report`…); test chỉ dùng `fakeTool`.
- Không thêm `kind: "lineup"` vào API, không thêm nút "Lấy đội hình" (D2).
- Không thêm điều kiện bỏ qua lượt lấy đội hình 25 phút trước giờ đá (D9).
- Không làm `backtest --ablation` dưới bất kỳ dạng nào (D6).
- Không làm dải ô số, chọn ngày, ô tìm đội, bản nháp biểu mẫu, lọc theo loại cược, lọc theo hiệp, bấm thang mốc để tự điền (D5).
- Không nới độ dài trường thời điểm (B6).
- Không viết cứng `minBets`, `minEdge`, số mùa, số ô hay tên nhà cái tham chiếu trong giao diện; không tự ước lượng CLV, ROI, xác suất (D4, D7).
- Không làm giai đoạn 4 trước commit C0 (D3). Không đọc `thresholds`, `calibration`, `vsSharp` của `report.json`.
- Không đổi `attentionCount()`, tin Telegram, lịch `FBPREDICT_SLOTS`, tên sự kiện SSE.
- Không commit, không push, không khởi động lại dashboard đang chạy, không đụng file ngoài phạm vi (§3).

## 10. Chỗ phải chờ CEO

- **Khởi động lại dashboard** (sau GĐ1, GĐ2, GĐ4): không làm trong khoảng từ 30 phút trước tới lúc bóng lăn của một giờ đá (giờ đá ở §2), vì có thể giết lượt lấy đội hình đang chạy. GĐ1: trước 20:30 ngày 12/12 (§4). GĐ3 chỉ cần tải lại trang.
- **C0 của Goal 9 (việc 19):** giai đoạn 4 chờ commit "C0: report contract". Nếu mục 30 khác những gì §7 dùng, Claude Code sửa §7 trước khi giao.
- **Commit:** CEO quyết sau khi cả bộ test qua.

## 11. Quan sát sau khi xong

- Cuối tuần 12–13/12, đọc `runs.json`: mỗi giờ đá trong lúc máy mở có một lượt `lineup` 25 phút trước giờ đá (cùng `kickoffs`), và một lần thử lại 10 phút trước chỉ khi còn trận chưa có đội hình chính thức; số `requests` của mỗi lượt so với `dailyReserve` 300; có `budgetExhausted` hay `unmapped` không. Ghi kết quả vào đây.
- Khi có `report.json` thật (sau Goal 9): cột CLV hiện đúng số mà `./py -m maxwell report` ghi; kèo của trận chưa đá ghi "trận chưa đá".
