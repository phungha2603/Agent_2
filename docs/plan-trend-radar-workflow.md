# Trend Radar — quy trình triển khai và prompt giao việc

> Đi kèm [plan-trend-radar.md](plan-trend-radar.md) (quyết định D1–D8, URL nguồn, hạn mức). File này trả lời: ai làm việc gì, theo thứ tự nào, và prompt nào dán vào ô Goal của công ty AI.
> Trạng thái: **đã chốt 2026-12-04** (Q1–Q8 theo đề xuất, mọi mục đề xuất thêm được giữ). Tiến độ từng bước ở mục 3.

## 1. Vì sao phải chia đôi công việc

Công ty AI **không ghi được vào repo dashboard này**: `validateProjectDir` (`src/orchestrator/planner.ts`) từ chối mọi thư mục dự án trùng hoặc nằm trong repo dashboard. Vì vậy Trend Radar chia làm hai nửa, giống cách tab Auto Content SEO đang chạy:

| Nửa | Nằm ở đâu | Ai làm | Nội dung |
|---|---|---|---|
| **Công cụ thu tin** | Thư mục riêng ngoài repo: `/Users/phungha/AI-agent/trend-radar` (cùng nơi công ty AI để các dự án của nó) | **Công ty AI** (4 Goal ở mục 5) | Thu RSS/YouTube, chuẩn hoá, gom chủ đề, chấm điểm, soạn yêu cầu phân loại cho Gemini, ghi JSON |
| **Tab "Xu hướng"** | Repo này (`src/integrations/`, `src/dashboard/`) | **Claude Code** (mục 6) | Hẹn giờ 6 giờ/lần, gọi công cụ, gọi Gemini Hydrogen qua `agy`, API + SSE, trang `/trends`, Telegram |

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
| G3 | Phân loại bằng Gemini (soạn yêu cầu, đọc trả lời) + YouTube — **chạy lần 1 hỏng, làm lại** (mục 9) | Công ty AI | G2 được duyệt |
| G4 | Nghiệm thu đầu-cuối, bảo mật, tài liệu vận hành | Công ty AI | G3 được duyệt |
| C1 | `TrendRadarService` + API + SSE + cấu hình `.env` trong repo này — **xong 2026-12-04** (`src/integrations/trendRadar.ts`, `test/trendRadar.test.ts`) | Claude Code | — |
| C2 | Trang `/trends` ("Xu hướng", cạnh "Luồng nghiệp vụ") + Telegram — **xong 2026-12-04**, mới kiểm bằng dữ liệu giả vì công cụ chưa có | Claude Code | — |
| C3 | Đổi `TRENDRADAR_INTERVAL_HOURS` trong `.env` từ 0 thành 6 (đang tắt hẹn giờ vì công cụ chưa có); chạy thật 3 ngày, đo, chỉnh trọng số điểm; thay fixture YouTube bằng bản thật; thêm sơ đồ luồng ở `/flows` | Claude Code | G3 xong (bật hẹn giờ), G4 xong + có API key YouTube (phần còn lại) |
| U1 | Tạo API key YouTube | **Chủ repo** | Bất kỳ lúc nào trước C3 |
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

Mã thoát: `0` xong (kể cả khi vài nguồn lỗi), `2` cấu hình sai, `3` mọi nguồn đều lỗi. Nhật ký ghi ra stderr; stdout chỉ có đúng một dòng JSON tóm tắt. Thời gian lưu dạng ISO-8601 UTC. Ghi file kiểu nguyên tử (ghi file tạm rồi `os.replace`).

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
2. Nguồn YouTube: thêm vào config/sources.json đúng một feed {id: "youtube-vn-popular", source: "youtube", type: "youtube", url: "https://www.googleapis.com/youtube/v3/videos", enabled: true} (chỉ thêm mục này, không sửa 25 feed khác) và cho "check" chấp nhận loại "youtube". Gọi GET https://www.googleapis.com/youtube/v3/videos với part=snippet,statistics, chart=mostPopular, regionCode=VN, maxResults=50; khoá lấy từ biến môi trường YOUTUBE_API_KEY. Thiếu khoá: bỏ qua nguồn này với SourceRun ok=false, error="YOUTUBE_API_KEY chưa đặt", mã thoát vẫn 0 và không tính vào "mọi nguồn lỗi". Mỗi video thành một RawItem theo SPEC.md: sourceType="youtube", url https://www.youtube.com/watch?v=<id>, metrics {views, likes, comments} là số nguyên (thiếu trường thì bỏ trường). HTTP 403 quotaExceeded ghi error rõ ràng. TUYỆT ĐỐI không ghi khoá vào file, nhật ký hay thông báo lỗi (che phần key=... trong mọi URL in ra). Host www.googleapis.com chỉ được phép cho loại nguồn này. Với --fixtures thì nguồn này đọc fixtures/youtube-mostpopular.json (đã có, 3 video, có video thiếu likeCount/commentCount) và không cần khoá.
3. Lệnh "python3 -m trendradar status [--data-dir DIR]": một dòng JSON {lastRunId, lastRunAt, feeds: [{feedId, ok, itemCount, error}], topics, unclassified, pendingBatches}, đọc từ data/runs.json (phần tử đầu = lần chạy mới nhất), data/topics.json và data/classify-request.json; thiếu file nào thì giá trị rỗng/0, không lỗi, thoát 0.

NGHIỆM THU:
- Test chạy qua CLI thật (subprocess hoặc main(argv)) cho chuỗi collect → cluster → apply --skip → status trên fixtures, đều thoát 0.
- Test YouTube: thiếu khoá thì nguồn bị bỏ qua và thoát 0; đọc fixture ra đúng 3 RawItem, video thiếu likeCount không có trường likes; có khoá giả thì chuỗi khoá không xuất hiện trong bất kỳ file nào dưới data/ hay trong stderr; 403 quotaExceeded cho error rõ ràng.
- Test status trên thư mục data trống và trên thư mục sau một lần chạy.
- Toàn bộ test cũ vẫn qua.

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
```


### Goal 4 — Nghiệm thu đầu-cuối, bảo mật, tài liệu vận hành

```
Trend Radar (phần 4/4: nghiệm thu đầu-cuối, rà bảo mật, tài liệu vận hành). Dự án Python 3.9 chỉ dùng thư viện chuẩn, đã có đủ các lệnh check, collect, cluster, apply, status (cluster và apply được __main__.py chuyển thẳng sang cluster_cmd.py / apply_cmd.py trước argparse, nên khoá ở mục 3 phải đặt được ở cả hai đường). Mọi task PHẢI đọc SPEC.md và toàn bộ mã trong trendradar/ trước khi làm; các test bảo mật hiện có (tests/test_security_contract.py, test_cluster_security.py) giữ nguyên và chỉ bổ sung. Đây là phần kiểm tra và làm cứng: KHÔNG thêm tính năng mới, không đổi tên trường hay định dạng file trong SPEC.md, không pip, không pytest, không gọi mạng trong test; không dùng match/case hay kiểu "X | Y". Lỗi tìm thấy thì sửa đúng chỗ kèm test tái hiện.

YÊU CẦU:
1. Test đầu-cuối tests/test_e2e.py: trong thư mục tạm, mô phỏng HAI lần chạy cách nhau 6 giờ (lần hai dùng bản fixtures có thêm tin, do task tạo trong tests/fixtures_run2/) qua đủ chuỗi collect → cluster → apply; kiểm tra id chủ đề bền, velocity và trend đổi đúng, topics.json đúng từng trường của SPEC.md (viết một hàm kiểm tra dạng dữ liệu dùng lại được), history.jsonl có hai lượt.
2. Rà bảo mật và sửa: (a) không đường nào tải URL ngoài cấu hình hoặc không phải https (kể cả qua chuyển hướng, kể cả link nằm trong nội dung feed — công cụ không bao giờ tải link bài báo); (b) XML độc hại: thực thể lồng nhau, DOCTYPE, file cực lớn — từ chối tài liệu có DOCTYPE hoặc ENTITY trước khi phân tích; (c) mọi đường dẫn ghi file nằm trong data/, feedId và runId chỉ gồm [A-Za-z0-9_-] (chặn ../); (d) không lộ YOUTUBE_API_KEY; (e) chữ từ feed không bao giờ được chạy như lệnh hay dùng làm tên file.
3. Chống chạy chồng: collect, cluster, apply dùng chung một file khoá data/.lock (tạo độc quyền, ghi pid + thời điểm); khoá cũ hơn 30 phút coi như bỏ đi; đang có lần chạy khác thì thoát mã 4 với một dòng JSON {error: "locked"}.
4. Chịu lỗi dữ liệu: topics.json, runs.json hoặc history.jsonl hỏng/cụt (mất điện giữa chừng) thì công cụ đổi tên file hỏng thành *.corrupt-<thời điểm> và chạy tiếp như chưa có, không dừng.
5. Giới hạn tài nguyên: toàn bộ chuỗi trên fixtures chạy dưới 30 giây; cluster với 2.000 tin tự sinh chạy dưới 20 giây (có test đo).
6. Script scripts/run_once.sh: chạy check → collect → cluster, in đường dẫn classify-request.json; không gọi apply (việc của dashboard). Kiểm tra cú pháp bằng "bash -n".
7. README.md tiếng Việt: mục đích, cách chạy từng lệnh, bảng mã thoát, cách thêm một feed, cách đổi trọng số điểm, cách đặt YOUTUBE_API_KEY, các lỗi thường gặp (403, feed đổi địa chỉ, hết hạn mức YouTube) và cách xử lý.

NGHIỆM THU:
- test_e2e.py qua; hàm kiểm tra dạng dữ liệu bắt được một topics.json cố ý thiếu trường.
- Mỗi mục (a)–(e) của yêu cầu 2 có ít nhất một test tấn công tương ứng và test đó qua.
- Test khoá: lần chạy thứ hai khi đang có khoá thoát mã 4; khoá cũ 31 phút bị bỏ qua.
- Test file hỏng: topics.json chứa nửa chuỗi JSON thì lệnh cluster vẫn thoát 0 và có file *.corrupt-*.
- "bash -n scripts/run_once.sh" sạch; README có đủ các mục nêu trên.

LỆNH KIỂM TRA NỀN: python3 -m unittest discover -s tests -v
LỆNH THÊM CHO TASK VIẾT SCRIPT: bash -n scripts/run_once.sh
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

