# FbPredict — đánh giá `PLAN2.md` và đề xuất triển khai

> Chi tiết của hạng mục FbPredict trong [PLAN.md](../PLAN.md). Đây là bản phản biện mà [PLAN2.md](../PLAN2.md) (kế hoạch FootPredictMaxwell, 2026-12-06) yêu cầu, cộng đề xuất triển khai theo yêu cầu mới: dự án có một tab riêng tên **"FbPredict"**, đặt cạnh tab "Xu hướng".
> Trạng thái: **Đang làm.** D1–D8 đã chốt theo đề xuất (2026-12-06), kèm bổ sung: chủ repo cung cấp kèo 1xbet khi được hỏi. C0 xong (mục 4.7, 8); prompt của 5 Goal nằm ở [plan-fbpredict-goals.md](plan-fbpredict-goals.md); tab (bước T1) đã dựng trên file mẫu. Còn: 5 Goal trên trang Công ty AI, rồi T2, T3.
> Căn cứ: đọc mã lõi Công ty AI và tab Xu hướng; đo trên dữ liệu thật của football-data.co.uk (3 giải, 10 mùa, 9.953 trận). Script, dữ liệu đã tải và toàn bộ số đo nằm ở `/Users/phungha/Project/fbpredict-research/` (`results.txt`; chạy lại bằng `run_all.sh`).

## 1. Kết luận

1. **Giữ được phần khung của PLAN2:** phạm vi khoá 3 giải × 3 loại cược × 2 hiệp, một kho mã có `core/` dùng chung, công thức kết toán kèo `.0/.25/.5/.75` (đã kiểm lại, đúng), năm chốt chống rò rỉ dữ liệu, cấu trúc hai giai đoạn Hiệp 1 → Hiệp 2, bước chuẩn bị C0 và các quy tắc viết prompt rút từ Trend Radar.
2. **Phải sửa luận điểm trung tâm.** PLAN2 chọn sẵn 9 họ phân phối khác nhau dựa trên mô tả lối chơi từng giải. Đo trên 9 mùa thì các "cơ chế riêng" đó hoặc có ở cả ba giải, hoặc ngược chiều giả định, hoặc không đo ra (mục 4.1). Khác biệt thật giữa các giải nằm ở mức trung bình (bàn/trận, góc/trận, tỉ lệ hoà), và tham số riêng từng giải của cùng một khung đã mô tả được. Đề xuất: **3 khung mô hình (mỗi loại cược một khung) × 3 giải = 9 mô hình khớp riêng**; cơ chế riêng của giải nào chỉ bật khi nó thắng bản dùng chung trên dữ liệu thật.
3. **Hợp đồng dữ liệu lệch thực tế ở ba chỗ** (mục 4.2): cột kèo Pinnacle biến mất khỏi file từ 16/01/2026; chỉ 2 trong 6 ô (loại cược × hiệp) có kèo lịch sử; chưa nguồn nào được xác minh cho phạt góc Hiệp 1.
4. **Kỳ vọng phải đặt lại bằng số đo** (mục 4.4): mô hình thống kê thuần ở mức "Baseline 1" của PLAN2 dự đoán kém kèo thị trường rõ rệt, và đặt theo "giá trị" nó chỉ ra thì lỗ 4,6–8% ở các ngưỡng thường dùng, không khác đặt bừa. Tab nên là bảng xác suất và giá hợp lý đặt cạnh thị trường; chưa có căn cứ để làm máy gợi ý kèo.
5. **Yêu cầu mới đổi hai ràng buộc của PLAN2:** không còn "tuyệt đối không đụng dashboard", và đầu ra chính là JSON cho tab đọc thay cho báo cáo HTML tĩnh. Cách làm giống Trend Radar: Công ty AI viết công cụ ở thư mục riêng, Claude Code viết tab trong repo này, hai bên nối bằng dòng lệnh + file JSON (mục 6, 7).
6. **Lộ trình:** C0 (Claude Code chuẩn bị, đã xong) → 5 Goal cho Công ty AI → tab làm song song từ sau C0 (mục 8). 8 điểm ở mục 9 đã chốt.

## 2. Đã kiểm gì, bằng cách nào

### 2.1. Khẳng định của PLAN2 so với mã trong repo

| Khẳng định của PLAN2 | Kết quả | Căn cứ |
|---|---|---|
| `validateProjectDir` chặn thư mục dự án nằm trong repo dashboard | Đúng | `src/orchestrator/planner.ts:188` |
| Mỗi Goal ≤ 3 epic, 8 subtask; subtask đọc ≤ 10, ghi ≤ 6 file; `ARCH_MAX_TURNS = 8` | Đúng | `config.ts:282`, `planner.ts:175`, `pipeline.ts:172` |
| `.venv` không được chép sang bản sao kiểm tra | Đúng. Thêm: thư mục tên `build`, `node_modules` cũng bị loại; file nằm trong `.gitignore` (như `data/raw/`) **vẫn được chép** | `verify/workspace.ts:28,58` |
| Kiểm tra chạy offline trong sandbox Seatbelt | Không đúng với máy này: `.env` không bật `VERIFY_SANDBOX`, và profile Seatbelt chỉ chặn ghi ra ngoài thư mục cho phép và chặn đọc thư mục chứa khoá, không chặn mạng. Muốn "không gọi mạng" thì test phải tự chặn socket như Trend Radar | `verify/sandbox.ts` |
| Máy có Python 3.9.6 không numpy; có `uv 0.13.10` | Đúng; `uv` đã có sẵn CPython 3.12.16 | đo trên máy |
| R1 cho phép "cú pháp Python 3.12 hiện đại" | **Sai.** Pipeline kiểm cú pháp mọi file `.py` bằng `python3` của máy (3.9.6): `match/case`, generic kiểu `def f[T]`, f-string lồng cùng loại dấu nháy sẽ bị báo là file hỏng | `verify/fileChecks.ts:105` |
| Tiền điều kiện: bản nâng cấp lõi theo `PLAN1.md` | Đã commit (P0–P3); chưa thử tay trên dashboard thật, cần khởi động lại dashboard | `PLAN.md` |
| Bảng phân vai | Đúng tên và tầng model. Một chỗ không hợp: `AG-09` (model nhẹ, chỉ có kiểm `json_valid`) được giao viết script tải dữ liệu | `src/org/roles.ts` |
| FootPredict v1 | Có thật: `/Users/phungha/Project/xay-dung-footpredict-he-thong-du-doan-ket-qua-bong`, thư viện chuẩn, chỉ 1X2, fixture 30 trận mỗi mùa. Hôm nay 14 file test của nó không import được trên `python3` của máy (3.9.6): mã viết `float \| None` trong dataclass, cú pháp hợp lệ nên bộ kiểm cú pháp không bắt, nhưng lỗi khi chạy. Trên Python 3.12 cả bộ test qua | `data/plans/plan-1795776990049-msl9.json`, chạy thử trên bản sao |

### 2.2. Đo trên dữ liệu thật

- **Dữ liệu:** file CSV theo mùa của football-data.co.uk cho `E0`, `D1`, `I1`, mùa 2017/18 đến 2026/27 (mùa cuối đang đá): 9.953 trận; 9 mùa trọn vẹn là 9.594 trận. Kèm `fixtures.csv` (lịch và kèo vòng sắp tới) và `notes.txt` (giải thích cột).
- **Môi trường:** Python 3.12 + numpy 2.5.5 + scipy 1.18.1 tạo bằng `uv` (đúng phương án R1). Tạo môi trường mất dưới 1 giây vì gói đã có trong bộ đệm của `uv`; nặng 95 MB; khởi động Python kèm numpy/scipy mất 0,3 giây.
- **"Mô hình cơ sở"** dùng để đo: sức tấn công/phòng ngự từng đội + lợi thế sân nhà, Poisson, trọng số giảm nửa sau 365 ngày, cửa sổ 3 mùa, khớp lại mỗi ngày thi đấu, chỉ dùng trận trước ngày dự đoán. Nó chính là "Baseline 1" của PLAN2. Dùng một bộ thiết lập duy nhất, không dò tham số. 3.384 lần khớp (3 giải × 3 đại lượng × 10 mùa) chạy hết khoảng 2 giây.
- **"Kỳ vọng của thị trường"** dùng để tách hiệu ứng: tổng bàn và chênh lệch bàn suy từ kèo trung bình thị trường (cột `Avg*`) đã khử biên lợi nhuận.
- Số trong ngoặc vuông là khoảng tin cậy 95% (bootstrap theo trận). Thứ tự ba giải trong các bảng: Premier League / Bundesliga / Serie A.

## 3. Phần giữ nguyên của PLAN2

- Phạm vi cứng 3 × 3 × 2 và mã thoát khi truyền giải/loại cược ngoài phạm vi.
- PA-3: một kho mã `/Users/phungha/AI-agent/footpredict-maxwell`, `maxwell/core/` dùng chung, `maxwell/markets/{ah,goals,corners}/`.
- Mục 4.1 (kết toán 5 trạng thái, EV, giá hợp lý): công thức đúng. Số đo cho thấy nó là trọng tâm thật: 50,7% mốc kèo chấp chính là mốc phần tư (`.25/.75`), 22,6% là `.5`, 26,7% là mốc chẵn.
- Mục 4.3 (năm chốt chống rò rỉ) và nguyên lý `1H + 2H = FT` cho tổng bàn, tổng góc.
- Chỉ chấm điểm phạt góc Hiệp 1 trên trận có nhãn thật.
- Mục 8 (mỗi subtask ghi rõ "Đọc:"/"Ghi:", không sửa test của Goal trước, cấm skip).
- Khung walk-forward theo vòng đấu và ba mốc đối chứng (Baseline 0, 1, thị trường), với điều chỉnh ở mục 4.2 và 4.3.

## 4. Phần phải sửa

### 4.1. "Mỗi giải một họ mô hình" không khớp dữ liệu

Số đo trên 9 mùa 2017/18–2025/26 (9.591 trận có kèo), trừ khi ghi khác:

| Ô của PLAN2 | Giả định | Số đo | Nhận xét |
|---|---|---|---|
| `BUN-GOALS`, `BUN-AH` | Bàn thắng phân tán rộng hơn Poisson (NB2, Gamma dùng chung) | Phân tán quanh kỳ vọng thị trường (1 = Poisson): cả trận 0,92 / 0,90 / 0,94; Hiệp 2: 0,89 / 0,87 / 0,90 | Cả ba giải đều **hẹp hơn** Poisson, cùng mức. NB2 chỉ mô tả được chiều rộng hơn, nên tham số sẽ dính biên 0 và mô hình thành Poisson thường |
| `EPL-GOALS` | Chỉ EPL cần CMP | Tham số hình dạng khớp riêng (1 = Poisson, lớn hơn 1 = hẹp hơn): 1,041 / 1,049 / 1,039 | Ba giải như nhau. Thử ngoài mẫu, hình dạng riêng từng giải không hơn dùng chung: −0,0003 [−0,0009; +0,0002] |
| `BUN-GOALS` | Bàn Hiệp 1 kéo theo bàn Hiệp 2, càng nhiều càng mạnh | Sau đúng 1 bàn Hiệp 1: ×1,13 [1,05; 1,22]; sau ≥ 2 bàn: ×1,06 [0,98; 1,14] | Có, nhỏ, và không tăng dần |
| `SA-GOALS` | Dẫn 1-0 thì "khoá tỷ số", Hiệp 2 ít bàn đi | Sau 1 bàn: ×1,08 [1,01; 1,16]; sau ≥ 2: ×1,09 [1,02; 1,17] | **Ngược chiều** giả định, gần giống Bundesliga. EPL: ×0,99 [0,92; 1,06]. Kiểm định "hiệu ứng khác nhau giữa ba giải": p = 0,065 |
| `SA-GOALS` | Hiệp 1 thừa tỷ số 0-0 (ZIP) | Số trận 0-0 Hiệp 1 thực tế so với Poisson: 0,97 / 0,96 / 0,96 | Không thừa, còn hơi thiếu, ở cả ba giải |
| `SA-AH` | Chỉ Serie A cần phình xác suất hoà | Hoà thực tế so với Poisson độc lập: 1,05 [0,99; 1,11] / 1,14 [1,07; 1,22] / 1,13 [1,06; 1,19] | Bundesliga cần nhiều nhất, EPL gần như không cần |
| `BUN-AH` | Poisson/Skellam đánh giá thấp thắng cách ≥ 3 bàn ở Bundesliga | Thực tế so với kỳ vọng: 0,95 / 1,05 [0,98; 1,13] / 0,87 [0,80; 0,94] | Không đủ bằng chứng ở Bundesliga. Ở Serie A thì Poisson đánh giá **cao quá** |
| Góc (cả ba) | Phương sai ≈ 1,35 × trung bình; phương sai 13–17 | Tỉ số phương sai/trung bình: 1,12 / 1,16 / 1,25; phương sai 11,3–12,2 | Rộng hơn Poisson nhưng ít hơn PLAN2 nêu. Một tham số hình dạng chung là đủ (riêng từng giải chỉ thêm +0,00007) |
| `SA-CORNERS` | Chỉ Serie A có "vây hãm khi bế tắc" | Cửa trên chưa dẫn sau Hiệp 1 thì tổng góc ×1,07 [1,05; 1,10] / ×1,04 [1,01; 1,06] / ×1,06 [1,04; 1,09] | Có ở cả ba, mạnh nhất ở EPL. Nhưng gần như vô dụng trước trận, khi chưa biết tỷ số Hiệp 1: xác suất "cửa trên chưa dẫn" nằm trong 0,42–0,71 ở 90% số trận, nên kỳ vọng góc trước trận chỉ xê dịch khoảng ±1% (xa nhất −2,3%) |
| `EPL-CORNERS` | Chênh lệch sức mạnh làm tăng tổng góc | Mỗi +1 bàn chênh lệch kỳ vọng: ×1,00 / ×0,98 / ×1,02 | Tổng không đổi: đội mạnh thêm góc thì đội yếu mất chừng đó (tương quan góc chủ–khách −0,33 / −0,25 / −0,24) |
| `BUN-CORNERS` | Dùng "tỉ lệ cú sút bị cản thành góc" | — | Dữ liệu chỉ có số cú sút và sút trúng đích, không có cú sút bị cản |

Điểm ủng hộ việc khớp riêng từng giải: với phạt góc, kiểm định "các hệ số khác nhau giữa ba giải" cho p = 0,010. Độ lớn của hệ số khác nhau giữa các giải; cơ chế thì cùng một loại.

Khác biệt thật giữa ba giải (5 mùa 2021/22–2025/26):

| | Premier League | Bundesliga | Serie A |
|---|---|---|---|
| Bàn mỗi trận | 2,93 | 3,18 | 2,61 |
| Tỉ lệ trên 2,5 bàn | 56,6% | 61,0% | 48,9% |
| Tỉ lệ hoà cả trận | 23,9% | 24,9% | 27,2% |
| Tỉ lệ 0-0 sau Hiệp 1 | 26,4% | 22,8% | 30,1% |
| Thắng cách ≥ 3 bàn | 18,1% | 20,2% | 13,6% |
| Góc mỗi trận | 10,33 | 9,74 | 9,35 |

Tất cả là khác biệt về **mức**. Một khung chung với tham số khớp riêng từng giải mô tả được hết.

Hệ quả cho việc giao Công ty AI: 9 họ khác nhau nghĩa là 9 bộ toán khác nhau (hằng số chuẩn hoá CMP, Skellam, lưới NB hai chiều, ZIP, Dixon–Coles…), mỗi bộ do một agent tầng `standard` viết với lỗi riêng, và 9 lần ước lượng các tham số bậc hai trên khoảng 1.500 trận mỗi giải. Theo số đo, ít nhất ba ô (`BUN-GOALS`, `BUN-AH`, `SA-GOALS`) sẽ tự suy biến về Poisson sau khi tốn công viết.

### 4.2. Hợp đồng dữ liệu lệch thực tế

1. **Kèo Pinnacle không còn.** Trận cuối có cột `PSH`, `PAHH`, `P>2.5` là 15/01/2026; mùa 2026/27 và `fixtures.csv` không có cột Pinnacle nào. "Baseline 2: Pinnacle" và danh sách cột ở mục 4.2 của PLAN2 sẽ gãy với dữ liệu mùa này. Cột có đủ 100% suốt 10 mùa là kèo trung bình thị trường `Avg*` (mùa 2017/18 và 2018/19 tên là `BbAv*`); kèo đóng cửa `AvgC*` có từ 2019/20.
2. **Chỉ 2 trong 6 ô có kèo lịch sử:** kèo chấp cả trận (một mốc chính) và Tài/Xỉu 2,5 bàn cả trận. Kèo chấp Hiệp 1, Tài/Xỉu Hiệp 1, góc cả trận, góc Hiệp 1 không có dòng kèo nào. Trong "18 bảng điểm" của PLAN2, phần CLV/ROI/so với thị trường chỉ điền được 6 bảng. Với 12 bảng còn lại, công cụ ra được xác suất và giá hợp lý, còn EV thì người dùng phải tự gõ giá nhà cái, và không có cách nào kiểm xem "giá trị" ở đó có thật không.
3. **Phạt góc Hiệp 1 chưa có nguồn.** File chỉ có `HC`, `AC` cả trận. API-Football có tham số `half` cho thống kê trận, nhưng chưa xác minh được nó có góc, có từ mùa nào, và gói miễn phí lấy được mùa nào. Cần thử thật bằng một key (mục 9, D4).
4. **Kèo "trước đóng cửa" là ảnh chụp:** chiều thứ Sáu cho trận cuối tuần, chiều thứ Ba cho trận giữa tuần (theo `notes.txt`). `fixtures.csv` cũng vậy, nên kèo trên tab là ảnh chụp, không phải giá lúc đang xem.
5. **Điểm lạ của file thật phải ghi vào `SPEC.md`:** `www.football-data.co.uk` chuyển hướng 302 sang tên miền không `www`; hai mùa đầu không có cột `Time`; ngày có cả dạng `dd/mm/yy` lẫn `dd/mm/yyyy`; file có BOM; trận Union Berlin – Bochum ngày 14/12/2024 (xử thắng trên bàn giấy) không có tỷ số Hiệp 1, cú sút, góc.

### 4.3. Cổng nghiệm thu trên dữ liệu tự cài quy luật

PLAN2 cho C0 sinh fixture giả "có quy luật ngầm đúng đặc trưng từng giải" rồi yêu cầu mô hình chuyên biệt thắng Baseline 0 trên chính fixture đó. Mô hình có sẵn cơ chế X thắng trên dữ liệu được cài cơ chế X chỉ chứng minh bộ ước lượng chạy đúng; nó không nói gì về bóng đá thật. Ngưỡng "tốt hơn tần suất của giải" cũng quá thấp.

Nghiệm thu trên dữ liệu thật làm được ngay trong bước kiểm tra của Công ty AI: bản sao kiểm tra chép cả file dữ liệu, và walk-forward 10 mùa × 3 giải chạy trong vài giây với numpy/scipy. Fixture giả vẫn cần cho các ca biên (đội lên hạng, nghỉ đông, thiếu nhãn), nhưng không dùng để chứng minh mô hình tốt.

### 4.4. Mô hình thống kê thuần so với thị trường

Mô hình cơ sở, 7 mùa 2019/20–2025/26, 7.461 trận, dự đoán hoàn toàn ngoài mẫu:

| Thước đo | Kết quả |
|---|---|
| Log-loss Tài/Xỉu 2,5 (thấp hơn là tốt hơn) | tần suất của giải 0,6852 · mô hình 0,6783 · kèo trung bình 0,6690 · kèo đóng cửa 0,6670 |
| Mô hình so với thị trường | kém hơn 0,0093 [0,0064; 0,0123] |
| Kèo chấp, các mốc `.5` (1.769 trận) | mô hình 0,7034 · thị trường 0,6918 · luôn đoán 50% thì được 0,6931. Ở mốc mà thị trường đã cân hai cửa, xác suất của mô hình kém cả việc luôn nói 50% |
| Đặt Tài/Xỉu theo "giá trị" của mô hình, giá trung bình thị trường | EV ≥ 0: 5.000 kèo, −6,2% [−9,0; −3,3] · EV ≥ 3%: 3.650 kèo, −7,6% [−10,9; −4,2] · EV ≥ 10%: 1.564 kèo, −8,0% [−13,0; −2,7]. Đặt bừa một cửa: −5,0% |
| Đặt kèo chấp theo "giá trị" | EV ≥ 0: 5.817 kèo, −4,6% [−6,9; −2,4] · EV ≥ 3%: 4.592 kèo, −5,5% [−8,1; −2,9] · EV ≥ 15%: 1.290 kèo, −0,6% [−5,7; +4,4]. Đặt bừa: −3,9% |
| Giá lấy được so với giá đóng cửa (Tài/Xỉu) | −5,0% ở mọi ngưỡng, bằng đúng biên nhà cái: kèo đóng cửa không dịch về phía mô hình chọn |
| Ngưỡng cảnh báo lệch thị trường 15 điểm % của PLAN2 | chỉ chạm 161 trong 5.000 kèo (3%). Vùng lệch 5–15 điểm % có 2.878 kèo và lỗ 7–8% |
| Lợi ích khi đổi hình dạng phân phối (log-loss) | bàn thắng: xấp xỉ 0 · phình xác suất hoà: +0,0015 · góc: +0,006 |
| Tín hiệu so với phân phối lịch sử của giải (5 mùa thử) | bàn cả trận +0,39% (khoảng tin cậy chạm 0) · bàn Hiệp 1 +0,18% (không khác 0) · góc +0,35%, riêng EPL và Bundesliga xấp xỉ 0 |

Ba điều rút ra:

- Khoảng cách tới thị trường (0,009) lớn gấp nhiều lần mọi thứ đổi họ phân phối mang lại. Phần còn thiếu nằm ở thông tin về sức mạnh đội (đội hình, chấn thương, chất lượng cơ hội, chính kèo thị trường). Công sức nên dồn vào phần ước lượng sức mạnh đội, không dồn vào 9 họ phân phối.
- Thị trường Hiệp 1 và phạt góc là nơi tín hiệu từ số liệu đội yếu nhất, lại không có kèo lịch sử để đối chứng. Đây là 4 trong 6 ô của dự án.
- Ngưỡng cảnh báo phải đặt theo số đo của từng ô, và phải rộng hơn nhiều so với 15 điểm %.

Giới hạn của phép đo: đây là mô hình cơ sở, chưa phải 9 mô hình của PLAN2. Nó cho biết điểm xuất phát và độ lớn của từng loại cải tiến; nó không chứng minh rằng không mô hình nào thắng được thị trường.

Sau khi chốt, C0 đo tiếp từng cơ chế trên dữ liệu thật và thay các đề xuất ban đầu ở mục 5 (Q4, Q5) và 6.2 bằng thiết kế ở mục 4.7.

### 4.5. Lỗi trong kế hoạch giao việc

1. **Thứ tự phụ thuộc:** `markets/base.py` (giao diện `MarketModel`) được tạo ở Goal 2 – Epic 2, trong khi ba mô hình ở Goal 2 – Epic 1 chạy song song phải kế thừa nó. Giao diện phải có trước Goal 1.
2. **Goal 1 quá nặng ở một subtask:** `features.py` + `distributions.py` với 6 họ phân phối trong một lượt viết. "Core khoá bất biến" cũng mâu thuẫn với việc các Goal sau cần thêm phân phối mới.
3. **Cú pháp:** mã phải phân tích được bằng Python 3.9 dù chạy bằng 3.12 (mục 2.1).
4. **Lệnh kiểm tra:** planner sẽ đề xuất `python3 -m unittest …` (Python 3.9, không numpy). Lệnh nền phải do mày đặt khi duyệt kế hoạch và trỏ vào môi trường 3.12.
5. **Vị trí môi trường:** `/Users/phungha/AI-agent/.envs/…` nằm trong một repo git khác (repo VocabApp ở `/Users/phungha/AI-agent`). Nên đặt ngoài mọi repo, ví dụ `~/.venvs/fbpredict`.
6. **`AG-09` viết script tải dữ liệu:** chuyển cho Claude Code ở C0 (đằng nào C0 cũng phải tải) và lệnh `update` của công cụ do `AG-13` viết.
7. **Lõi mới chưa chạy thật lần nào** sau bản nâng cấp P0–P3: Goal 1 sẽ là lượt chạy thật đầu tiên, nên giữ Goal 1 nhỏ và để tắt tự duyệt.

### 4.6. Phạm vi: PLAN2 cấm đụng dashboard, yêu cầu mới cần một tab

- Công ty AI không ghi được vào repo này (`validateProjectDir`), nên tab do Claude Code viết, như tab Xu hướng.
- `reporting.py` (HTML tĩnh) bỏ khỏi Goal cuối. Công cụ chỉ ghi JSON; tab là nơi hiển thị duy nhất.
- Hợp đồng JSON giữa hai bên phải có trong `SPEC.md` từ C0, để tab làm song song bằng dữ liệu mẫu.

### 4.7. Thiết kế đã đo ở C0 (bản đang có hiệu lực, chi tiết ở `SPEC.md` của công cụ)

Mỗi cơ chế chỉ được giữ khi nó cải thiện log-loss ngoài mẫu trên 7 mùa 2019/20–2025/26.

| Giữ | Dùng ở | Nội dung |
|---|---|---|
| Trộn cú sút trúng đích vào đại lượng khớp (`shots_blend`, α = 0,5) | cả ba khung | Sức mạnh đội khớp trên trung bình của bàn thắng (hoặc góc) thật và phần suy từ cú sút |
| Co giãn chênh lệch sức mạnh (`spread_scale`) | `ah` (κ = 1,15), `ou_corners` (κ = 0,7) | Nới hoặc thu khoảng cách giữa đội mạnh và đội yếu sau khi khớp |
| Độ phân tán co về giá trị chung (`dispersion`) | `ou_corners` | Nhị thức âm, độ phân tán của giải co về giá trị tiên nghiệm |

Phân phối: `ah` dùng Skellam, `ou_goals` dùng Poisson, `ou_corners` dùng nhị thức âm. Góc Hiệp 1 = 0,45 × góc cả trận cho tới khi có nhãn thật (D4: chưa có key API-Football).

Đã đo và **không làm** (mục 18 của `SPEC.md`): phình xác suất hoà; CMP/NB2 cho bàn thắng; hệ số Hiệp 1 → Hiệp 2; ZIP cho 0-0 Hiệp 1; co giãn chênh lệch cho tài/xỉu bàn thắng; α lớn hơn 0,5; họ phân phối riêng từng giải; hiệu ứng "cửa trên chưa dẫn thì nhiều góc". Vì vậy không có `halves.py`, `calibration.py`, `coherence.py`.

Kết quả của bản tham chiếu (7 mùa, đặt theo EV ≥ ngưỡng ở giá trung bình thị trường; ROI kèm khoảng tin cậy 95%):

| Giải | Kèo chấp cả trận | Tài/Xỉu 2,5 cả trận |
|---|---|---|
| Premier League | 1.669 kèo, −0,07% [−4,2; +4,4] | 1.105 kèo, −1,58% [−8,44; +5,03] |
| Bundesliga | 1.139 kèo, −8,32% [−13,87; −2,96] | 817 kèo, −14,55% [−22,09; −7,42] |
| Serie A | 1.381 kèo, −4,68% [−9,26; +0,08] | 919 kèo, −7,95% [−14,7; −1,04] |

Cả 15 ô có nhãn đều hơn Baseline 1; không ô nào có kèo mà mô hình hơn thị trường (log-loss kém thị trường 0,004–0,018). Kết luận ở mục 4.4 giữ nguyên: tab là bảng xác suất và giá hợp lý, chưa phải máy gợi ý kèo.

**Kiểm hợp đồng:** hai bản cài độc lập viết lại chỉ từ chữ trong `SPEC.md` cho đúng bảng mốc (lần khớp đơn lệch tối đa 0,000005; walk-forward 27 lượt: Baseline 0 và thị trường trùng tuyệt đối, Baseline 1 lệch 0,00002, chín mô hình lệch 0,000006; 26 giây). Vậy mốc nghiệm thu của các Goal đạt được từ chính tài liệu giao cho Công ty AI.

## 5. Trả lời Q1–Q8 của PLAN2

| Mã | Trả lời |
|---|---|
| Q1 | Giữ PA-3 (một kho mã, `core/` + ba phân hệ theo loại cược). Bên trong mỗi phân hệ là **một khung** với ba bộ tham số theo giải, thay cho ba họ khác nhau |
| Q2 | R1, với hai điều kiện: môi trường đặt ở `~/.venvs/fbpredict`, và mã giữ cú pháp phân tích được trên 3.9. Lý do chính: với R1 cả walk-forward trên dữ liệu thật chạy khoảng 2 giây nên đưa được vào cổng nghiệm thu của từng task; số đo của R2 ở ngay dưới bảng |
| Q3 | Chưa có nguồn được xác minh. Thử API-Football ở C0 nếu mày tạo key; không được thì ô góc Hiệp 1 vẫn xuất số nhưng gắn nhãn "suy ra, chưa kiểm chứng" (D4) |
| Q4 | Không dùng cây tăng cường hay stacking. Đi xa hơn PLAN2: bỏ cả các họ phân phối lạ, chỉ giữ thứ dữ liệu ủng hộ (hình dạng hẹp hơn Poisson cho bàn thắng, rộng hơn cho góc, phình xác suất hoà co về giá trị chung, hệ số Hiệp 1 → Hiệp 2 co về giá trị chung) |
| Q5 | Không chiếu KL. Hai khung `ah` và `ou_goals` dùng chung một bộ ước lượng sức mạnh đội theo hiệp, mỗi khung có tham số hình dạng và bộ hiệu chuẩn riêng. `coherence.py` chỉ kiểm và báo: xác suất hiệu số chẵn phải bằng xác suất tổng chẵn, và hiệu số không vượt tổng |
| Q6 | Đồng ý lấy `pure-stat` làm chuẩn **đo**. Không lấy nó làm mặc định **hiển thị như lời khuyên**: theo mục 4.4, "giá trị" của mô hình thuần đang là khuyến nghị lỗ (D6) |
| Q7 | Khớp lại theo ngày thi đấu là đủ; không cần chế độ khớp lại sau từng trận |
| Q8 | Đã có quyết định mới: tab "FbPredict". Công cụ ghi JSON, tab hiển thị; không làm HTML tĩnh, không làm giao diện web riêng trong thư mục công cụ |

Số đo cho Q2: lệnh `backtest` của FootPredict v1 (mã thư viện chuẩn do chính Công ty AI viết, Poisson, khớp lại trước mỗi ngày thi đấu) chạy trên 2 mùa Premier League thật (760 trận) mất 17,8 giây. Quy ra khối lượng của phép đo ở mục 2.2 (3 giải × 10 mùa × 3 đại lượng) là khoảng 13 phút trở lên, so với khoảng 2 giây của numpy/scipy. Mỗi task của Công ty AI chạy lại cả bộ test nhiều lần, nên với R2 không thể để walk-forward trên dữ liệu thật trong cổng nghiệm thu. Cùng lượt chạy đó, v1 cho log-loss 1X2 là 0,9845 so với 0,9400 của nhà cái: cùng chiều với mục 4.4.

## 6. Kiến trúc đề xuất

### 6.1. Hai nửa

| Nửa | Nằm ở đâu | Ai làm | Nội dung |
|---|---|---|---|
| **Công cụ** `footpredict-maxwell` | `/Users/phungha/AI-agent/footpredict-maxwell` (git riêng, như `trend-radar`) | Công ty AI, 5 Goal | Nạp dữ liệu, ước lượng sức mạnh đội, 9 mô hình, kết toán kèo, walk-forward, ghi JSON |
| **Tab "FbPredict"** | Repo này: `src/integrations/fbPredict.ts`, `src/dashboard/` | Claude Code | Hẹn giờ, gọi lệnh của công cụ, đọc JSON, API + SSE, trang `/fbpredict` |

### 6.2. Ma trận mô hình

| | Premier League | Bundesliga | Serie A |
|---|---|---|---|
| Khung `ah`: phân phối hiệu số bàn Hiệp 1 và cả trận | tham số E0 | tham số D1 | tham số I1 |
| Khung `ou_goals`: phân phối tổng bàn Hiệp 1 và cả trận | tham số E0 | tham số D1 | tham số I1 |
| Khung `ou_corners`: phân phối tổng góc Hiệp 1 và cả trận | tham số E0 | tham số D1 | tham số I1 |

- Vẫn là 9 mô hình: mỗi ô có file tham số riêng, bộ hiệu chuẩn riêng, bảng điểm riêng, và một "thẻ mô hình" `data/models/<giải>_<loại cược>.json` (tham số, cơ chế đang bật, số đo walk-forward, ngày khớp).
- Dùng chung: `core/strength.py` ước lượng cường độ ghi bàn và cường độ góc của từng đội theo hiệp, theo từng giải (trọng số thời gian, co về trung bình giải cho đội mới lên hạng, trộn cú sút). Theo mục 4.4 đây là phần quyết định chất lượng.
- **Cổng bằng chứng:** ba cơ chế ở mục 4.7 có cờ bật/tắt theo giải trong `config/model.json`; `backtest --ablation` đo lợi ích của từng cờ trên dữ liệu thật và ghi vào `backtest.json`.
- "Maxwell" chỉ còn là tên dự án: họ Conway–Maxwell–Poisson đã đo và không dùng (mục 4.7).

### 6.3. Hợp đồng giữa công cụ và tab (bản đầy đủ viết vào `SPEC.md` ở C0)

Mỗi lệnh in đúng một dòng JSON ra stdout, nhật ký ra stderr. Mã thoát: `0` xong, `2` cấu hình/tham số sai hoặc ngoài phạm vi 3 × 3 × 2, `3` dữ liệu vào hỏng hoặc thiếu, `4` đang có lượt chạy khác giữ khoá.

| Lệnh | Việc | Ghi ra |
|---|---|---|
| `check` | Kiểm cấu hình và dữ liệu, không gọi mạng | stdout |
| `update [--offline DIR]` | Tải CSV mùa hiện tại của 3 giải và `fixtures.csv` (chỉ host của football-data.co.uk) | `data/raw/` |
| `fit` | Khớp lại 9 mô hình tới ngày hiện có | `data/models/*.json` |
| `predict` | Dự đoán các trận sắp đá; đánh giá kèo nhập còn mở | `data/predictions.json`, `data/ledger.json` |
| `backtest [--ablation]` | Walk-forward, 18 ô; thêm lợi ích từng cơ chế khi có cờ | `data/backtest.json` |
| `status` | Ngày trận mới nhất từng giải, thời điểm `fit`/`predict` gần nhất, cảnh báo | stdout |
| `odds-add --file F` | Nhập kèo nhà cái do chủ repo cung cấp (mốc + giá, ví dụ 1xbet); đánh giá ngay bằng mô hình tại thời điểm nhập | `data/ledger.json` |
| `settle` | Kết toán các kèo đã nhập khi trận có kết quả; tổng hợp ROI, log-loss so với nhà cái theo từng ô | `data/ledger.json` |

`predictions.json` (`schemaVersion: 1`): mỗi trận có `id`, `league`, `date`, `kickoffUtc`, `home`, `away`, `warnings[]`, và 6 ô `markets.<ah / ou_goals / ou_corners>.<ht / ft>`. Mỗi ô gồm:

- `status`: `ok`, `degraded` (ví dụ góc Hiệp 1 suy ra từ tỉ lệ) hoặc `unavailable`;
- `expected`: kỳ vọng hiệu số hoặc tổng;
- `lines[]`: bậc thang các mốc quanh mốc cân, mỗi mốc có 5 xác suất kết toán và giá hợp lý cho hai cửa. Toàn bộ toán kết toán nằm ở công cụ; tab chỉ nhân bốn số để ra EV khi người dùng gõ giá;
- `market`: mốc và giá thị trường nếu có (nguồn `Avg`), không thì `null`;
- `quotes[]`: các kèo chủ repo đã nhập cho ô đó, mỗi kèo có EV từng cửa;
- `evidence`: `market` (có kèo lịch sử để đối chứng), `baseline` (chỉ so được với Baseline 0/1) hoặc `derived` (không kiểm chứng được).

`backtest.json`: 18 ô, mỗi ô có số trận, log-loss của mô hình, của Baseline 0, Baseline 1, `vsMarket` (nếu có kèo), sai số hiệu chuẩn, và ROI kèm khoảng tin cậy (chỉ 6 ô có kèo).

`ledger.json` (sổ kèo): từng kèo đã nhập với đánh giá lúc nhập (không bao giờ tính lại), kết quả kết toán, và bảng tổng hợp theo giải × loại cược × hiệp. Đây là cách duy nhất có bằng chứng thật cho 4 ô không có kèo lịch sử (kèo chấp Hiệp 1, Tài/Xỉu Hiệp 1, góc cả trận, góc Hiệp 1): số đo tích dần theo các kèo mày đưa.

### 6.4. Khác với cây thư mục của PLAN2

- Thêm: `maxwell/core/strength.py` (thay `features.py`), `core/dist.py`, `core/scorecard.py`, `core/backtest.py`, `maxwell/documents.py`, `store.py`, `fetch.py`, `output.py`, `ledger.py`, `tests/fixtures/real/` (30 file mùa giải thật + `fixtures.csv`, nguyên bản, 4,1 MB), `tests/golden/` (6 bảng mốc: `settlement`, `odds`, `metrics`, `strength`, `models`, `reference`), `tests/samples/` (file JSON mẫu mà tab đọc), `py` (script gọi đúng Python của môi trường). Cây đầy đủ ở mục 1 của `SPEC.md`.
- Bỏ: `reporting.py`, 9 file mô hình theo giải (mỗi phân hệ còn `model.py`), `distributions.py` gộp 6 họ (chỉ giữ các hàm phân phối thật sự dùng).
- `data/` là dữ liệu chạy, không commit. Dữ liệu thật dùng cho test nằm trong `tests/fixtures/real/` và được commit, nên repo của công cụ phải để riêng tư (dữ liệu của football-data.co.uk cho dùng cá nhân).

## 7. Tab "FbPredict"

### 7.1. Vị trí

Thanh chuyển trang (`PAGES` ở `common.js`): Công ty AI · Auto Content SEO · Auto Video · Luồng nghiệp vụ · Xu hướng · **FbPredict** · Nguồn GitHub. Đường dẫn `/fbpredict`. Trang "Nguồn GitHub" vẫn là trang cuối như `docs/dashboard-ui.md` đang ghi.

### 7.2. Màn hình

1. **Thanh trạng thái:** dữ liệu tới ngày nào (trận mới nhất của từng giải), lượt chạy gần nhất, mốc hẹn giờ kế tiếp; nút "Cập nhật ngay", "Dừng", "Kiểm tra cấu hình".
2. **Bộ lọc:** giải, loại cược, hiệp, ngày. Lựa chọn nhớ ở `localStorage`.
3. **Trận sắp đá:** mỗi trận một thẻ có lưới 3 loại cược × 2 hiệp. Mỗi ô hiện mốc (mốc thị trường nếu có, không thì mốc cân của mô hình), xác suất hai cửa, giá hợp lý, chênh với giá thị trường nếu có, và nhãn mức bằng chứng của ô (`market` / `baseline` / `derived`). Mở ô ra thì thấy bậc thang các mốc và chỗ gõ "mốc + giá nhà cái" để tính EV.
4. **Độ tin cậy mô hình:** bảng 18 ô từ `backtest.json`, đặt cạnh Baseline 0, Baseline 1 và thị trường. Ô nào mô hình chưa hơn Baseline 1 thì ghi thẳng như vậy.
5. **Cảnh báo:** dữ liệu cũ, đội mới lên hạng có ít trận, lượt chạy lỗi (đếm vào huy hiệu trên thanh chuyển trang).
6. **Kèo đã nhập:** ô gõ "mốc + giá nhà cái" lưu kèo vào sổ (`odds-add`), hiện EV từng cửa; bảng sổ kèo có trạng thái (mở, đã kết toán, không có kết quả), lãi/lỗ và tổng hợp theo ô.

Theo `docs/dashboard-ui.md`: không emoji, không gradient, chữ ≥ 12px, icon qua `ico()`, CSS riêng `fbpredict.css` với tiền tố `.fb-`.

### 7.3. File thêm hoặc sửa trong repo này

| File | Việc |
|---|---|
| `src/integrations/fbPredict.ts` (mới) | `FbPredictService`: chạy `update → settle → predict` theo thứ tự (`predict` tự khớp lại mô hình), nhập kèo bằng `odds-add`, chạy `backtest` khi bấm, không chạy chồng, dừng được, đọc và làm sạch JSON, `snapshot()`, `attentionCount()`. Dùng lại `trendSlots.ts` cho mốc hẹn giờ và chạy bù |
| `src/config.ts` | `buildFbPredictDeps()` đọc `FBPREDICT_DIR`, `FBPREDICT_PYTHON`, `FBPREDICT_SLOTS` |
| `src/dashboard/server.ts` | Trang `/fbpredict`; `GET /api/fbpredict`; `POST /api/fbpredict/run`, `/stop`, `/check`; thêm chủ đề SSE `fbpredict`; thêm số đếm vào `/api/nav-badges` |
| `src/dashboard/public/fbpredict.html`, `fbpredict.js`, `fbpredict.css` (mới); `common.js` | Trang và mục trong `PAGES` |
| `test/fbPredict.test.ts` (mới) | Công cụ giả bằng script, như `test/trendRadar.test.ts`; kiểm công thức EV của tab với các ví dụ trong `SPEC.md` |
| `.env.example`, `README.md`, `AGENTS.md`, `docs/dashboard-ui.md`, `docs/flow-diagrams.md` + sơ đồ thứ tám ở `/flows` | Tài liệu; sơ đồ là commit đi sau |

### 7.4. Không làm

Không đặt cược, không nối tài khoản nhà cái, không cào trang nhà cái. Không sửa năm tab còn lại ngoài một dòng trong `PAGES`. Không đếm token hay chi phí.

## 8. Lộ trình

| Bước | Việc | Ai | Bắt đầu khi |
|---|---|---|---|
| C0 (**xong**, 7 commit tại máy, chưa đẩy lên đâu) | Tạo thư mục dự án + git; môi trường Python; tải dữ liệu thật vào `tests/fixtures/real/`; `SPEC.md` (hợp đồng dữ liệu, lệnh, JSON mẫu, điểm lạ của file thật); `config/*.json`; bảng chân trị kết toán (≥ 40 ca, sinh bằng script và soát tay); số đo của mô hình cơ sở làm mốc nghiệm thu; file hợp đồng `types.py`, `markets/base.py` (nếu chốt D7); thử nguồn góc Hiệp 1 (nếu có key); viết prompt nguyên văn của các Goal | Claude Code | mày chốt mục 9 |
| G1 | Lõi: nạp dữ liệu, kết toán, khử biên, thước đo, hàm phân phối, sức mạnh đội (6 việc) | Công ty AI | C0 xong |
| G2 | Bộ khung đánh giá: walk-forward, Baseline 0 và 1, chấm điểm (3 việc) | Công ty AI | G1 được duyệt |
| G3 | Ba khung mô hình × 3 giải, bộ chọn mô hình, 18 ô backtest (5 việc) | Công ty AI | G2 được duyệt |
| G4 | Đọc/ghi + khoá, bộ tải dữ liệu, khối JSON đầu ra, sổ kèo (4 việc) | Công ty AI | G3 được duyệt |
| G5 | 8 lệnh, test đầu-cuối, test phạm vi/bảo mật, README (5 việc) | Công ty AI | G4 được duyệt |
| T1 (**xong**) | `FbPredictService`, API, SSE, `.env`, test với công cụ giả; trang `/fbpredict` vẽ từ JSON mẫu của công cụ | Claude Code | C0 xong (song song G1–G4) |
| T2 | Nối công cụ thật, bật hẹn giờ; sơ đồ ở `/flows`; cập nhật tài liệu | Claude Code | G5 xong |
| T3 | Chạy thật 2–3 vòng đấu, ghi số đo vào file này, chỉnh ngưỡng | Claude Code + mày | T2 xong |
| C1 (**xong**) | Hợp đồng phần API-Football: `SPEC-API.md`, `config/ext.json`, `config/teams.json`, 84 phản hồi thật đã ghi, bảng mốc, file mẫu, bộ kiểm trong `tests/helpers.py`; prompt Goal 6–8 | Claude Code | mày chốt mục 12 |
| G6 (**xong**) | Nguồn API: cấu hình, lớp gọi API có ngân sách request, 6 bộ đọc phản hồi, bộ nhớ đệm, `apisync.pull` (5 việc) | Công ty AI | C1 đã commit |
| G7 (**xong**) | Kèo tự động vào sổ, `rates()` của hai mô hình bàn thắng, tín hiệu đội hình, đề xuất (4 việc) | Công ty AI | G6 được duyệt |
| G8 (**xong**) | Lệnh `api-pull`, nối vào `predict`, test đầu-cuối, test bảo mật, README (4 việc) | Công ty AI | G7 được duyệt |
| T4 (**xong**) | Tab: bước `api-pull` trong lượt hằng ngày, ô đề xuất, dòng dịch chuyển theo đội hình trong ô kèo | Claude Code | C1 xong (song song G6–G8) |
| T5 (**xong** 2026-12-07: 34 request, 12 kèo 1xBet vào sổ; ô `ou_corners/ht` hơn Baseline 1 ở cả 3 giải) | Nạp `data/api/` từ dữ liệu đã tải, chạy `api-pull` và `backtest` thật, khởi động lại dashboard | Claude Code | G8 xong |
| U1 | Tạo key API-Football miễn phí (nếu D4 chọn thử) | mày | trước C0 |
| U2 | Duyệt kế hoạch và cổng duyệt của từng Goal trên trang Công ty AI | mày | theo từng Goal |

### 8.1. Năm Goal và cách nhập

Prompt nguyên văn, cách nhập trên trang Công ty AI, mốc nghiệm thu và việc Claude Code soát giữa các Goal: [plan-fbpredict-goals.md](plan-fbpredict-goals.md). Tách thành 5 Goal (thay cho 4) để mỗi việc chỉ ghi 1 file nguồn + 1 file test và không việc nào sửa file có sẵn.

Cổng chung cho mọi Goal: **một mô hình tốt hơn kèo thị trường một cách rõ rệt trên walk-forward thì coi là rò rỉ dữ liệu cho tới khi chứng minh được điều ngược lại** (ngưỡng `leakAlarm` trong `config/model.json`).

### 8.3. Quy tắc viết prompt, bổ sung cho mục 8 của PLAN2

1. Mã phải phân tích được bằng Python 3.9: không `match/case`, không generic kiểu mới. Kiểu tuỳ chọn viết `typing.Optional[...]`, không viết `X | None` (chính lỗi làm FootPredict v1 không import được trên 3.9).
2. Test gọi công cụ bằng `sys.executable`, luôn truyền thư mục dữ liệu tạm; có test tự chặn socket.
3. Cổng nghiệm thu là con số trên dữ liệu thật, có cận hai phía.
4. Không giao việc mở kiểu "tối ưu mô hình" hay "rà toàn bộ". Mỗi cơ chế là một cờ có tiêu chí bật rõ ràng.
5. Mỗi Goal nêu thẳng các chốt mà bộ test đang có (cấm mạng, danh sách import, quét đường dẫn cá nhân), vì planner không đọc được file.
6. 3.500 ký tự đầu của `SPEC.md` phải chứa các luật cứng nhất: planner chỉ thấy phần đó và các tiêu đề.

## 9. Việc đã chốt (2026-12-06: theo cột "Đề xuất" ở cả 8 dòng)

Bổ sung cho D5: mày cung cấp kèo 1xbet khi được hỏi; kèo đi vào sổ kèo (mục 6.3). D4: chưa có key API-Football nên góc Hiệp 1 đang mang nhãn "suy ra, chưa kiểm chứng".

| # | Câu hỏi | Đề xuất | Nếu chọn khác |
|---|---|---|---|
| D1 | Ma trận mô hình | 3 khung × 9 bộ tham số, cơ chế riêng bật theo bằng chứng (sau C0 tách thành 5 Goal) | Giữ 9 họ của PLAN2: 5 Goal, vẫn cần khung chung làm mốc và cổng bằng chứng, và ít nhất 3 ô nhiều khả năng suy biến về Poisson |
| D2 | Môi trường chạy | R1: Python 3.12 + numpy/scipy ở `~/.venvs/fbpredict`, mã giữ cú pháp 3.9 | R2 (thư viện chuẩn): bỏ nghiệm thu walk-forward trên dữ liệu thật trong từng task vì quá chậm |
| D3 | Kèo dùng làm chuẩn so sánh | Kèo trung bình thị trường `Avg*`; Pinnacle chỉ dùng cho phân tích lịch sử tới 01/2026 | Không có lựa chọn khác trong dữ liệu miễn phí |
| D4 | Phạt góc Hiệp 1 | Mày tạo key miễn phí API-Football; C0 thử: có ≥ 2 mùa nhãn thật cho cả 3 giải thì huấn luyện và chấm thật, không thì ô vẫn xuất số nhưng mang nhãn "suy ra, chưa kiểm chứng" và không tính EV | Bỏ ô góc Hiệp 1 ở đợt đầu; hoặc mua dữ liệu |
| D5 | Giá hiện tại để tính EV | Tự động từ `fixtures.csv` cho kèo chấp cả trận và Tài/Xỉu 2,5 cả trận; 4 ô còn lại và các mốc khác thì mày gõ mốc + giá trên tab | Thêm một API kèo: cần key, chưa xác minh có kèo Hiệp 1 và góc cho 3 giải |
| D6 | Cách hiện "giá trị" | Mặc định hiện xác suất, giá hợp lý, chênh với thị trường; EV chỉ hiện khi có giá; không có nhãn "nên cược"; mỗi ô kèm số đo backtest của chính nó | Hiện EV + Kelly như PLAN2: theo mục 4.4 đó đang là khuyến nghị lỗ |
| D7 | Ai viết file hợp đồng (`types.py`, `markets/base.py`, JSON mẫu) | Claude Code ở C0: khoảng 200 dòng, không có logic, để mọi subtask import được ngay và planner thấy bề mặt API | Subtask đầu của G1 viết; các subtask còn lại phải chờ nó |
| D8 | Tab | Tên "FbPredict", `/fbpredict`, ngay sau "Xu hướng"; cập nhật 1 lần/ngày lúc 08:00 và chạy bù khi mở dashboard; chưa gửi Telegram; repo GitHub riêng tư cho công cụ | Thêm tin Telegram trước mỗi vòng đấu |

## 10. Rủi ro còn lại

| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Không ô nào thắng được thị trường | Cao | Đã đo trước (mục 4.4); tab hiện mức bằng chứng từng ô; chế độ pha kèo thị trường để sau, khi phần thuần thống kê đã đo xong |
| 4 trong 6 ô không có kèo để đối chứng | Cao | Nhãn `baseline`/`derived` trên từng ô; EV ở các ô này chỉ tính từ giá mày gõ |
| Nguồn dữ liệu đổi định dạng (đã xảy ra: bỏ Pinnacle 01/2026) | Trung bình | Chỉ dựa vào cột `Avg*` và thống kê trận; `check` báo thiếu cột; `update` lỗi thì tab giữ dữ liệu cũ kèm cảnh báo |
| Môi trường Python lệch phiên bản | Thấp | Ghi phiên bản numpy/scipy vào `requirements.lock`; `check` in phiên bản đang chạy |
| Lõi Công ty AI lần đầu chạy thật sau nâng cấp | Trung bình | Goal 1 nhỏ, tắt tự duyệt; thấy lỗi lõi thì dừng, sửa lõi trước |
| Pháp lý | Tuỳ nơi ở | Tab chỉ tính xác suất và giá; không đặt cược, không nối nhà cái. Việc cá cược chịu luật nơi mày ở |

## 11. Nhật ký thay đổi

- 2026-12-06 — Tạo file: đánh giá PLAN2 và đề xuất triển khai có tab FbPredict. Vì sao: yêu cầu mới của chủ repo; số đo trên dữ liệu thật cho thấy luận điểm 9 họ mô hình và hợp đồng dữ liệu của PLAN2 cần sửa trước khi viết `SPEC.md`.
- 2026-12-06 — Chốt D1–D8; C0 xong. Vì sao đổi thiết kế so với đề xuất đầu: đo từng cơ chế trên dữ liệu thật cho thấy phình hoà, hình dạng CMP và hệ số Hiệp 1 → Hiệp 2 không cải thiện giá kèo, còn trộn cú sút và co giãn chênh lệch thì có (mục 4.7). Thêm sổ kèo vì chủ repo cung cấp được kèo 1xbet: đó là nguồn đối chứng duy nhất cho 4 ô không có kèo lịch sử. Tách 5 Goal để không việc nào sửa file của việc khác.
- 2026-12-07 — Thêm mục 12: kết quả thử key API-Football gói Pro và các hướng nâng cấp đang chờ chốt. Vì sao: chủ repo đã mua key; D4 (góc Hiệp 1) nay có nguồn được xác minh.
- 2026-12-07 — Chốt A–D, thêm mục 13 và ba Goal 6–8. Vì sao tách hợp đồng sang `SPEC-API.md`: `SPEC.md` đã 44.600 ký tự, thêm nữa thì vượt mức 60.000 ký tự mà lõi Công ty AI cắt ở mỗi file đính kèm. Vì sao đội hình chỉ là "dịch chuyển" chứ không đổi số chính của ô: phần cải thiện đo được nhỏ (mục 13) và lượt 08:00 chưa có đội hình chính thức.

## 12. API-Football: kết quả thử key Pro (2026-12-07)

Key ở `.env` (`API_FOOTBALL_KEY`), host `v3.football.api-sports.io`, header `x-apisports-key`. Gói Pro: 7.500 request/ngày, 300/phút, hết hạn 2027-01-07. Mã giải: Premier League 39, Bundesliga 78, Serie A 135; mùa ghi bằng năm bắt đầu (`2026` = 2026/27). Chưa có mã nào trong hai repo dùng key này.

| Thử | Kết quả |
|---|---|
| Kết quả và lịch (`fixtures?league&season`, 1 request/giải) | Có đủ cả mùa 2026/27; kết quả tới 06/12 trong khi football-data.co.uk dừng ở 29/11–03/12 |
| Thống kê trận (`fixtures/statistics`) | Cú sút, sút trúng đích, phạt góc cả trận: có từ mùa 2015 |
| Góc theo hiệp (`fixtures/statistics?half=true`) | **Chỉ có từ mùa 2024** (2024/25, 2025/26, 2026/27) ở cả 3 giải; mùa 2017–2023 trả rỗng. 24 trận mẫu: góc Hiệp 1 + Hiệp 2 = cả trận ở mọi trận; tỉ lệ Hiệp 1 = 0,441 (giả định đang dùng 0,45) |
| Đội hình (`fixtures/lineups`) | Trận đã đá: đủ 11 đá chính + dự bị + sơ đồ, có từ mùa 2015. Trận còn 12 giờ nữa mới đá: rỗng. Tài liệu của API ghi đội hình có 20–40 phút trước giờ bóng lăn (chưa thử trực tiếp) |
| Chấn thương/treo giò (`injuries?fixture`) | Có từ mùa 2020. Trận đá trong ngày: có danh sách (7 tên); trận còn 5 ngày: rỗng |
| Thống kê cầu thủ theo trận (`fixtures/players`) | Phút thi đấu, đá chính/dự bị, điểm, cú sút… từng cầu thủ; có từ mùa 2015 |
| Kèo trước trận (`odds?fixture`) | 9 nhà cái, có **1xBet** và Pinnacle. Đủ 6 ô của công cụ: `Asian Handicap`, `Asian Handicap First Half`, `Goals Over/Under`, `Goals Over/Under First Half`, `Corners Over Under`, `Total Corners (1st Half)`, mỗi ô nhiều mốc. Kèo góc chỉ xuất hiện gần ngày đá (trận còn 5 ngày chưa có). Giá trị dạng `Home -0.75` / `Away -0.75` là hai cửa của cùng một mốc tính theo đội nhà (trùng quy ước `AHh`) |
| Lịch sử kèo | **Chỉ giữ khoảng 7 ngày:** trận 03/12 còn kèo, trận 29/11, 22/11, 25/10 trả rỗng. Muốn có kèo lịch sử phải tự lưu hằng ngày |

Bốn hướng nâng cấp, **đã chốt làm cả bốn** (2026-12-07; thiết kế ở mục 13): (A) nhãn góc Hiệp 1 vào `data/labels/ht_corners.csv`; (B) tự lưu kèo 1xBet + Pinnacle của 6 ô mỗi ngày; (C) bù kết quả và lịch cho các trận football-data chưa có; (D) đội hình/chấn thương.

## 13. API-Football: thiết kế đã chốt (2026-12-07)

Hợp đồng đầy đủ: `SPEC-API.md` (mục 20–29) ở repo công cụ. Prompt cho Công ty AI: [plan-fbpredict-goals-api.md](plan-fbpredict-goals-api.md). Số đo dưới đây lấy từ 3 mùa 2024/25–2026/27 đã tải về `/Users/phungha/Project/fbpredict-research/api/` (2.521 trận).

Một lệnh mới `api-pull` đứng giữa `update` và `settle`. Mỗi lượt tối đa 600 request (dừng khi hạn mức ngày còn 300), làm theo thứ tự lịch → kèo → chấn thương → đội hình → cầu thủ ra sân → thống kê theo hiệp; hết ngân sách thì lượt sau làm tiếp phần còn lại. Mọi thứ tải về nằm ở `data/api/`; không có thư mục đó thì các lệnh cũ cho đúng kết quả như trước.

| Phần | Công cụ làm gì | Căn cứ đo được |
|---|---|---|
| A — nhãn góc Hiệp 1 | Ghi `data/labels/ht_corners.csv` từ thống kê theo hiệp; ô `ou_corners/ht` thôi dùng tỉ lệ giả định 45% | Góc Hiệp 1 = 46,6% góc cả trận (44,8–48,2% tuỳ giải và mùa); Hiệp 1 + Hiệp 2 = cả trận ở 5.040/5.040 đội-trận. Mô hình hơn Baseline 1: E0 0,0112, D1 0,0057, I1 0,0101 log-loss (760/612/760 trận) → ngưỡng `gates.minGain.ou_corners.ht = 0,004` |
| B — kèo nhà cái | Lưu ảnh chụp kèo 1xBet và Pinnacle của 6 ô cho trận trong 3 ngày tới. Mốc chính của 1xBet (hai giá gần nhau nhất) tự vào sổ kèo với mã `af-…`, chạy lại không sinh kèo trùng. Pinnacle mới chỉ lưu | API chỉ giữ kèo khoảng 7 ngày, nên phải tự lưu mới có lịch sử |
| C — bù trận | Kết quả và lịch từ API ghép sau file mùa giải; trùng thì file mùa giải thắng | Hai nguồn trùng 98–100% về cú sút, sút trúng, phạt góc ở mùa 2025/26–2026/27 của cả 3 giải |
| D — đội hình | Tín hiệu của một đội = sức của 11 người ra sân so với mức quen thuộc của đội trong 10 trận gần nhất, cộng phần cầu thủ vắng. Chưa có đội hình thì chỉ dùng danh sách vắng. Tín hiệu nhân vào số bàn kỳ vọng rồi tính lại giá | Kèo chấp cả trận tốt lên 0,0023 log-loss, thu hẹp khoảng 1/5 khoảng cách tới kèo đóng cửa; tài/xỉu gần như không đổi. Vì mức cải thiện nhỏ nên số chính của ô **không đổi**: phần đội hình hiện riêng thành "dịch chuyển" (kỳ vọng mới, mốc cân bằng mới, giá hợp lý mới, EV sau tin đội hình). Chỉ áp cho kèo chấp và tài/xỉu bàn thắng |
| Đề xuất | Mỗi giá (kèo nhà cái hoặc giá trung bình thị trường) được ghi `Nên đánh` / `Cân nhắc` / `Bỏ` kèm lý do. `Bỏ` khi giá không đủ lợi thế (EV < 3%), tin đội hình làm mất lợi thế, đội mới, dữ liệu cũ, ô dùng tỉ lệ giả định, hoặc ô đó đang lỗ rõ ở sổ kèo hay backtest. `Nên đánh` chỉ khi ô đó lãi có ý nghĩa thống kê: sổ kèo có ≥ 30 lần đặt và cận dưới ROI > 0, hoặc backtest như vậy. Còn lại là `Cân nhắc` | ROI theo nhóm EV không tăng đều (mọi nhóm đều âm), nên không đặt trần hay thưởng theo mức EV |

Hệ quả với số đo hiện có (backtest 2026-12-07): kèo chấp và tài/xỉu bàn thắng cả trận của Bundesliga và Serie A sẽ ra `Bỏ` (backtest lỗ rõ, cận trên ROI âm); mọi ô khác cao nhất là `Cân nhắc`. `Nên đánh` chỉ xuất hiện sau khi sổ kèo của một ô tích đủ 30 lần đặt có lãi rõ: việc tự lưu kèo 1xBet mỗi ngày (phần B) là thứ làm sổ kèo đầy lên.

Hai điều phát hiện khi dựng hợp đồng: cờ `games.substitute` của API sai ở một nửa số đội-trận mùa 2026/27 (mọi cầu thủ đều `false`), nên "đá chính" lấy từ `lineups.startXI`; `config/model.json` thiếu ngưỡng `minGain` cho `ou_corners/ht`, có nhãn là `backtest` hỏng, đã thêm.

Phía tab (T4): `FbPredictService` gọi `api-pull` khi `.env` có `API_FOOTBALL_KEY` và công cụ đã có `maxwell/apisync.py`; key chỉ truyền cho đúng lệnh đó (`childEnv` lọc nó khỏi mọi tiến trình con khác). `api-pull` lỗi thì lượt chạy vẫn đi tiếp và trang ghi một dòng báo. Trang hiện ô đề xuất và dòng "Đội hình: …" ngay trong ô kèo, danh sách cầu thủ vắng dưới tên trận.

Lượt trước trận (2026-12-07): 25 phút trước mỗi giờ đá (`FBPREDICT_LINEUP_LEAD`), tab chạy `api-pull → predict` để lấy đội hình chính thức; giờ đá nào còn trận chưa có đội hình thì thử lại 10 phút trước giờ đá, rồi thôi. Các trận cùng giờ đá dùng chung một lượt. Chỉ chạy khi dashboard mở, nên trận đá sau 23 giờ (giờ Việt Nam) không có lượt này khi máy tắt.

Chưa làm: hiện kèo Pinnacle và so giá đóng cửa (CLV); đo lại phần đội hình bằng dữ liệu tự lưu.
