# Kế hoạch chi tiết — Thu thập tin nóng / xu hướng ("Trend Radar")

> Chi tiết của một hạng mục trong [PLAN.md](../PLAN.md) (danh sách việc đang chờ). Chỉ mở file này khi làm hạng mục Trend Radar.
> Dòng trạng thái của hạng mục này ở `PLAN.md` phải khớp với file này.

- Trạng thái chung: **Giai đoạn 1 — Đang làm (chốt 2026-12-04).** Tiến độ từng bước ở [plan-trend-radar-workflow.md](plan-trend-radar-workflow.md) mục 3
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
| D1 | Làm thành tab trong repo này hay dự án riêng? | Tab trong repo này (dùng lại Telegram, Gemini, store, dashboard) | [x] 2026-12-04: tab trong repo này, đặt cạnh tab "luồng nghiệp vụ" |
| D2 | Phạm vi địa lý/ngôn ngữ | Việt Nam, tiếng Việt trước; mở rộng sau | [x] 2026-12-04: Việt Nam, tiếng Việt |
| D3 | Tần suất thu | 30 phút/lần cho báo + Trends; 2 giờ/lần cho YouTube (tiết kiệm hạn mức) | [x] 2026-12-04: **6 giờ/lần** cho mọi nguồn (thay gợi ý 30 phút/2 giờ) |
| D4 | Facebook | Không cào trong Giai đoạn 1–2; xem lại ở Giai đoạn 3 | [x] 2026-12-04: theo gợi ý (không cào Facebook ở Giai đoạn 1–2) |
| D5 | Có cho phép trả phí dịch vụ ngoài (Apify…) không? | Chưa; chỉ cân nhắc ở Giai đoạn 3 | [x] 2026-12-04: không trả phí dịch vụ ngoài |
| D6 | Danh sách báo ban đầu | VnExpress, Tuổi Trẻ, Thanh Niên, Dân trí, Zing, VietnamNet, Tiền Phong | [x] 2026-12-04: đồng ý danh sách báo |
| D7 | Chủ đề quan tâm | Chưa rõ: toàn bộ, hay lọc theo lĩnh vực của mày? | [x] 2026-12-04: lấy toàn bộ chủ đề, ưu tiên (cộng điểm) chủ đề trending, mới, phù hợp độ tuổi 18–40; **Gemini phân loại bằng model `gemini-4-hydrogen-medium`** (chạy qua `agy`) |
| D8 | Thời gian lưu dữ liệu | 30 ngày, sau đó chỉ giữ chủ đề + điểm | [x] 2026-12-04: theo gợi ý (30 ngày, sau đó chỉ giữ chủ đề + điểm) |

## 3b. Nguồn, URL đã kiểm tra và hạn mức

Kiểm tra bằng `curl` ngày 2026-12-04. Tần suất chung: **6 giờ/lần (4 lần/ngày)** cho mọi nguồn.

| Nguồn | URL | Ghi chú |
|---|---|---|
| VnExpress | `https://vnexpress.net/rss/tin-moi-nhat.rss`, `https://vnexpress.net/rss/tin-xem-nhieu.rss` | 200; ~52 và ~60 tin |
| Tuổi Trẻ | `https://tuoitre.vn/home.rss` | `/rss/tin-moi-nhat.rss` chuyển hướng về đây |
| Thanh Niên | `https://thanhnien.vn/rss/home.rss` | 200 |
| Dân trí | `https://dantri.com.vn/rss/home.rss`, `https://dantri.com.vn/rss/su-kien.rss` | 200 |
| Tiền Phong | `https://tienphong.vn/rss/home.rss` | 200; gửi kèm gzip |
| VietnamNet | `https://vietnamnet.vn/tin-nong.rss`, `https://vietnamnet.vn/thoi-su.rss` | 200; ~1.1MB mỗi file; `/rss/tin-moi-nhat.rss` và `/rss/home.rss` là 404 |
| Zing/Znews | `https://znews.vn/rss/xa-hoi.rss` (theo chuyên mục) | `/rss` và `zingnews.vn/rss` trả 403; chưa có danh sách chuyên mục đầy đủ |
| Thể thao, bóng đá (thêm 2026-12-09) | `https://bongda.com.vn/feed.rss`, `https://thethao247.vn/bong-da.rss`, mục thể thao của VnExpress (`/rss/the-thao.rss`), Tuổi Trẻ (`/rss/the-thao.rss`), Thanh Niên (`/rss/the-thao.rss`), Dân trí (`/rss/the-thao.rss`), VietnamNet (`/the-thao.rss`) | 200; không dùng được: `bongdaplus.vn` (trả trang HTML), `webthethao.vn` (404), `24h.com.vn` (403), `tienphong.vn/rss/the-thao-11.rss` và `laodong.vn` (rỗng) |
| Google News | `https://news.google.com/rss?hl=vi&gl=VN&ceid=VN:vi`; tìm: `.../rss/search?q=<từ khoá>&hl=vi&gl=VN&ceid=VN:vi`; chủ đề: `.../rss/headlines/section/topic/TECHNOLOGY?hl=vi&gl=VN&ceid=VN:vi` | 200 |
| Google Trends VN | `https://trends.google.com/trending/rss?geo=VN` | 200; 10 mục, có `ht:approx_traffic` và tin kèm; URL cũ `/trends/trendingsearches/daily/rss` là 404 |
| YouTube | `GET https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=VN&maxResults=50&key=<KEY>` | **Chưa gọi thử** (cần key) |
| Threads | `keyword_search` ở `graph.threads.net`, quyền `threads_keyword_search` | **Chưa xác minh** tham số và hạn mức |
| TikTok Creative Center | Không có API chính thức | Chỉ có endpoint nội bộ không tài liệu; chưa ghi URL |
| Reddit | API OAuth | Chưa dùng |

Hạn mức (ngày/tuần/tháng là số nhân ra từ 4 lần/ngày):

| Nguồn | Hạn mức công bố | Mức dùng ở 6 giờ/lần |
|---|---|---|
| RSS báo, Google News, Google Trends | Không công bố; chỉ cần lịch sự (User-Agent rõ ràng, giãn cách giữa các lần gọi) | 4 lần/ngày/feed |
| YouTube Data API | 10.000 đơn vị/ngày, reset nửa đêm giờ Thái Bình Dương; `videos.list` = 1 đơn vị/lần | ~4 đơn vị/ngày, ~28/tuần, ~120/tháng (<0,05% hạn mức) |
| Threads keyword search | **Chưa xác minh**: nguồn bên thứ ba nói 500 truy vấn/7 ngày hoặc 2.200/24 giờ; Meta changelog 06/2025 nói giới hạn đã đổi | Xem trang Keyword Search của Meta khi tạo app |
| TikTok Creative Center | Không chính thức; bên thứ ba báo tối đa 100 hashtag/truy vấn (có nơi nói 3), có thể chặn IP datacenter | Chưa xác minh |
| Reddit | 100 truy vấn/phút/OAuth client (phi thương mại); dùng thương mại phải có thoả thuận, không có bảng giá | Chưa dùng |

Nguồn tham khảo: [YouTube quota cost](https://developers.google.com/youtube/v3/determine_quota_cost), [Threads keyword search](https://developers.facebook.com/documentation/threads/keyword-search), [Reddit API limits](https://data365.co/blog/reddit-api-limits).

---

## 4. Kiến trúc đề xuất

> Cập nhật 2026-12-04: cách chia việc, hợp đồng dữ liệu và prompt giao việc nằm ở [plan-trend-radar-workflow.md](plan-trend-radar-workflow.md). Chỗ nào file đó khác mục 4–6 dưới đây thì theo file đó.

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

### Giai đoạn 0 — Chốt kế hoạch  · **Xong**
- [x] Khảo sát hiện trạng repo (chưa có phần thu tin/xu hướng)
- [x] Viết PLAN.md
- [x] Chốt các quyết định D1–D8 (2026-12-04)
- [x] Mày nói "chốt" thì mới sang Giai đoạn 1 (2026-12-04)

### Giai đoạn 1 — Nguồn rủi ro thấp  · **Đang làm**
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

- 2026-12-04 — Chốt triển khai; Q1–Q8 và mọi mục đề xuất thêm theo đề xuất. Thêm 15 feed so với danh sách đầu (10 chuyên mục Znews vì Znews không có feed tổng; 4 chuyên mục Google News) và giãn cách 10 giây cho `news.google.com`. Vì sao: đo thật cùng ngày — Znews `/rss` trả 403, Google News trả 429 khi gọi dồn cách 1 giây.
- 2026-12-04 — Chốt model `gemini-4-hydrogen-medium`. Thêm [plan-trend-radar-workflow.md](plan-trend-radar-workflow.md): quy trình, hợp đồng dữ liệu, 4 prompt Goal cho công ty AI, việc của Claude Code. Đổi kiến trúc: công cụ thu tin là dự án riêng ngoài repo (công ty AI không ghi được vào repo dashboard — `validateProjectDir`), tab "Xu hướng" vẫn ở repo này và là nơi gọi Gemini. Điểm thêm thành phần `audience` (độ tuổi 18–40).
- 2026-12-04 — Chốt cách ưu tiên chủ đề: Gemini phân loại độ tuổi 18–40 bằng `gemini-4-hydrogen` qua `agy`. Vì sao: mày chọn. Lưu ý đã đo ở repo: khoá API free gọi Hydrogen chỉ 20 lượt/ngày mỗi khoá, nên đi qua `agy` (gói Google AI Pro), 24–54 giây mỗi lượt; phải gom lô.
- 2026-12-04 — Chốt D1–D8: tab cạnh "luồng nghiệp vụ"; Việt Nam-tiếng Việt; thu 6 giờ/lần (thay 30 phút/2 giờ); Facebook theo gợi ý; không trả phí ngoài; giữ danh sách báo; lấy mọi chủ đề, ưu tiên giới trẻ và người trưởng thành; lưu 30 ngày. Thêm mục 3b (URL đã kiểm tra, hạn mức). Vì sao: mày chốt; URL kiểm tra bằng curl cùng ngày.
- 2026-12-04 — Tạo PLAN.md. Đề xuất 4 giai đoạn; Facebook để cuối và hoãn; thu tin chạy nền riêng, công ty AI chỉ viết công cụ. Lý do: Facebook không có API đọc công khai hợp lệ, phần còn lại rẻ và ổn định.

## 12. Câu hỏi mở

- ~~Cách nhận biết "giới trẻ và người trưởng thành"~~ — đã chốt 2026-12-04: Gemini phân loại độ tuổi 18–40 bằng `gemini-4-hydrogen`.
- ~~Hydrogen mức nào~~ — đã chốt 2026-12-04: `gemini-4-hydrogen-medium`.
- ~~Các câu Q1–Q8~~ — đã chốt 2026-12-04, tất cả theo đề xuất ([plan-trend-radar-workflow.md](plan-trend-radar-workflow.md) mục 7).
- Telegram: gửi tổng hợp theo giờ cố định, hay chỉ báo khi có chủ đề vượt ngưỡng điểm?
- Có cần xem lịch sử xu hướng (biểu đồ theo ngày) hay chỉ danh sách hiện tại?
