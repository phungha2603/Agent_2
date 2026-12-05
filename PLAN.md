# PLAN — việc đang chờ

> Danh sách **ngắn** các việc đã được nhắc tới nhưng chưa làm hoặc đang chờ mày chốt. AI đọc file này đầu phiên để biết đang cần làm gì, nên giữ file dưới ~40 dòng.
> Chi tiết từng hạng mục nằm ở file riêng (cột "Chi tiết"). Không ghi diễn biến phiên làm việc ở đây (nó thuộc về commit message).
> Cập nhật lần cuối: 2026-12-05

## Đang chờ

Trạng thái: `Chờ chốt` (cần mày quyết định) · `Chờ yêu cầu` (đã bàn, chưa được bảo làm) · `Đang làm` · `Hoãn`.

| # | Việc | Trạng thái | Đang chờ gì | Chi tiết |
|---|---|---|---|---|
| 1 | Trend Radar: thu tin nóng/xu hướng từ báo, Google, YouTube, Threads… về tab "Xu hướng" | Đang làm | C0–C2 xong (thư mục công cụ + fixture, dịch vụ, trang `/trends`). Goal 1–2 xong và đã gộp về `/Users/phungha/AI-agent/trend-radar` (sự cố thư mục, mục 9 của workflow). Goal 3 chạy lại đã bị huỷ 2026-12-05 (kế hoạch `plan-1796400868430-wgbm`); phần `classify-request` và `apply` đã xong, commit `af5c396`, `c030319`; còn YouTube, `status`, nối `apply` vào CLI. Prompt Goal 3 đã viết lại gọn, chờ mày chạy lại (tắt tự duyệt), rồi Goal 4. Chờ thêm: API key YouTube; khởi động lại dashboard để có chốt chặn tên thư mục. Sau Goal 3: đổi `TRENDRADAR_INTERVAL_HOURS` thành 6 (bước C3) | [docs/plan-trend-radar.md](docs/plan-trend-radar.md), [quy trình + prompt](docs/plan-trend-radar-workflow.md) |
| 2 | Chặn cứng task thiếu file đầu vào do người cung cấp (hiện chỉ có quy tắc nhắc trong `playbooks/AG-01.md`, chưa có kiểm tra trong `planner.ts`/`scheduler.ts`) | Chờ yêu cầu | Mày bảo làm thì thêm khai báo file đầu vào vào kế hoạch và kiểm tra trước khi chạy | `playbooks/AG-01.md` |

## Đã xong gần đây

- Công ty AI: nút chọn thư mục (hộp thoại macOS) và kết nối repo GitHub có sẵn khi tạo/duyệt kế hoạch (2026-12-05; chưa commit, chưa thử tay hộp thoại và clone thật).

## Cách cập nhật

- Có việc mới được nhắc tới mà chưa làm: thêm **một dòng** vào bảng, kèm "đang chờ gì". Việc phức tạp thì tạo `docs/plan-<tên>.md` và trỏ tới.
- Việc đổi trạng thái: sửa dòng đó, rồi sửa ngày "Cập nhật lần cuối".
- Việc xong: chuyển thành một dòng ở "Đã xong gần đây" (giữ tối đa 5 dòng), xoá khỏi bảng.
- Việc bị bỏ: xoá khỏi bảng và ghi một dòng lý do vào file chi tiết (nếu có).
- Không chép chi tiết kỹ thuật vào đây: chỉ trạng thái và đường dẫn.
