# PLAN — việc đang chờ

> Danh sách **ngắn** các việc đã được nhắc tới nhưng chưa làm hoặc đang chờ mày chốt. AI đọc file này đầu phiên để biết đang cần làm gì, nên giữ file dưới ~40 dòng.
> Chi tiết từng hạng mục nằm ở file riêng (cột "Chi tiết"). Không ghi diễn biến phiên làm việc ở đây (nó thuộc về commit message).
> Cập nhật lần cuối: 2026-12-04

## Đang chờ

Trạng thái: `Chờ chốt` (cần mày quyết định) · `Chờ yêu cầu` (đã bàn, chưa được bảo làm) · `Đang làm` · `Hoãn`.

| # | Việc | Trạng thái | Đang chờ gì | Chi tiết |
|---|---|---|---|---|
| 1 | Trend Radar: thu tin nóng/xu hướng từ báo, Google, YouTube, Threads… về tab "Xu hướng" | Chờ yêu cầu | D1–D8 đã chốt 2026-12-04; chờ mày nói "chốt" thì mới viết code (Giai đoạn 1) | [docs/plan-trend-radar.md](docs/plan-trend-radar.md) |

## Đã xong gần đây

(chưa có)

## Cách cập nhật

- Có việc mới được nhắc tới mà chưa làm: thêm **một dòng** vào bảng, kèm "đang chờ gì". Việc phức tạp thì tạo `docs/plan-<tên>.md` và trỏ tới.
- Việc đổi trạng thái: sửa dòng đó, rồi sửa ngày "Cập nhật lần cuối".
- Việc xong: chuyển thành một dòng ở "Đã xong gần đây" (giữ tối đa 5 dòng), xoá khỏi bảng.
- Việc bị bỏ: xoá khỏi bảng và ghi một dòng lý do vào file chi tiết (nếu có).
- Không chép chi tiết kỹ thuật vào đây: chỉ trạng thái và đường dẫn.
