# Công ty AI — 3 Goal: báo cáo sổ kèo, thử trọng số Trend Radar, viết test cho Agent_2

> Trạng thái: **Đang làm.** Chốt làm cả 3 việc ngày 2026-12-09, mục đích là dùng credit còn lại của tuần. C0 của việc 2 (Trend Radar) xong 2026-12-09 (commit `6658e64` ở repo công cụ): prompt 4.4 dán được ngay.
> File này đủ để một model nhỏ hơn làm theo. Nó gồm các quyết định đã chốt, phần Claude Code làm trước mỗi Goal (C0), prompt dán nguyên văn vào ô Goal, phần Claude Code làm sau Goal, và tiêu chí xong của từng bước.
> Cách viết prompt theo [plan-fbpredict-goals.md](plan-fbpredict-goals.md) và [plan-fbpredict-goals-api.md](plan-fbpredict-goals-api.md); 18 Goal trước viết theo khuôn này đều xong. Prompt nào còn chỗ `«…»` thì C0 phải điền trước khi dán.

## 1. Tóm tắt

| Việc | Thư mục dự án | Viết gì | Số việc | Mốc nghiệm thu chính |
|---|---|---|---|---|
| 1 — FootPredict phần 9 | `/Users/phungha/AI-agent/footpredict-maxwell` | lệnh `report`: `maxwell/closing.py`, `maxwell/report.py`, nối vào `commands.py`, README | 4 | `report_document` trên `tests/fixtures/report/` khớp `tests/golden/report.json` trong 0,0001; dòng JSON của lệnh bằng `tests/samples/report.sample.json` |
| 2 — Trend Radar phần 5 | `/Users/phungha/AI-agent/trend-radar` | lệnh `rescore`: `trendradar/rescore.py`, `rescore_cmd.py`, nối vào `__main__.py`, README | 3 | Trên 400 chủ đề thật đã đóng băng, điểm tính lại bằng cấu hình gốc khớp 400/400; `data/rescore.json` bằng `fixtures/rescore/expected.json` |
| 3 — Thí điểm test Agent_2 | `/Users/phungha/AI-agent/agent2-tests` (bản clone, **không phải** repo dashboard) | 4 file test mới cho 4 module chưa được test | 4 | `npx vitest run` xanh cả bộ; Claude Code gài lỗi thử vào mã, test mới phải bắt được (mục 5.5) |

**Thứ tự chạy: việc 2, rồi việc 3, rồi việc 1.**
- Việc 2 có dữ liệu ngay.
- Việc 1 cần sổ kèo có nhiều kèo đã kết toán và có giá đóng cửa thì bảng mốc mới có ý nghĩa. Ngày 2026-12-09 sổ có 89 kèo nhưng mới 13 kèo kết toán. 64 kèo của các trận 12/12 kết toán từ ngày 13/12, nên C0 của việc 1 làm sau ngày đó.
- Việc 3 là loại việc mới với Công ty (repo Node, không phải Python), nên chạy sau một Goal quen tay.

## 2. Điều kiện chung cho mọi Goal

1. **`agy` chạy được.** Công ty dùng `GEMINI_MODEL_STRONG` qua `agy` cho ba bước: ý tưởng, thẩm định architecture và `review_gemini`. Khi Google chặn tài khoản (`AntigravityBlocked`, xảy ra 2026-12-09), mọi lượt `agy` dừng. Trước khi dán Goal, dashboard không được còn báo chặn `agy`; cách gỡ xem [operations.md](operations.md).
2. `npm run muse:accounts` cho thấy ít nhất một tài khoản Muse dùng được.
3. Dashboard chạy bản mới nhất: đã sửa mã dashboard từ lần khởi động trước thì khởi động lại.
4. Thư mục dự án sạch git trước khi dán, nghĩa là phần C0 đã commit. Nếu không, trang duyệt kế hoạch báo đỏ "file đang sửa dở".
5. **Không bật ô tạo repo GitHub** ở cả 3 Goal.
6. Tự duyệt: **tắt** cho việc 3 (loại việc mới); việc 1 và 2 tuỳ mày.
7. Mỗi lúc chỉ một Goal. Goal sau chỉ dán khi Goal trước đã `done` và Claude Code đã soát (các mục "Sau Goal").
8. Khi duyệt kế hoạch, kiểm ba thứ: lệnh kiểm tra nền đúng như prompt, số subtask đúng, phụ thuộc đúng mục "CÁCH CHIA VIỆC". Lệch thì bấm lập lại kế hoạch.
9. Một task bị từ chối quá 3 lần vì cùng một lý do: dừng lại, đừng bấm thử lại. Báo Claude Code sửa hợp đồng hoặc prompt rồi mới đặt lại task (bài học `stale-directives-and-specs`).
10. Sau mỗi Goal, chạy `git status` ở thư mục dự án. File code còn untracked (task đôi khi chỉ commit file test) thì commit làm mốc.

## 3. Việc 1 — FootPredict phần 9: lệnh `report`

### 3.1 Vì sao, chốt gì

- **Mục đích:** việc 4 của `PLAN.md` (FbPredict T3, khoảng 21/12) cần đọc sổ kèo để chỉnh `minEdge` và `bootstrap.minBets`.
- **Sổ kèo đã có:** `ledger.summary` đã có ROI, cận dưới, cận trên và log-loss so với nhà cái theo từng ô.
- **Còn thiếu ba thứ:**
  - CLV: giá lúc vào sổ so với giá đóng cửa. Với mẫu nhỏ, CLV hội tụ nhanh hơn ROI nhiều.
  - Bảng "nếu `minEdge` = t thì kết quả ra sao", để chọn ngưỡng.
  - Hiệu chuẩn xác suất của mô hình trên các kèo đã kết toán.
- **Dữ liệu thật, đo ngày 2026-12-09:**
  - `data/ledger.json` có 89 kèo, toàn của 1xBet (13 đã kết toán, 76 đang mở).
  - `data/api/odds/` có 41 file. Mỗi file có 1–2 lượt chụp, mỗi lượt gồm ảnh chụp của cả `1xbet` lẫn `pinnacle`.
  - `takenAt` của ảnh chụp là giờ `update` do nhà cái báo (`maxwell/apiparse.py` dòng 294), không phải giờ tải.
  - Giờ bóng lăn nằm ở `api/fixtures_*.json`, trường `kickoffUtc`. Tra theo `id` của trận, tức `fixtureId` trong file odds.
  - Mỗi dòng giá có dạng `[mốc, giá cửa đầu, giá cửa sau]`; thứ tự cửa theo `types.SIDES`.
  - Ảnh chụp sát giờ đá đến từ lượt trước trận, chạy 25 phút trước giờ bóng lăn và chỉ chạy khi dashboard mở.
- **Chốt:**
  - Lệnh mới `report`, không gọi mạng.
  - Chỉ đọc `ledger.json` và `data/api/`; chỉ ghi `data/report.json`.
  - Không đổi `predict`, `advice`, sổ kèo.
  - Goal này không đụng tab. Tab FbPredict đọc `data/report.json` ở giai đoạn 4 của việc 27 ([plan-fbpredict-dashboard-fixes.md](plan-fbpredict-dashboard-fixes.md)), làm sau commit C0, theo đúng hợp đồng dưới đây.

### 3.2 Hợp đồng — Claude Code viết vào `SPEC-API.md` mục 30 ở C0

**Đầu vào và các định nghĩa**

- **Kèo được xét:** mọi kèo của `ledger.quotes` có `status` khác `void`, giữ thứ tự trong sổ.
- **Cửa chọn:** `pick` = `evaluation.pick`. Kèo không có `evaluation` hoặc có `pick` null thì không có cửa chọn. `ev` = `ev` của cửa chọn trong `evaluation.sides`.
- **Giờ bóng lăn:** lấy `kickoffUtc` của phần tử có `id` bằng `fixtureId` của file `api/odds/<matchId>.json`. Tìm trong mọi `api/fixtures_*.json`.
- **Ảnh chụp đóng cửa của nhà cái B:** trong các ảnh chụp có `book == B` và `takenAt < kickoffUtc` (so chuỗi `...Z`), lấy ảnh có `takenAt` lớn nhất. Ảnh chụp đúng giờ bóng lăn không được tính.
- **Giá tại mốc:** lấy dòng của `markets[market][period]` có `round(dòng[0], 2) == round(line, 2)`. Kết quả là dict cửa → giá, cửa thứ i theo `types.SIDES[market]`. Không có dòng nào khớp thì là `None`.

**Từng kèo**

- **`close.book`:** `{"takenAt", "prices"}` của ảnh chụp đóng cửa của chính nhà cái của kèo (`quote.book`), tại mốc của kèo.
- **`close.sharp`:** như `close.book`, nhưng của nhà cái `report.sharpBook` (`"pinnacle"`). Không có thì `null`.
- **`reason`:** xét theo đúng thứ tự dưới đây và ghi lý do đầu tiên gặp; đủ dữ liệu thì `null`.
  1. `no_pick`: không có cửa chọn.
  2. `no_odds`: không có file odds.
  3. `no_kickoff`: không tìm được giờ bóng lăn.
  4. `not_started`: `kickoffUtc` ≥ `generatedAt` của báo cáo (so chuỗi `...Z`), tức trận chưa bắt đầu lúc chạy lệnh. Khi đó `close.book`, `close.sharp`, `clvBook`, `clvSharp`, `closeLeadMin` đều `null`. Lý do: lệnh chạy lúc 08:00 ngay sau `api-pull`, nên với trận chưa đá, "ảnh chụp mới nhất trước giờ bóng lăn" chỉ là giá sáng nay, chưa phải giá đóng cửa.
  5. `no_close`: không có ảnh chụp đóng cửa của nhà cái của kèo.
  6. `no_line`: ảnh chụp đóng cửa không có mốc của kèo.
  7. `no_later_price`: ảnh chụp đóng cửa có `takenAt` ≤ `takenAt` của kèo, tức chưa có giá nào mới hơn giá lúc vào sổ.
- **`clvBook`:** giá của kèo ở cửa chọn ÷ giá đóng cửa của cùng nhà cái, cùng mốc, cùng cửa, rồi trừ 1. Có giá trị khi `reason` null.
- **`clvSharp`:** giá của kèo ở cửa chọn × q − 1, với q là phần tử của cửa chọn trong `odds.devig([giá cửa đầu, giá cửa sau])[0]` của `close.sharp`.
  - Chỉ tính khi có cửa chọn, `close.sharp` có đủ hai cửa, và `close.sharp.takenAt` lớn hơn `takenAt` của kèo.
  - Các trường hợp khác là `null`.
- **`closeLeadMin`:** số phút nguyên (làm tròn xuống) từ `close.book.takenAt` tới `kickoffUtc`; `null` khi không có `close.book`. Máy tắt thì lượt trước trận không chạy và giá đóng cửa có thể cách giờ đá nhiều tiếng; số này để T3 thấy điều đó. Ngưỡng loại bỏ (nếu cần) chốt ở T3.
- **Một dòng của mảng `quotes`:** `id, matchId, league, market, period, line, book, takenAt, status, pick, ev, profit, kickoffUtc, close {book, sharp}, clvBook, clvSharp, closeLeadMin, reason`. Trong đó `profit` là lãi của cửa chọn khi kèo đã `settled`, ngược lại `null`.

**Gộp lại**

- **`cells`:** một dòng cho mỗi (giải, loại cược, hiệp) có ít nhất một kèo được xét, theo thứ tự `LEAGUES` → `MARKETS` → `PERIODS`.
  - `picks, profit, roi, roiLow, roiHigh, logLoss` chép từ dòng cùng ô của `ledger.summarize(bản sao sâu của ledger, minBets, resamples, seed)`.
  - Thêm `clv` gồm:
    - `n`: số kèo có `clvBook`.
    - `book`: trung bình `clvBook`.
    - `beat`: tỉ lệ kèo có `clvBook` > 0.
    - `sharpN`: số kèo có `clvSharp`.
    - `sharp`: trung bình `clvSharp`.
    - `sharpLow`, `sharpHigh`: `metrics.mean_interval(các clvSharp, resamples, seed)` khi `sharpN` ≥ `report.minClv`, ngược lại `null`.
  - Trung bình hay tỉ lệ của danh sách rỗng là `null`.
- **`thresholds`:** một dòng cho mỗi t trong `report.thresholds`, xét các kèo có cửa chọn và `ev` ≥ t (so trên số chưa làm tròn).
  - `minEdge`: chính giá trị t.
  - `picks`, `settled`.
  - `profit`: tổng lãi các kèo đã kết toán.
  - `roi` = `profit / settled`, hoặc `null`.
  - `roiLow`, `roiHigh`: `mean_interval` trên lãi từng kèo khi `settled` ≥ `minBets`.
  - `clvN`, `clvSharp`: số kèo có `clvSharp` và trung bình của chúng.
- **`calibration`:** chỉ xét kèo đã kết toán và có cửa chọn.
  - Xác suất dự đoán q = `settlement.win_share` của 5 xác suất trạng thái của cửa chọn.
  - Kết quả thật = won ÷ (won + lost), với (won, lost) = `settlement.stake_fractions(state của cửa chọn)`. Kèo hoà tiền (won + lost = 0) bị bỏ.
  - Ghi `{"n"}` cộng kết quả của `metrics.calibration(q, kết quả thật)`.
- **`vsSharp`:** chỉ xét kèo đã kết toán, có giá đủ hai cửa, và có `close.sharp` mới hơn `takenAt` của kèo.
  - `n`, cộng ba log-loss tính bằng `metrics.line_log_loss` trên cửa đầu: `model` (q lấy từ `evaluation.sides[0]`), `market` (giá của kèo sau khi khử biên) và `sharp` (giá Pinnacle đóng cửa sau khi khử biên).
  - Không có kèo nào thì cả khối là `null`.

**Tài liệu, lệnh và cấu hình**

- **`data/report.json`:** `{"schemaVersion": 1, "generatedAt", "today", "minEdge", "minBets", "sharpBook", "quotes", "cells", "thresholds", "calibration", "vsSharp"}`.
  - Số làm tròn 4 chữ số khi ghi; mọi phép tính dùng số chưa làm tròn.
- **Lệnh `./py -m maxwell report`:** nhận các tuỳ chọn chung.
  - Giữ khoá `data/.lock`. Không đọc file mùa giải, không gọi mạng.
  - Không có `ledger.json` thì vẫn ghi một báo cáo rỗng và thoát 0.
  - Dòng JSON in ra: `{"ok": true, "command": "report", "quotes", "clvBook", "clvSharp", "settled", "cells"}`. Ba trường số đếm lần lượt số kèo được xét, số kèo có `clvBook`, số kèo có `clvSharp`; `settled` là số kèo đã kết toán; `cells` là số dòng của `cells`.
- **Cấu hình:** `config/model.json` thêm khối `"report": {"sharpBook": "pinnacle", "thresholds": [0, 0.02, 0.03, 0.05, 0.08], "minClv": 20}`.
- **Giao diện công khai, thêm vào bảng mục 29:**
  - `closing.py`:
    - `kickoffs(fixture_docs) → dict fixtureId → kickoffUtc`, với `fixture_docs` là kết quả của `apicache.read_fixtures`.
    - `closing_snapshot(odds_doc, book, kickoff_utc) → ảnh chụp hoặc None`.
    - `line_prices(snapshot, market, period, line) → dict cửa → giá hoặc None`.
    - `quote_close(quote, odds_doc, kickoff_utc, sharp_book, generated_at) → {"kickoffUtc", "close", "clvBook", "clvSharp", "closeLeadMin", "reason"}`, số chưa làm tròn; `generated_at` là chuỗi `...Z` dùng cho lý do `not_started`.
  - `report.py`:
    - `report_document(ledger_doc, odds_docs, kickoffs, config, today, generated_at) → dict`.
    - `odds_docs` là dict matchId → nội dung file odds; `config` là nội dung `config/model.json`; `today` là `datetime.date`.
    - Không đọc, không ghi file; không sửa `ledger_doc`.

### 3.3 C0 — Claude Code làm trước Goal

Mỗi bước có tiêu chí xong ở cuối dòng.

1. **Chờ đủ dữ liệu.** Đếm bằng một đoạn Python nhỏ trên `data/` của công cụ. Cần ≥ 40 kèo `settled`, và ≥ 20 kèo có ảnh chụp Pinnacle trước giờ bóng lăn với `takenAt` lớn hơn `takenAt` của kèo. Dự kiến đủ sau 13/12. Chưa đủ thì đợi tiếp, không hạ ngưỡng.
2. **Đóng băng `tests/fixtures/report/`** dưới dạng một thư mục dữ liệu:
   - `ledger.json` chép nguyên;
   - `api/odds/<matchId>.json` của mọi trận có trong sổ;
   - `api/fixtures_<giải>_2627.json`, lược còn các trận có trong sổ (giữ nguyên dạng phần tử).

   Xong khi: không có địa chỉ email hay đường dẫn cá nhân trong thư mục đó.
3. **Viết hợp đồng:**
   - `SPEC-API.md` mục 30, theo nội dung 3.2;
   - các dòng `closing.py`, `report.py` trong bảng mục 29;
   - `SPEC.md` mục 1 (cây thư mục) và mục 2 (dòng `report` trong bảng lệnh; tiêu đề số lệnh thành 10);
   - khối `report` trong `config/model.json`.

   Xong khi: `./py -m maxwell check` có `problems` rỗng. Nếu `store.load_config` từ chối khoá lạ thì đặt khối này ở `config/report.json` và sửa 3.2, 3.4 cho khớp.
4. **Viết bản cài độc lập** `/Users/phungha/Project/fbpredict-research/report/ref_report.py`, chỉ từ chữ của mục 30, không nhìn mã Công ty sẽ viết. Dùng nó sinh hai file:
   - `tests/golden/report.json`: chạy trên fixture với `today` = ngày đóng băng và `generatedAt` cố định;
   - `tests/samples/report.sample.json`: dòng JSON của lệnh.

   Chọn `generatedAt` cố định sao cho fixture có ít nhất một kèo `not_started`. Xong khi: tính tay 4 kèo (một kèo đủ dữ liệu, một `no_later_price`, một không có cửa chọn, một `not_started`) khớp với file.
5. **Thêm vào `tests/helpers.py`:**
   - `REPORT` (đường dẫn fixture), `REPORT_TODAY`;
   - `report_data_dir(dst)`: chép fixture thành một thư mục dữ liệu;
   - `validate_report(doc) → list lỗi`;
   - `compare_report(doc, expected, tol=0.0001) → list điểm khác`, bỏ qua `generatedAt`.
6. **Chốt hợp đồng.** Sinh lại `tests/fixtures/MANIFEST.json` bằng `/Users/phungha/Project/fbpredict-research/c0/manifest.py`. Xong khi: `./py -m unittest discover -s tests -v` xanh; commit "C0: report contract".
7. **Soát prompt 3.4 với mã thật.** Kiểm các tên và chữ ký: `ledger.summarize`, `metrics.mean_interval`, `metrics.calibration`, `metrics.line_log_loss`, `settlement.win_share`, `settlement.stake_fractions`, `odds.devig`, `apicache.read_fixtures`, `apicache.read_odds`, `store.write_json`, `store.DataLock`, và trong `commands.py`: `COMMANDS`, `HANDLERS`, `_read_ledger`, `_now_z`. Điền các chỗ `«…»`. Xong khi: prompt không còn `«`.

### 3.4 Prompt Goal 9 (dán nguyên văn)

```
FootPredict Maxwell (phần 9: báo cáo sổ kèo và giá đóng cửa). Công cụ dòng lệnh Python tính xác suất và giá hợp lý cho 3 giải (E0, D1, I1) × 3 loại cược (ah, ou_goals, ou_corners) × 2 hiệp (ht, ft). ĐÃ CÓ SẴN và đang qua toàn bộ test: 9 lệnh của SPEC.md và SPEC-API.md, toàn bộ maxwell/, phần hợp đồng (SPEC.md, SPEC-API.md, config/, tests/fixtures/ gồm tests/fixtures/report/, tests/golden/ gồm report.json, tests/samples/ gồm report.sample.json, tests/helpers.py, tests/test_contract.py, maxwell/types.py, maxwell/markets/base.py). KHÔNG làm lại, không sửa các phần đó. Goal này thêm lệnh thứ mười, report, theo SPEC-API.md mục 30: đọc ledger.json và ảnh chụp kèo trong data/api/, tính CLV (giá lúc vào sổ so với giá đóng cửa của cùng nhà cái và của Pinnacle), bảng ngưỡng minEdge, hiệu chuẩn, rồi ghi data/report.json.

CÁCH CHIA VIỆC (bắt buộc): đúng 4 subtask là 4 việc A–D dưới đây, đúng 1 epic "Báo cáo sổ kèo". Việc B phụ thuộc việc A; việc C phụ thuộc việc B; việc D phụ thuộc việc C. verifyCommands cấp trên là đúng một lệnh "./py -m unittest discover -s tests -v"; không thêm verifyCommands riêng cho subtask hay epic. requiredInputs: SPEC.md, SPEC-API.md, py, tests/helpers.py (file); config, tests/fixtures/report, tests/golden, tests/samples (dir). Chép nguyên văn dòng "Đọc" và dòng "Ghi" của từng việc vào mô tả subtask tương ứng và đặt readFiles/writeFiles đúng bằng các file đó, vì người viết code chỉ nhìn thấy những file có đường dẫn ghi trong mô tả. Mỗi subtask chỉ ghi đúng các file ở dòng "Ghi" của nó.

LUẬT CHUNG cho mọi subtask và task nghiệm thu của trưởng nhóm:
1. SPEC.md và SPEC-API.md là hợp đồng: tên lệnh, tên hàm, tham số, định nghĩa, thứ tự lý do, tên trường JSON ở mục 29–30 là bắt buộc. Chỗ nào prompt này khác hợp đồng thì theo hợp đồng và ghi vào báo cáo. Không thêm lệnh, tuỳ chọn hay tính năng ngoài việc được giao.
2. Không ai sửa, đổi tên hay xoá file hợp đồng (SPEC.md, SPEC-API.md, py, requirements.lock, config/, tests/fixtures/, tests/golden/, tests/samples/, tests/helpers.py, tests/test_contract.py, maxwell/types.py, maxwell/markets/base.py: tests/test_contract.py so mã băm từng file) và không ai sửa module hay file test đã có. Ngoại lệ: việc C sửa maxwell/commands.py; việc D sửa README.md.
3. Sửa file có sẵn (maxwell/commands.py, README.md) bằng khối PATCH: với SEARCH/REPLACE, không gõ lại cả file, không đổi phần không liên quan.
4. Các chốt tự động, vi phạm là đỏ cả bộ: mọi file .py phân tích được bằng ngữ pháp Python 3.9 (không match/case, không "type X = ...", không "def f[T]"; kiểu tuỳ chọn viết typing.Optional[...], không viết "X | None"); chỉ import thư viện chuẩn, numpy, scipy, maxwell, helpers; không đường dẫn cá nhân tuyệt đối và không chuỗi có dạng địa chỉ email trong file .py và README.md; trong maxwell/ chỉ maxwell/fetch.py được import urllib.request, http.client, socket, ssl; không import subprocess, pickle, marshal trong maxwell/; không gọi os.system, os.popen, eval, exec.
5. File test: dòng import đầu tiên là "import helpers". Thư mục dữ liệu thử luôn là thư mục tạm dựng bằng helpers.report_data_dir(đích). Test gọi dòng lệnh bằng helpers.run_cli(args, data_dir, today=helpers.REPORT_TODAY) → (mã thoát, obj, stdout, stderr). Không skip, không expectedFailure, không gọi mạng.
6. Số: tính trên số chưa làm tròn, chỉ làm tròn 4 chữ số khi ghi ra tài liệu; trung bình hay tỉ lệ của danh sách rỗng là null; khoảng tin cậy chỉ tính bằng metrics.mean_interval.
7. Lệnh duy nhất là ./py; không dùng python3.
8. Bản hướng dẫn thiết kế của mỗi subtask phải ngắn: chỉ nêu điều người viết code cần làm, không chép lại hợp đồng hay nội dung file có sẵn.
9. Task nghiệm thu của trưởng nhóm chỉ chạy lệnh kiểm tra nền và đối chiếu tiêu chí; không sửa file.

VIỆC A — maxwell/closing.py: giá đóng cửa và CLV của một kèo. Người làm đề xuất: AG-13.
Đọc: SPEC.md, SPEC-API.md, maxwell/types.py, maxwell/core/odds.py, tests/helpers.py
Ghi: maxwell/closing.py, tests/test_closing.py
- Bốn hàm công khai đúng như dòng closing.py ở SPEC-API.md mục 29: kickoffs, closing_snapshot, line_prices, quote_close. Không đọc, không ghi file: người gọi truyền dữ liệu vào.
- tests/test_closing.py: (1) ca dựng tay cho từng lý do no_pick, no_odds, no_kickoff, not_started, no_close, no_line, no_later_price và ca đủ dữ liệu; trận có kickoffUtc đúng bằng generated_at là not_started; closeLeadMin đúng số phút và null khi không có close.book; (2) ảnh chụp có takenAt đúng bằng giờ bóng lăn không được tính; hai ảnh chụp trước giờ bóng lăn thì lấy ảnh mới hơn; ảnh chụp của nhà cái khác bị bỏ qua; (3) mốc -0.25 khớp dòng ghi -0.25000000001; mốc không có trong ảnh chụp → no_line; (4) clvSharp tính bằng odds.devig và là null khi ảnh chụp Pinnacle không mới hơn takenAt của kèo; (5) trên dữ liệu thật: nạp helpers.REPORT, với mọi phần tử của helpers.golden("report.json")["quotes"], quote_close (generated_at = helpers.golden("report.json")["generatedAt"]) cho đúng close, clvBook, clvSharp, closeLeadMin, reason (số sai số 0.0001).

VIỆC B — maxwell/report.py: tài liệu báo cáo. Phụ thuộc việc A. Người làm đề xuất: AG-04.
Đọc: SPEC.md, SPEC-API.md, maxwell/closing.py, maxwell/ledger.py, maxwell/core/metrics.py, maxwell/core/settlement.py, maxwell/core/odds.py, tests/helpers.py
Ghi: maxwell/report.py, tests/test_report.py
- report_document(ledger_doc, odds_docs, kickoffs, config, today, generated_at) đúng SPEC-API.md mục 30. ledger.summarize chạy trên bản sao sâu; ledger_doc đầu vào không được đổi.
- tests/test_report.py: (1) nạp helpers.REPORT (ledger.json, các file api/odds/, closing.kickoffs của apicache.read_fixtures(helpers.REPORT)), gọi report_document với today = helpers.REPORT_TODAY và generated_at = helpers.golden("report.json")["generatedAt"]: helpers.validate_report(doc) rỗng và helpers.compare_report(doc, helpers.golden("report.json")) rỗng; (2) sổ rỗng → quotes [], cells [], thresholds đủ «số ngưỡng» dòng với picks 0, calibration n 0, vsSharp null; (3) kèo void bị bỏ ở mọi phần; (4) ngưỡng tính cả kèo có ev đúng bằng t; (5) calibration bỏ kèo hoà tiền; (6) ô có dưới minClv kèo clvSharp → sharpLow, sharpHigh null; (7) json.dumps(ledger_doc, sort_keys=True) trước và sau lời gọi bằng nhau.

VIỆC C — Lệnh report. Phụ thuộc việc B. Người làm đề xuất: AG-13.
Đọc: SPEC.md, SPEC-API.md, maxwell/commands.py, maxwell/report.py, maxwell/closing.py, maxwell/apicache.py, maxwell/store.py, tests/helpers.py, tests/samples/report.sample.json
Ghi: maxwell/commands.py, tests/test_report_cli.py
- Sửa maxwell/commands.py bằng PATCH, đúng 3 chỗ; không đổi hành vi nào khác, mọi test đã có phải vẫn qua nguyên trạng:
  (a) COMMANDS thêm "report"; HANDLERS thêm "report": _cmd_report; lệnh report chỉ nhận các tuỳ chọn chung.
  (b) _cmd_report(args, cfg): trong "with store.DataLock(args.data_dir, "report")": đọc sổ bằng _read_ledger; odds_docs = {matchId: apicache.read_odds(args.data_dir, matchId)} cho mọi matchId của kèo trong sổ, bỏ giá trị None; kickoffs = closing.kickoffs(apicache.read_fixtures(args.data_dir)); doc = report.report_document(sổ, odds_docs, kickoffs, cfg["model"], args.today, _now_z()); store.write_json(os.path.join(args.data_dir, "report.json"), doc); trả (0, dòng JSON theo mục 30).
  (c) Dòng mô tả đầu file đổi "Chín lệnh" thành "Mười lệnh"; thêm import closing, report.
- tests/test_report_cli.py: (1) report trên helpers.report_data_dir: thoát 0, đúng một dòng JSON, obj bằng helpers.sample("report.sample.json") ở mọi khoá; data/report.json qua helpers.validate_report và helpers.compare_report với helpers.golden("report.json"); (2) ledger.json và mọi file dưới api/ không đổi từng byte; (3) chạy lần hai cho report.json giống lần một trừ generatedAt; (4) thư mục dữ liệu trống → thoát 0, quotes 0, có report.json; (5) .lock của tiến trình đang sống → thoát 4; (6) report --offline x → thoát 2, error.code "usage"; (7) sau report, status vẫn thoát 0.

VIỆC D — Cập nhật README.md. Phụ thuộc việc C. Người làm đề xuất: AG-09.
Đọc: README.md, SPEC-API.md, maxwell/commands.py, tests/samples/report.sample.json
Ghi: README.md
- Dùng PATCH; giữ nguyên các mục đã có. Tiếng Việt, cùng giọng văn với phần đã có.
- Đổi tiêu đề "Chín lệnh" thành "Mười lệnh"; thêm mục con "report": cách gọi, đọc gì, ghi gì, dòng JSON mẫu lấy từ tests/samples/report.sample.json và ý nghĩa từng trường.
- Thêm mục "Đọc báo cáo sổ kèo": CLV là gì và vì sao nó cho tín hiệu sớm hơn ROI khi mới có ít kèo; clvBook và clvSharp khác nhau thế nào; bảng thresholds dùng để chọn minEdge ra sao; hiệu chuẩn và vsSharp; sáu mã reason. Nêu rõ báo cáo chỉ mô tả các kèo đã qua, không hứa lợi nhuận.
- Không ghi đường dẫn cá nhân tuyệt đối, không ghi chuỗi có dạng địa chỉ email (tests/test_contract.py quét README.md).

NGHIỆM THU:
- "./py -m unittest discover -s tests -v" qua toàn bộ trong dưới 8 phút, gồm mọi test đã có không bị sửa; không test nào bị skip.
- tests/test_closing.py và tests/test_report.py khớp bảng mốc tests/golden/report.json trong sai số 0.0001.
- tests/test_report_cli.py: các ca (1)–(7) qua.
- README.md có mục report và "Đọc báo cáo sổ kèo".
- Ngoài maxwell/closing.py, maxwell/report.py, maxwell/commands.py, tests/test_closing.py, tests/test_report.py, tests/test_report_cli.py, README.md, không file nào được tạo hay sửa.
```

### 3.5 Sau Goal — Claude Code

1. Chạy cả bộ test. Đọc `closing.py`, `report.py`, đoạn sửa ở `commands.py`.
2. Chạy `./py -m maxwell report` trên `data/` thật của công cụ, rồi so `report.json` với `ref_report.py` chạy trên cùng dữ liệu. Xong khi: khớp trong 0,0001.
3. Gửi mày bảng tóm tắt: CLV theo ô, bảng ngưỡng, hiệu chuẩn.
4. Ghi vào `plan-fbpredict.md` (mục 8, dòng T3) rằng T3 đọc `report.json`. Sửa dòng việc 4 của `PLAN.md`.
5. Không làm: đưa báo cáo lên tab `/fbpredict`, đổi `advice`. Mày muốn thì mở việc riêng.

## 4. Việc 2 — Trend Radar phần 5: lệnh `rescore`

### 4.1 Vì sao, chốt gì

- **Mục đích:** bước C3 của việc 1 trong `PLAN.md` chờ "chỉnh trọng số sau khi xem số đo". Hiện chỉ đoán được, chưa có cách xem một bộ trọng số khác làm thay đổi top chủ đề thế nào.
- **Số đo 2026-12-09** (runId `20261209T023822Z`): 3.426 chủ đề, 800 chủ đề đã phân loại, 2.915 chủ đề (85%) chỉ có một nguồn.
- **Tính lại được chính xác.** Đặt `now` = `generatedAt` của `topics.json`:
  - recency, breadth, audience, penalty tính lại từ trường của chủ đề bằng các hàm có sẵn trong `trendradar/score.py`;
  - velocity = `scoreParts.velocity` ÷ trọng số velocity đã chuẩn hoá của cấu hình gốc. Velocity không tính lại được, vì nó cần chủ đề của lần chạy trước.

  Đo 2026-12-09: cách này cho lại đúng điểm đang lưu ở cả 3.426/3.426 chủ đề.
- **Chốt:**
  - Lệnh `rescore` chỉ đọc `topics.json` và cấu hình, không gọi mạng, chỉ ghi `data/rescore.json`.
  - Các phương án thử nằm ở `config/rescore.json`.
  - Mày chọn phương án; Claude Code sửa `config/scoring.json` ở repo công cụ.
  - Không đổi `cluster`, `apply`, `score.py`.

### 4.2 Hợp đồng — Claude Code viết vào `SPEC.md` mục 10 ở C0

**Lệnh và đầu vào**

- **Lệnh:** `python3 -m trendradar rescore [--data-dir DIR] [--scoring FILE] [--candidates FILE] [--top N]`.
  - `--scoring` mặc định `config/scoring.json` (cấu hình gốc).
  - `--candidates` mặc định `config/rescore.json`.
  - `N` mặc định 20, phải trong 1..200.
  - Tuỳ chọn sai, cấu hình sai hay file phương án sai → thoát 2. Không có hoặc không đọc được `data/topics.json` → thoát 3.
- **File phương án:** `{"schemaVersion": 1, "candidates": [{"name", "scoring"}]}`.
  - Có 1–8 phương án. `name` khớp `[a-z0-9-]{1,32}` và không trùng nhau.
  - `scoring` là một phần của `scoring.json`, được ghép sâu lên cấu hình gốc (`weights` và `classify` ghép theo từng khoá).
  - Kết quả ghép phải qua `validate_scoring_config`; khoá không có trong cấu hình gốc thì phương án sai.

**Cách tính**

- **Hệ số của một chủ đề:**
  - `recency` = `recency_factor(publishedAt mới nhất của items, hoặc lastSeenAt nếu không có, generatedAt, recencyHalfLifeHours)`.
  - `breadth` = `breadth_factor(số sources, breadthCap)`.
  - `velocity` = `scoreParts.velocity` ÷ trọng số velocity đã chuẩn hoá (thang 100) của cấu hình gốc, kẹp vào 0..1. Khi trọng số velocity của cấu hình gốc bằng 0 thì velocity = 0 và thêm cảnh báo `velocity_unknown`.
  - `audience` = `audience_factor(audienceFit, unclassifiedAudienceFit)`.
  - Hệ số phạt = `singleSourceFactor` khi chủ đề có ≤ 1 nguồn, ngược lại 1.
- **Điểm:** đúng như `score_topic`. Trọng số chuẩn hoá thang 100; mỗi phần là `_floor2(W·hệ số)`; tổng `round(…, 2)`; nhân hệ số phạt; `_floor2`.
- **Thứ hạng:** sắp giảm dần theo điểm, bằng điểm thì theo `id`.
- **`reproduced`:** số chủ đề có điểm tính lại bằng cấu hình gốc lệch `score` đang lưu không quá 0,01. `total` là tổng số chủ đề.

**Kết quả của mỗi phương án**

- Dòng đầu luôn là `"goc"`: cấu hình gốc không đổi.
- `name`.
- `top`: N dòng, mỗi dòng `{rank, id, title, score, baseRank, sources, category, audienceFit, classified, sensitive}`. `sources` là số nguồn; `baseRank` là thứ hạng theo cấu hình gốc.
- `overlap`: số id chung giữa top N của phương án và top N của gốc, chia N.
- `entered`, `left`: id vào và ra khỏi top N, theo thứ hạng.
- Tỉ lệ trong top N: `singleSource`, `classified`, `sensitive`.
- `meanAudienceFit`: trung bình trên các chủ đề đã phân loại trong top N, `null` nếu không có chủ đề nào.
- `categories`: số chủ đề theo nhóm, khoá sắp chữ cái.
- `medianAgeHours`: trung vị số giờ từ publishedAt mới nhất tới `generatedAt`, làm tròn 1 chữ số.
- `queueOverlap`: tỉ lệ trùng giữa hàng phân loại kế tiếp của phương án và của gốc.
  - Hàng phân loại kế tiếp là `maxTopicsPerBatch × maxBatchesPerRun` chủ đề được chọn theo đúng quy tắc của `classify_request.py`, nhưng với điểm của phương án.
  - C0 ghi quy tắc đó vào mục 10.

**Đầu ra**

- **`data/rescore.json`:** `{"schemaVersion": 1, "generatedAt", "runId", "topicsAt", "top", "reproduced", "total", "warnings", "candidates"}`.
  - `topicsAt` = `generatedAt` của `topics.json`.
  - Ghi nguyên tử; tỉ lệ làm tròn 4 chữ số.
  - Không giữ khoá, vì lệnh chỉ đọc dữ liệu và ghi một file riêng.
- **Dòng JSON in ra:** theo kiểu của lệnh `status`, gồm `runId`, `candidates` (số phương án kể cả `goc`), `top`, `reproduced`, `total`, `warnings`.
- Bản chính thức là `SPEC.md` mục 10 của công cụ (commit `6658e64`). Có thêm `queueSize`, và đặt chữ ký `topic_factors(topic, base_cfg, cfg, now)`.

### 4.3 C0 — Claude Code làm trước Goal (xong 2026-12-09, kết quả ở mục 7)

1. **Đóng băng `fixtures/rescore/`:**
   - `topics.json`: 400 chủ đề lấy từ `data/topics.json` hiện tại. Lấy top 200 theo điểm, cộng 200 chủ đề có `id` nhỏ nhất trong phần còn lại, để có đủ loại: đã và chưa phân loại, một và nhiều nguồn. Giữ nguyên `runId` và `generatedAt`.
   - `scoring.json`: bản chép `config/scoring.json` hiện tại. Nhờ vậy test không vỡ khi mày đổi trọng số sau này.
   - `candidates.json`: 4 phương án ở bước 2.

   Xong khi: không có địa chỉ email hay đường dẫn cá nhân; điểm tính lại khớp 400/400.
2. **Viết `config/rescore.json`** gồm 4 phương án đề xuất; mày sửa được:

   | Tên | Thay đổi |
   |---|---|
   | `mot-nguon-nang` | `singleSourceFactor` 0,5 |
   | `khan-gia` | weights 30 / 20 / 15 / 35 |
   | `tuoi-moi` | `recencyHalfLifeHours` 8 |
   | `rong` | weights 30 / 35 / 10 / 25 |

   Thứ tự trọng số là recency / breadth / velocity / audience.
3. **Viết bản cài độc lập** `/Users/phungha/Project/trend-radar-research/rescore/ref.py`, chỉ từ chữ của mục 10. Dùng nó sinh `fixtures/rescore/expected.json`: nội dung `data/rescore.json` khi chạy trên fixture với `--top 20`.
4. **Sửa `SPEC.md`:** bảng mục 2 thêm phần 5 và lệnh `rescore`; thêm mục 10 theo 4.2. Đọc `classify_request.py` để ghi đúng quy tắc chọn hàng phân loại. Kiểm tên hàm ghi file nguyên tử trong `trendradar/store.py` và điền vào prompt.
5. **Chốt hợp đồng.** Xong khi:
   - `python3 -m unittest discover -s tests -v` xanh, gồm `test_integration_e1.py` (`config/`, `fixtures/` y nguyên trong lúc chạy test) và các test quét bảo mật;
   - đã commit "C0: rescore contract".

### 4.4 Prompt Goal (dán nguyên văn)

```
Trend Radar (phần 5: lệnh rescore — thử bộ trọng số điểm trên chủ đề đã lưu). Dự án Python 3.9 chỉ dùng thư viện chuẩn, ĐÃ CÓ SẴN và đang qua toàn bộ test: 5 lệnh check, collect, cluster, apply, status của SPEC.md; gói trendradar/ (score.py có recency_factor, breadth_factor, audience_factor, _normalised_weights, _floor2; scoring_config.py có validate_scoring_config); config/ gồm config/rescore.json; fixtures/ gồm fixtures/rescore/ (topics.json 400 chủ đề thật, scoring.json, candidates.json, expected.json). KHÔNG làm lại, không sửa các phần đó. Goal này thêm lệnh thứ sáu, rescore, theo SPEC.md mục 10: tính lại điểm các chủ đề của data/topics.json theo vài phương án trọng số và cho biết top N của từng phương án khác cấu hình hiện tại ở đâu. Lệnh chỉ đọc, không gọi mạng, chỉ ghi data/rescore.json.

CÁCH CHIA VIỆC (bắt buộc): đúng 3 subtask là 3 việc A–C dưới đây, đúng 1 epic "Thử trọng số". Việc B phụ thuộc việc A; việc C phụ thuộc việc B. verifyCommands cấp trên là đúng một lệnh "python3 -m unittest discover -s tests -v"; không thêm verifyCommands riêng cho subtask hay epic. requiredInputs: SPEC.md (file); config, fixtures/rescore (dir). Chép nguyên văn dòng "Đọc" và dòng "Ghi" của từng việc vào mô tả subtask tương ứng và đặt readFiles/writeFiles đúng bằng các file đó. Mỗi subtask chỉ ghi đúng các file ở dòng "Ghi" của nó.

LUẬT CHUNG cho mọi subtask và task nghiệm thu của trưởng nhóm:
1. SPEC.md là hợp đồng: mục 10 định nghĩa lệnh rescore, tuỳ chọn, mã thoát, hệ số, công thức, các trường của data/rescore.json. Chỗ nào prompt này khác SPEC.md thì theo SPEC.md và ghi vào báo cáo. Không thêm tuỳ chọn hay tính năng ngoài việc được giao.
2. Không ai sửa SPEC.md, config/, fixtures/, file test đã có hay module đã có trong trendradar/. Ngoại lệ: việc B sửa trendradar/__main__.py; việc C sửa README.md; cả hai bằng khối PATCH (SEARCH/REPLACE), không gõ lại cả file, không đổi phần không liên quan.
3. Không chép lại công thức điểm: gọi recency_factor, breadth_factor, audience_factor, _normalised_weights, _floor2 của trendradar/score.py và validate_scoring_config của trendradar/scoring_config.py.
4. Test gọi công cụ bằng subprocess.run([sys.executable, "-m", "trendradar", ...], cwd=<thư mục gốc dự án>, capture_output=True, text=True, timeout=120) và LUÔN truyền --data-dir trỏ vào thư mục tạm (tempfile); topics.json thử được chép từ fixtures/rescore/ vào thư mục tạm lúc chạy. Không gọi mạng, không time.sleep.
5. Bộ test hiện có tự kiểm cả file mới; vi phạm là đỏ cả bộ: tests/test_integration_e1.py chạy lại toàn bộ test trong tiến trình con cấm mạng, cấm time.sleep từ 1 giây trở lên, và config/, fixtures/, data/ ở gốc dự án phải y nguyên từng byte; tests/test_security_contract.py quét mọi file .py, .json, .xml, .txt, .md trong trendradar/ và tests/: cấm đường dẫn cá nhân tuyệt đối, địa chỉ email, chuỗi trông như khoá hay mật khẩu, nên KHÔNG chép file của fixtures/ vào tests/; chỉ import thư viện chuẩn của Python 3.9 và trendradar; không match/case, không viết kiểu "X | Y" (dùng typing.Optional).
6. Lệnh là python3 (Python 3.9).
7. Bản hướng dẫn thiết kế của mỗi subtask phải ngắn: chỉ nêu điều người viết code cần làm, không chép lại hợp đồng hay nội dung file có sẵn.
8. Task nghiệm thu của trưởng nhóm chỉ chạy lệnh kiểm tra nền và đối chiếu tiêu chí; không sửa file.

VIỆC A — trendradar/rescore.py: tính lại điểm và so phương án. Người làm đề xuất: AG-04.
Đọc: SPEC.md, trendradar/score.py, trendradar/scoring_config.py, trendradar/classify_request.py
Ghi: trendradar/rescore.py, tests/test_rescore.py
- Hàm thuần đúng như SPEC.md mục 10.5: merge_scoring(base, partial), topic_factors(topic, base_cfg, cfg, now), score_with(factors, cfg), compare(doc, base_cfg, candidates, top). base_cfg là kết quả của load_scoring_config. Không đọc, không ghi file, không đọc đồng hồ.
- tests/test_rescore.py: (1) đọc fixtures/rescore/topics.json, scoring.json, candidates.json, expected.json (chỉ đọc); compare(..., top=20) bằng expected.json ở các khoá reproduced, total, warnings, candidates (điểm so tuyệt đối; tỉ lệ sai số 0.0001); reproduced == total == 400; (2) chủ đề một nguồn bị nhân singleSourceFactor, hai nguồn thì không; (3) chủ đề chưa phân loại dùng unclassifiedAudienceFit; (4) velocity lấy từ scoreParts chia trọng số chuẩn hoá của cấu hình gốc (kể cả khi phương án đổi trọng số velocity) và được kẹp 0..1; cấu hình gốc có trọng số velocity 0 → velocity 0 và warnings có "velocity_unknown"; (5) merge_scoring chỉ đổi khoá được nêu, ghép sâu weights và classify; khoá lạ ở gốc, trong weights hay trong classify, trọng số âm → ValueError; compare với tên trùng, tên "goc", 9 phương án → ValueError; (6) hai chủ đề bằng điểm thì sắp theo id; (7) doc đầu vào không đổi sau lời gọi (so json.dumps trước và sau).

VIỆC B — Lệnh rescore. Phụ thuộc việc A. Người làm đề xuất: AG-13.
Đọc: SPEC.md, trendradar/__main__.py, trendradar/status_cmd.py, trendradar/rescore.py, trendradar/store.py
Ghi: trendradar/rescore_cmd.py, trendradar/__main__.py, tests/test_rescore_cli.py
- rescore_cmd.main(argv) → mã thoát, theo SPEC.md mục 10: tuỳ chọn --data-dir, --scoring, --candidates, --top; đọc data/topics.json; gọi rescore.compare; ghi data/rescore.json bằng store.atomic_write_json; in đúng một dòng JSON gọn như lệnh status (json.dumps với ensure_ascii=True, separators=(",", ":")): {"runId", "candidates", "top", "reproduced", "total", "warnings"}. Cấu hình gốc đọc bằng load_scoring_config(--scoring). ValueError của cấu hình hay phương án → thoát 2 kèm một dòng lỗi ra stderr.
- PATCH trendradar/__main__.py: thêm rescore vào metavar của subparsers, thêm sub.add_parser("rescore", help=...) và nhánh chuyển sang rescore_cmd.main(raw_args[1:]) giống cách lệnh status đang làm. Không đổi gì khác.
- tests/test_rescore_cli.py: (1) thư mục tạm có topics.json chép từ fixtures/rescore/topics.json; chạy rescore --scoring fixtures/rescore/scoring.json --candidates fixtures/rescore/candidates.json --top 20: thoát 0, đúng một dòng JSON; data/rescore.json bằng fixtures/rescore/expected.json trừ generatedAt; (2) topics.json không đổi từng byte; thư mục dữ liệu chỉ có thêm rescore.json, không có file tạm; (3) --top 0, --top 201, --top abc → thoát 2; (4) file phương án có tên trùng, tên "goc", 9 phương án, tên có chữ hoa, schemaVersion 2, khoá lạ trong weights, trọng số âm, file không phải JSON → thoát 2; (5) không có topics.json → thoát 3; topics.json là chữ rác → thoát 3; (6) chạy hai lần cho cùng nội dung trừ generatedAt; (7) "python3 -m trendradar --help" thoát 0 và có chữ rescore; check vẫn thoát 0.

VIỆC C — Cập nhật README.md. Phụ thuộc việc B. Người làm đề xuất: AG-09.
Đọc: README.md, SPEC.md, trendradar/rescore_cmd.py, config/rescore.json
Ghi: README.md
- Dùng PATCH; giữ nguyên các mục đã có. Tiếng Việt, cùng giọng văn với phần đã có.
- Thêm mục "Thử trọng số điểm (rescore)": dùng khi nào; cách gọi và bốn tuỳ chọn; dạng config/rescore.json (ví dụ chép từ file thật); cách đọc kết quả: reproduced và total phải bằng nhau (không bằng nghĩa là topics.json được chấm bằng một cấu hình khác --scoring), overlap, entered, left, singleSource, classified, meanAudienceFit, queueOverlap; quy trình: chạy rescore → chọn phương án → sửa config/scoring.json → lượt chạy kế tiếp dùng trọng số mới.
- Không ghi đường dẫn cá nhân tuyệt đối, không ghi chuỗi có dạng địa chỉ email.

NGHIỆM THU:
- "python3 -m unittest discover -s tests -v" qua toàn bộ, gồm mọi test đã có không bị sửa; không thêm test nào bị skip (bộ hiện có đúng 1 test tự skip là test_runs_under_python39, giữ nguyên).
- tests/test_rescore.py: compare khớp fixtures/rescore/expected.json; reproduced == total == 400.
- tests/test_rescore_cli.py: các ca (1)–(7) qua.
- README.md có mục "Thử trọng số điểm (rescore)".
- Ngoài trendradar/rescore.py, trendradar/rescore_cmd.py, trendradar/__main__.py, tests/test_rescore.py, tests/test_rescore_cli.py, README.md, không file nào được tạo hay sửa.
```

### 4.5 Sau Goal — Claude Code

1. Chạy cả bộ test, rồi chạy `rescore` trên `data/` thật. Xong khi: `reproduced == total`.
2. Gửi mày bảng 5 dòng (`goc` và 4 phương án): overlap, tỉ lệ một nguồn, tỉ lệ đã phân loại, `meanAudienceFit`, `queueOverlap`, cộng 5 chủ đề vào và 5 chủ đề ra của mỗi phương án.
3. **Chờ mày chọn phương án** (có thể trộn hai phương án). Sau đó Claude Code sửa `config/scoring.json` của công cụ, commit ở repo công cụ, và ghi số đo vào [plan-trend-radar-workflow.md](plan-trend-radar-workflow.md).
4. Phần chỉnh trọng số của bước C3 (việc 1 ở `PLAN.md`) xong. Dòng việc 1 chỉ còn những gì chưa làm.

## 5. Việc 3 — Thí điểm: Công ty AI viết test cho Agent_2

### 5.1 Vì sao, chốt gì

- **Mục đích:** Công ty AI chưa từng làm việc trên repo dashboard (TypeScript, vitest, nhiều file lớn). Thí điểm nhỏ này chỉ thêm 4 file test, để biết ba điều:
  - Công ty có đính kèm, kiểm tra trong bản sao và chạy vitest được trên repo này không;
  - nó tốn bao nhiêu lượt;
  - test nó viết có bắt được lỗi thật không.

  Kết quả quyết định có giao việc lớn hơn trong repo này hay không.
- **Không trỏ Goal vào chính `/Users/phungha/Agent_2`:**
  - `validateProjectDir` từ chối thư mục chứa dashboard (`src/orchestrator/planner.ts` dòng 197–199);
  - ghi, commit hay hoàn tác trên repo đang chạy dashboard là rủi ro;
  - repo đang có thay đổi chưa commit.

  Thay vào đó dùng bản clone `/Users/phungha/AI-agent/agent2-tests`, nhánh `company/test-pilot`, đã bỏ remote `origin`. Bản clone chỉ có mã đã commit.
- **Bốn module đích.** Đo 2026-12-09 bằng cách dò tên hàm export trong `test/`: không test nào gọi các hàm dưới đây.
  - `src/integrations/trendSlots.ts`: mốc giờ của Xu hướng.
  - `src/verify/fileChecks.ts`: các hàm kiểm file của Công ty AI, gồm `isDocOnlyFile`, `docLinkProblems`, `mapLimited`, `checkFiles`, `checkWrittenFiles`, `formatFileProblems`. `test/fileChecks.test.ts` đã có, nhưng chỉ thử hai hàm khác.
  - `src/orchestrator/projectMemory.ts`: sổ dự án giữa các Goal.
  - `src/integrations/video/brief.ts`: `assertPublicUrl` (chặn truy cập địa chỉ nội bộ), `htmlText`, `linksIn`, `parseAudience`, `parseHook`.
- **Lệnh kiểm tra nền chạy trong một shell** (`/bin/sh -c`, `src/verify/sandbox.ts`). Bản sao kiểm tra ở `data/workspaces/` không chép `node_modules` (`DEFAULT_SYNC_EXCLUDE`) nhưng giữ nó giữa các lần, nên lệnh nền tự cài khi thiếu. `.env` không bật `VERIFY_SANDBOX`, nên `npm ci` ghi được vào `~/.npm`.

### 5.2 C0 — Claude Code làm trước Goal

1. **Tạo bản clone:**
   - `git clone /Users/phungha/Agent_2 /Users/phungha/AI-agent/agent2-tests`
   - `git -C /Users/phungha/AI-agent/agent2-tests checkout -b company/test-pilot`
   - `git -C /Users/phungha/AI-agent/agent2-tests remote remove origin`
2. **Thử cả bộ test trong bản clone.** Chạy `npm ci`, rồi `npx vitest run` ngoài sandbox. Xong khi: xanh. Ghi số test và thời gian chạy vào mục 7.
   - Test nào đỏ chỉ vì thiếu file chưa commit hoặc file ngoài repo: ghi lại, và đổi lệnh nền thành `npx vitest run` kèm `--exclude` cho đúng các file đó.
3. **Giả lập bản sao kiểm tra.** Dùng `rsync -a --delete --exclude node_modules --exclude .git <clone>/ <scratchpad>/shadow/`, rồi chạy nguyên lệnh nền trong đó:

   `[ -e node_modules ] || npm ci --no-audit --no-fund --loglevel=error; npx vitest run --retry=2`

   Xong khi: xanh. Ghi thời gian lần đầu (có cài) và lần hai.
   - Quá giới hạn thời gian lệnh kiểm tra của Công ty thì đổi phần sau dấu `;` thành `npx vitest run test/trendSlotsTime.test.ts test/fileChecksDocs.test.ts test/projectMemoryLedger.test.ts test/briefSafety.test.ts`. Khi đó Claude Code tự chạy cả bộ sau Goal.
4. **Kiểm 4 module đích** trong bản clone còn đúng như prompt 5.3: tên hàm, câu báo lỗi, `LEDGER_DIR` tính lúc import.
5. **Đặt lệnh nền đã thử vào prompt 5.3** và cập nhật mục 7.

### 5.3 Prompt Goal (dán nguyên văn; ô thư mục dự án: `/Users/phungha/AI-agent/agent2-tests`)

```
Agent_2 — thí điểm: viết thêm 4 file test cho mã ĐÃ CÓ SẴN, không sửa mã. Thư mục dự án là một dashboard Node 22 + TypeScript (ESM, module NodeNext, chạy bằng tsx), test bằng vitest trong thư mục test/ (hơn 800 test đang qua). Goal này CHỈ thêm 4 file test mới cho các hàm chưa có test của 4 module dưới đây. Không đổi hành vi nào, không sửa file nào đã có.

CÁCH CHIA VIỆC (bắt buộc): đúng 4 subtask là 4 việc A–D dưới đây, đúng 1 epic "Test bổ sung". Không subtask nào phụ thuộc subtask khác (dependsOn rỗng). verifyCommands cấp trên là đúng một lệnh "[ -e node_modules ] || npm ci --no-audit --no-fund --loglevel=error; npx vitest run --retry=2"; không thêm verifyCommands riêng cho subtask hay epic. requiredInputs: package.json, package-lock.json (file); src, test (dir). Chép nguyên văn dòng "Đọc" và dòng "Ghi" của từng việc vào mô tả subtask tương ứng và đặt readFiles/writeFiles đúng bằng các file đó, vì người viết code chỉ nhìn thấy những file có đường dẫn ghi trong mô tả. Mỗi subtask chỉ ghi đúng một file ở dòng "Ghi" của nó.

LUẬT CHUNG cho mọi subtask và task nghiệm thu của trưởng nhóm:
1. Chỉ tạo đúng file test mới ở dòng "Ghi". Không sửa, đổi tên hay xoá bất kỳ file nào khác (src/, các file đã có trong test/, package.json, package-lock.json, tsconfig.json, tài liệu). Thấy hành vi có vẻ sai: KHÔNG sửa src/, KHÔNG viết test khẳng định hành vi sai; bỏ ca đó và ghi vào báo cáo một dòng "NGHI LỖI: <file>:<dòng> — <mô tả>".
2. Viết test bằng vitest: import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest" (chỉ lấy hàm cần dùng); import mã bằng đường dẫn tương đối có đuôi .js, ví dụ import { lastSlot } from "../src/integrations/trendSlots.js". Tên test, tên biến, comment bằng tiếng Anh; comment chỉ khi cần giải thích lý do. Không dùng .skip, .only, .todo, test.fails.
3. Không gọi mạng, không mở cổng, không tự chạy tiến trình con, không đọc thư mục chủ hay file .env. Thư mục tạm: await mkdtemp(path.join(os.tmpdir(), "<tên>-")), xoá bằng rm(dir, { recursive: true, force: true }) trong afterEach hoặc afterAll.
4. Không phụ thuộc giờ máy hay múi giờ của máy: dùng mốc cố định dựng bằng Date.UTC(...). Cần "bây giờ" thì vi.useFakeTimers() và vi.setSystemTime(...), trả lại bằng vi.useRealTimers() trong afterEach.
5. Module tính đường dẫn data/ từ process.cwd() lúc được import (src/orchestrator/projectMemory.ts có LEDGER_DIR như vậy): trong beforeAll, process.chdir(thư mục tạm) TRƯỚC, rồi vi.resetModules() và import() động module đó; afterAll trả lại process.chdir(thư mục cũ).
6. Mỗi hàm trong danh sách của việc có ít nhất 2 ca, trong đó ít nhất 1 ca biên (rỗng, sai dạng, đúng ranh giới). Kiểm giá trị cụ thể bằng toBe, toEqual, toThrow(chuỗi hoặc regex), không chỉ toBeDefined hay toBeTruthy. Mỗi file chạy dưới 10 giây.
7. Bản hướng dẫn thiết kế của mỗi subtask phải ngắn: liệt kê các ca sẽ viết, không chép lại mã nguồn.
8. Task nghiệm thu của trưởng nhóm chỉ chạy lệnh kiểm tra nền và đối chiếu tiêu chí; không sửa file.

VIỆC A — Test mốc giờ của Xu hướng. Người làm đề xuất: AG-07.
Đọc: /Users/phungha/AI-agent/agent2-tests/src/integrations/trendSlots.ts
Ghi: test/trendSlotsTime.test.ts
- Hàm: parseSlots, formatSlot, dayStart, slotTimes, nextSlot, lastSlot, longestGapMs.
- Ca bắt buộc: parseSlots(undefined) và parseSlots("  ") cho [540, 1260]; tham số fallback "06:30" khi chuỗi rỗng cho [390]; "off", "OFF", "none", "0" cho []; "21:00, 9:05,21:00" cho [545, 1260]; "24:00", "9:60", "9h", "09:00,,21:00" ném lỗi có chữ TRENDRADAR_SLOTS. formatSlot 0, 545, 1439 → "00:00", "09:05", "23:59". dayStart quanh nửa đêm giờ Việt Nam: Date.UTC(2026, 11, 8, 16, 59, 59) → Date.UTC(2026, 11, 7, 17); Date.UTC(2026, 11, 8, 17) → chính nó. nextSlot lấy mốc SAU hẳn thời điểm (đúng bằng một mốc thì ra mốc kế tiếp; sau mốc cuối ngày thì ra mốc đầu của ngày Việt Nam hôm sau); lastSlot lấy mốc trước hoặc đúng bằng thời điểm (trước mốc đầu ngày thì ra mốc cuối của hôm trước); cả hai trả null với danh sách rỗng. longestGapMs: [] → 0; [540] → 24 giờ; [540, 1260] → 12 giờ; [1260, 540, 600] (chưa sắp) → 12 giờ.

VIỆC B — Test các hàm kiểm file của Công ty AI. Người làm đề xuất: AG-13.
Đọc: /Users/phungha/AI-agent/agent2-tests/src/verify/fileChecks.ts
Ghi: test/fileChecksDocs.test.ts
- Hàm: isDocOnlyFile, docLinkProblems, mapLimited, checkFiles, checkWrittenFiles, formatFileProblems.
- Chỉ đưa cho checkFiles và checkWrittenFiles file .json và .md (file .ts, .js, .py sẽ chạy công cụ kiểm cú pháp bằng tiến trình con, vi phạm luật 3).
- Ca bắt buộc: isDocOnlyFile đúng với README.md, docs/a.MDX, LICENSE, sub/.gitignore, notes.txt và sai với src/a.ts, LICENSE.ts, package.json. docLinkProblems trên thư mục tạm có src/x.ts (link tương đối tính từ thư mục của file Markdown): README.md ở gốc link src/x.ts và src/x.ts#L3, docs/a.md link ../src/x.ts và /src/x.ts (dấu / đầu tính từ gốc), cùng https://…, mailto:…, #anchor, //cdn… đều không bị báo; docs/a.md link src/x.ts thì bị báo (trỏ tới docs/src/x.ts); link tới missing.md bị báo đúng câu links to "missing.md", which is not in the project, và chỉ một lần dù xuất hiện hai lần; link nằm trong khối ``` không bị báo; link trỏ ra ngoài thư mục gốc (../../x) không bị báo; file không phải Markdown bị bỏ qua. mapLimited giữ đúng thứ tự kết quả, không chạy quá 4 việc cùng lúc (đếm bằng promise tự giải), mảng rỗng cho []. checkFiles: JSON hỏng có vấn đề bắt đầu bằng "invalid JSON", JSON đúng không có trong kết quả, Markdown có khối ``` không đóng báo "the code fence opened at line N is never closed". checkWrittenFiles: file không có báo vấn đề bắt đầu bằng "could not be read back from disk". formatFileProblems: đúng định dạng "- <path>\n    • <vấn đề>" và [] → "".

VIỆC C — Test sổ dự án giữa các Goal. Người làm đề xuất: AG-03.
Đọc: /Users/phungha/AI-agent/agent2-tests/src/orchestrator/projectMemory.ts
Ghi: test/projectMemoryLedger.test.ts
- Hàm: ledgerFile, loadLedger, recordGoalProgress, formatLedger, ledgerSummary. Làm theo luật 5 (process.chdir trước khi import). Dựng plan và task tối thiểu bằng object thường rồi ép kiểu "as unknown as WorkPlanRecord" và "as unknown as TaskRecord" (import type từ ../src/orchestrator/planner.js và ../src/types.js); task chỉ cần id, stage, context.implementationFiles.
- Ca bắt buộc: ledgerFile cho cùng file với "/a/b" và "/a/b/", nằm trong <thư mục tạm>/data/project-ledgers, tên 16 ký tự hex + ".json". loadLedger: chưa có → undefined; file JSON hỏng → undefined. recordGoalProgress: plan không có project.dir hoặc không có epic → undefined và không tạo file; một epic hai subtask, một xong (implementationFiles ["a.ts"]) một đang chạy → status "in_progress", files của epic là ["a.ts"], verifyCommands lấy từ plan.project.verifyCommands; gọi lại cùng plan id không nhân đôi goal; mọi task (kể cả task của epic) xong → status "complete" (project.dir là một thư mục tạm có một file); 21 plan khác nhau → chỉ giữ 20 goal mới nhất. formatLedger: bỏ goal có planId bằng exceptPlanId; không còn goal → ""; epic không có file thì không có dòng; epic có hơn 12 file → dòng kết thúc bằng ", …"; khoảng trắng trong goal gộp lại và cắt ở 220 ký tự; văn bản quá 3500 ký tự → cắt và kết thúc bằng "\n…". ledgerSummary: chưa có sổ → undefined; sổ chỉ có goal bị loại → undefined.

VIỆC D — Test chặn địa chỉ nội bộ và đọc văn bản trang. Người làm đề xuất: AG-15.
Đọc: /Users/phungha/AI-agent/agent2-tests/src/integrations/video/brief.ts
Ghi: test/briefSafety.test.ts
- Hàm: assertPublicUrl (chỉ gọi với resolveDns = false, để không tra DNS), htmlText, linksIn, parseAudience, parseHook.
- Ca bắt buộc cho assertPublicUrl: ftp:// và file:/// bị từ chối với câu "chỉ hỗ trợ đường dẫn http/https"; localhost, a.localhost, printer.local, svc.internal, "http://LOCALHOST./" bị từ chối với câu "không cho phép truy cập địa chỉ nội bộ"; IPv4 nội bộ 0.0.0.0, 10.0.0.1, 127.0.0.1, 169.254.169.254, 172.16.0.1, 172.31.255.255, 192.168.1.1, 100.64.0.1, 224.0.0.1 bị từ chối; cách viết số khác của 127.0.0.1 ("http://2130706433/", "http://0x7f.1/") bị từ chối; IPv6 [::1], [::], [fc00::1], [fe80::1], [ff02::1], [::ffff:127.0.0.1], [::ffff:10.0.0.1] bị từ chối; 8.8.8.8, 172.32.0.1, 100.128.0.1, [2001:4860:4860::8888] và https://vnexpress.net/a được trả về dạng URL với đúng hostname. htmlText: bỏ nội dung script, style, nav; <br> và </p> thành xuống dòng; giải mã &amp; &lt; &gt; &quot; &#39; &nbsp; và mã số &#NNN;. linksIn: bỏ trùng, cắt dấu câu cuối link, tối đa 5 link. parseAudience và parseHook: khoá hợp lệ trả lại chính nó; chuỗi lạ, số, undefined trả undefined.

NGHIỆM THU:
- Lệnh kiểm tra nền xanh: cả bộ vitest qua, gồm mọi test đã có không bị sửa.
- Có đúng 4 file mới: test/trendSlotsTime.test.ts, test/fileChecksDocs.test.ts, test/projectMemoryLedger.test.ts, test/briefSafety.test.ts; mỗi hàm trong danh sách có ít nhất 2 ca.
- git diff của các file đã có rỗng.
- Báo cáo của từng task liệt kê mọi dòng "NGHI LỖI" (hoặc ghi "không có").
```

### 5.4 Khi chạy

- Tắt tự duyệt. Duyệt kế hoạch theo mục 2 điểm 8. Lệnh nền phải đúng như prompt, có `[ -e node_modules ] || npm ci …` ở đầu.
- Theo dõi lần kiểm tra đầu tiên: nó cài `node_modules` vào bản sao nên chậm hơn các lần sau.

### 5.5 Sau Goal — Claude Code

1. **Chạy lại test trong bản clone.** Xong khi: `npx vitest run` xanh và `git diff` của các file đã có rỗng.
2. **Gài lỗi thử.** Mỗi module gài 2 lỗi nhỏ vào mã trong bản clone, chạy riêng file test tương ứng, rồi trả mã về nguyên trạng. Ví dụ lỗi gài:
   - `trendSlots.ts`: đổi `>` thành `>=` ở `nextSlot`; bỏ `+ 1440` ở `longestGapMs`.
   - `fileChecks.ts`: bỏ dòng loại link ra ngoài gốc; đổi `CHECK_CONCURRENCY` thành 8.
   - `projectMemory.ts`: bỏ `.slice(-MAX_GOALS)`; bỏ lọc `exceptPlanId`.
   - `brief.ts`: bỏ dòng chặn `169.254`; bỏ nhánh IPv4-mapped của IPv6.

   Ghi vào mục 7 số lỗi gài bị test bắt, trên 8.
3. **Đối chiếu dòng "NGHI LỖI"** trong báo cáo của task với các lỗi Claude Code tự tìm được khi đọc lại 4 module.
4. **Chép 4 file test sang Agent_2** (`test/`), chạy cả bộ ở Agent_2. Commit chỉ khi mày bảo.
5. **Ghi kết luận vào mục 7:** số lượt và lần từ chối mỗi task, thời gian, chất lượng test. Kết luận có hay không giao việc lớn hơn trong Agent_2 cho Công ty, và giao theo cách nào (vẫn qua bản clone).

## 6. Không làm

- Không giao cho Công ty AI các phần sau:
  - Auto Video: file rất dài, luồng thật cần Claude, Gemini, Muse thật;
  - lõi Công ty AI (`scheduler.ts`, `pipeline.ts`): nó sẽ sửa chính bộ máy đang chạy nó.
- Không trỏ Goal nào vào `/Users/phungha/Agent_2`.
- Không bật ô tạo repo GitHub.
- Không push.
- Không đưa `report` hay `rescore` lên dashboard trong đợt này.
- Không tự đổi `config/scoring.json` hay `minEdge`: mày chốt sau khi xem số.

## 7. Kết quả (điền sau từng bước)

| Bước | Ngày | Kết quả |
|---|---|---|
| Việc 2 — C0 | 2026-12-09 | Commit `6658e64` ở `trend-radar`: `SPEC.md` mục 10 + dòng lệnh ở mục 2, `config/rescore.json`, `fixtures/rescore/` (400 chủ đề của lượt `20261209T084226Z`: 235 đã phân loại, 204 một nguồn). Bản cài độc lập `/Users/phungha/Project/trend-radar-research/rescore/ref.py` không import `trendradar`, cho lại đúng điểm đang lưu ở 4.024/4.024 chủ đề; điểm của 5 phương án khớp các hàm thật của `score.py` ở 2.000/2.000 ca. Cả bộ test 492 qua (1 test tự skip từ trước: `test_runs_under_python39`). Xem trước trên dữ liệu thật, top 20: `mot-nguon-nang` không đổi top (top 20 không có chủ đề một nguồn) nhưng hàng phân loại chỉ trùng 62%; `khan-gia` và `tuoi-moi` đổi 1 chủ đề; `rong` đổi 4 |
| Việc 2 — Goal | 2026-12-11 | 3 subtask + E1 nghiệm thu, commit `e82ce70`, `9b8b010`, `2e4593b` ở `trend-radar`; cả bộ 511 test OK (1 skip). E1.S1 đỏ 2 vòng vì bản sao kiểm tra có `.git` cũ (đã sửa `prepareShadow`). E1 nghiệm thu viết lại 6 file y hệt bản đã commit (cảnh báo `tests_not_red` vô hại) dù prompt luật 8 bảo không sửa file. `rescore --top 20` trên `data/` thật: reproduced 7035/7035 |
| Việc 2 — chọn trọng số | 2026-12-11 | CEO chốt `tuoi-moi` cộng `rong`: weights 30/35/10/25, half-life 8 giờ. `rescore` thử bản trộn: overlap 0,80, `meanAudienceFit` 2,55, vào 4 chủ đề (≥ 3 nguồn), ra 4 chủ đề (3 chủ đề 2 nguồn). Commit `894beaa` ở `trend-radar`; sửa kèm 3 test cứng số cũ, bảng README, SPEC mục 8; 511 test OK |
| Việc 3 — C0 (thời gian cả bộ trong clone, trong bản sao giả lập) | 2026-12-11 | Clone `/Users/phungha/AI-agent/agent2-tests` (nhánh `company/test-pilot`, bỏ `origin`, từ commit `3147a19`). `npm ci` 5 giây; cả bộ 946 test, ~19 giây. Bản sao giả lập: lần đầu (có `npm ci`) ~22 giây, lần hai ~20 giây. Một test chập chờn: `trendRadar.test.ts` "stopping a run…" hết 5 giây khi cả bộ chạy song song, chạy riêng thì qua (24/24, cả ở Agent_2), nên lệnh nền thêm `--retry=2`. 4 module đích, tên hàm, câu báo lỗi, `LEDGER_DIR` tính lúc import, `CHECK_CONCURRENCY` = 4, giới hạn 5 link, 12 file, 220 và 3500 ký tự đều khớp prompt 5.3 |
| Việc 3 — Goal (lượt, từ chối, thời gian) | 2026-12-11 | 4 subtask + E1 nghiệm thu, 14:26–14:52 (~26 phút), 4 commit trong clone, **không task nào bị từ chối**. Lượt viết code: S2, S3, S4 một lượt; S1 và E1 hai lượt (E1 có 1 lượt Muse không trả khối `FILE:`). Claude viết lại bản thiết kế 1–2 lần ở 4 trong 5 task (bản đầu trống hoặc chỉ là lệnh gọi công cụ giả). 4 file test mới, 167 test; cả bộ ở clone 1113/1113 và ở Agent_2 1115/1115; `git diff` của file đã có rỗng; không `.skip`/`.only` |
| Việc 3 — gài lỗi (bắt được / 8), NGHI LỖI | 2026-12-11 | **8/8 sau khi sửa 1 ca.** Lần đầu 7/8: lỗi "bỏ dòng chặn link ra ngoài gốc" ở `fileChecks.ts` lọt vì test dùng link `../../x` do prompt viết, mà `/var/folders/…/x` có thật trên máy này; đổi sang `../../no-such-file-outside-root.md` thì bắt được. NGHI LỖI Công ty báo, đã tự chạy xác nhận cả 5 là lỗi thật, mức thấp, đã sửa cùng ngày bằng `Object.hasOwn`, thêm dải 198.18/15 và 192.0.0.0/24, kiểm IPv4 nhúng trong NAT64/6to4, và so `root + path.sep`: (1) `brief.ts:35-36` `parseAudience`/`parseHook` dùng `in` nên `"toString"`, `"constructor"`, `"__proto__"` được coi là khoá hợp lệ; (2) `brief.ts:46` `isPrivateIpv4` không chặn 198.18.0.0/15 và 192.0.0.0/24; (3) `brief.ts:99` `isPrivateIpv6` không chặn NAT64 `64:ff9b::7f00:1` và 6to4 `2002:7f00:1::` nhúng IPv4 nội bộ; (4) `fileChecks.ts:165` `startsWith(path.resolve(root))` thiếu `path.sep`, nên link vào thư mục anh em tên bắt đầu giống gốc bị coi là trong dự án. Cảnh báo "ký tự lạ" trong `fileChecks.ts` là giả: đó là mã dò ký tự lạ. Kết luận: giao được loại việc "viết test cho mã có sẵn" cho Công ty qua bản clone; việc cần prompt ghi rõ tên file ngoài ý muốn không tồn tại, và `vitest.config.ts` loại `data/**` vì bản sao kiểm tra của Công ty chứa cả `test/` |
| Việc 1 — C0 (số kèo của fixture, số kèo có CLV) | | |
| Việc 1 — Goal | | |
| Việc 1 — chạy trên dữ liệu thật | | |
