# PLAN — việc đang chờ

> Danh sách **ngắn** các việc đã được nhắc tới nhưng chưa làm hoặc đang chờ mày chốt. AI đọc file này đầu phiên để biết đang cần làm gì, nên giữ file dưới ~40 dòng.
> Chi tiết từng hạng mục nằm ở file riêng (cột "Chi tiết"). Không ghi diễn biến phiên làm việc ở đây (nó thuộc về commit message).
> Cập nhật lần cuối: 2026-12-08 (việc 6: Gemini web xem cả phim phong cách qua chrome-devtools-mcp hoặc Playwright, mã xong, chưa commit, chưa thử trên phim thật; Auto Video: thêm ghi chú three.js r170 cho phong cách 3D, chưa commit, chưa đo trên phim thật; còn Trend Radar bước C3, FbPredict T3 và deploy VPS)

## Đang chờ

Trạng thái: `Chờ chốt` (cần mày quyết định) · `Chờ yêu cầu` (đã bàn, chưa được bảo làm) · `Đang làm` · `Hoãn`.

| # | Việc | Trạng thái | Đang chờ gì | Chi tiết |
|---|---|---|---|---|
| 1 | Trend Radar: thu tin nóng/xu hướng từ báo, Google, YouTube, Threads… về tab "Xu hướng" | Đang làm | Mọi Goal và bước C0–C2 xong; hẹn giờ 2 mốc/ngày 09:00 và 21:00 (`TRENDRADAR_SLOTS`, chạy bù khi mở dashboard; đã làm 2026-12-06, cần khởi động lại dashboard), lượt chạy thật đầu tiên ổn (26/26 nguồn, key YouTube chạy). Còn: **chạy 3 ngày rồi đo và chỉnh trọng số** (bước C3 cuối). Quan sát: mỗi lượt chỉ phân loại 120 chủ đề nên phần lớn chủ đề còn "chưa phân loại". Số đo tự động đã commit và push 2026-12-06: khung "Số đo theo ngày" ở `/trends`, tin Telegram 21:30, `npm run trends:report`. Hẹn giờ chỉ chạy khi dashboard mở (máy mở khoảng 8–23 giờ); chỉnh trọng số do mày quyết sau khi xem số đo | [docs/plan-trend-radar.md](docs/plan-trend-radar.md), [số đo + quy trình](docs/plan-trend-radar-workflow.md) |
| 2 | Deploy chạy 24/24 trên VPS (theo `DEPLOY.md`, truy cập qua Tailscale hoặc Cloudflare Tunnel; Vercel không dùng được vì app cần tiến trình chạy liên tục, đĩa ghi được và đăng nhập `agy`/`claude`/Muse trên máy). PR #4 vào `main` đã mở, chưa merge | Hoãn | Chốt 2026-12-06: máy mở khoảng 8–23 giờ nên chưa cần VPS (Xu hướng chạy bù khi mở dashboard). Quay lại khi cần chạy công ty AI/Auto Video qua đêm hoặc mở từ xa (Tailscale trên Mac là đủ cho mở từ xa). Nếu làm: thuê VPS x86_64 (4 vCPU, 8 GB, Ubuntu 24.04), chọn Tailscale hay Cloudflare, đăng nhập `claude`, `agy`, Muse trên server (`DEPLOY.md` chưa có bước `agy`); PR #4 đã merge vào `main` | [DEPLOY.md](DEPLOY.md) |
| 3 | FbPredict: công cụ dự đoán bóng đá 3 giải × 3 loại cược × 2 hiệp (FootPredictMaxwell, Công ty AI viết ở `/Users/phungha/AI-agent/footpredict-maxwell`) + tab "FbPredict" cạnh "Xu hướng" (Claude Code viết) | Đang làm | Xong 2026-12-07: Goal 1–8, tab, `api-pull` + backtest thật, hẹn giờ lấy đội hình chính thức 25 phút trước mỗi giờ đá (thử lại 10 phút trước nếu chưa có; `FBPREDICT_LINEUP_LEAD`, chỉ chạy khi dashboard mở). **Chờ mày:** khởi động lại dashboard. Chưa làm: hiện kèo Pinnacle. Key hết hạn 2027-01-07 | [docs/plan-fbpredict.md](docs/plan-fbpredict.md) (mục 12–13), [prompt Goal 1–5](docs/plan-fbpredict-goals.md), [prompt Goal 6–8](docs/plan-fbpredict-goals-api.md), [PLAN2.md](PLAN2.md) |
| 4 | FbPredict T3: sau 2–3 vòng đấu (khoảng 2026-12-21), xem sổ kèo (12 kèo 1xBet tự vào sổ mỗi lượt, ROI và cận dưới theo ô, log-loss mô hình so với nhà cái) rồi chỉnh ngưỡng: `minEdge` (đang 0,03), `bootstrap.minBets` (đang 30) của đề xuất, và hệ số đội hình nếu dịch chuyển đi ngược kết quả | Chờ yêu cầu | Đủ trận đã kết toán trong sổ kèo; mày bảo "làm T3" | [docs/plan-fbpredict.md](docs/plan-fbpredict.md) (mục 8, 13) |
| 5 | Auto Video, phim phong cách: `THREE_NOTES` (8 phong cách `3D & Miniature`) và mục "Motion craft" (mọi phong cách) nối vào prompt dựng (`styledFilm.ts`, đã merge); Gemini xem khung không chấm chuyển động vì `agy` chỉ lấy ~1 khung/giây từ video | Chờ yêu cầu | Mày bảo dựng lại phim Brick Toy (30–90 phút, tốn hạn mức) để so với bản cũ xem hai ghi chú có giúp không | [docs/auto-video.md](docs/auto-video.md) (mục Phim phong cách) |
| 6 | Auto Video: Gemini web xem cả phim phong cách thay `agy` (`VIDEO_FILM_REVIEW_VIA=mcp` qua chrome-devtools-mcp, hoặc `web` qua Playwright; mã xong 2026-12-08, chưa commit) | Chờ yêu cầu | Chưa chạy trên phim thật: mày bảo bật `VIDEO_FILM_REVIEW_VIA=mcp` và dựng lại một phim (Brick Toy) để đo giới hạn dung lượng/độ dài và so lỗi bắt được với bản khung hình; sau đó mới quyết có thêm tiêu chí chuyển động không. Có lần một lượt MCP hết 300 giây không có chữ (chưa rõ nguyên nhân). Lỗi nhỏ có sẵn: selector nút gửi của `drawOne` không khớp nhãn "Gửi tin nhắn" (chờ 10 giây rồi vẫn gửi bằng Enter) | [docs/auto-video.md](docs/auto-video.md) (mục Xem cả phim trên Gemini web), [docs/external-repos.md](docs/external-repos.md) |

## Đã xong gần đây

- Nâng cấp lõi Công ty AI theo `PLAN1.md` P0 → P3 (2026-12-06; 617 test qua, đã commit): sửa lỗi `NaN` ở review kế hoạch, bằng chứng review Epic (`evidence.ts`), thu hồi file chưa duyệt khi từ chối/`reset`, `PATCH:` SEARCH/REPLACE, `requiredInputs` + chặn git bẩn, `readFiles`/`writeFiles` + tuần tự hoá ghi chung, giữ kết quả đọc khi hết turn, chặn spec BLOCKED, sổ cái dự án, chặn test skipped 100%, log lời gọi có `stage/slotId/ok`. Chưa thử tay trên dashboard thật: cần thử một Goal có `requiredInputs` thiếu và một thư mục git bẩn. Chi tiết: [docs/architecture.md](docs/architecture.md).
- Nâng cấp tab Xu hướng theo `PLAN1.md` (2026-12-06): nút Dừng (lượt dừng tay không tính lỗi, mốc đó không chạy lại), báo cáo 21:30 chờ lượt đang chạy và vừa tin Telegram, `scoreParts`, `missed` theo mốc, badge, `trends.css` riêng, lọc/sắp xếp/ghim, mobile. Cần khởi động lại dashboard; chưa thử trên dữ liệu thật.
- Trend Radar bước C3 phần việc làm được ngay (2026-12-06): khoá + phục hồi file hỏng đã commit ở repo công cụ, chỉnh `MAX_REDIRECTS` và id theo SPEC, fixture YouTube thật, sơ đồ `trend-radar` ở `/flows`, key YouTube, hẹn giờ 6 giờ.
- Nâng cấp công ty AI theo bản `PLAN1.md` cũ (file này nay là báo cáo tab Xu hướng; 2026-12-06; đã commit sau khi CEO duyệt): playbook 16 vị trí + `checks`/`json_valid`, quy tắc chung vào `PROMPTS`, giao diện P0–P3 (`company.css`, Hộp duyệt danh sách + chi tiết), tách `app.js` thành `company/*.js`. Chưa thử tay trên dashboard thật.
- Công ty AI: nút chọn thư mục (hộp thoại macOS) và kết nối repo GitHub có sẵn khi tạo/duyệt kế hoạch (2026-12-05; chưa commit, chưa thử tay hộp thoại và clone thật).

## Cách cập nhật

- Có việc mới được nhắc tới mà chưa làm: thêm **một dòng** vào bảng, kèm "đang chờ gì". Việc phức tạp thì tạo `docs/plan-<tên>.md` và trỏ tới.
- Việc đổi trạng thái: sửa dòng đó, rồi sửa ngày "Cập nhật lần cuối".
- Việc xong: chuyển thành một dòng ở "Đã xong gần đây" (giữ tối đa 5 dòng), xoá khỏi bảng.
- Việc bị bỏ: xoá khỏi bảng và ghi một dòng lý do vào file chi tiết (nếu có).
- Không chép chi tiết kỹ thuật vào đây: chỉ trạng thái và đường dẫn.
