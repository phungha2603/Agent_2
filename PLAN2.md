# PLAN2 — Báo cáo Phân tích & Đề xuất Xây dựng Hệ thống Dự đoán Bóng đá `FootPredictMaxwell`

> **Mục đích tài liệu**: Phân tích chuyên sâu về toán học thống kê bóng đá, kiến trúc phần mềm, hợp đồng dữ liệu và quy trình điều phối để xây dựng hệ thống **`FootPredictMaxwell`** hoàn toàn thông qua việc giao việc cho **"Công ty AI"** (tab gốc `/` của dashboard), tuyệt đối không can thiệp vào các tab khác. Tài liệu này được viết để **AI khác đọc, phản biện chéo (cross-review) và góp ý** trước khi chốt triển khai.
> **Ngày lập**: 2026-12-06
> **Dự án tiền nhiệm tham chiếu**: `FootPredict v1` (`plan-1795776990049-msl9` — dự đoán 1X2 bằng Elo/Poisson thuần) và bài học vận hành thực chiến từ 4 Goal của `Trend-Radar` ([PLAN1.md](PLAN1.md)).

---

## 1. Tóm tắt Điều hành & Ràng buộc Phạm vi Cứng

### 1.1. Định nghĩa Hệ thống `FootPredictMaxwell`
`FootPredictMaxwell` là hệ thống định lượng dự đoán xác suất, định giá tỷ lệ cược hợp lý (*Fair Odds*) và tính giá trị kỳ vọng (*Expected Value — EV*) trước trận đấu (*Pre-match*), hoạt động trong không gian phạm vi đóng gồm **3 chiều bắt buộc**:

| Chiều phạm vi | Giá trị được phép duy nhất (Hard Whitelist) | Tuyệt đối loại trừ khỏi hệ thống |
|---|---|---|
| **1. Giải đấu (3 giải)** | `E0` (**Premier League** — Anh), `D1` (**Bundesliga** — Đức), `I1` (**Serie A** — Ý) | La Liga (`SP1`), Ligue 1 (`F1`), Championship (`E1`), Champions League, giao hữu, đội tuyển quốc gia và mọi giải khác |
| **2. Loại cược (3 thị trường)** | `ah` (**Kèo Châu Á / Asian Handicap**), `ou_goals` (**Tổng số bàn thắng / Over-Under Goals**), `ou_corners` (**Tổng số phạt góc / Over-Under Corners**) | Kèo 1X2 Châu Âu (Thắng-Hoà-Thua truyền thống), BTTS (Hai đội cùng ghi bàn), Thẻ phạt, Tỷ số chính xác đơn lẻ, Cầu thủ ghi bàn |
| **3. Khung thời gian (2 phần)** | `ht` (**Hiệp 1 / First Half**) và `ft` (**Cả trận / Full Time**) | Kèo rung trong trận (*In-play phút lẻ*), kèo phạt góc 10 phút đầu, hiệp phụ / luân lưu |

### 1.2. Ràng buộc Thi công qua "Công ty AI"
1. **Cô lập tuyệt đối với repo Dashboard (`Agent_2`)**:
   - Hàm `validateProjectDir` (`src/orchestrator/planner.ts`) chặn mọi thư mục dự án nằm bên trong repo `Agent_2`. Vì vậy, toàn bộ mã nguồn, dữ liệu mẫu và báo cáo của `FootPredictMaxwell` được đặt tại một thư mục dự án độc lập: **`/Users/phungha/AI-agent/footpredict-maxwell`**.
   - **Không sửa bất kỳ dòng mã nào** của Auto Video (`/video`), Auto Content SEO (`/seo`), Xu hướng (`/trends`), Luồng nghiệp vụ (`/flows`) hay Nguồn GitHub (`/github`).
   - Toàn bộ việc phát triển diễn ra bằng cách dán các bản đặc tả Goal vào ô lập kế hoạch trên trang **Công ty AI (`/`)** để 16 vị trí `AG-01…AG-16` tự thiết kế, viết mã, kiểm thử và nghiệm thu.
2. **Tuân thủ các giới hạn vật lý của lõi Công ty AI**:
   - Mỗi Goal tối đa **3 Epic, 8 Subtask** (`PLAN_MAX_EPICS = 3`, `PLAN_MAX_SUBTASKS = 8`).
   - Mỗi Subtask đọc tối đa **10 file** (`MAX_READ_FILES = 10`) và ghi tối đa **6 file** (`MAX_WRITE_FILES = 6`) để không chạm trần `ARCH_MAX_TURNS = 8` của Claude CLI hay timeout `3.000s` của Muse.
   - Bước kiểm chứng (`verification`) chạy hoàn toàn **offline** trong không gian bản sao `data/workspaces/<shadow>` (lưu ý `DEFAULT_SYNC_EXCLUDE` loại bỏ `.venv` khi `rsync` — xem phân tích giải pháp ở Mục 5.2).

---

## 2. Phân tích Bản chất Bài toán & Lý do Phải Tách Mô hình theo Giải đấu × Loại cược

### 2.1. Sai lầm kinh điển của các hệ thống dự đoán dùng chung 1 mô hình
Trong `FootPredict v1`, hệ thống giả định số bàn thắng chủ/khách $(G_H, G_A)$ tuân theo một mô hình Poisson/Dixon–Coles duy nhất rồi suy ra mọi thứ từ đó. Khi bước sang bài toán thực chiến gồm **Kèo Châu Á (`AH`)**, **Tổng bàn thắng (`OU_GOALS`)** và **Tổng phạt góc (`OU_CORNERS`)** trên 3 giải đấu lớn, cách tiếp cận "1 mô hình cho tất cả" sụp đổ vì **3 lý do toán học cốt lõi**:

1. **Nghịch lý Hiệp phương sai giữa `AH` và `OU_GOALS`**:
   - Với hiệu số bàn thắng $D = G_H - G_A$ và tổng bàn thắng $T_G = G_H + G_A$, phương sai của chúng lần lượt là:
     $$\text{Var}(D) = \text{Var}(G_H) + \text{Var}(G_A) - 2\,\text{Cov}(G_H, G_A)$$
     $$\text{Var}(T_G) = \text{Var}(G_H) + \text{Var}(G_A) + 2\,\text{Cov}(G_H, G_A)$$
   - Khi trận đấu mở toang thế trận sau bàn mở tỷ số sớm ($\text{Cov}(G_H, G_A) > 0$, hai đội ăn miếng trả miếng), **phương sai của tổng bàn thắng tăng vọt (overdispersion)** làm nổ Tài, nhưng **phương sai của hiệu số bàn thắng lại co hẹp**! Một mô hình Poisson đơn lẻ buộc $\text{Var}(T_G) = \mathbb{E}[T_G]$ sẽ định giá sai nghiêm trọng các mốc Tài/Xỉu `3.0, 3.25, 3.5` và các kèo chấp sâu `-1.25, -1.5`.
2. **Động lực học Ngược chiều của Phạt góc (`Reverse Game-State Dynamics`)**:
   - Tổng số phạt góc trung bình đạt $9.5 - 11.0$ quả/trận với phương sai $13 - 17$ ($\text{Var}(T_C) \approx 1.35\,\mathbb{E}[T_C]$, luôn **overdispersed** mạnh hơn Poisson).
   - Quan trọng hơn: phạt góc vận hành **ngược pha** với hiệu số bàn thắng của đội cửa trên. Nếu đội mạnh (Man City, Bayern, Inter) dẫn `2-0` ngay phút 25, họ giảm tốc độ chồng biên khiến số góc hiệp 2 giảm sâu; ngược lại nếu họ bị cầm hoà `0-0` hoặc bị dẫn `0-1` sau Hiệp 1 trước một hàng thủ lùi sâu, họ nhồi bóng ra hai biên liên tục trong Hiệp 2 làm nổ Tài góc!
3. **Sự khác biệt cấu trúc sinh thái giữa 3 giải đấu**:
   - **Premier League (`E0` — 20 đội, 380 trận/mùa)**: Cường độ pressing biên cao nhất (trung bình góc ~`10.4–10.8` quả/trận), lịch thi đấu mùa đông dày đặc (không có nghỉ đông dài như Đức), chênh lệch thể lực ngày nghỉ tác động mạnh lên hiệp 2, và thị trường kèo Châu Á tại Anh có hiệu quả thông tin (market efficiency) sắc bén nhất thế giới.
   - **Bundesliga (`D1` — 18 đội, 306 trận/mùa)**: Lối chơi chuyển trạng thái dọc sân tốc độ cao (*vertical transition*) và hàng thủ dâng cao tạo ra trung bình bàn thắng cao nhất châu Âu (~`3.10–3.22` bàn/trận), hiện tượng "vỡ trận dây chuyền" ở hiệp 2 rất phổ biến, và có **Kỳ nghỉ đông (*Winterpause* kéo dài 3–4 tuần)** làm ngắt nhịp phong độ giữa lượt đi (*Hinrunde*) và lượt về (*Rückrunde*).
   - **Serie A (`I1` — 20 đội, 380 trận/mùa)**: Nặng tính kỷ luật chiến thuật và kiểm soát không gian (*low-block & game management*); tỷ lệ các tỷ số thấp (`0-0`, `1-0`, `0-1`, `1-1`) cao hơn rõ rệt, đặc biệt hiện tượng **khóa tỷ số (*score-lock*)** khi một đội đã dẫn trước 1 bàn sau Hiệp 1, tác động trực tiếp đến kèo chấp phần tư (`-0.25`, `-0.75`) và kèo Xỉu bàn thắng / Tài góc khoan bê tông.

### 2.2. Giải mã Tổ chức "3 Mô hình / 3 Loại dự án" vs Ma trận $3 \times 3 = 9$ Mô hình

Đề bài nêu rõ hai vế bổ trợ nhau:
1. *"Mỗi giải đấu sẽ dùng riêng mỗi mô hình khác nhau"*, **và**
2. *"Mỗi mô hình cũng được dùng riêng cho từng loại cược (có thể 3 mô hình tương ứng với 3 loại dự án theo yêu cầu)"*.

Để giải quyết trọn vẹn cả hai vế mà không gây trùng lặp mã nguồn hay vượt trần ngữ cảnh của Công ty AI, báo cáo phân tích **3 phương án tổ chức kiến trúc** dưới đây:

| Phương án | Cấu trúc tổ chức | Ưu điểm | Nhược điểm / Rủi ro với Công ty AI | Đánh giá |
|---|---|---|---|---|
| **PA-1: 3 Repo Vật lý Tách rời hoàn toàn** (`maxwell-ah`, `maxwell-goals`, `maxwell-corners` hoặc tách theo 3 giải) | 3 thư mục dự án độc lập không dùng chung code | Ngữ cảnh mỗi dự án cực nhỏ, không bao giờ chạm trần đọc file | Nhân bản 3 lần bộ nạp CSV, chuẩn hoá tên đội, toán kết toán kèo `.25/.75` và bộ walk-forward → nguy cơ cao 3 AI viết 3 công thức tính thắng nửa/thua nửa lệch nhau; không kiểm tra chéo được giữa `AH` và `OU_GOALS` | Không khuyến nghị |
| **PA-2: 9 Mô hình Rời rạc Phẳng trong 1 Gói Lớn** | 1 gói phẳng chứa hết 9 model + CLI ngay từ đầu | Dễ nhìn ở quy mô nhỏ | Khó chia Goal sạch; các subtask dễ sửa đè vào file dùng chung (`files_overwritten`) | Trung bình |
| **PA-3 (Đề xuất Chọn): Kiến trúc "1 Hạt nhân Chuẩn + 3 Phân hệ Mô hình Độc lập theo Loại cược (9 Engine Chuyên biệt)"** | 1 kho mã thống nhất `footpredict-maxwell` gồm: **`maxwell/core/`** (dựng ở Goal 1, khoá bất biến) + **3 Phân hệ Dự án con (`markets/ah`, `markets/goals`, `markets/corners`)** dựng ở 3 Goal độc lập, mỗi phân hệ chứa đúng **3 mô hình chuyên biệt cho `E0`, `D1`, `I1`** | Vừa đáp ứng đúng ý tưởng **"3 phân hệ/dự án mô hình theo 3 loại cược"**, vừa đảm bảo **9 thuật toán hoàn toàn khác nhau cho $3 \text{ giải} \times 3 \text{ cược}$**; 100% dùng chung bộ kết toán kèo `.25/.75` và chống rò rỉ dữ liệu; mỗi subtask chỉ viết 1 model (`~200` dòng) + 1 file test riêng, chạy song song không xung đột! | Cần khoá chặt hợp đồng giao diện `MarketModel` ngay ở `SPEC.md` và Goal 1 | **Tối ưu nhất** |

---

## 3. Thiết kế Ma trận $3 \times 3 = 9$ Mô hình Định lượng Chuyên biệt (`HT` & `FT`)

### 3.1. Nguyên lý Bất biến Thời gian `1H + 2H = FT` (Chống nghịch lý giữa Hiệp 1 và Cả trận)
Nếu huấn luyện một mô hình Hiệp 1 (`HT`) và một mô hình Cả trận (`FT`) hoàn toàn tách rời không có cấu trúc chung, hệ thống tất yếu sẽ sinh ra các dự đoán phi vật lý như $P(T_{G, 1H} > 1.5) > P(T_{G, FT} > 1.5)$.

Trong `FootPredictMaxwell`, **mọi mô hình trong 9 mô hình đều sinh phân phối đồng thời hoặc phân rã hai giai đoạn $(Y_{1H}, Y_{2H})$ ở thời điểm trước trận (`Pre-match`)**:
- **Dự đoán Hiệp 1 (`HT`)**: lấy trực tiếp từ phân phối biên $\hat{P}(Y_{1H} = y_1)$.
- **Dự đoán Cả trận (`FT`)**: lấy từ phép **tích phân biên / tích chập có điều kiện (Marginalized Conditional Convolution)** qua mọi kịch bản có thể của Hiệp 1:
  $$\hat{P}(Y_{FT} = k) = \sum_{y_1} \hat{P}(Y_{1H} = y_1) \cdot \hat{P}(Y_{2H} = k - y_1 \mid Y_{1H} = y_1)$$

> [!IMPORTANT]
> **Phân biệt rạch ròi giữa Lúc Huấn luyện (`fit`) và Lúc Dự đoán trước trận (`predict`)**: Khi `fit()` trên các trận lịch sử đã kết thúc, mô hình được phép dùng $Y_{1H}$ thực tế để học quy luật chuyển tiếp $P(Y_{2H} \mid Y_{1H})$. Nhưng khi `predict()` cho một trận sắp đá, mô hình **TUYỆT ĐỐI KHÔNG biết $Y_{1H}$ thật**, mà bắt buộc lấy tổng có trọng số qua phân phối dự đoán $\hat{P}(Y_{1H})$ theo công thức trên. Bất đẳng thức xác suất $\hat{P}(T_{1H} > x) \le \hat{P}(T_{FT} > x)$ được thoả mãn **tự động bằng toán học 100%** với sai số bằng $0$!

### 3.2. Đặc tả Toán học của 9 Mô hình trong Ma trận `Giải đấu × Loại cược`

```mermaid
flowchart TB
  subgraph INPUT["Dữ liệu Trước trận (PreMatchFixture + Point-in-Time Rolling State)"]
    F["Đặc trưng: Elo động, EWMA Bàn thắng/Sút/SOT/Góc (1H & 2H, Home & Away), Ngày nghỉ, Winterpause, Tỷ lệ Sút->Góc"]
  end

  subgraph AH["Phân hệ Dự án 1: Kèo Châu Á (AH — Hiệu số D = GH - GA)"]
    AH_E0["EPL-AH (E0): Asymmetric Elo-Skellam + Rest-Fatigue & Market Shrinkage"]
    AH_D1["BUN-AH (D1): Bivariate Negative-Binomial Heavy-Tail Margin + Winterpause Reset"]
    AH_I1["SA-AH (I1): Dixon-Coles Low-Score & Draw-Inflated Margin"]
  end

  subgraph GOALS["Phân hệ Dự án 2: Tổng Bàn thắng (OU_GOALS — TG = GH + GA)"]
    G_E0["EPL-GOALS (E0): Conway-Maxwell-Poisson (CMP) Adaptive Dispersion"]
    G_D1["BUN-GOALS (D1): Self-Exciting Contagion Two-Stage (1H -> 2H)"]
    G_I1["SA-GOALS (I1): Zero-Inflated Hurdle 1H + Score-Lock Damped 2H"]
  end

  subgraph CORNERS["Phân hệ Dự án 3: Tổng Phạt góc (OU_CORNERS — TC = CH + CA)"]
    C_E0["EPL-CORNERS (E0): Negative-Binomial (NB2) Wing-Siege GLM"]
    C_D1["BUN-CORNERS (D1): Shot-Conversion Gamma-Poisson Regression"]
    C_I1["SA-CORNERS (I1): Stalemate-Conditioned Low-Block Siege NB"]
  end

  subgraph OUT["Tầng Định giá Kèo .0/.25/.5/.75 & Hiệu chuẩn (HT + FT)"]
    PRICER["Exact Split-Handicap Pricer -> Fair Odds, 5-State Probs, EV, Fractional Kelly"]
  end

  F --> AH & GOALS & CORNERS
  AH_E0 & AH_D1 & AH_I1 --> PRICER
  G_E0 & G_D1 & G_I1 --> PRICER
  C_E0 & C_D1 & C_I1 --> PRICER
```

#### A. Phân hệ 1 — Mô hình Kèo Châu Á (`maxwell/markets/ah/`)
Đầu ra thống nhất: Phân phối xác suất rời rạc của hiệu số bàn thắng $P(D_{1H} = d)$ với $d \in \{-8, \dots, +8\}$ và $P(D_{FT} = d)$ với $d \in \{-12, \dots, +12\}$.

| Mã Model | Giải đấu | Cấu trúc Toán học & Cơ chế Đặc thù | Lý do Thiết kế Riêng cho Giải này |
|---|---|---|---|
| **`EPL-AH`** | Premier League (`E0`) | **Correlated Skellam + Rest-Fatigue Adjustment (+ Optional Market-Prior Shrinkage)**: Cường độ mỗi hiệp $\ln \mu_{H,p}, \ln \mu_{A,p}$ kết hợp hệ số tấn công/phòng ngự suy giảm mũ, chênh lệch Elo sân nhà/khách, chỉ số mệt mỏi ngày nghỉ $\beta_{\text{rest}}\Delta\text{rest}$ và hiệu chỉnh dứt điểm may mắn (`sot_excess`). Hiệu số $D_p \sim \text{Skellam}(\mu_{H,p} - \lambda_{0,p}, \mu_{A,p} - \lambda_{0,p})$ với thành phần chung $\lambda_{0,p} \ge 0$ nén phương sai hiệu số. Hỗ trợ tham số thu hẹp Bayes $\omega \in [0,1]$ về kèo mở màn khi chạy chế độ `market-blend` (mặc định $\omega = 0$ ở `pure-stat`). | EPL không có kỳ nghỉ đông dài, mật độ đá cúp giữa tuần tạo chênh lệch thể lực hiệp 2 rõ nét; đồng thời thị trường EPL hiệu quả nhất nên cần cơ chế neo Bayes tuỳ chọn. |
| **`BUN-AH`** | Bundesliga (`D1`) | **Shared-Gamma Bivariate Negative Binomial Margin + Winterpause Decay**: Số bàn mỗi đội trong hiệp $p$ sinh từ hỗn hợp Gamma-Poisson $(G_{H,p}, G_{A,p}) \mid U \sim \text{Pois}(U\mu_{H,p}) \times \text{Pois}(U\mu_{A,p})$ kết hợp phân tán riêng $\alpha_p$, tính trực tiếp trên lưới $15 \times 15$ rồi chiếu sang hiệu số $D = i - j$. Có bước **Winterpause Reset**: khi khoảng nghỉ giữa hai vòng đấu trong cùng mùa $> 20$ ngày, đặt lại biến mệt mỏi về $0$ và kéo hệ số phong độ ngắn hạn về trung hạn theo hệ số $\gamma_{\text{winter}}$. | Bundesliga có tần suất thắng cách biệt sâu ($\ge 3$ bàn) cao nhất trong 3 giải; Skellam đuôi mỏng sẽ đánh giá thấp xác suất ăn đủ ở các kèo chấp `-1.25, -1.5, -1.75`. |
| **`SA-AH`** | Serie A (`I1`) | **Draw-Inflated Dixon–Coles Low-Score Grid**: Dựng ma trận xác suất tỷ số $(i, j) \in \{0..12\}^2$ cho từng hiệp với nhân tử tương quan tỷ số thấp $\tau_{\rho}(i, j)$ cho các ô `(0,0), (1,0), (0,1), (1,1)` **cộng thêm** trọng số phình đường chéo hoà $\delta_{\text{draw}} \cdot \exp(-\eta(\mu_H + \mu_A))$ khi hai đội có tổng nhịp độ thấp, chuẩn hoá lại tổng bằng $1$ rồi gom theo đường chéo $d = i - j$. | Tại Ý, ranh giới sống còn của kèo `-0.25` (hoà thua nửa tiền) và `-0.75` (thắng cách biệt đúng 1 bàn chỉ ăn nửa tiền) nằm toàn bộ ở xác suất các tỷ số `0-0, 1-1, 1-0, 2-1`. |

#### B. Phân hệ 2 — Mô hình Tổng số Bàn thắng (`maxwell/markets/goals/`)
Đầu ra thống nhất: Phân phối xác suất đếm $P(T_{G,1H} = k)$ trên $k \in \{0..10\}$ và $P(T_{G,FT} = k)$ trên $k \in \{0..18\}$.

| Mã Model | Giải đấu | Cấu trúc Toán học & Cơ chế Đặc thù | Lý do Thiết kế Riêng cho Giải này |
|---|---|---|---|
| **`EPL-GOALS`** | Premier League (`E0`) | **Conway–Maxwell–Poisson (CMP) Adaptive Dispersion** (nguồn gốc tên gọi **Maxwell**): Hàm khối xác suất $P(T_p = k) = \frac{\lambda_p^k}{(k!)^{\nu_p} Z(\lambda_p, \nu_p)}$ cắt cụt chính xác tại $K_{\max}=18$. Cường độ $\ln \lambda_p$ phụ thuộc tổng sức công/thủ và nhịp độ sút (`tempo_shots`), còn tham số hình dáng $\ln \nu_p = \gamma_0 + \gamma_1 \cdot \text{tactical\_tightness}$ cho phép cùng một mô hình biểu diễn mượt cả **overdispersion ($\nu_p < 1$)** ở trận đôi công lẫn **underdispersion ($\nu_p > 1$)** ở đại chiến Top 6 thận trọng. | Giải Ngoại hạng Anh phân cực mạnh giữa hai thái cực: đại chiến chiến thuật cực chặt và các trận tầm trung tốc độ cao. Poisson ($\nu=1$) hay NB2 (chỉ cho phép overdispersion) không bao phủ được nhánh $\nu > 1$. |
| **`BUN-GOALS`** | Bundesliga (`D1`) | **Self-Exciting Contagion Two-Stage (`1H → 2H`)**: Hiệp 1 theo $\text{NB2}(\mu_{1H}, \alpha_{1H})$. Sang Hiệp 2, cường độ bàn thắng có hiệu ứng tự kích hoạt theo số bàn Hiệp 1: $\mu_{2H}(t_1) = \mu_{2H,\text{base}} \cdot [1 + \kappa_1 \mathbb{I}(t_1 \ge 1) + \kappa_2 \max(0, t_1 - 1)]$ với $T_{2H} \mid (T_{1H}=t_1) \sim \text{NB2}(\mu_{2H}(t_1), \alpha_{2H})$. Học $(\kappa_1, \kappa_2)$ bằng MLE trực tiếp trên cặp $(T_{1H}, T_{FT} - T_{1H})$. | Ở Đức, khi có bàn mở tỷ số trong Hiệp 1, đội thủng lưới dâng rất cao ngay đầu Hiệp 2 tạo hiệu ứng lây lan bàn thắng (*goal contagion*), đẩy cao xác suất nổ các mốc Tài lớn `3.0, 3.25, 3.5`. |
| **`SA-GOALS`** | Serie A (`I1`) | **Zero-Inflated Hurdle `1H` + Score-Lock Damped `2H`**: Hiệp 1 dùng **Zero-Inflated Poisson (ZIP)** với cổng khoá không bàn thắng $\pi_{0,1H} = \sigma(w^\top x_{\text{low\_tempo}})$. Hiệp 2 đưa vào hệ số điều tiết trạng thái $\mu_{2H}(t_1) = \mu_{2H,\text{base}} \cdot \exp(\eta_{\text{lock}} \cdot \mathbb{I}(t_1 = 1) + \eta_{\text{open}} \cdot \mathbb{I}(t_1 \ge 2))$, trong đó tham số $\eta_{\text{lock}}$ không ép dấu cứng mà học từ lịch sử Serie A để phản ánh hành vi bảo toàn tỷ số tối thiểu `1-0`. | Tỷ lệ Hiệp 1 khép lại với `0-0` và hiện tượng giảm nhịp sau khi dẫn `1-0` tại Serie A làm lệch mọi đường Tài/Xỉu `0.75, 1.0` (HT) và `2.25, 2.5` (FT) nếu dùng Poisson thông thường. |

#### C. Phân hệ 3 — Mô hình Tổng số Phạt góc (`maxwell/markets/corners/`)
Đầu ra thống nhất: Phân phối xác suất đếm $P(T_{C,1H} = c)$ trên $c \in \{0..20\}$ và $P(T_{C,FT} = c)$ trên $c \in \{0..35\}$.

| Mã Model | Giải đấu | Cấu trúc Toán học & Cơ chế Đặc thù | Lý do Thiết kế Riêng cho Giải này |
|---|---|---|---|
| **`EPL-CORNERS`** | Premier League (`E0`) | **Negative-Binomial (NB2) Wing-Siege GLM**: Dự báo riêng kỳ vọng góc tạo ra của chủ nhà $\mu_{CH}$ và đội khách $\mu_{CA}$ từ EWMA `corners_for`, `corners_against`, tỷ lệ tạt/ép biên `shot_to_corner_ratio` và chỉ số vây hãm sân nhà $\max(0, \Delta\text{Elo})$, sau đó tổng hợp trong phân phối $\text{NB2}(\mu_{CH} + \mu_{CA}, \alpha_{E0})$ cho từng hiệp rồi tích chập. | Phạt góc ở Anh có tính ổn định theo bản sắc chiến thuật biên của từng CLB cao nhất trong 3 giải (các đội đánh biên thuần tuý giữ trung bình góc rất bền qua cả mùa). |
| **`BUN-CORNERS`** | Bundesliga (`D1`) | **Shot-Conversion Gamma-Poisson Regression**: Tách quá trình sinh góc thành hai tầng: (1) dự báo khối lượng dứt điểm dự kiến $(\hat{S}_H, \hat{S}_A)$ từ nhịp độ chuyển trạng thái của hai đội, (2) nhân với ma trận tỷ lệ cản phá/đẩy bóng chịu góc (`shots_deflected_to_corner_rate` của hàng thủ đối phương), đặt trong phân phối Gamma-Poisson phương sai lớn. | Lối đá Bundesliga ít câu bổng cầu may từ xa mà sút trực diện tốc độ cao rất nhiều; số phạt góc là hệ quả trực tiếp của số cú sút bị thủ môn/hậu vệ cản phá. |
| **`SA-CORNERS`** | Serie A (`I1`) | **Stalemate-Conditioned Low-Block Siege NB**: Đưa biến tương tác **Khoan bê tông khi bế tắc** $I_{\text{siege}} = |\Delta\text{Strength}| \times \hat{P}(\text{Đội cửa trên chưa dẫn bàn sau 1H})$ vào cường độ góc Hiệp 2. Khi hai đội ngang cơ ($\Delta\text{Strength} \approx 0$), bóng luân chuyển chậm ở giữa sân nên dự báo góc thấp; khi đội lớn gặp đội trụ hạng và xác suất hoà 1H cao, kỳ vọng góc 2H tăng mạnh. | Giải quyết đúng điểm mù lớn nhất của kèo góc Serie A: trung bình góc toàn giải vừa phải, nhưng phân phối hai đỉnh (bimodal) rất rõ giữa trận cân kèo và trận đại gia vây hãm khối phòng ngự thấp. |

---

## 4. Hợp đồng Toán học Kết toán Kèo Châu Á `.0 / .25 / .5 / .75` & Chống Rò rỉ Dữ liệu

### 4.1. Công thức Kết toán 5 Trạng thái Chuẩn xác cho Mọi Đường Kèo Bội số `0.25`
Để loại bỏ 100% lỗi tính sai nửa tiền giữa các lập trình viên AI, `maxwell/core/settlement.py` khoá cứng một công thức duy nhất dùng chung cho cả `AH`, `OU_GOALS` và `OU_CORNERS`:

- Gọi $V$ là đại lượng thực tế cần xét tại hiệp tương ứng (`HT` hoặc `FT`):
  - Với **Kèo Châu Á cửa Chủ nhà chấp $L$** (ví dụ chủ nhà chấp nửa một thì $L = -0.75$): đặt biến thặng dư $S(m) = (G_H - G_A) + m$. (Cửa Khách được chấp $-L$ lấy đối xứng $-S(m)$).
  - Với **Kèo Tài (Over) mốc $L$** (bàn thắng hoặc phạt góc): đặt $S(m) = T - m$ (Cửa Xỉu lấy $m - T$).
- **Quy tắc tách kèo phần tư**:
  - Nếu $L$ là bội của $0.5$ (đuôi `.0` hoặc `.5`): hai nửa kèo trùng nhau $m_1 = m_2 = L$.
  - Nếu $L$ có đuôi `.25` hoặc `.75`: tách 1 đơn vị tiền cược thành 2 nửa độc lập ($0.5$ đơn vị mỗi nửa) tại $m_1 = L - 0.25$ và $m_2 = L + 0.25$ (khi đó cả $m_1, m_2$ đều là bội của $0.5$).
- Với tỷ lệ cược thập phân $O > 1$ (lợi nhuận thuần khi thắng đủ là $h = O - 1$), hàm lợi nhuận ròng trên 1 đơn vị vốn cho mỗi giá trị rời rạc $v$ là trung bình cộng lợi nhuận của $m_1$ và $m_2$, tự động phân hoạch không gian kết quả thành **5 xác suất rời rạc cộng lại đúng bằng $1$**:
  - $p_{\text{win}}$ (lãi $+h$), $p_{\text{half\_win}}$ (lãi $+h/2$), $p_{\text{push}}$ (hoà vốn $0$), $p_{\text{half\_loss}}$ (lỗ $-0.5$), $p_{\text{loss}}$ (lỗ $-1.0$).
- **Giá trị kỳ vọng ($\text{EV}$) và Tỷ lệ kèo hợp lý không vig ($O_{\text{fair}}$)**:
  $$\text{EV}(O) = h \cdot p_{\text{win}} + \frac{h}{2} \cdot p_{\text{half\_win}} - 0.5 \cdot p_{\text{half\_loss}} - 1.0 \cdot p_{\text{loss}}$$
  $$O_{\text{fair}} = 1 + \frac{p_{\text{loss}} + 0.5 \cdot p_{\text{half\_loss}}}{p_{\text{win}} + 0.5 \cdot p_{\text{half\_win}}}$$

### 4.2. Thực tế Nguồn Dữ liệu & Giải pháp cho "Bẫy Thiếu Nhãn Phạt góc Hiệp 1"

> [!WARNING]
> **Phát hiện quan trọng về dữ liệu thực tế**: File CSV lịch sử miễn phí chuẩn từ `football-data.co.uk` (`E0.csv`, `D1.csv`, `I1.csv`) có đầy đủ bàn thắng Hiệp 1 (`HTHG`, `HTAG`), bàn thắng Cả trận (`FTHG`, `FTAG`), phạt góc Cả trận (`HC`, `AC`), sút (`HS`, `AS`, `HST`, `AST`), kèo Châu Á cả trận (`AHh`, `PAHH`, `PAHA`, `B365AHH`, `B365AHA`) và Tài/Xỉu 2.5 cả trận (`P>2.5`, `P<2.5`), nhưng **KHÔNG CÓ cột phạt góc Hiệp 1 (`ht_hc`, `ht_ac`)** và không có tỷ lệ kèo lịch sử cho Hiệp 1 / Phạt góc!

Nếu không thiết kế ngay từ đầu, mô hình Phạt góc Hiệp 1 sẽ bị gãy khi nạp dữ liệu thật. Báo cáo đề xuất **Kiến trúc Dữ liệu 2 Tầng minh bạch**:
1. **Schema Chuẩn hoá (`CanonicalMatchRecord`)** hỗ trợ trường tuỳ chọn `ht_hc: Optional[int]`, `ht_ac: Optional[int]` cùng các bảng kèo mở rộng (`odds_lines.jsonl`), kèm bộ chuyển đổi (*adapter*) ghép CSV của `football-data.co.uk` với dữ liệu thống kê hiệp đấu từ nguồn phụ trợ (như API-Football `/fixtures/statistics?half=true` hoặc SofaScore/Flashscore JSON dump do script ngoài thu thập vào `data/raw/`).
2. **Xử lý minh bạch khi trận lịch sử thiếu `ht_hc, ht_ac` (`Semi-Supervised Beta-Binomial Thinning`)**:
   - Với các trận có `ht_hc, ht_ac` thật (`corner_1h_source = "observed"`): huấn luyện trực tiếp cặp $(C_{1H}, C_{2H})$.
   - Với các mùa lịch sử cũ chỉ có tổng góc cả trận $C_{FT} = HC + AC$ (`corner_1h_source = "missing"`): mô hình huấn luyện cường độ cả trận $\mu_{C,FT}$ trên toàn bộ lịch sử, đồng thời dùng bộ phân rã tỷ lệ hiệp **Beta-Binomial** $C_{1H} \mid C_{FT} \sim \text{BetaBinomial}(C_{FT}, a_L, b_L)$ (ước lượng $(a_L, b_L)$ riêng cho từng giải từ tập trận `observed`, hoặc khởi tạo mặc định có kiểm chứng $\rho_{1H} \approx 0.465$ khi tập `observed` trống và gắn cờ cảnh báo `degraded_1h_corners = true`).
   - **Quy tắc kiểm định trung thực**: Bộ chấm điểm Walk-Forward Backtest cho `OU_CORNERS (HT)` **chỉ chấm điểm trên các trận có nhãn thật `corner_1h_source == "observed"`**, tuyệt đối không tự sinh nhãn giả rồi tự chấm đúng!

### 4.3. Năm Chốt chặn Chống Rò rỉ Dữ liệu Tương lai (`Zero-Leakage Architecture`)
1. **Cô lập ở cấp Kiểu dữ liệu (`Type-Level Firewall`)**:
   - Hàm `fit(history: Sequence[HistoricalMatch])` nhận bản ghi có kết quả.
   - Hàm `predict(fixture: PreMatchFixture, state: PointInTimeState)` nhận đối tượng `PreMatchFixture` **hoàn toàn không có thuộc tính bàn thắng, số cú sút hay số góc của trận đó**. Không lập trình viên AI nào có thể đọc nhầm kết quả trận đang dự đoán!
2. **Cắt mốc thời gian nghiêm ngặt (`Strict Temporal Cutoff`)**: Khi dự đoán cho trận tại thời điểm `kickoff_utc` (hoặc ngày `match_date` nếu nguồn thiếu giờ thi đấu), bộ tích luỹ trạng thái chỉ được phép cập nhật các trận đã kết thúc hoàn toàn trước đó (`completed_utc <= kickoff_utc`, hoặc `date < match_date` khi thiếu giờ).
3. **Chuẩn hoá & Hiệu chuẩn lồng nhau (`Nested Out-of-Sample Calibration`)**: Bộ hiệu chuẩn xác suất (Isotonic / Beta Calibration) chỉ được học trên các dự đoán *out-of-sample* của quá khứ trước mốc $t$, không bao giờ fit trên chính tập vừa dùng để tối ưu MLE.
4. **Tách bạch Chế độ Thống kê Thuần (`--mode pure-stat`) và Chế độ Pha Thị trường (`--mode market-blend`)**: Mặc định chạy và báo cáo ở `pure-stat` (không đọc bất kỳ cột kèo nhà cái nào lúc dự đoán) để chứng minh năng lực độc lập của 9 mô hình.
5. **Test Bất biến Nhân quả (`Causality Mutation Test`)**: Đảo lộn toàn bộ tỷ số/phạt góc của nửa sau mùa giải trong bài test tự động và khẳng định tới độ chính xác `1e-12` rằng mọi xác suất dự đoán của nửa đầu mùa giải **không thay đổi một chữ số thập phân nào**.

---

## 5. Kiến trúc Phần mềm, Cây Thư mục & Lựa chọn Hạ tầng Chạy với "Công ty AI"

### 5.1. Cây Thư mục Đích (`/Users/phungha/AI-agent/footpredict-maxwell`)
Thiết kế để mỗi file mã nguồn giữ ở quy mô **120 – 280 dòng** (không bao giờ bị cắt cụt ở giới hạn `60.000` ký tự của `projectFiles.ts`):

```text
footpredict-maxwell/
  SPEC.md                         # Nguồn sự thật duy nhất (schema, công thức kèo .25/.75, chữ ký class, mã thoát)
  README.md                       # Hướng dẫn tiếng Việt toàn diện (viết ở Goal 5)
  config/
    leagues.json                  # Khoá cứng đúng 3 giải: E0, D1, I1 + tham số mùa giải (38/34 vòng, winterpause)
    team_aliases.json             # Chuẩn hoá tên CLB Anh / Đức / Ý giữa các nguồn dữ liệu
    maxwell.json                  # Siêu tham số mặc định, ngưỡng EV tối thiểu, trần divergence cảnh báo
  scripts/
    download_football_data.py     # Tải CSV thật E0/D1/I1 từ football-data.co.uk (KHÔNG chạy trong test)
    import_half_corners.py        # Chuẩn hoá dữ liệu góc Hiệp 1 từ nguồn phụ trợ về canonical JSONL
  maxwell/
    __init__.py
    __main__.py                   # CLI entrypoint: check | ingest | backtest | predict | report
    core/
      types.py                    # HistoricalMatch, PreMatchFixture, PeriodPMF, MarketQuote, PredictionBundle
      config.py                   # Đọc & kiểm tra config/*.json, chặn giải đấu/loại cược ngoài phạm vi
      loader.py                   # Đọc CSV/JSONL, chuẩn hoá ngày/đội, xử lý chuyển mùa & Winterpause
      features.py                 # Point-in-Time Rolling Engine (Elo, EWMA 1H/2H, sút, góc, ngày nghỉ)
      distributions.py            # Toán rời rạc chuẩn: Poisson, NB2, Skellam, CMP (Maxwell), ZIP, Dixon-Coles, tích chập
      settlement.py               # Kết toán chính xác 5 trạng thái cho mọi mốc .0 / .25 / .5 / .75, EV, Fair Odds, Kelly
      odds.py                     # Khử biên lợi nhuận nhà cái (Multiplicative & Shin de-vigging)
      metrics.py                  # RPS, Graded Brier, LogLoss, ECE 10-bin calibration, CLV, Walk-Forward ROI
      baselines.py                # Baseline 0 (Empirical League) & Baseline 1 (Unified Independent Poisson)
      walkforward.py              # Khung chạy Walk-Forward theo vòng đấu chống rò rỉ tương lai
    markets/
      base.py                     # Giao diện trừu tượng MarketModel & Registry 3x3
      ah/                         # Phân hệ 1: Kèo Châu Á (HT & FT)
        epl_ah.py                 # Mô hình 1.1: EPL Asymmetric Elo-Skellam + Fatigue
        bun_ah.py                 # Mô hình 1.2: Bundesliga Heavy-Tail Bivariate NB + Winterpause
        sa_ah.py                  # Mô hình 1.3: Serie A Draw-Inflated Dixon-Coles
        router.py
      goals/                      # Phân hệ 2: Tổng số Bàn thắng (HT & FT)
        epl_goals.py              # Mô hình 2.1: EPL Conway-Maxwell-Poisson (CMP)
        bun_goals.py              # Mô hình 2.2: Bundesliga Self-Exciting Contagion (1H -> 2H)
        sa_goals.py               # Mô hình 2.3: Serie A Zero-Inflated 1H + Score-Lock 2H
        router.py
      corners/                    # Phân hệ 3: Tổng số Phạt góc (HT & FT)
        ht_split.py               # Xử lý phân rã góc Hiệp 1 (Observed vs Beta-Binomial Thinning)
        epl_corners.py            # Mô hình 3.1: EPL NB2 Wing-Siege GLM
        bun_corners.py            # Mô hình 3.2: Bundesliga Shot-Conversion Gamma-Poisson
        sa_corners.py             # Mô hình 3.3: Serie A Stalemate-Conditioned Low-Block NB
        router.py
    calibration.py                # Hiệu chuẩn xác suất out-of-sample (Platt / Isotonic rời rạc)
    coherence.py                  # Kiểm toán nhất quán chéo (HT <= FT, cảnh báo mâu thuẫn AH vs OU_GOALS, divergence guard)
    reporting.py                  # Xuất JSON chuẩn + Báo cáo HTML/Markdown tĩnh tiếng Việt
  tests/
    fixtures/                     # Dữ liệu mẫu tất định offline (E0, D1, I1 × 2 mùa, có đội lên hạng, nghỉ đông, góc 1H)
    test_*.py                     # Bộ unit test + test chống rò rỉ + test bất biến toán học + test đầu-cuối
  data/                           # Dữ liệu thật & bộ nhớ đệm (không commit)
  reports/                        # Kết quả backtest & phiếu dự đoán vòng đấu (không commit)
```

### 5.2. Phân tích Bẫy Hạ tầng Python trong Shadow Workspace của "Công ty AI"
Khi khảo sát trực tiếp mã nguồn của `Agent_2` và môi trường máy chủ hiện tại:
- Hệ thống macOS đang có `/usr/bin/python3` là **Python 3.9.6** (chỉ có thư viện chuẩn + `sqlite3`, **chưa cài** `numpy`, `scipy`, `scikit-learn`) và đã cài sẵn **`uv 0.13.10`** (`/opt/homebrew/bin/uv`).
- Trong `src/verify/workspace.ts:28`, hằng số `DEFAULT_SYNC_EXCLUDE` liệt kê **`".venv"`**. Nghĩa là nếu tạo `.venv` ngay bên trong `/Users/phungha/AI-agent/footpredict-maxwell/.venv`, bước kiểm tra `prepareShadow()` sẽ **không chép `.venv` sang `data/workspaces/`**, làm gãy tức thì lệnh `.venv/bin/python`!
- Trong `src/verify/sandbox.ts`, Seatbelt profile `VERIFY_SANDBOX=1` cho phép **đọc** mọi thư mục chương trình trên đĩa (trừ `.ssh`, `.aws`, `.gnupg`, `.env`, `.netrc`, `.config/gh`) và chỉ cho phép **ghi** vào thư mục shadow + `/tmp`.

Từ đó có đúng **2 lựa chọn hạ tầng khả thi 100%** (cần chốt ở Mục 10 — `Q2`):

| Tiêu chí | **Lựa chọn R1 (Khuyến nghị): Shared Venv Python 3.12 qua `uv` đặt ngoài `.venv`** (`/Users/phungha/AI-agent/.envs/maxwell-py312`) | **Lựa chọn R2: Python 3.9.6 Thuần Thư viện Chuẩn (`stdlib only`)** (giống `FootPredict v1` & `Trend-Radar`) |
|---|---|---|
| **Cách thiết lập ở Bước C0** | Chạy 1 lần duy nhất bằng `uv`: tạo venv Python 3.12 tại `/Users/phungha/AI-agent/.envs/maxwell-py312` với 2 gói gọn nhẹ `numpy`, `scipy` | Không cần tạo gì; dùng thẳng `python3` của máy |
| **Tương thích `DEFAULT_SYNC_EXCLUDE` & `VERIFY_SANDBOX`** | **100% tương thích**: không bị `rsync` bỏ sót, không tốn thời gian chép hàng chục MB qua mỗi task, đọc an toàn từ Seatbelt sandbox | **100% tương thích** |
| **Tốc độ & Độ chính xác Tối ưu hoá 9 Mô hình MLE** | Cực cao: có `scipy.optimize.minimize` (L-BFGS-B chuẩn), vector hoá lưới $15 \times 15$ và $36 \times 36$ dưới `0.2ms`/trận; backtest 3 giải × 4 mùa (~4.300 trận) xong trong **2–4 giây**; dùng được cú pháp Python 3.12 hiện đại | Phải tự viết bộ tối ưu L-BFGS / Coordinate Ascent / IRLS bằng Python thuần; dễ gặp lỗi tràn số học ở hàm Gamma/Bessel hoặc chậm (30–90 giây) nếu AI viết vòng lặp lồng nhau chưa khéo; bị trói ở cú pháp Python 3.9 (cấm `X \| Y`, cấm `match/case`) |

---

## 6. Quy trình Đánh giá, Kiểm chuẩn & Ngưỡng Cảnh báo Rủi ro

Theo đúng nguyên tắc trong `playbooks/AG-04.md` (*"Kết quả model luôn đặt cạnh baseline; model không hơn baseline thì nói thẳng, không tô vẽ"*) và `playbooks/AG-11.md`:

1. **Khung Walk-Forward Theo Vòng đấu (`Matchday Expanding/Sliding Walk-Forward`)**:
   - Dữ liệu sắp xếp tăng dần theo thời gian. Mùa đầu tiên (hoặc 15 vòng đầu tiên trên fixture nhỏ) dùng làm giai đoạn khởi động (*warm-up*) để hội tụ tham số sức mạnh đội bóng, không tính vào điểm đánh giá.
   - Tham số MLE của 9 mô hình được **tái ước lượng theo từng tuần / vòng đấu (`matchday batch refit`)**, trong khi trạng thái động (Elo, EWMA bàn thắng/sút/góc, ngày nghỉ) được **cập nhật tức thời sau từng ngày thi đấu hoàn tất**. Cách này vừa đúng thực tế vận hành trước mỗi vòng đấu cuối tuần, vừa nhanh gấp ~10 lần so với gọi bộ tối ưu MLE lại từ đầu sau từng trận lẻ.
2. **Bộ Chỉ số Đo lường Đa tầng (tách riêng theo từng bộ `(Giải đấu, Loại cược, Hiệp đấu)` — tổng cộng $3 \times 3 \times 2 = 18$ bảng điểm)**:
   - **Chất lượng phân phối xác suất**: **RPS (Ranked Probability Score)** trên toàn bộ phân phối hiệu số/tổng bàn/tổng góc và **Graded Log-Loss / Graded Brier Score** tại đường kèo chính (xử lý chuẩn trạng thái thắng nửa / thua nửa / hoà tiền).
   - **Độ hiệu chỉnh xác suất (Calibration)**: **ECE (Expected Calibration Error)** chia 10 khoảng xác suất — đảm bảo khi hệ thống báo xác suất ăn kèo là `60%`, tần suất thắng thực tế trong lịch sử nằm sát vùng `60%`.
   - **Đối chứng kinh tế (chỉ tính trên tập trận có tỷ lệ kèo thật)**: **CLV (Closing Line Value)** và **Walk-Forward ROI** với cả *Flat Stake* lẫn *1/8 Fractional Kelly* (kèm khoảng tin cậy Bootstrap 95% để phân biệt lợi thế thật với may mắn cỡ mẫu nhỏ).
3. **Ba Thước đo Đối chứng Bắt buộc (`Mandatory Baselines`)**:
   - **Baseline 0**: Tần suất thực nghiệm lịch sử của riêng từng giải (`Empirical Marginal`).
   - **Baseline 1**: Mô hình Poisson độc lập dùng chung công thức cho cả 3 giải và suy ra cả `AH` lẫn `OU_GOALS` (dùng để **chứng minh bằng con số thực nghiệm** giá trị gia tăng của việc tách 9 mô hình chuyên biệt!).
   - **Baseline 2**: Xác suất ngầm định đã khử vig từ nhà cái Pinnacle / trung bình thị trường (`Market De-vigged Benchmark`).
4. **Hàng rào An toàn Thực chiến (`Anomaly & Divergence Guards`)**:
   - Do hệ thống không nạp dữ liệu chấn thương/treo giò phút chót hay đội hình xuất phát 60 phút trước giờ bóng lăn, nếu xác suất của mô hình ở chế độ `pure-stat` lệch quá **`15%`** so với xác suất ngầm định của thị trường (`max_market_divergence = 0.15`), hệ thống **không tự động khuyến nghị cược mạnh**, mà gắn cờ cảnh báo `MARKET_DIVERGENCE_WARNING` (nghi ngờ có biến động đội hình/thời tiết/động lực ngoài dữ liệu thống kê) để người dùng kiểm tra tin tức trước khi quyết định.

---

## 7. Kế hoạch Giao việc Thực chiến cho "Công ty AI" (1 Bước Chuẩn bị `C0` + 5 Goal Nối tiếp)

### 7.1. Sơ đồ Phân phối Nhân sự theo 16 Vị trí của "Công ty AI"

| Vị trí | Khối | Vai trò cụ thể trong dự án `FootPredictMaxwell` |
|---|---|---|
| **`AG-01`** (Product Lead) | Điều hành | Phân rã từng Goal thành cây Epic → Subtask, gán `readFiles`/`writeFiles`, kiểm soát không trùng file ghi song song |
| **`AG-11`** (Data Lead — `strong`) | Dữ liệu & AI | Chủ trì các Epic dữ liệu & 9 mô hình định lượng; chạy test tích hợp số liệu từ đầu đến cuối trên fixture |
| **`AG-03`** (Data Engineer) | Dữ liệu & AI | Viết `loader.py`, chuẩn hoá tên đội/mùa/nghỉ đông, `ht_split` adapter, lưu trữ nguyên tử, bộ `tests/fixtures/` |
| **`AG-04`** (Data Scientist) | Dữ liệu & AI | Trực tiếp viết `distributions.py`, `features.py`, 9 mô hình chuyên biệt (`EPL/BUN/SA × AH/GOALS/CORNERS`), `calibration.py`, `metrics.py` |
| **`AG-05`** (Tech Lead — `strong`) | Kỹ thuật | Chủ trì kiến trúc module `maxwell/`, hợp đồng `MarketModel`, registry, CLI và báo cáo tổng hợp |
| **`AG-13`** (Backend Developer) | Kỹ thuật | Viết `settlement.py`, `odds.py`, `walkforward.py`, `coherence.py`, `reporting.py` và CLI `__main__.py` |
| **`AG-08`** (QA Lead — `gated`) | Chất lượng | Viết bộ kiểm thử độc lập chống rò rỉ thời gian (`Causality Mutation`), kiểm toán bất biến `HT ≤ FT` & kết toán kèo `.25/.75`, nghiệm thu cuối |
| **`AG-15`** (Security Eng — `strong`, `gated`) | Chất lượng | Kiểm tra chống CSV injection/path traversal, cấm gọi mạng trong test, quét rò rỉ đường dẫn cá nhân/secret |
| **`AG-09`** (Content & SEO) | Sản phẩm | Soạn `README.md` tiếng Việt chuẩn xác, giải thích cách đọc phiếu dự đoán, ý nghĩa EV/Kelly và giới hạn mô hình |

*(Các vị trí không phù hợp bản chất dự án như `AG-14` iOS Developer hay 3D WebGL của `AG-06` được chủ động không giao việc để tránh sinh subtask hình thức).*

### 7.2. Lộ trình 6 Bước Triển khai (`C0` → `G1` → `G2` → `G3` → `G4` → `G5`)

```mermaid
flowchart LR
  P0["Tiền điều kiện: Chốt & chạy sạch bản nâng cấp lõi Công ty AI (PLAN1.md)"] --> C0["Bước C0 (Claude Code / Chủ repo): Tạo thư mục sạch, SPEC.md, config/*.json, tests/fixtures/, tải CSV thật vào data/raw/"]
  C0 --> G1["Goal 1 (Công ty AI): Hạt nhân Dữ liệu, Đặc trưng Point-in-Time, Toán Kèo .25/.75, Walk-Forward & Baselines"]
  G1 --> G2["Goal 2 (Công ty AI): Phân hệ 1 — 3 Mô hình Kèo Châu Á (EPL-AH, BUN-AH, SA-AH cho HT & FT)"]
  G2 --> G3["Goal 3 (Công ty AI): Phân hệ 2 — 3 Mô hình Tổng Bàn thắng (EPL-GOALS, BUN-GOALS, SA-GOALS cho HT & FT)"]
  G3 --> G4["Goal 4 (Công ty AI): Phân hệ 3 — 3 Mô hình Tổng Phạt góc (EPL-CORNERS, BUN-CORNERS, SA-CORNERS cho HT & FT)"]
  G4 --> G5["Goal 5 (Công ty AI): Hiệu chuẩn Out-of-Sample, Kiểm toán Liên thị trường, CLI, Báo cáo HTML/JSON & Hardening"]
```

#### Bước `C0` — Khởi tạo Nền Vững chắc trước khi bấm chạy Công ty AI (Claude Code thực hiện 1 lần)
Rút kinh nghiệm trực tiếp từ `Trend-Radar` (`PLAN1.md` H2, H3): nhân sự AI trong pipeline không ra mạng và không được tự sáng tác hợp đồng dữ liệu. Bước `C0` chuẩn bị sẵn:
1. Khởi tạo thư mục git sạch `/Users/phungha/AI-agent/footpredict-maxwell` (và môi trường Python cố định nếu chốt lựa chọn `R1`).
2. Viết **`SPEC.md`** đầy đủ từng trường dữ liệu, chữ ký hàm `fit`/`predict`, bảng chân trị kết toán kèo `.0/.25/.5/.75` (kèm 8 ví dụ số cụ thể để AI đối chiếu unit test), mã thoát CLI (`0` thành công, `2` cấu hình/tham số sai hoặc giải ngoài `{E0, D1, I1}`, `3` dữ liệu đầu vào hỏng).
3. Viết sẵn `config/leagues.json`, `config/team_aliases.json`, `config/maxwell.json`.
4. Sinh bộ **`tests/fixtures/` tất định, gọn nhẹ (~360 trận mẫu = 3 giải × 2 mùa × 6–8 đội)**: có quy luật thống kê ngầm đúng đặc trưng từng giải (ví dụ fixture `D1` có phương sai bàn thắng cao + kỳ nghỉ đông 28 ngày + 1 đội lên hạng; fixture `I1` có tỷ lệ hoà thấp điểm cao; fixture `E0` có biên độ góc cao; có cả trận đủ `ht_hc/ht_ac` lẫn trận thiếu `ht_hc/ht_ac` và trận khuyết kèo) để mọi bài test chạy dưới **2 giây** và chứng minh được mô hình chuyên biệt thắng đoán ngây thơ.
5. Tải sẵn CSV lịch sử thật (4–5 mùa gần nhất của `E0`, `D1`, `I1` từ `football-data.co.uk`) vào `data/raw/` (nằm trong `.gitignore`, chỉ dùng khi chủ repo chạy lệnh `backtest --data data/raw` thật ngoài bộ unit test).

#### Chi tiết Chia nhỏ 5 Goal cho "Công ty AI" (Đảm bảo 0 xung đột file, 0 quá tải ngữ cảnh)

| Goal | Phạm vi chức năng | Cấu trúc Epic & Subtask dự kiến (≤ 3 Epic, ≤ 8 Subtask) | Cổng Nghiệm thu Bắt buộc (`verifyCommands`) |
|---|---|---|---|
| **Goal 1 (`G1`)**: Hạt nhân `maxwell/core/` & Baselines | Schema chống rò rỉ, nạp dữ liệu 3 giải, xử lý chuyển mùa + Winterpause, đặc trưng Point-in-Time, toán kèo `.0/.25/.5/.75`, khử vig, metrics, khung Walk-Forward, Baseline 0 & 1 | **E1 (`AG-11`)**: `S1` (`AG-03`: `config.py`, `types.py`, `loader.py` + test whitelist 3 giải & chuyển mùa) · `S2` (`AG-04`: `features.py`, `distributions.py` + test không rò rỉ ngày)<br>**E2 (`AG-05`)**: `S1` (`AG-13`: `settlement.py`, `odds.py` + test đủ 5 trạng thái kèo `.25/.75`) · `S2` (`AG-04`: `metrics.py`, `baselines.py`, `walkforward.py` + test walk-forward trên fixtures) | Toàn bộ unit test `core` xanh; truyền giải `SP1` bị chặn ngay; đảo kết quả tương lai không đổi đặc trưng quá khứ; tổng 5 xác suất kết toán $= 1 \pm 10^{-9}$ |
| **Goal 2 (`G2`)**: Phân hệ Kèo Châu Á (`markets/ah/`) | 3 mô hình `EPL-AH`, `BUN-AH`, `SA-AH` cho cả `HT` và `FT` + bộ định tuyến `ah/router.py` | **E1 (`AG-11`) — 3 subtask chạy song song hoàn toàn (`dependsOn: []`)**:<br>• `S1` (`AG-04`): `epl_ah.py` + `test_ah_epl.py`<br>• `S2` (`AG-04`): `bun_ah.py` + `test_ah_bun.py`<br>• `S3` (`AG-04`): `sa_ah.py` + `test_ah_sa.py`<br>**E2 (`AG-05`)**: `S1` (`AG-13`): `markets/base.py`, `markets/ah/router.py` + `test_ah_walkforward.py` | Mỗi subtask chỉ đọc ≤ 5 file `core` và ghi đúng 2 file mới; phân phối hiệu số `HT` và `FT` hợp lệ; RPS của cả 3 mô hình trên fixture tốt hơn Baseline 0 |
| **Goal 3 (`G3`)**: Phân hệ Tổng Bàn thắng (`markets/goals/`) | 3 mô hình `EPL-GOALS` (CMP), `BUN-GOALS` (Contagion `1H→2H`), `SA-GOALS` (ZIP + Score-Lock) cho `HT` & `FT` | **E1 (`AG-11`) — 3 subtask chạy song song (`dependsOn: []`)**:<br>• `S1` (`AG-04`): `epl_goals.py` + `test_goals_epl.py`<br>• `S2` (`AG-04`): `bun_goals.py` + `test_goals_bun.py`<br>• `S3` (`AG-04`): `sa_goals.py` + `test_goals_sa.py`<br>**E2 (`AG-05`)**: `S1` (`AG-13`): `markets/goals/router.py` + `test_goals_walkforward.py` | Khẳng định toán học $\forall x \ge 0: P(T_{G,1H} > x) \le P(T_{G,FT} > x)$ trên mọi trận; kiểm chứng CMP chuyển đổi đúng $\nu < 1$ và $\nu > 1$; RPS thắng Baseline 0 |
| **Goal 4 (`G4`)**: Phân hệ Tổng Phạt góc (`markets/corners/`) | Bộ phân rã góc Hiệp 1 (`ht_split.py`) + 3 mô hình `EPL-CORNERS`, `BUN-CORNERS`, `SA-CORNERS` cho `HT` & `FT` | **E1 (`AG-11`)**: `S1` (`AG-03`: `ht_split.py` + `test_corner_ht_split.py`) · `S2` (`AG-04`: `epl_corners.py`) · `S3` (`AG-04`: `bun_corners.py`) · `S4` (`AG-04`: `sa_corners.py`)<br>**E2 (`AG-05`)**: `S1` (`AG-13`: `markets/corners/router.py` + `test_corners_walkforward.py`) | Bất biến $P(T_{C,1H} > x) \le P(T_{C,FT} > x)$; test rõ cả 2 nhánh `observed` và `missing` nhãn góc 1H; backtest 1H góc chỉ chấm trên mẫu `observed` |
| **Goal 5 (`G5`)**: Hiệu chuẩn, Kiểm toán Chéo, CLI, Báo cáo & Gia cố Chất lượng | Hiệu chuẩn xác suất, kiểm tra nhất quán liên thị trường, CLI hoàn chỉnh (`check`, `ingest`, `backtest`, `predict`, `report`), kiểm thử bảo mật/hiệu năng, `README.md` | **E1 (`AG-05`)**: `S1` (`AG-04`: `calibration.py` + `coherence.py`) · `S2` (`AG-13`: `reporting.py` + `__main__.py` CLI)<br>**E2 (`AG-08`)**: `S1` (`AG-15`: `test_security_and_scope.py` — cấm mạng, CSV độc hại, khoá phạm vi 3 giải × 3 cược) · `S2` (`AG-08`: `test_e2e_causality_and_perf.py`)<br>**E3 (`AG-12`)**: `S1` (`AG-09`: `README.md` tiếng Việt + `scripts/download_football_data.py`) | Chuỗi CLI đầu-cuối chạy xanh `< 15s` trên fixtures; báo cáo xuất đủ 18 lát cắt `(3 giải × 3 cược × 2 hiệp)` đặt cạnh Baseline 0/1/2; 0 test bị `skipped`; 0 đường dẫn cá nhân/secret |

---

## 8. Quy tắc Viết Prompt Giao việc để Đạt Tỉ lệ Hoàn thành Cao Nhất trên "Công ty AI"

Áp dụng trực tiếp các bài học đắt giá từ 55 task của `Trend-Radar` ([PLAN1.md](PLAN1.md)):
1. **Tiền điều kiện bắt buộc trước Goal 1**: Hoàn tất chốt, chạy test và khởi động lại dashboard với các bản sửa lỗi lõi của `PLAN1.md` (đặc biệt là sửa lỗi `NaN` ở `planReviewPrompt`, tóm tắt bằng chứng review Epic `== Orchestrator evidence summary ==`, cô lập git khi task bị reject, và chuẩn hoá đường dẫn `**main**.py` / `**init**.py`).
2. **Mỗi Subtask trong Prompt Goal phải chỉ mặt đặt tên `Đọc:` và `Ghi:`**: Để `projectFiles.ts` nạp sẵn đúng 3–5 file cần thiết ngay từ lượt đầu, giúp Claude ở bước `architecture` không phải dò mù bằng `Glob/Read` tới chạm trần `8 turns`.
3. **Nghiêm cấm sửa file test của Goal trước**: Goal sau chỉ bổ sung file test mới (`tests/test_goals_*.py`, `tests/test_corners_*.py`…); toàn bộ bộ test cũ chạy chung qua lệnh nền để bảo vệ chống hồi quy (*regression lock*).
4. **Cấm `@unittest.skip` trên đường kiểm thử chính**: Mọi dữ liệu cần cho test phải nằm sẵn trong `tests/fixtures/` hoặc sinh tất định với `random.Random(42)` trong `tempfile.TemporaryDirectory()`.

---

## 9. Phân tích Rủi ro & Biện pháp Giảm thiểu

| # | Rủi ro kỹ thuật / định lượng | Mức độ | Biện pháp giảm thiểu thiết kế sẵn trong kiến trúc |
|---|---|---|---|
| **R1** | **Overfitting (Quá khớp) khi chia nhỏ mô hình theo từng giải** (mỗi giải chỉ có 306–380 trận/mùa, tức ~1.200–1.500 trận trong 4 mùa) | **Cao** | Dùng **mô hình xác suất có cấu trúc tham số ít chiều (Parametric GLM / Count Models + Regularization L2 về trung bình giải)** thay vì cây quyết định sâu nhiều tham số hay mạng nơ-ron; áp dụng co rút Bayes (Shrinkage) cho các đội mới lên hạng hoặc đầu mùa giải |
| **R2** | **Thiếu dữ liệu phạt góc Hiệp 1 (`ht_hc`, `ht_ac`) và kèo lịch sử Hiệp 1 / Góc trong nguồn miễn phí** | **Cao** | Thiết kế sẵn `CanonicalMatchRecord` 2 tầng + `ht_split.py` (Beta-Binomial Thinning khi khuyết nhãn, gắn cờ `degraded_1h_corners`), và **tách riêng chỉ số backtest trên mẫu có nhãn thật** để không bao giờ báo cáo độ chính xác ảo |
| **R3** | **Ảo tưởng lợi nhuận (Backtest Mirage) do không tính biến động đội hình / chấn thương phút chót** | **Trung bình - Cao** | Đặt ngưỡng `min_edge` mặc định `≥ 3%`, tích hợp `MARKET_DIVERGENCE_WARNING` khi model lệch quá `15%` so với kèo thị trường, và luôn in khoảng tin cậy Bootstrap 95% cạnh con số ROI |
| **R4** | **Nghịch lý xác suất giữa Hiệp 1 và Cả trận hoặc giữa Kèo Châu Á và Tài/Xỉu bàn thắng** | **Trung bình** | Ràng buộc cấu trúc sinh `FT = 1H ⊕ 2H` qua tích chập có điều kiện (đảm bảo tuyệt đối `P(HT > x) ≤ P(FT > x)`), kèm module `coherence.py` kiểm toán chéo giữa kỳ vọng hiệu số `AH` và tổng bàn thắng `OU_GOALS` |
| **R5** | **Lỗi thực thi của Công ty AI (mất `__init__.py` → `**init**.py`, nghẽn review tích hợp Epic, thiếu `.venv` trong shadow workspace)** | **Trung bình** | Triển khai sau khi bật bản vá P0–P2 của `PLAN1.md`; đặt môi trường Python cố định ngoài `.venv` (hoặc dùng stdlib); giữ mỗi file `< 280` dòng và song song hoá 3 mô hình mỗi Goal không chung `writeFiles` |

---

## 10. Các Điểm Thiết kế Trọng yếu Cần AI Khác Phản biện & Chủ Repo Chốt (`Q1` – `Q8`)

> Phần này liệt kê rõ các ngã rẽ thiết kế có đánh đổi thực chất để **AI phản biện đọc xét nét từng điểm**, chỉ ra lỗ hổng (nếu có) và đề xuất phương án tối ưu hơn trước khi viết `SPEC.md` ở bước `C0`.

| Mã | Vấn đề cần phản biện / chốt | Đề xuất hiện tại của `PLAN2.md` | Câu hỏi mở dành cho AI phản biện & Chủ repo |
|---|---|---|---|
| **`Q1`** | **Cấu trúc "3 mô hình / 3 loại dự án" vs Monorepo** | Dùng **PA-3**: 1 kho mã `/Users/phungha/AI-agent/footpredict-maxwell` có 1 tầng `core/` dùng chung + **3 phân hệ mô hình độc lập** (`markets/ah`, `markets/goals`, `markets/corners`), bên trong mỗi phân hệ có **3 mô hình riêng cho 3 giải** (= 9 mô hình chuyên biệt) | Có lý do nào thực sự đáng giá để tách hẳn thành 3 thư mục dự án vật lý rời nhau (chấp nhận nhân bản code nạp dữ liệu & kết toán kèo `.25/.75`) hay giữ PA-3 là tối ưu nhất? |
| **`Q2`** | **Hạ tầng Python Runtime với `DEFAULT_SYNC_EXCLUDE` (`.venv`)** | Chọn **Lựa chọn R1**: tạo sẵn 1 môi trường Python 3.12 cố định qua `uv` tại `/Users/phungha/AI-agent/.envs/maxwell-py312` chỉ cài `numpy` + `scipy` để tối ưu MLE chính xác và chạy nhanh gấp ~30 lần, không bị `rsync --exclude .venv` làm gãy | Nên dùng **R1 (`uv` Python 3.12 + `numpy`/`scipy`)** hay ép toàn bộ 9 mô hình về **R2 (Python 3.9.6 thuần thư viện chuẩn, 0 dependency)** như `FootPredict v1` và `Trend-Radar`? |
| **`Q3`** | **Nguồn dữ liệu thực tế cho Phạt góc Hiệp 1 (`1H Corners`) và Kèo lịch sử** | Ghép `football-data.co.uk` (lõi nhiều mùa) với adapter nạp JSON/CSV phụ trợ cho góc Hiệp 1 & kèo mở rộng; khi thiếu nhãn góc 1H ở mùa cũ thì dùng Beta-Binomial Thinning để xuất dự đoán nhưng **chỉ chấm điểm backtest 1H góc trên tập có nhãn thật** | Chủ repo dự kiến cấp nguồn dữ liệu nào cho góc Hiệp 1 (API-Football, SofaScore/Flashscore CSV tự thu, hay chỉ chạy trước trên dữ liệu có sẵn)? Có cần viết thêm script thu thập dữ liệu góc 1H ở bước `C0` không? |
| **`Q4`** | **Lựa chọn thuật toán trong 9 ô của Ma trận Mô hình ($3 \times 3$)** | Giữ thuần **9 mô hình phân phối xác suất tham số có cấu trúc + L2 shrinkage** (Skellam tương quan, Bivariate NB, Dixon–Coles Draw-Inflated, CMP, Self-Exciting Contagion, ZIP Score-Lock, NB2 Wing-Siege, Gamma-Poisson Shot, Stalemate NB) | Với cỡ mẫu ~1.500 trận/giải (4 mùa), có ô nào (ví dụ `OU_CORNERS` cả trận) nên thay hoặc kết hợp stacking với **Gradient Boosted Trees / Quantile Regression** (nếu dùng `scikit-learn`), hay mô hình phân phối tham số vẫn bền vững và ít overfit hơn? |
| **`Q5`** | **Khớp nối nhất quán giữa `AH` và `OU_GOALS` trong cùng 1 trận** | Tách 2 phân hệ độc lập để tối ưu đúng phương sai riêng của hiệu số vs tổng bàn, sau đó kiểm toán chéo ở `coherence.py` (cảnh báo hoặc hiệu chỉnh nhẹ bằng Kullback–Leibler projection nếu hai phân phối mâu thuẫn cực đoan) | Nên giữ **độc lập hoàn toàn + cảnh báo mâu thuẫn** (để không làm loãng ưu thế chuyên biệt của từng model) hay ép **chiếu đồng thời (joint matrix IPF / KL projection)** để `AH` và `OU_GOALS` luôn suy ra từ một ma trận tỷ số hiệu chỉnh cuối cùng? |
| **`Q6`** | **Sử dụng tỷ lệ kèo nhà cái ở lúc dự đoán (`pure-stat` vs `market-blend`)** | Mặc định chạy và đánh giá chính trên **`--mode pure-stat`** (không đọc odds lúc dự đoán); hỗ trợ `--mode market-blend` như tuỳ chọn riêng khi người dùng truyền kèo hiện tại vào lệnh `predict` | Có đồng ý lấy `pure-stat` làm tiêu chuẩn nghiệm thu chính để đo đúng thực lực của 9 mô hình không? |
| **`Q7`** | **Nhịp tái huấn luyện tham số trong Walk-Forward Backtest** | Tái ước lượng tham số MLE theo **từng tuần / vòng đấu (`weekly/matchday batch`)**, còn đặc trưng trạng thái (Elo, EWMA) cập nhật sau từng ngày thi đấu | Có cần chế độ tái ước lượng MLE sau từng trận lẻ (`per-match refit`) cho báo cáo nghiên cứu, hay `matchday batch` là đủ sát thực tế vận hành và an toàn về thời gian chạy? |
| **`Q8`** | **Hình thức đầu ra sử dụng hàng tuần của `FootPredictMaxwell`** | Công cụ dòng lệnh (`python -m maxwell ...`) xuất **JSON chuẩn + Báo cáo HTML tĩnh tiếng Việt tự chứa (`reports/matchday_<date>.html`)** mở xem trực tiếp trên trình duyệt mà không cần dựng server hay đụng vào dashboard `Agent_2` | Đầu ra CLI + file báo cáo HTML/Markdown tĩnh độc lập đã đủ nhu cầu tra cứu trước mỗi vòng đấu chưa, hay cần thêm một giao diện web cục bộ riêng nằm bên trong thư mục `footpredict-maxwell`? |
