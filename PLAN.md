# PLAN — việc đang chờ

> Danh sách **ngắn** các việc đã được nhắc tới nhưng chưa làm hoặc đang chờ mày chốt. AI đọc file này đầu phiên để biết đang cần làm gì, nên giữ file dưới ~40 dòng.
> Chi tiết từng hạng mục nằm ở file riêng (cột "Chi tiết"). Không ghi diễn biến phiên làm việc ở đây (nó thuộc về commit message).
> Cập nhật lần cuối: 2026-12-09 (việc 16: CEO chốt làm thật, đã có file chi tiết cho Sonnet; việc 14, 15 xong; còn Trend Radar bước C3, FbPredict T3 và deploy VPS)

## Đang chờ

Trạng thái: `Chờ chốt` (cần mày quyết định) · `Chờ yêu cầu` (đã bàn, chưa được bảo làm) · `Đang làm` · `Hoãn`.

| # | Việc | Trạng thái | Đang chờ gì | Chi tiết |
|---|---|---|---|---|
| 1 | Trend Radar: thu tin nóng/xu hướng từ báo, Google, YouTube, Threads… về tab "Xu hướng" | Đang làm | Mọi Goal và bước C0–C2 xong; hẹn giờ 2 mốc/ngày 09:00 và 21:00 (`TRENDRADAR_SLOTS`, chạy bù khi mở dashboard; đã làm 2026-12-06, cần khởi động lại dashboard), lượt chạy thật đầu tiên ổn (26/26 nguồn, key YouTube chạy). Còn: **chạy 3 ngày rồi đo và chỉnh trọng số** (bước C3 cuối). Quan sát: mỗi lượt chỉ phân loại 120 chủ đề nên phần lớn chủ đề còn "chưa phân loại". Số đo tự động đã commit và push 2026-12-06: khung "Số đo theo ngày" ở `/trends`, tin Telegram 21:30, `npm run trends:report`. Hẹn giờ chỉ chạy khi dashboard mở (máy mở khoảng 8–23 giờ); chỉnh trọng số do mày quyết sau khi xem số đo | [docs/plan-trend-radar.md](docs/plan-trend-radar.md), [số đo + quy trình](docs/plan-trend-radar-workflow.md) |
| 2 | Deploy chạy 24/24 trên VPS (theo `DEPLOY.md`, truy cập qua Tailscale hoặc Cloudflare Tunnel; Vercel không dùng được vì app cần tiến trình chạy liên tục, đĩa ghi được và đăng nhập `agy`/`claude`/Muse trên máy). PR #4 vào `main` đã mở, chưa merge | Hoãn | Chốt 2026-12-06: máy mở khoảng 8–23 giờ nên chưa cần VPS (Xu hướng chạy bù khi mở dashboard). Quay lại khi cần chạy công ty AI/Auto Video qua đêm hoặc mở từ xa (Tailscale trên Mac là đủ cho mở từ xa). Nếu làm: thuê VPS x86_64 (4 vCPU, 8 GB, Ubuntu 24.04), chọn Tailscale hay Cloudflare, đăng nhập `claude`, `agy`, Muse trên server (`DEPLOY.md` chưa có bước `agy`); PR #4 đã merge vào `main` | [DEPLOY.md](DEPLOY.md) |
| 4 | FbPredict T3: sau 2–3 vòng đấu (khoảng 2026-12-21), xem sổ kèo (12 kèo 1xBet tự vào sổ mỗi lượt, ROI và cận dưới theo ô, log-loss mô hình so với nhà cái) rồi chỉnh ngưỡng: `minEdge` (đang 0,03), `bootstrap.minBets` (đang 30) của đề xuất, và hệ số đội hình nếu dịch chuyển đi ngược kết quả | Chờ yêu cầu | Đủ trận đã kết toán trong sổ kèo; mày bảo "làm T3" | [docs/plan-fbpredict.md](docs/plan-fbpredict.md) (mục 8, 13) |
| 16 | Auto Video, trang chia sẻ: tự tìm và gắn highlight của kênh YouTube chính chủ dưới video nói về một trận bóng (5 giải vô địch quốc gia lớn của châu Âu + Cúp C1; YouTube Data API tìm video, API-Football nhận trận; tự hiện, có tin Telegram, CEO bỏ hoặc dán link tay). Chốt 2026-12-09 | Chờ mày thử | Mã, test (766 qua), tài liệu xong. Mày làm theo mục 4 của file chi tiết (cần việc 15 chạy thật: 2 biến `VIDEO_SHARE_*` trong `.env`, khởi động lại dashboard, `tailscale funnel`); đo lại Cúp C1 ở mốc 24 và 48 giờ (mục 5.2) | [docs/plan-video-highlight-embed.md](docs/plan-video-highlight-embed.md), số đo lần thử: [docs/plan-video-highlight-embed-trial.md](docs/plan-video-highlight-embed-trial.md) |

## Đã xong gần đây

- Auto Video, đọc tỉ số và link chia sẻ (2026-12-09; việc 14, 15; 714 test qua): `spokenScores` đổi "1-2" thành "một hai", "4-3-3" thành "bốn ba ba", khoảng số có đơn vị thành "đến" (phụ đề giữ chữ gốc, chỉ tiếng Việt, luật `NUMBER_RULE` ở 4 prompt); link `…/v/<mã>` qua cổng riêng `VIDEO_SHARE_PORT` (`share.ts`), cách bật Funnel ở [docs/operations.md](docs/operations.md). Chi tiết: [docs/plan-video-score-reading.md](docs/plan-video-score-reading.md), [docs/plan-video-share-link.md](docs/plan-video-share-link.md).
- Auto Video sau việc 12 (2026-12-09; việc 13): CEO xác nhận đã bấm "Dọn", khởi động lại dashboard và dựng phim thử khung dựng sẵn. Chi tiết: [docs/plan-video-upgrade.md](docs/plan-video-upgrade.md).
- Auto Video, nâng cấp kỹ thuật + giao diện (2026-12-09; việc 12): snapshot 2,0 → 0,52 MB, dữ liệu nặng tải khi mở, dọn dữ liệu, `approved`, chặng con, biểu mẫu ba thẻ, `styledRun.ts`, khung dựng sẵn `SCENES.md` + `mixkit.py`. Còn của mày: bấm "Dọn" (Cài đặt → Dung lượng, xem trước 2,69 GB), khởi động lại dashboard khi không có video chạy, dựng một phim để đo số lượt (K4). Chi tiết: [docs/plan-video-upgrade.md](docs/plan-video-upgrade.md).
- Auto Video, phim phong cách: tiếng động dưới giọng + ảnh thật (2026-12-09; 666 test qua, đã commit và merge): luật tiếng bút/nhạc đo bằng LU, người dựng xuất `out/stems`, `measureStems` báo lỗi vào vòng sửa; ô "Dùng ảnh thật" (mặc định bật) lấy ảnh và logo từ tối đa 5 link nguồn và Wikimedia Commons, ghi nguồn trên hình, trong `CREDITS` và mô tả; hai sơ đồ `lemo-opuscar-*` đã gắn bước mới. Chưa thử trên phim thật: khởi động lại dashboard, dựng một phim từ chủ đề Xu hướng có ≥ 4 link, nghe trên điện thoại, rồi chốt hai ngưỡng 20–24 LU và 12 LU (`STEM_RULES`). Chi tiết: [docs/plan-video-sound-photos.md](docs/plan-video-sound-photos.md).
- FbPredict (2026-12-09): Goal 1–8, tab, `api-pull` + backtest thật, hẹn giờ lấy đội hình chính thức; CEO xác nhận đã xử lý xong. Chưa làm: hiện kèo Pinnacle (T3 là việc 4). Chi tiết: [docs/plan-fbpredict.md](docs/plan-fbpredict.md).

## Cách cập nhật

- Có việc mới được nhắc tới mà chưa làm: thêm **một dòng** vào bảng, kèm "đang chờ gì". Việc phức tạp thì tạo `docs/plan-<tên>.md` và trỏ tới.
- Mỗi việc được giao, **hỏi lại người dùng** (ví dụ bằng `AskUserQuestion`) xem có cần tạo file chi tiết riêng để `PLAN.md` trỏ tới không; không tự quyết thay. Nếu cần, file đó phải đủ chi tiết để model nhỏ hơn (Sonnet…) làm theo mà không phải hỏi lại: quyết định đã chốt và lý do; file và hàm cần sửa; các bước theo thứ tự, mỗi bước có tiêu chí xong (lệnh/test phải qua); việc không được làm; chỗ nào phải chờ người dùng chốt.
- Việc đổi trạng thái: sửa dòng đó, rồi sửa ngày "Cập nhật lần cuối".
- Việc xong: chuyển thành một dòng ở "Đã xong gần đây" (giữ tối đa 5 dòng), xoá khỏi bảng.
- Việc bị bỏ: xoá khỏi bảng và ghi một dòng lý do vào file chi tiết (nếu có).
- Không chép chi tiết kỹ thuật vào đây: chỉ trạng thái và đường dẫn.
