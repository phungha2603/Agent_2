# Kế hoạch chi tiết — Thu thập tin nóng / xu hướng ("Trend Radar")

> Chi tiết của một hạng mục trong [PLAN.md](../PLAN.md) (danh sách việc đang chờ). Chỉ mở file này khi làm hạng mục Trend Radar.
> Dòng trạng thái của hạng mục này ở `PLAN.md` phải khớp với file này.

- Trạng thái chung: **Giai đoạn 0 — Đang soạn kế hoạch, chưa chốt, chưa viết code**
- Người chốt: chủ repo. AI chỉ đề xuất, chỉ bắt đầu viết code sau khi mục "Quyết định cần chốt" bên dưới được đánh dấu xong.

---

## 1. Mục tiêu

Tự động thu thập các thông tin **mới, hot, đang trending** từ nhiều nền tảng (báo, Google, YouTube, Threads, mạng xã hội khác, Facebook nếu khả thi), gom lại thành một danh sách chủ đề có chấm điểm độ nóng, để:

1. Xem nhanh trên dashboard (tab "Xu hướng") và nhận thông báo Telegram.
2. Dùng làm **nguồn ý tưởng** cho Auto Video và Auto Content SEO (bấm một nút để chuyển chủ đề sang).

**Không phải mục tiêu:** chép lại nguyên bài báo/bài đăng; thu dữ liệu cá nhân người dùng; đăng bài tự động.

## 2. Nhận định ngắn (căn cứ cho kế hoạch)

- Phần lớn nguồn VN lấy được hợp lệ và rẻ: RSS báo, Google News RSS, Google Trends VN, YouTube Data API.
- Threads: có API tìm theo từ khoá, nhưng không có danh sách "trending" sẵn.
- Facebook: không có đường chính thức để đọc bài công khai của Page không do mình quản lý (CrowdTangle đã đóng 08/2024). Mọi cách đều có giá: vi phạm điều khoản, tốn tiền, hoặc đi đường vòng qua báo + Google Trends.
- Công ty AI **viết công cụ** được; **không nên là nơi chạy** việc thu tin định kỳ (pipeline của công ty là mỗi task chạy một lần rồi `done`).

## 3. Quyết định cần chốt

Đánh dấu `[x]` khi đã chốt, ghi đáp án và ngày vào cột phải.

| # | Câu hỏi | Gợi ý của AI | Trạng thái |
|---|---|---|---|
| D1 | Làm thành tab trong repo này hay dự án riêng? | Tab trong repo này (dùng lại Telegram, Gemini, store, dashboard) | [ ] |
| D2 | Phạm vi địa lý/ngôn ngữ | Việt Nam, tiếng Việt trước; mở rộng sau | [ ] |
| D3 | Tần suất thu | 30 phút/lần cho báo + Trends; 2 giờ/lần cho YouTube (tiết kiệm hạn mức) | [ ] |
| D4 | Facebook | Không cào trong Giai đoạn 1–2; xem lại ở Giai đoạn 3 | [ ] |
| D5 | Có cho phép trả phí dịch vụ ngoài (Apify…) không? | Chưa; chỉ cân nhắc ở Giai đoạn 3 | [ ] |
| D6 | Danh sách báo ban đầu | VnExpress, Tuổi Trẻ, Thanh Niên, Dân trí, Zing, VietnamNet, Tiền Phong | [ ] |
| D7 | Chủ đề quan tâm | Chưa rõ: toàn bộ, hay lọc theo lĩnh vực của mày? | [ ] |
| D8 | Thời gian lưu dữ liệu | 30 ngày, sau đó chỉ giữ chủ đề + điểm | [ ] |

## 4. Kiến trúc đề xuất

```
Bộ thu theo nguồn (collector, mỗi nguồn một module, chạy độc lập)
  → chuẩn hoá về một dạng chung
  → bỏ trùng + gom các tin cùng chủ đề (Gemini)
  → chấm độ nóng
  → Gemini tóm tắt, phân loại, gợi ý góc khai thác
  → lưu JSON nguyên tử vào data/ (writeFileAtomic)
  → tab "Xu hướng" (dashboard) + thông báo Telegram
  → nút "Dùng làm ý tưởng" → Auto Video / Auto Content SEO
```

Nguyên tắc:
- **Một nguồn hỏng không làm hỏng cả hệ thống**: mỗi collector lỗi riêng, ghi trạng thái riêng, hiển thị trên giao diện.
- **Chạy nền riêng, có hẹn giờ** (giống Content SEO / Auto Video), không đi qua pipeline của công ty AI.
- **Gemini chỉ dùng ở bước gom/tóm tắt**, không dùng để thu thập.
- Lưu tiêu đề, tóm tắt ngắn, link, số liệu — **không lưu nguyên văn bài**.

## 5. Dạng dữ liệu (dự kiến, sẽ chỉnh khi viết code)

```
RawItem   { source, url, title, summary?, publishedAt, metrics?{views,likes,comments,shares}, fetchedAt }
Topic     { id, title, summary, category, items[RawItem], sources[], firstSeenAt, lastSeenAt,
            score, scoreParts{recency,breadth,velocity}, angles[] }
SourceRun { source, startedAt, endedAt, ok, itemCount, error? }
```

## 6. Chấm độ nóng (dự kiến)

`score = độ mới + độ rộng (số nguồn khác nhau cùng nhắc) + tốc độ tăng (so với lần thu trước)`

- Trọng số ban đầu chỉ là giả định, **chỉnh sau khi có dữ liệu thật** (ghi lại ở Nhật ký thay đổi).
- Tin chỉ có một nguồn duy nhất bị phạt điểm.

## 7. Các giai đoạn

Trạng thái mỗi giai đoạn: `Chưa bắt đầu` / `Đang làm` / `Chờ duyệt` / `Xong` / `Hoãn` / `Bỏ`.

### Giai đoạn 0 — Chốt kế hoạch  · **Đang làm**
- [x] Khảo sát hiện trạng repo (chưa có phần thu tin/xu hướng)
- [x] Viết PLAN.md
- [ ] Chốt các quyết định D1–D8
- [ ] Mày nói "chốt" thì mới sang Giai đoạn 1

### Giai đoạn 1 — Nguồn rủi ro thấp  · **Chưa bắt đầu**
Báo RSS, Google News RSS, Google Trends VN, YouTube mostPopular.
- [ ] Khung collector + dạng dữ liệu chung + `SourceRun`
- [ ] Collector: báo RSS
- [ ] Collector: Google News / Google Trends
- [ ] Collector: YouTube (cần API key)
- [ ] Bỏ trùng + gom chủ đề + chấm điểm
- [ ] Hẹn giờ chạy nền
- [ ] Tab "Xu hướng" + thông báo Telegram
- [ ] Test chạy trên **dữ liệu mẫu lưu sẵn** (không gọi trang thật)

Tiêu chí xong: chạy liên tục 3 ngày không lỗi nguồn nào kéo sập cả hệ thống; danh sách chủ đề đọc được và hợp lý khi mày xem thử; `npx tsc -p . --noEmit` sạch; test qua.

### Giai đoạn 2 — Mở rộng  · **Chưa bắt đầu**
- [ ] Threads (tìm theo từ khoá; cần tạo app Meta)
- [ ] TikTok Creative Center (hashtag/bài hát đang lên)
- [ ] Reddit (nếu cần)
- [ ] Nút chuyển chủ đề sang Auto Video / Auto Content SEO

### Giai đoạn 3 — Facebook  · **Hoãn (chờ quyết định D4/D5)**
Chỉ làm nếu Giai đoạn 1–2 chưa đủ. Chọn một: dịch vụ ngoài trả phí, hoặc theo dõi danh sách Page cụ thể bằng tài khoản phụ. Không dùng tài khoản chính.

## 8. Cách giao cho công ty AI

- Giao **từng việc nhỏ** theo checklist ở mục 7, không giao một câu "làm hệ thống trend".
- Mỗi Goal phải ghi rõ: nguồn nào, dữ liệu vào/ra, tiêu chí kiểm thử bằng dữ liệu mẫu.
- Việc công ty **không tự làm được**, mày làm: tạo API key YouTube, tạo app Threads/Meta, quyết định chi tiền dịch vụ ngoài, thiết lập Telegram.
- Việc chạy định kỳ là dịch vụ nền riêng, không phải task của công ty.

## 9. Rủi ro

| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Trang đổi giao diện làm collector hỏng | Trung bình | Ưu tiên RSS/API; mỗi collector lỗi riêng, có báo trên giao diện |
| Hết hạn mức API (YouTube…) | Thấp | Giảm tần suất, lưu đệm |
| Khoá tài khoản (Facebook/Threads) | Cao | Không dùng tài khoản chính; chỉ làm khi đã chốt D4/D5 |
| Bản quyền báo chí | Trung bình | Chỉ lưu tiêu đề + tóm tắt + link |
| Dữ liệu cá nhân (Nghị định 13/2023) | Trung bình | Chỉ thu chủ đề/bài công khai, không gom thông tin người dùng |
| Chi phí gọi Gemini tăng | Thấp | Gom theo lô, bỏ trùng trước khi gọi |
| Test lúc qua lúc trượt vì gọi trang thật | Trung bình | Test chạy trên dữ liệu mẫu cố định |

## 10. Cách cập nhật file này

1. **Trạng thái giai đoạn** (mục 7): đổi nhãn và tick `[x]` ngay khi xong việc.
2. **Quyết định** (mục 3): khi chốt, đổi `[ ]` thành `[x]` và ghi đáp án + ngày vào cột Trạng thái.
3. **Đổi hướng**: không xoá nội dung cũ; gạch ngang (`~~...~~`) mục bị bỏ, ghi lý do ở Nhật ký thay đổi.
4. **Nhật ký thay đổi** (mục 11): mỗi lần kế hoạch đổi thì thêm **một dòng mới ở đầu danh sách** gồm: ngày — đổi gì — vì sao. Chỉ ghi thay đổi về kế hoạch/quyết định/số đo, **không ghi diễn biến phiên làm việc** (cái đó nằm ở commit message).
5. Khi một giai đoạn xong: ghi kết quả đo được (số nguồn, số chủ đề/ngày, tỉ lệ lỗi) vào mục "Số đo" ngay dưới giai đoạn đó.
6. Khi code đã ổn định: phần kỹ thuật chuyển sang `docs/`; file này chỉ giữ quyết định và lịch sử.
7. Mỗi khi trạng thái hạng mục đổi, sửa luôn dòng tương ứng ở `PLAN.md`. Hạng mục xong thì xoá khỏi `PLAN.md` và để lại một dòng ở mục "Đã xong gần đây".

## 11. Nhật ký thay đổi

- 2026-12-04 — Tạo PLAN.md. Đề xuất 4 giai đoạn; Facebook để cuối và hoãn; thu tin chạy nền riêng, công ty AI chỉ viết công cụ. Lý do: Facebook không có API đọc công khai hợp lệ, phần còn lại rẻ và ổn định.

## 12. Câu hỏi mở

- Chủ đề quan tâm có giới hạn theo lĩnh vực không (D7)?
- Telegram: gửi tổng hợp theo giờ cố định, hay chỉ báo khi có chủ đề vượt ngưỡng điểm?
- Có cần xem lịch sử xu hướng (biểu đồ theo ngày) hay chỉ danh sách hiện tại?
