# Trend Radar — quy trình triển khai và prompt giao việc

> Đi kèm [plan-trend-radar.md](plan-trend-radar.md) (quyết định D1–D8, URL nguồn, hạn mức). File này trả lời: ai làm việc gì, theo thứ tự nào, và prompt nào dán vào ô Goal của công ty AI.
> Trạng thái: **đã chốt 2026-12-04** (Q1–Q8 theo đề xuất, mọi mục đề xuất thêm được giữ). Tiến độ từng bước ở mục 3.

## 1. Vì sao phải chia đôi công việc

Công ty AI **không ghi được vào repo dashboard này**: `validateProjectDir` (`src/orchestrator/planner.ts`) từ chối mọi thư mục dự án trùng hoặc nằm trong repo dashboard. Vì vậy Trend Radar chia làm hai nửa, giống cách tab Auto Content SEO đang chạy:

| Nửa | Nằm ở đâu | Ai làm | Nội dung |
|---|---|---|---|
| **Công cụ thu tin** | Thư mục riêng ngoài repo: `/Users/phungha/AI-agent/trend-radar` (cùng nơi công ty AI để các dự án của nó) | **Công ty AI** (4 Goal ở mục 5) | Thu RSS/YouTube, chuẩn hoá, gom chủ đề, chấm điểm, soạn yêu cầu phân loại cho Gemini, ghi JSON |
| **Tab "Xu hướng"** | Repo này (`src/integrations/`, `src/dashboard/`) | **Claude Code** (mục 6) | Hẹn giờ 2 mốc/ngày (09:00, 21:00; chốt lại 2026-12-06, trước đó 6 giờ/lần), gọi công cụ, gọi Gemini Hydrogen qua `agy`, API + SSE, trang `/trends`, Telegram |

Hai nửa nói chuyện với nhau bằng **dòng lệnh + file JSON** theo hợp đồng ở mục 4. Gemini được gọi ở phía dashboard (đã có sẵn đăng nhập `agy`, theo dõi hạn mức, dọn hội thoại); công cụ chỉ soạn prompt và đọc câu trả lời, nên công ty AI test được toàn bộ logic bằng dữ liệu mẫu, không cần mạng.

## 2. Giới hạn của công ty AI ảnh hưởng tới cách viết prompt

- Mỗi Goal tối đa **3 epic, 8 subtask** (`PLAN_MAX_EPICS`, `PLAN_MAX_SUBTASKS`) → chia thành 4 Goal chạy nối tiếp trên cùng một thư mục.
- Bước lập kế hoạch **không đọc được file**, chỉ có chữ của Goal → mỗi prompt phải tự đủ ý; chi tiết trường dữ liệu nằm ở `SPEC.md` trong thư mục dự án, và prompt yêu cầu từng task đọc file đó (bước architecture của task đọc được file dự án).
- Agent viết code **không ra mạng để xem feed thật** → Claude Code tải sẵn feed thật vào `fixtures/` trước khi giao Goal 1 (bước C0).
- Máy đang có **Python 3.9.6** → công cụ viết bằng Python 3.9, chỉ thư viện chuẩn (đã chạy tốt ở dự án FootPredict, lệnh kiểm tra `python3 -m unittest discover -s tests -v`).
- Thư mục dự án đã có file thì cổng bàn giao mặc định là `done`: task sau chỉ chạy khi CEO đã duyệt task trước. Các vị trí AG-08, AG-15, AG-10 luôn chờ CEO duyệt.
- Mỗi lúc chỉ có một kế hoạch đang lập hoặc chờ duyệt → giao Goal sau khi Goal trước xong.

## 3. Thứ tự các bước

| Bước | Việc | Ai | Điều kiện bắt đầu |
|---|---|---|---|
| C0 | Tạo thư mục dự án, tải feed thật vào `fixtures/`, viết `SPEC.md` + `config/sources.json` — **xong 2026-12-04** (25 feed, 8 tin mỗi feed) | Claude Code | — |
| G1 | Nền dự án + thu tin RSS — **xong** (chạy ở thư mục sai, đã gộp lại, mục 9) | Công ty AI | C0 xong |
| G2 | Gom chủ đề + chấm điểm + lưu trữ — **xong** (cùng lý do, đã gộp và chỉnh theo SPEC) | Công ty AI | G1 được duyệt |
| G3 | Phân loại bằng Gemini (soạn yêu cầu, đọc trả lời) + YouTube + `status` — **xong 2026-12-05** (commit `97752bf`…`bd54fec`) | Công ty AI | G2 được duyệt |
| G4 | Chặn XML độc hại, test tấn công, test đầu-cuối, test hiệu năng, README — **xong 2026-12-06** (bản đầu bị huỷ 2026-12-05; chạy lại bằng prompt mục 5: 7 task `done`, commit `bb91c39`…`ee3af6a`, 488 test qua) | Công ty AI | G3 được duyệt; phần khoá + phục hồi đã commit |
| C1 | `TrendRadarService` + API + SSE + cấu hình `.env` trong repo này — **xong 2026-12-04** (`src/integrations/trendRadar.ts`, `test/trendRadar.test.ts`) | Claude Code | — |
| C2 | Trang `/trends` ("Xu hướng", cạnh "Luồng nghiệp vụ") + Telegram — **xong 2026-12-04**, mới kiểm bằng dữ liệu giả vì công cụ chưa có | Claude Code | — |
| C3 | Bật hẹn giờ (xong 2026-12-06; cùng ngày đổi từ 6 giờ/lần sang hai mốc `TRENDRADAR_SLOTS=09:00,21:00` kèm chạy bù khi mở dashboard, vì máy chỉ mở khoảng 8–23 giờ); chạy thật 3 ngày, đo, chỉnh trọng số điểm. **Xong 2026-12-06:** key YouTube, lượt thu đầu tiên chạy thật (số đo ở mục 10), fixture YouTube thật (`fixtures/youtube-real-sample.json`), sơ đồ `trend-radar` ở `/flows`. **Trọng số chỉnh xong 2026-12-11** (commit `894beaa` ở `trend-radar`): 30 / 35 / 10 / 25 và `recencyHalfLifeHours` 8, chọn bằng lệnh `rescore` trên 7.035 chủ đề (lượt `20261211T140029Z`, top 20: overlap 0,80 so với cấu hình cũ, 4 chủ đề vào đều ≥ 3 nguồn, tuổi trung vị 1,9 giờ, đã phân loại 100%). Phương án `mot-nguon-nang` không đổi top 20 và hàng chờ nên bỏ. **Còn:** vài ngày sau xem lại số đo theo ngày xem top có đúng ý không | Claude Code | Quan sát vài ngày |
| U1 | Tạo API key YouTube — **xong 2026-12-06** | **Chủ repo** | — |
| U2 | Duyệt kế hoạch và cổng duyệt của 4 Goal trên dashboard | **Chủ repo** | Theo từng Goal |

Giai đoạn 2 (Threads, TikTok, nút "Dùng làm ý tưởng") và Giai đoạn 3 (Facebook) chưa nằm trong quy trình này.

## 4. Hợp đồng dữ liệu (tóm tắt)

> Bản đầy đủ và là nguồn sự thật: `/Users/phungha/AI-agent/trend-radar/SPEC.md` (viết ở bước C0, đã chép vào repo của công cụ). Chỗ nào dưới đây khác file đó thì theo file đó.

### Cây thư mục

```
trendradar/        gói Python: __main__.py (CLI), config, http, rss, sources/, normalize, cluster, score, classify, store
config/sources.json   danh sách nguồn      config/scoring.json   trọng số điểm
fixtures/          feed thật đã tải (không sửa)      tests/      unittest
data/              kết quả chạy (không commit)       SPEC.md     file này
```

### Lệnh

| Lệnh | Việc | Ghi ra |
|---|---|---|
| `python3 -m trendradar check` | Kiểm tra cấu hình, không gọi mạng | stdout: một dòng JSON |
| `python3 -m trendradar collect [--only id,id] [--fixtures DIR]` | Thu mọi nguồn đang bật; `--fixtures` đọc file thay cho mạng | `data/raw/<runId>.json`, `data/runs.json` |
| `python3 -m trendradar cluster` | Bỏ trùng, gom chủ đề, chấm điểm sơ bộ, soạn yêu cầu phân loại | `data/topics.draft.json`, `data/classify-request.json` |
| `python3 -m trendradar apply --response FILE` hoặc `--skip` | Ghép trả lời của Gemini, chấm điểm cuối, dọn dữ liệu cũ | `data/topics.json`, `data/history.jsonl` |
| `python3 -m trendradar status` | Tình trạng lần chạy gần nhất | stdout: một dòng JSON |

Mã thoát: `0` xong (kể cả khi vài nguồn lỗi), `2` cấu hình sai, `3` mọi nguồn đều lỗi, `4` đang có lượt chạy khác giữ `data/.lock`. Nhật ký ghi ra stderr; stdout chỉ có đúng một dòng JSON tóm tắt. Thời gian lưu dạng ISO-8601 UTC. Ghi file kiểu nguyên tử (ghi file tạm rồi `os.replace`).

### Kiểu dữ liệu

```
RawItem   { id (16 hex đầu của sha1(url đã chuẩn hoá)), source, sourceType: "news"|"google_news"|"google_trends"|"youtube",
            feedId, url, title, summary (≤300 ký tự, đã bỏ HTML), publishedAt|null, fetchedAt,
            metrics?: { views, likes, comments, approxTraffic } }
SourceRun { runId, feedId, source, startedAt, endedAt, ok, httpStatus|null, bytes, itemCount, error|null }
Topic     { id, title, summary, category, keywords[], items[{source,url,title,publishedAt}], sources[],
            firstSeenAt, lastSeenAt, trend: "new"|"up"|"flat"|"down",
            audienceFit: 0..3|null, audienceReason, sensitive: bool, angles[≤3], classified: bool,
            score (0..100), scoreParts { recency, breadth, velocity, audience, penalty } }
topics.json           { schemaVersion: 1, runId, generatedAt, topics: Topic[] (giảm dần theo score) }
classify-request.json { schemaVersion: 1, runId, batches: [{ batchId, topicIds[], prompt }] }   ≤40 chủ đề/lô, ≤3 lô/lần chạy
Trả lời của Gemini (mỗi lô, do dashboard lưu thành file): mảng JSON
            [{ topicId, mergeInto|null, title, summary, category, audienceFit, audienceReason, sensitive, angles[] }]
```

`category` thuộc: `thoi-su`, `kinh-te`, `cong-nghe`, `giai-tri`, `the-thao`, `doi-song`, `suc-khoe`, `giao-duc-viec-lam`, `du-lich-am-thuc`, `xe`, `khac`.

`audienceFit` (độ tuổi 18–40): `3` liên quan trực tiếp (việc làm, tài chính cá nhân, công nghệ, giải trí, mạng xã hội, lối sống, học tập, du lịch, thể thao đại chúng); `2` nhiều người 18–40 quan tâm; `1` ít liên quan; `0` không liên quan.

### Điểm (giả định ban đầu, sửa ở `config/scoring.json` sau khi có số đo thật)

`score = 35·recency + 25·breadth + 15·velocity + 25·(audienceFit/3)`, nhân `0,7` nếu chủ đề chỉ có một nguồn. `recency` giảm một nửa sau mỗi 12 giờ tính từ `lastSeenAt`; `breadth = min(số nguồn khác nhau, 5)/5`; `velocity` = mức tăng số tin so với lần chạy trước, kẹp trong 0..1. Chủ đề chưa phân loại (`classified: false`) tính `audienceFit` = 1,5.

### Quy tắc tải

Chỉ tải URL có trong `config/sources.json` và chỉ `https`; chuyển hướng chỉ theo khi host đích cũng có trong cấu hình. Mỗi yêu cầu: hết giờ 20 giây, gửi `Accept-Encoding: gzip`, thân tối đa 3 MB (VietnamNet ~1,1 MB), thử lại 1 lần, cách nhau ≥1 giây với cùng một host, giữ tối đa 60 tin mới nhất mỗi feed. Một nguồn lỗi chỉ ghi vào `SourceRun` của nó.

## 5. Prompt giao cho công ty AI

Cách dùng: dán nguyên khối vào ô Goal; ô thư mục dự án điền thư mục đã chốt ở Q1 (cả 4 Goal dùng chung); lệnh kiểm tra nền khi duyệt kế hoạch phải là `python3 -m unittest discover -s tests -v`. Để tắt tự duyệt ở Goal 1.

### Goal 1 — Nền dự án + thu tin RSS

```
Xây dựng "Trend Radar" (phần 1/4: nền dự án + thu tin RSS) — công cụ dòng lệnh thu tin nóng tiếng Việt, viết bằng Python 3.9, CHỈ dùng thư viện chuẩn (urllib, gzip, xml.etree.ElementTree, json, hashlib, html, re, argparse, datetime, unittest). Không pip, không pytest, không gọi mạng trong test. Code phải chạy trên Python 3.9: không dùng match/case, không viết kiểu "X | Y" (dùng typing.Optional).

BỐI CẢNH: thư mục dự án đã có sẵn SPEC.md (hợp đồng dữ liệu — nguồn sự thật), config/sources.json (danh sách feed thật) và fixtures/ (file RSS thật đã tải về, mỗi feed một file, tên file = feedId). Mọi task PHẢI đọc SPEC.md và các file fixtures liên quan trước khi thiết kế. Không đổi tên trường trong SPEC.md, không sửa hay xoá file trong fixtures/ và config/sources.json. Một dashboard khác sẽ gọi công cụ này bằng dòng lệnh 6 giờ một lần và đọc file JSON nó ghi ra, nên định dạng ra phải đúng SPEC.md từng trường.

PHẠM VI PHẦN NÀY: hai lệnh "python3 -m trendradar check" và "python3 -m trendradar collect". Chưa làm gom chủ đề, chấm điểm, Gemini, YouTube (các phần sau sẽ làm) — không viết sẵn code rỗng cho chúng.

YÊU CẦU:
1. Gói trendradar/ có __main__.py (argparse) và các module tách riêng: config (đọc + kiểm tra config/sources.json), http (tải), rss (đọc XML), normalize (ra RawItem), store (ghi file nguyên tử: ghi file tạm rồi os.replace).
2. Ba loại nguồn, đều là RSS nhưng khác trường: (a) "news" — báo VnExpress, Tuổi Trẻ, Thanh Niên, Dân trí, Tiền Phong, VietnamNet, Znews: lấy title, link, description (bỏ thẻ HTML, giải mã thực thể, cắt 300 ký tự), pubDate; (b) "google_news" — link là URL chuyển hướng của news.google.com (giữ nguyên, không tải), tiêu đề có đuôi " - <tên báo>" phải cắt đi, tên báo nằm trong thẻ <source> đưa vào trường publisher, description là HTML danh sách bài liên quan nên summary để rỗng; (c) "google_trends" — mỗi <item> là một từ khoá, lấy ht:approx_traffic (ví dụ "5000+" → 5000) vào metrics.approxTraffic và mỗi ht:news_item thành một RawItem riêng cùng từ khoá đó. Phải xử lý được mọi "điểm lạ của feed thật" liệt kê ở mục 5 của SPEC.md (BOM và CRLF của Dân trí; CDATA và pubDate kiểu "12/4/2026 3:00:00 PM" giờ Việt Nam của Tuổi Trẻ; múi giờ "+07:00" của Tiền Phong; file không có dòng <?xml?> và thực thể mã hoá hai lần của VietnamNet), pubDate thiếu hoặc sai (publishedAt = null, không lỗi), thân gzip. Mọi thời gian đổi về ISO-8601 UTC.
3. Tải theo đúng "Quy tắc tải" trong SPEC.md: chỉ https và chỉ URL có trong cấu hình; chuyển hướng chỉ theo khi host đích có trong cấu hình; hết giờ 20 giây; thân tối đa 3 MB (quá thì nguồn đó lỗi, không đọc tiếp); thử lại 1 lần; khoảng cách giữa hai yêu cầu cùng host lấy từ hostDelaySec/defaultHostDelaySec trong cấu hình (news.google.com là 10 giây vì gọi dồn bị HTTP 429); giữ tối đa 60 tin đầu mỗi feed. Hàm chờ và đồng hồ phải thay được trong test để test không ngủ thật.
4. Cô lập lỗi: một feed lỗi (mạng, HTTP 403/404, XML hỏng, quá cỡ) chỉ tạo một SourceRun ok=false kèm error ngắn gọn; các feed khác vẫn chạy. Mã thoát: 0 khi có ít nhất một feed thành công, 3 khi mọi feed lỗi, 2 khi cấu hình sai.
5. "collect --fixtures DIR" đọc file <DIR>/<feedId>.xml thay cho mạng (cùng đường xử lý, chỉ thay lớp tải); "collect --only id1,id2" chỉ chạy các feed đó. Kết quả: data/raw/<runId>.json (mảng RawItem, đã bỏ item trùng id trong cùng lần chạy) và data/runs.json (giữ 200 SourceRun gần nhất). stdout in đúng MỘT dòng JSON {runId, feeds, ok, failed, items}; mọi nhật ký ra stderr.
6. "check": cấu hình hợp lệ (id không trùng, url https, type thuộc ba loại trên), thư mục data/ ghi được; không gọi mạng; in một dòng JSON {ok, feeds, problems[]}.

NGHIỆM THU:
- "python3 -m trendradar collect --fixtures fixtures" chạy xong với mã 0, mọi feed trong config có SourceRun ok=true và itemCount > 0, mọi RawItem có đủ trường theo SPEC.md, url bắt đầu bằng https, title không rỗng, summary không còn thẻ HTML.
- Fixture Google Trends cho ra item có keyword và metrics.approxTraffic là số nguyên; fixture Google News cho ra title không còn đuôi tên báo và có publisher; fixture Tuổi Trẻ cho ra publishedAt đúng giờ UTC (lùi 7 giờ so với giờ ghi trong feed).
- Test có ca: XML hỏng, file rỗng, thân quá 3 MB, chuyển hướng sang host lạ, pubDate sai — mỗi ca chỉ làm feed đó ok=false.
- Test không gọi mạng (lớp tải được thay bằng bản giả hoặc --fixtures); chạy hai lần liên tiếp cho cùng danh sách id.
- Không có khoá, mật khẩu hay đường dẫn cá nhân nào trong mã.

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
```

### Goal 2 — Gom chủ đề + chấm điểm + lưu trữ

```
Trend Radar (phần 2/4: gom chủ đề, chấm điểm, lưu trữ). Dự án Python 3.9 chỉ dùng thư viện chuẩn, đã có sẵn trong thư mục dự án: lệnh "collect" ghi data/raw/<runId>.json (mảng RawItem) và data/runs.json. Mọi task PHẢI đọc SPEC.md, mã hiện có trong trendradar/ và fixtures/ trước khi thiết kế; giữ nguyên hành vi và test của phần 1; không đổi tên trường trong SPEC.md; không pip, không pytest, không gọi mạng trong test; không dùng match/case hay kiểu "X | Y".

PHẠM VI PHẦN NÀY: lệnh "python3 -m trendradar cluster" và phần lưu trữ dài hạn. Chưa gọi hay soạn gì cho Gemini (phần 3), nhưng Topic phải có sẵn các trường classified=false, audienceFit=null, sensitive=false, angles=[] theo SPEC.md.

YÊU CẦU:
1. Bỏ trùng: hai RawItem trùng nhau khi cùng url đã chuẩn hoá (bỏ tham số utm_*, fbclid, dấu / cuối, phần #...) hoặc cùng tiêu đề đã chuẩn hoá (chữ thường, bỏ dấu câu, gộp khoảng trắng) từ cùng một source.
2. Gom chủ đề (xác định, không ngẫu nhiên, không dùng AI): tách từ tiếng Việt theo khoảng trắng sau khi chuẩn hoá Unicode NFC, bỏ từ dừng (danh sách trong config/stopwords.txt do task tạo), so độ giống bằng Jaccard trên tập từ + cụm hai từ của tiêu đề; hai tin giống ≥ ngưỡng (đặt trong config/scoring.json, mặc định 0,5) thì cùng chủ đề; gom kiểu liên thông đơn. Từ khoá Google Trends gắn vào chủ đề có tiêu đề chứa từ khoá đó, nếu không có thì thành chủ đề riêng. Tiêu đề chủ đề = tiêu đề của tin mới nhất từ nguồn có nhiều tin nhất; keywords = tối đa 6 từ/cụm xuất hiện nhiều nhất.
3. Danh tính chủ đề bền qua các lần chạy: chủ đề mới được ghép vào chủ đề cũ trong data/topics.json khi trùng ≥ 1 url hoặc độ giống từ khoá ≥ ngưỡng; khi ghép thì giữ id, firstSeenAt cũ và các trường phân loại cũ (category, audienceFit, audienceReason, sensitive, angles, classified); cập nhật lastSeenAt, items (tối đa 20 tin mới nhất), sources.
4. Chấm điểm theo đúng công thức và trọng số trong SPEC.md, đọc trọng số từ config/scoring.json (thiếu file thì dùng mặc định trong SPEC.md): recency (giảm nửa mỗi 12 giờ), breadth, velocity (so số tin với lần chạy trước), audience, hệ số phạt một nguồn. Ghi đủ scoreParts. trend: "new" khi lần đầu thấy; "up"/"down" khi điểm đổi quá ±10% so với lần trước; còn lại "flat". Thời điểm "bây giờ" phải truyền vào được (tham số --now ISO) để test cho kết quả cố định.
5. Lưu trữ: ghi data/topics.draft.json theo dạng topics.json trong SPEC.md, sắp giảm dần theo score, cùng điểm thì theo id. Mỗi lần chạy nối một dòng cho mỗi chủ đề vào data/history.jsonl {runId, at, topicId, title, score}. Dọn dẹp: xoá file data/raw/ cũ hơn 30 ngày và chủ đề có lastSeenAt cũ hơn 30 ngày; history.jsonl giữ lại (chỉ còn chủ đề + điểm). Số ngày đặt trong config/scoring.json.
6. stdout của "cluster" in đúng một dòng JSON {runId, items, duplicates, topics, new, dropped}.

NGHIỆM THU:
- Chạy "collect --fixtures fixtures" rồi "cluster --now <mốc cố định>" hai lần trên thư mục data/ sạch cho ra topics.draft.json giống hệt nhau từng byte.
- Test có bộ tin tự soạn: 3 tin cùng một sự kiện từ 3 báo khác nhau thành 1 chủ đề có sources dài 3 và không bị phạt; 1 tin lẻ thành chủ đề bị nhân 0,7; hai tin cùng url khác utm bị bỏ trùng.
- Test hai lần chạy liên tiếp (lần hai thêm tin cho một chủ đề): id chủ đề giữ nguyên, firstSeenAt không đổi, velocity > 0, trend = "up".
- Test dọn dẹp: với --now lùi 31 ngày, chủ đề cũ và file raw cũ bị xoá, history.jsonl còn nguyên.
- Mọi score nằm trong 0..100; tổng scoreParts khớp score (sai số ≤ 0,01).

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
```

### Goal 3 — YouTube + status + nối lệnh apply (làm lại sau sự cố 2026-12-05)

Yêu cầu 1–4 của Goal 3 cũ (`classify-request.json`, lệnh `apply`) đã xong và commit ở `af5c396`, `c030319`; chỉ còn các mục dưới đây.

```
Trend Radar (phần 3/4, làm nốt: nguồn YouTube, lệnh status, nối lệnh apply). Dự án Python 3.9 chỉ dùng thư viện chuẩn, đã có "check", "collect", "cluster" (ghi data/topics.draft.json và data/classify-request.json) và module trendradar/apply_cmd.py (hàm main(argv) đã có và đã test, nhưng CHƯA nối vào CLI). Mọi task PHẢI đọc SPEC.md, trendradar/ (nhất là __main__.py, collect.py, config.py, http.py, apply_cmd.py, cluster_cmd.py) và fixtures/ trước khi thiết kế; giữ nguyên hành vi và test hiện có (python3 -m unittest discover -s tests phải tiếp tục qua); không đổi tên trường trong SPEC.md; không pip, không pytest, không gọi mạng trong test; không dùng match/case hay kiểu "X | Y". Công cụ KHÔNG gọi Gemini và không thêm khoá AI.

YÊU CẦU:
1. Nối "apply": trong trendradar/__main__.py, giống cách "cluster" đang được chuyển thẳng sang cluster_cmd.main trước argparse, chuyển "apply" sang apply_cmd.main(raw_args[1:]); thêm "apply" và "status" vào metavar/--help. Không viết lại logic apply. Test: "python3 -m trendradar apply --skip --data-dir <tmp>" chạy được sau collect + cluster trên fixtures và in một dòng JSON {runId, classified, merged, unclassified, rejected}.
2. Nguồn YouTube: thêm vào config/sources.json đúng một feed {id: "youtube-vn-popular", source: "youtube", type: "youtube", url: "https://www.googleapis.com/youtube/v3/videos", enabled: true} (chỉ thêm mục này, không sửa 25 feed khác) và cho "check" chấp nhận loại "youtube". Gọi GET https://www.googleapis.com/youtube/v3/videos với part=snippet,statistics, chart=mostPopular, regionCode=VN, maxResults=50; khoá lấy từ biến môi trường YOUTUBE_API_KEY. Thiếu khoá: bỏ qua nguồn này với SourceRun ok=false, error="YOUTUBE_API_KEY chưa đặt", mã thoát vẫn 0 và không tính vào "mọi nguồn lỗi". Mỗi video thành một RawItem theo SPEC.md: sourceType="youtube", url https://www.youtube.com/watch?v=<id>, metrics {views, likes, comments} là số nguyên (thiếu trường thì bỏ trường). HTTP 403 quotaExceeded ghi error rõ ràng. TUYỆT ĐỐI không ghi khoá vào file, nhật ký hay thông báo lỗi (che phần key=... trong mọi URL in ra). Host www.googleapis.com chỉ được phép cho loại nguồn này. Với --fixtures thì nguồn này đọc fixtures/youtube-vn-popular.json (đã có, trùng tên id feed, 3 video, có video thiếu likeCount/commentCount) và không cần khoá.
3. Lệnh "python3 -m trendradar status [--data-dir DIR]": một dòng JSON {lastRunId, lastRunAt, feeds: [{feedId, ok, itemCount, error}], topics, unclassified, pendingBatches}, đọc từ data/runs.json (phần tử đầu = lần chạy mới nhất), data/topics.json và data/classify-request.json; thiếu file nào thì giá trị rỗng/0, không lỗi, thoát 0.

NGHIỆM THU:
- Test chạy qua CLI thật (subprocess hoặc main(argv)) cho chuỗi collect → cluster → apply --skip → status trên fixtures, đều thoát 0.
- Test YouTube: thiếu khoá thì nguồn bị bỏ qua và thoát 0; đọc fixture ra đúng 3 RawItem, video thiếu likeCount không có trường likes; có khoá giả thì chuỗi khoá không xuất hiện trong bất kỳ file nào dưới data/ hay trong stderr; 403 quotaExceeded cho error rõ ràng.
- Test status trên thư mục data trống và trên thư mục sau một lần chạy.
- Toàn bộ test cũ vẫn qua.

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
```


### Goal 4 — Chặn XML độc hại, test tấn công, test đầu-cuối, test hiệu năng, README (viết lại 2026-12-06)

Bản Goal 4 đầu (kế hoạch `plan-1796471328327-ap11`, 2026-12-05) chạy hơn 5 giờ, xong 1/10 task rồi bị huỷ. Phần đã có trên đĩa, không giao lại: `scripts/run_once.sh` (commit `a9a6af2`), khoá `data/.lock` và tự đổi tên file hỏng (`trendradar/lock.py`, `store.py`, `topic_store.py`… — đã kiểm 2026-12-06: 451 test qua, thử tay cả ba lệnh).

Vì sao bản đầu hỏng, và quy tắc viết prompt rút ra:

| Chuyện đã xảy ra | Quy tắc |
|---|---|
| Prompt bắt "giữ nguyên test bảo mật cũ" nhưng yêu cầu 4 (file hỏng thì chạy tiếp, thoát 0) lại ngược với 6 ca trong chính các test đó (đang đòi thoát 2) → người duyệt từ chối mãi | Trước khi giao, tự đối chiếu yêu cầu mới với test đang có; chỗ ngược nhau thì Claude Code xử lý trước, không để task tự quyết |
| "Mọi task PHẢI đọc toàn bộ `trendradar/`" (20 file, ~170 KB) → bước architecture hết 8 lượt đọc file rồi quá 900 giây, 5 lần liền | Mỗi việc ghi rõ vài file cần đọc bằng đường dẫn đầy đủ; file có đường dẫn trong mô tả subtask được đính kèm sẵn (`projectFiles.ts`) |
| "Rà bảo mật (a)–(e) và sửa" là việc mở → bản thiết kế 51 KB, sửa 7 module trong một task, Muse hết 3.000 giây hoặc trả lời không có khối `FILE:` | Không giao việc "rà toàn bộ"; Claude Code rà trước, prompt chỉ nêu lỗi đã xác nhận và cách sửa đã thử |
| Một task sửa 11 file, trong đó có file test 26 KB bị cắt ở 20.000 ký tự → Muse dựng lại phần đuôi theo trí nhớ, bị từ chối | Mỗi subtask ghi 1–2 file, ưu tiên file mới; không sửa file test đã có |
| Mọi subtask khác phụ thuộc vào task khó nhất → một task kẹt là cả kế hoạch đứng | Các subtask độc lập, `dependsOn` rỗng |
| Bộ test cũ có ba chốt ẩn (chạy lại cả bộ với lệnh cấm ngủ ≥ 1 giây và cấm đổi `fixtures/`, `config/`, `data/`; quét email/đường dẫn cá nhân/khoá trong `tests/`; danh sách import cho phép) mà prompt không nhắc | Nêu thẳng các chốt đó trong prompt |

Kết quả rà của Claude Code 2026-12-06 (cơ sở của prompt dưới):

- **Lỗ hổng thật, chưa sửa:** `rss.parse_feed` nhận tài liệu có DOCTYPE; expat 2.2.8 của máy bung thực thể lồng nhau (500 byte → 1 triệu ký tự). Cách sửa đã thử trên bản sao: chạy trước một lượt `xml.parsers.expat` có `StartDoctypeDeclHandler`/`EntityDeclHandler` ném lỗi, đặt trước cả hai lời gọi `ET.fromstring` — 451 test cũ vẫn qua, 25 fixture vẫn đọc được. `ET.XMLParser().parser` không tồn tại trên Python 3.9 nên không dùng được.
- **Đã đúng, chỉ cần test xác nhận:** không tải URL ngoài cấu hình; id có `/`, `..`, dấu chấm đầu, khoảng trắng bị từ chối; tiêu đề chứa lệnh shell không thành lệnh hay tên file (không module nào gọi `subprocess`, `os.system`, `eval`); khoá YouTube không lộ (test có từ Goal 3).
- **Số đo:** chuỗi lệnh trên fixtures ~1 giây; `cluster` 2.000 tin 2,0 giây (lần hai, có 2.000 chủ đề cũ: 3,6 giây); cả bộ test 17 giây.
- **Lệch nhỏ so với `SPEC.md`, không giao cho công ty AI:** `MAX_REDIRECTS = 5` (SPEC ghi 3; `tests/test_http.py` đang khoá con số 6 lời gọi); id cho phép dấu chấm ở giữa (SPEC ghi `[A-Za-z0-9_-]`; `tests/test_cluster_security.py` khoá `a.b-c_d` là hợp lệ). Không khai thác được; Claude Code sửa hoặc chỉnh SPEC khi chủ repo bảo.

(Đã làm xong trước khi chạy lại, 2026-12-06.) Trước khi dán prompt: (1) commit phần khoá + phục hồi file hỏng đang nằm chưa commit trong thư mục công cụ (8 file sửa, 3 file mới); (2) khởi động lại dashboard để nhận giới hạn đính kèm file 60.000/200.000 ký tự; (3) ô thư mục dự án vẫn là `/Users/phungha/AI-agent/trend-radar`, lệnh kiểm tra nền như cũ.

```
Trend Radar (phần 4/4, làm nốt: chặn XML độc hại, test tấn công, test đầu-cuối hai lượt, test hiệu năng, README). Dự án Python 3.9 chỉ dùng thư viện chuẩn, ĐÃ CÓ SẴN và đang qua toàn bộ test: các lệnh check, collect, cluster, apply, status; khoá chống chạy chồng data/.lock (trendradar/lock.py, mã thoát 4, in {"error": "locked"}); tự đổi tên file dữ liệu hỏng thành <tên>.corrupt-<thời điểm> rồi chạy tiếp; scripts/run_once.sh. KHÔNG làm lại, không sửa các phần đó.

CÁCH CHIA VIỆC (bắt buộc): đúng 5 subtask là 5 việc A–E dưới đây, tối đa 2 epic; các subtask KHÔNG phụ thuộc nhau (dependsOn rỗng); không thêm verifyCommands riêng cho subtask (lệnh nền đã chạy mọi file test). Chép nguyên văn dòng "Đọc" và dòng "Ghi" của từng việc vào mô tả subtask tương ứng, vì người viết code chỉ nhìn thấy những file có đường dẫn ghi trong mô tả. Mỗi subtask chỉ ghi đúng các file ở dòng "Ghi" của nó.

LUẬT CHUNG cho mọi subtask và task nghiệm thu của trưởng nhóm:
1. Chỉ việc A được sửa mã trong trendradar/, và chỉ file trendradar/rss.py. Việc B–E chỉ tạo file mới. Không ai sửa file test đã có, SPEC.md, fixtures/, config/. Thấy hành vi khác SPEC.md nằm ngoài việc của mình thì ghi vào báo cáo, không sửa, không mở rộng phạm vi. Task nghiệm thu của trưởng nhóm chỉ chạy lệnh kiểm tra nền và đối chiếu tiêu chí; không sửa file đã có.
2. Test gọi công cụ bằng subprocess.run([sys.executable, "-m", "trendradar", ...], cwd=<thư mục gốc dự án>, capture_output=True, text=True, timeout=120) và LUÔN truyền --data-dir trỏ vào thư mục tạm (tempfile). Phải chạy từ gốc dự án vì đường dẫn config mặc định là tương đối. Không gọi mạng. Không dùng python3 -I.
3. Bộ test hiện có tự kiểm cả file mới; vi phạm một điều dưới đây là đỏ cả bộ:
   - tests/test_integration_e1.py chạy lại toàn bộ test trong tiến trình con có chốt chặn: cấm mạng, cấm time.sleep từ 1 giây trở lên, và config/, fixtures/, data/ ở gốc dự án phải y nguyên từng byte trước và sau.
   - tests/test_security_contract.py quét mọi file .py, .json, .xml, .txt, .md trong trendradar/ và tests/: cấm đường dẫn cá nhân tuyệt đối, địa chỉ email, chuỗi trông như khoá hay mật khẩu. Vì vậy KHÔNG chép file fixtures vào tests/ (fixture Google News và Tiền Phong có email); dữ liệu thử phải được tạo lúc chạy, trong thư mục tạm.
   - Chỉ import: ast, contextlib, datetime, email, glob, gzip, hashlib, io, json, os, random, re, shutil, socket, stat, subprocess, sys, tempfile, time, typing, unittest, urllib, xml, zlib và trendradar. Không dùng __import__ hay importlib.import_module.
   - Python 3.9: không match/case, không viết kiểu "X | Y" (dùng typing.Optional).
4. Bản hướng dẫn thiết kế của mỗi subtask phải ngắn: chỉ nêu điều người viết code cần làm, không chép lại nội dung file có sẵn, không thêm hạng mục ngoài việc được giao.

VIỆC A — Chặn XML có DOCTYPE/ENTITY. Đây là lỗ hổng thật đã xác nhận: expat 2.2.8 của máy bung thực thể lồng nhau, tài liệu 500 byte thành 1 triệu ký tự.
Đọc: trendradar/rss.py, tests/test_rss.py
Ghi: trendradar/rss.py, tests/test_xml_guard.py
- Trong trendradar/rss.py thêm hàm _refuse_doctype(data: bytes) -> None và gọi nó ngay trước CẢ HAI lời gọi ET.fromstring trong parse_feed, trên đúng chuỗi byte sắp đưa vào (lần hai là chuỗi đã qua _sanitize). Cách làm bắt buộc, đã chạy thử và không làm hỏng test nào: p = xml.parsers.expat.ParserCreate(); gán p.StartDoctypeDeclHandler và p.EntityDeclHandler bằng một hàm ném một lớp ngoại lệ riêng của module; gọi p.Parse(data, True); bắt ngoại lệ riêng đó thì ném MalformedFeedError("DOCTYPE/ENTITY không được phép") kèm "from None"; bắt xml.parsers.expat.ExpatError và ValueError thì bỏ qua (để ET.fromstring báo lỗi như hiện nay).
- KHÔNG dùng ET.XMLParser().parser (Python 3.9 không có thuộc tính này). KHÔNG dò bằng biểu thức chính quy trên toàn văn (bài báo nhắc "<!DOCTYPE html>" trong CDATA là hợp lệ và phải đọc được).
- Không đổi gì khác trong trendradar/rss.py.
- tests/test_xml_guard.py gồm các ca: (1) thực thể lồng nhau ba tầng; (2) "<!DOCTYPE rss>" trơn; (3) DOCTYPE đứng sau chú thích "<!-- <rss> -->"; (4) chuỗi '<?xml version="1.0" encoding="utf-16"?><!DOCTYPE rss><rss><channel/></rss>' mã hoá bằng .encode("utf-16"); (5) tài liệu mở đầu bằng b"<!\x01DOCTYPE rss [...]>" (đi qua nhánh _sanitize); (6) thân gzip chứa tài liệu của ca 1 — cả sáu ca parse_feed ném MalformedFeedError, mỗi ca xong dưới 2 giây; (7) tiêu đề CDATA chứa "<!DOCTYPE html>" và tiêu đề chứa "&lt;!DOCTYPE" vẫn đọc ra 1 item; (8) mọi file .xml trong fixtures/ vẫn đọc được và có item; (9) qua dòng lệnh: thư mục fixtures tạm gồm bản sao fixtures/vnexpress-moi.xml và một file tuoitre-moi.xml có DOCTYPE, chạy "collect --fixtures <tạm> --only vnexpress-moi,tuoitre-moi --data-dir <tạm>/data" thoát 0, trong runs.json feed tuoitre-moi có ok=false và vnexpress-moi có ok=true.

VIỆC B — Test tấn công xác nhận. Chỉ viết test; các hành vi dưới đây ĐÃ đúng trong mã hiện tại (đã chạy thử).
Đọc: trendradar/http.py, trendradar/config.py, trendradar/collect.py, trendradar/store.py, tests/test_security_contract.py
Ghi: tests/test_attack_surface.py
- (a) Không tải gì ngoài cấu hình: gọi trendradar.collect.run_collect với only=["vnexpress-moi"] và fetcher_factory trả về HttpFetcher(cfg, opener=<opener giả>, sleep=<hàm rỗng>); opener giả ghi lại mọi URL được mở (theo mẫu SpyOpener và FakeResp trong tests/test_security_contract.py) và trả về một RSS có link bài báo trỏ tới host lạ và link http://. Sau khi chạy, tập URL đã mở chỉ gồm đúng URL của feed đó trong config/sources.json. Link http:// trong nội dung feed được LƯU thành https:// (hành vi sẵn có, không coi là lỗi); điều cần kiểm là không URL nào lấy từ nội dung feed được mở. Thêm hai ca: opener giả ném urllib.error.HTTPError 302 có Location sang host ngoài cấu hình, và sang http://, thì feed đó ok=false (run_collect trả mã 3 vì chỉ chạy một feed) và URL đích không bao giờ được mở.
- (c) Đường dẫn: bản sao cấu hình (ghi vào thư mục tạm, truyền bằng --config) có feed id lần lượt là "../x", "a/b", ".hidden", "x y" thì lệnh "check" thoát 2 và problems không rỗng; runs.json có runId "../x" thì "cluster" thoát 2; sau mỗi ca không có file nào xuất hiện ngoài thư mục data tạm (chụp cây thư mục tạm trước và sau). Id có dấu chấm ở giữa (ví dụ "a.b") đang được chấp nhận và bị test cũ khoá — KHÔNG coi là lỗi, không viết test ngược lại.
- (e) Chữ từ feed không thành lệnh hay tên file: tạo fixture tạm vnexpress-moi.xml có năm tin với tiêu đề chứa "$(touch PWNED)", "`touch PWNED`", "; rm -rf x", "../../x", "a/b" (link https://vnexpress.net/... khác nhau); chạy collect --only vnexpress-moi → cluster → apply --skip, cả ba thoát 0; không có file nào tên PWNED trong thư mục tạm; chuỗi "touch PWNED" còn nguyên dạng chữ trong topics.json; đường dẫn mọi file dưới data tạm chỉ thuộc: raw/<runId>.json, runs.json, topics.draft.json, topics.prev.json, topics.json, classify-request.json, history.jsonl. Thêm một test dùng ast quét mọi file trendradar/*.py: không import subprocess, không gọi os.system, os.popen, eval, exec.
- (b) thuộc việc A. (d) việc lộ YOUTUBE_API_KEY đã có test ở tests/test_youtube_security.py và tests/test_e2_part3_integration.py — KHÔNG viết lại, không đặt khoá giả trong file mới.
- Nếu một ca cho thấy lỗ hổng thật: giữ test đó với @unittest.expectedFailure kèm một dòng chú thích và nêu rõ trong báo cáo; không sửa trendradar/.

VIỆC C — Test đầu-cuối hai lượt chạy cách nhau 6 giờ.
Đọc: SPEC.md, tests/test_cli_chain.py, trendradar/__main__.py
Ghi: tests/test_e2e.py
- Lượt 1 (thư mục tạm): collect --fixtures <gốc>/fixtures → cluster --now 2026-12-04T12:00:00Z → apply --skip. Giữ lại bản sao topics.json.
- Lượt 2: chép fixtures/ sang <tạm>/fx2 bằng shutil.copytree rồi sửa LÚC CHẠY theo kiểu bytes (chèn một <item> ngay trước "<item" đầu tiên của file): chọn trong topics.json lượt 1 một chủ đề có sources == ["vnexpress"] và đúng 1 tin, lấy tiêu đề của nó (thoát ký tự bằng xml.sax.saxutils.escape) chèn vào fx2/thanhnien-home.xml và fx2/znews-xa-hoi.xml với hai link https mới khác nhau, pubDate "Fri, 04 Dec 2026 16:30:00 +0700"; chèn vào fx2/znews-the-thao.xml một tin tiêu đề hoàn toàn mới, không trùng từ với tin nào. Rồi collect --fixtures <tạm>/fx2 → cluster --now 2026-12-04T18:00:00Z → apply --skip. Hai lần collect trong cùng một giây cho runId thứ hai có đuôi "-2": đó là bình thường.
- Kiểm tra (đều đúng với mã hiện tại): mọi lệnh thoát 0 và stdout đúng một dòng JSON; mọi id chủ đề của lượt 1 còn ở lượt 2 với firstSeenAt không đổi; chủ đề được thêm tin có sources tăng từ 1 lên 3, score tăng, scoreParts.velocity > 0, trend == "up"; chủ đề của tin hoàn toàn mới có trend == "new"; không chủ đề nào của lượt 1 còn trend "new" ở lượt 2; history.jsonl có đúng hai runId khác nhau và mỗi dòng đủ runId, at, topicId, title, score; topics sắp giảm dần theo score, cùng điểm thì theo id. Không khẳng định giá trị cụ thể của lastSeenAt.
- Hàm validate_topics_doc(doc) trả về danh sách lỗi (rỗng = hợp lệ), kiểm theo SPEC.md mục 6–8: khoá cấp trên schemaVersion == 1, runId, generatedAt, topics; mỗi Topic đủ 17 trường id, title, summary, category (một trong 11 giá trị), keywords, items (mỗi tin đủ source, url, title, publishedAt), sources, firstSeenAt, lastSeenAt, trend (new/up/flat/down), audienceFit (null hoặc 0..3), audienceReason, sensitive, angles (≤ 3), classified, score (0..100), scoreParts (recency, breadth, velocity, audience, penalty) đúng kiểu; và |(recency + breadth + velocity + audience) · penalty − score| ≤ 0,02. Test: topics.json của cả hai lượt cho danh sách rỗng; xoá trường trend của một chủ đề, hoặc đặt score = 101, thì hàm báo lỗi.

VIỆC D — Test giới hạn tài nguyên.
Đọc: SPEC.md, tests/test_cli_chain.py, trendradar/cluster_cmd.py
Ghi: tests/test_perf.py
- Chuỗi collect --fixtures <gốc>/fixtures → cluster → apply --skip → status trong thư mục tạm xong dưới 30 giây (đo thật hiện ~1 giây).
- cluster với 2.000 tin tự sinh xong dưới 20 giây (đo thật hiện ~2 giây): test tự ghi <tạm>/data/raw/r1.json là mảng 2.000 RawItem đúng SPEC.md mục 6 (id = 16 ký tự hex đầu của sha1(url), url https khác nhau, 8 source khác nhau, tiêu đề 7–12 từ tiếng Việt sinh bằng random.Random(7) để kết quả cố định, publishedAt và fetchedAt dạng ISO UTC) và <tạm>/data/runs.json là mảng một SourceRun có runId "r1"; chạy "cluster --data-dir <tạm>/data --now 2026-12-04T12:00:00Z", thoát 0, trường items trong dòng JSON bằng 2000.
- Đo bằng time.monotonic quanh subprocess.run; không ngủ. Vượt ngưỡng thì test đỏ; không sửa trendradar/ trong việc này.

VIỆC E — README.md tiếng Việt ở gốc dự án.
Đọc: SPEC.md, config/sources.json, config/scoring.json, scripts/run_once.sh, trendradar/__main__.py, trendradar/lock.py, trendradar/youtube.py
Ghi: README.md
- Các mục bắt buộc: mục đích; yêu cầu (Python 3.9, không cần pip); cách chạy từng lệnh check, collect (--only, --fixtures), cluster (--now), apply (--response FILE lặp được, hoặc --skip), status, đều có --data-dir, kèm ví dụ và dòng JSON in ra; scripts/run_once.sh và hai biến TRENDRADAR_DATA_DIR, TRENDRADAR_FIXTURES; bảng mã thoát 0, 2, 3, 4 (run_once.sh thêm mã 1 khi thiếu classify-request.json); các file trong data/; khoá data/.lock (tự hết hiệu lực sau 30 phút; lượt chạy bị giết thì chờ hoặc xoá file khoá) và file <tên>.corrupt-<thời điểm>; cách thêm một feed (thêm mục vào config/sources.json: id, source, type, url https, enabled; thêm hostDelaySec nếu host hay chặn; thêm fixtures/<feedId>.xml để test chạy được; chạy check); cách đổi trọng số điểm trong config/scoring.json; cách đặt biến môi trường YOUTUBE_API_KEY (thiếu khoá thì nguồn YouTube bị bỏ qua, các nguồn khác vẫn chạy); lỗi thường gặp và cách xử lý: HTTP 403/429 (news.google.com cần cách nhau 10 giây), feed đổi địa chỉ (chuyển hướng sang host ngoài cấu hình bị từ chối → sửa url trong config/sources.json), YouTube 403 quotaExceeded (hết hạn mức trong ngày, lượt sau tự chạy lại), mã thoát 4; cách chạy test.
- Mọi lệnh, cờ, tên file, mã thoát trong README phải khớp với các file ở dòng "Đọc". Không ghi đường dẫn cá nhân tuyệt đối, không ghi khoá thật.

NGHIỆM THU:
- "python3 -m unittest discover -s tests -v" qua toàn bộ, gồm cả test cũ không bị sửa.
- tests/test_xml_guard.py: chín ca của việc A qua; trendradar/rss.py chỉ thêm _refuse_doctype và hai lời gọi nó.
- tests/test_attack_surface.py: các ca (a), (c), (e) qua.
- tests/test_e2e.py: hai lượt chạy qua; validate_topics_doc bắt được topics.json thiếu trường.
- tests/test_perf.py: hai ngưỡng 30 giây và 20 giây qua.
- README.md có đủ các mục nêu ở việc E.
- Ngoài trendradar/rss.py, không file có sẵn nào bị sửa.

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
```

## 6. Việc Claude Code làm (công ty AI không làm được)

| Bước | Việc | Vì sao công ty AI không làm được |
|---|---|---|
| C0 | Tạo thư mục dự án; tải feed thật (cắt còn 5–10 tin mỗi feed) vào `fixtures/<feedId>.xml`; dò danh sách chuyên mục RSS của Znews; viết `SPEC.md` (mục 4), `config/sources.json`, `config/scoring.json`, `.gitignore` | Agent viết code không ra mạng; fixture tự bịa sẽ không giống feed thật |
| C1 | `src/integrations/trendRadar.ts`: chạy `collect → cluster`, gửi từng lô prompt cho `gemini-4-hydrogen-medium` qua `agy`, lưu trả lời, chạy `apply` (hoặc `apply --skip` khi `agy` lỗi/hết hạn mức); hẹn giờ 6 giờ/lần; không chạy chồng. Route `/api/trends`, SSE, biến `.env` (`TRENDRADAR_DIR`, `TRENDRADAR_MODEL`, `TRENDRADAR_INTERVAL_HOURS`, `YOUTUBE_API_KEY`), test vitest với công cụ giả | Không ghi được vào repo dashboard |
| C2 | Trang `/trends` "Xu hướng" đặt ngay sau "Luồng nghiệp vụ" trên thanh điều hướng: danh sách chủ đề theo điểm, nhãn mới/tăng/giảm, lọc theo `category` và `audienceFit`, đánh dấu `sensitive`, tình trạng từng nguồn, nút "Thu ngay"; thông báo Telegram | Như trên |
| C3 | Chạy thật 3 ngày, ghi số đo (số chủ đề/ngày, tỉ lệ nguồn lỗi, số lượt `agy`), chỉnh trọng số; cập nhật `docs/`, `AGENTS.md`, `.env.example`, sơ đồ luồng ở `/flows` | Cần mạng, cần `agy`, cần repo này |
| YouTube fixture | Khi có API key: gọi thật một lần, lưu `fixtures/youtube-mostpopular.json`. Chưa có key lúc giao Goal 3 thì soạn fixture theo dạng trả lời trong tài liệu Google và thay bằng bản thật sau | Cần key của chủ repo |

## 7. Việc cần chủ repo quyết định hoặc tự làm

> Q1–Q8: **đã chốt 2026-12-04, tất cả theo cột "Đề xuất".** U1 và U2 vẫn chờ chủ repo.

| # | Câu hỏi | Đề xuất | Chặn bước nào |
|---|---|---|---|
| Q1 | Thư mục dự án của công cụ | ~~`/Users/phungha/Project/trend-radar`~~ → **`/Users/phungha/AI-agent/trend-radar`** (đổi 2026-12-04, xem mục 9) | C0 |
| Q2 | Ngôn ngữ công cụ | Python 3.9, chỉ thư viện chuẩn (như FootPredict) | C0 |
| Q3 | Mốc chạy 6 giờ/lần | Giờ cố định 00:00, 06:00, 12:00, 18:00 giờ Việt Nam | C1 |
| Q4 | Telegram | Một tin tổng hợp sau mỗi lần thu: tối đa 5 chủ đề **mới** có điểm cao nhất, bỏ chủ đề `sensitive`; không có chủ đề mới thì không gửi | C2 |
| Q5 | Thang `audienceFit` 18–40 và trọng số điểm (mục 4) | Dùng như mục 4, chỉnh sau 3 ngày chạy thật | C0 |
| Q6 | Khi `agy` hết hạn mức hoặc mất đăng nhập | Không chờ, không đổi model: hiện chủ đề "chưa phân loại", lần thu sau phân loại lại | C1 |
| Q7 | Lịch sử xu hướng | Giai đoạn 1 chỉ có danh sách hiện tại + nhãn mới/tăng/giảm; biểu đồ theo ngày để sau | C2 |
| Q8 | Kho GitHub riêng cho công cụ | Có, riêng tư (tuỳ chọn sẵn có khi duyệt kế hoạch) | G1 |
| U1 | Tạo API key YouTube: Google Cloud Console → tạo dự án → bật "YouTube Data API v3" → Credentials → API key → giới hạn khoá cho đúng API đó → thêm `YOUTUBE_API_KEY=` vào `.env` | Miễn phí | C3 (các nguồn khác vẫn chạy khi thiếu) |
| U2 | Duyệt kế hoạch và cổng duyệt của từng Goal trên dashboard | — | G1–G4 |

## 8. Mục đề xuất thêm (đã đưa vào prompt hoặc bước C)

1. **Fixture từ feed thật** (C0) — tránh code đúng với dữ liệu bịa nhưng sai với feed thật.
2. **`schemaVersion` + `SPEC.md`** — hai nửa làm song song mà không lệch định dạng.
3. **Chạy được khi không có Gemini** (`apply --skip`, `classified: false`) — hết hạn mức `agy` thì tab vẫn có dữ liệu.
4. **Cờ `sensitive`** — tin tai nạn, tội phạm, chính trị nhạy cảm không tự động được gợi ý làm video hay gửi Telegram.
5. **Chống chèn lệnh qua tiêu đề tin** — prompt coi tiêu đề là dữ liệu; trả lời của Gemini chỉ được đọc như JSON, kiểm từng trường.
6. **Khoá chống chạy chồng + tự phục hồi file hỏng** (Goal 4).
7. **Danh tính chủ đề bền qua các lần chạy** — cần cho "tốc độ tăng" và nhãn mới/tăng/giảm.
8. **Nút "Thu ngay" và tình trạng từng nguồn** trên tab — không phải chờ 6 giờ để biết một nguồn hỏng.
9. **Trọng số nằm trong file cấu hình** — chỉnh sau 3 ngày đo mà không phải giao lại việc.
10. **Giới hạn số lượt `agy`**: tối đa 3 lô mỗi lần thu = tối đa 12 lượt Hydrogen mỗi ngày.

## 9. Sự cố 2026-12-04: ba Goal chạy ở ba thư mục khác nhau

Goal 1 chạy ở `trend-radar` (sau bị đổi tên thành `trend-radar(1:4)`), Goal 2 ở `trend-radar(2/4)`, Goal 3 ở `trend-radar (3/4)`. Dấu `/` trong tên biến thành thư mục lồng nhau và tên repo GitHub bị cắt còn `4-`, `4--2`. Hậu quả: Goal 2 và 3 không thấy `SPEC.md`, `fixtures/`, mã phần 1 nên tự đoán định dạng; Goal 3 bị Gemini từ chối thiết kế 7 lượt "thử lại" liên tục (mỗi lần bấm thử lại cũng chỉ lặp lại cùng lý do: thiết kế còn chỗ trống `[SPEC]`/`[CODE]`).

Đã xử lý: gộp về một thư mục `/Users/phungha/AI-agent/trend-radar` (commit `2eafe4a`): chép phần 2 sang, nối lệnh `cluster` vào CLI, sửa RawItem/SourceRun/runs.json/điểm/id chủ đề theo `SPEC.md`, thay 9 feed tự đặt bằng 25 feed thật và fixture thật, sửa test cũ mã hoá giả định sai; 327 test qua; chạy thật 25/25 feed trong 96 giây. Các task Goal 3 cũ đã đóng, code của chúng bỏ.

Quy tắc từ nay: **cả 4 Goal dùng đúng một thư mục, không có ngoặc, dấu `/` hay `:`, không thêm số phần vào tên**. Nếu khi duyệt kế hoạch dashboard cảnh báo "Thư mục chưa tồn tại" trong khi prompt nói mã đã có sẵn thì dừng, đừng duyệt. Thư mục `/Users/phungha/Project/trend-radar` (bản chuẩn bị ở C0) không còn dùng.

Chốt chặn thêm ở dashboard (`validateProjectDir`, `assertDirHoldsExistingCode` trong `src/orchestrator/planner.ts`): thư mục dự án có ngoặc, dấu hai chấm hoặc khoảng trắng đầu/cuối tên bị từ chối; Goal nói "đã có sẵn / mã hiện có / đã có lệnh" mà thư mục chưa tồn tại hoặc trống thì không tạo được kế hoạch.

## 10. Số đo lượt chạy thật đầu tiên (2026-12-06, bấm "Thu ngay")

| Mục | Kết quả |
|---|---|
| Nguồn | 26/26 ok (19 báo, 5 Google News, 1 Google Trends, 1 YouTube — 50 video từ `videos.list`) |
| Thời gian cả lượt | khoảng 4 phút (26 nguồn thu xong sau khoảng 1,5 phút; từ 2026-12-09 có 33 nguồn, phần còn lại là `cluster` và 3 lượt `agy`) |
| Chủ đề | 988 chủ đề sau `cluster`; tab hiện 200 chủ đề điểm cao nhất |
| Phân loại | 3/3 lô trả lời; mỗi lượt chỉ phân loại tối đa 120 chủ đề (`classify.maxBatchesPerRun` 3 × `maxTopicsPerBatch` 40), nên còn 875 chủ đề "chưa phân loại"; 107/200 chủ đề trên tab đã có nhãn |
| Nhạy cảm | 5 chủ đề bị gắn `sensitive` trong số 113 đã phân loại |

Số đo này không cần ai ngồi tính: khung "Số đo theo ngày" trên `/trends`, tin Telegram 30 phút sau mốc cuối ngày (21:30) và `npm run trends:report` cho cùng một bảng (mỗi ngày: số lượt, mốc hẹn giờ bị lỡ, tỉ lệ chủ đề đã phân loại, số lô `agy`, tỉ lệ nguồn lỗi, cảnh báo). Hẹn giờ chỉ chạy khi dashboard đang chạy; mốc đã qua lúc dashboard đóng được chạy bù 2 phút sau khi mở, nên "mốc lỡ" nghĩa là mốc không có lượt thu tốt nào đi kèm (dashboard không mở cả ngày hoặc máy ngủ). Điều cần quan sát trong 3 ngày chạy thật: tỉ lệ chủ đề chưa phân loại có giảm qua các lượt không (mỗi lượt thêm 120), có nên tăng `maxBatchesPerRun` hay chỉ phân loại chủ đề điểm cao, số lượt `agy` mỗi ngày (4 lượt × 3 lô = 12), và tỉ lệ nguồn lỗi. Trọng số điểm vẫn là giả định ban đầu.
