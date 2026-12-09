# Kế hoạch: phim phong cách — cái kết không bị hụt + ghi nguồn tin rõ hơn

> Opus 5.5 viết ngày 2026-12-09, Sonnet triển khai. CEO chốt cùng ngày (đồng ý mọi khuyến nghị của bản đề xuất). Làm theo đúng thứ tự: **pha A** (thử ngoài repo) → **pha B** (mã + test, mỗi bước xong khi lệnh ở "Xong khi" qua) → báo CEO làm **pha C**. Chỉ áp dụng cho **phim phong cách** (`job.engine === "styled"`), không đụng kiểu dựng khác.
> Đọc trước: `AGENTS.md` (quy ước), `docs/auto-video.md` mục "Phim phong cách". `service.ts`, `styledFilm.ts`, `script.ts`, `collab.ts`, `styledRun.ts` dài: Grep tên hàm rồi Read có `offset`/`limit`. Số dòng dưới đây là "khoảng", đúng ở commit `c6d0eec`.

## 0. Quyết định đã chốt (đừng hỏi lại)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Phim mới có **đuôi phim 3 giây** sau chữ cuối (`OUTRO_SEC = 3`) | Người xem chê cái kết "chưng hửng". Đo 6 phim đã dựng (`35co`, `7krp`, `nw46`, `i72z`, `6j4w`, `dr8r`): từ lúc đọc xong chữ cuối tới khung cuối chỉ 1,6–1,8 giây, nhạc tụt từ khoảng −31 xuống −50 dBFS ngay trong khoảng đó. Gốc: prompt dựng ghi "The film lasts the narration plus about one second" (`styledFilm.ts` ~692) |
| D2 | Quãng lặng **1,0 giây trước cảnh cuối** (`CLOSE_PAUSE_SEC`), tự chèn, không tính vào giới hạn 2 `beat` | Câu kết đang được đọc cùng nhịp mọi câu (quãng lặng 0,8 s chỉ có trước `turn`/`peak`) |
| D3 | Luật kết mới `CLOSE_RULE` (kịch bản): `peak` nằm trong 3 cảnh cuối; sau nó tối đa một cảnh thông tin thực dụng; cảnh cuối 1–2 câu, ≤ ~25 từ, trao điều mang về (trả lời câu mở đầu / lật hiểu lầm / gọi lại hình mở đầu); tin thời sự được kết bằng điều sắp tới | Phim Haaland (`dr8r`): `peak` ở cảnh 10/12 rồi một cảnh dồn bảng xếp hạng; phim vàng (`nw46`): không `peak`, kết bằng lời khuyên 3 câu 30 từ; phim lốp, phim bầu trời: khối cảnh báo ngay trước câu cuối. `ENDING_RULE` hiện có chỉ nói về câu cuối |
| D4 | Đuôi phim: hình kết vẽ xong rồi **đứng yên** (gom các hình chính về một khung, hoặc hình cảnh 1 quay lại đã đổi khác), không thông tin mới; nhạc đi tới **nốt kết** bằng nhạc cụ của phong cách rồi tắt dần tự nhiên tới khung cuối; phụ đề hết cùng giọng; không thẻ "đăng ký kênh", không logo kênh | Đề xuất đã duyệt |
| D5 | Kiểm tra đuôi phim bằng mã (máy đo vòng 1) và bằng người xem (Gemini) | Không trông vào việc Claude tự giác |
| D6 | Đọc nguồn lưu thêm **tên báo, tiêu đề bài, ngày giờ đăng, tác giả** (`meta`); tên báo lấy từ bảng tên quen (`OUTLETS`), không có thì `og:site_name`, không có nữa thì tên miền | Hiện chỉ giữ chữ thô nên lời đọc hay mơ hồ ("Theo báo Anh", "theo chuyên gia") |
| D7 | Link đọc thường bị lỗi (link `news.google.com` từ tab Xu hướng, trang cần JavaScript) được mở lại bằng **Chrome của máy chạy ngầm** (đường dẫn như `GEMINI_WEB_CHROME`), **profile tạm mới** mỗi lần, không dùng `data/gemini-web/profile` | Trong các phim cũ: 2/2 link Google News và 1 trang Lao Động đọc lỗi. Thử 09/12/2026: Chrome chạy ngầm đọc được trang Lao Động; link Google News tự chuyển hướng sang bài gốc |
| D8 | Lời đọc nêu **tên cụ thể** của nguồn ở lần đầu dùng (báo, tổ chức, người; báo dẫn lại thì nêu nguồn gốc), mỗi nguồn đọc tối đa một lần; ngày và tiêu đề đặt trên hình. Mỗi cảnh có trường `source` (mã `S1`…`S5` theo thứ tự link); cảnh có `source` hiện nhãn nhỏ "Nguồn: Dân trí, 09/12/2026" | Đề xuất đã duyệt |
| D9 | Đuôi phim hiện một dòng nhỏ liệt kê nguồn ("Nguồn: Dân trí, Znews · 09/12/2026"), **chỉ khi** phim có ít nhất một link đọc được | CEO chốt "có" |
| D10 | **Chụp thật** khối tiêu đề bài báo (chuyên mục, tiêu đề, tác giả, ngày); chụp lỗi thì người dựng **vẽ thẻ tiêu đề** chép nguyên văn tên báo + tiêu đề + ngày. Đi cùng ô "Dùng ảnh thật" (mặc định bật). Tối đa **2 ảnh chụp tiêu đề mỗi phim**, tính riêng với giới hạn 6 ảnh thật; giữ trên hình ≥ 2,5 giây; gạch chân hoặc tô đúng cụm từ lời đọc trích. Không vẽ lại logo của báo | CEO chốt. Thử 09/12/2026: 6/7 link chụp được và lấy đủ tên báo, tiêu đề, ngày; cách cắt còn thô (2/6 ảnh cụt chữ bên phải, vài ảnh dính trình phát âm thanh, nút chia sẻ) |
| D11 | Bản quyền: ảnh chụp tiêu đề là **trích dẫn tin tức** → `rightsChecks` ghi "đạt" kèm ghi chú; ảnh báo (ảnh trong bài) giữ "không đạt" như cũ | CEO chốt |
| D12 | Mô tả đăng có thêm khối **"Nguồn tin"**: mỗi bài một dòng `Tên báo — Tiêu đề (ngày) — link`, đặt trước khối "Nguồn ảnh" | Đề xuất đã duyệt |
| D13 | Phim cũ **không** bị dựng lại. Phim mới mang cờ `styled.ending = 1` (đặt khi tạo video); quãng lặng trước cảnh cuối, đuôi phim, dòng nguồn ở đuôi và máy đo đuôi phim **chỉ** chạy khi có cờ | Không có cờ thì `beatPauses` đổi → độ dài giọng `at` đổi → `builtKey` đổi → bấm "Sửa bản dựng" ở phim cũ sẽ dựng lại cả phim (30–90 phút) và đổi giọng |

## 1. Việc không được làm

- Không đổi `ENDING_RULE`, `HOOK_RULE`, `SPOKEN_RULES` (dùng chung mọi kiểu dựng): luật mới cho phim nằm ở `CLOSE_RULE`, `SOURCE_RULE`, chỉ nối khi `styledOf(job)` có.
- Không đổi giới hạn "tối đa 2 `beat`, không ở cảnh 1" của `BEAT_RULE`/`parseScript`: quãng lặng trước cảnh cuối là chuyện của `beatPauses`, không phải một `beat`.
- Không sửa gì trong thư mục Lemo-Opuscar (`LIB`), không chép nguyên văn `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md`. Giữ nguyên khối ghi đè Maps (mục 13) trong `styledFilmPrompt` và `userSettingsOnly: true` của lượt dựng.
- Không dùng profile `data/gemini-web/profile` (hay profile Chrome nào của người dùng) để chụp tiêu đề; không đăng nhập trang báo; không ghi email/tên người dùng vào User-Agent.
- Không để Claude (người dựng) tự mở trang báo hay chụp màn hình: ảnh chụp do mã của mình làm ở bước đọc nguồn, người dựng chỉ đọc `sources/`.
- Không vẽ lại logo của báo trong thẻ tiêu đề dự phòng; không bịa tiêu đề (chép nguyên văn từ `photos.json`).
- Không đụng kiểu dựng `collab`, `lumreels`, series. `sourceBlock` chỉ đổi nhãn khi `job.engine === "styled"`.
- Không dựng lại hay sửa các phim đã dựng; không xoá dữ liệu trong `data/`.
- Không đếm token/chi phí (trừ phần đã có của phim phong cách). Target ES2022 (không `findLast`).
- Không cập nhật sơ đồ Archify ở `/flows` trong việc này (theo [flow-diagrams.md](flow-diagrams.md) sơ đồ phải gắn với commit đã có): ghi vào `PLAN.md` là việc còn lại.
- Không commit/push khi CEO chưa bảo.

## 2. Pha A — thử ngoài repo (không sửa `src/`)

Làm trong thư mục tạm của phiên (scratchpad). Mục tiêu: chốt cách cắt ảnh tiêu đề và cách mở link Google News trước khi viết mã.

**Bẫy đã gặp:** `chromium.launch()` của Playwright trong repo báo thiếu `chromium_headless_shell-1255` (máy chỉ có bản 1243). Dùng Chrome của máy: `chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true })`, import bằng `require("/Users/phungha/Agent_2/node_modules/playwright")` trong file `.cjs` ở scratchpad. Mã thật ở pha B cũng dùng `executablePath`, không cài thêm trình duyệt.

A1. Lấy 12–15 link bài báo thật, gồm: Dân trí, VnExpress, Tuổi Trẻ, Thanh Niên, Znews, Tiền Phong, Lao Động, VietNamNet, Người Lao Động, VOV hoặc VTV, CafeF, Bongda.com.vn, BBC (tiếng Việt hoặc tiếng Anh), và **2 link `news.google.com/rss/articles/…`** lấy từ `data/trendradar/runs.json` (hoặc `responses/`). Các link nguồn của phim cũ (đọc từ `data/video/jobs.json`, `sourceDocs`) dùng lại được.

A2. Viết script chụp theo thuật toán dưới đây, chạy với **hai khung**: (a) điện thoại 430×932, `deviceScaleFactor: 3`, UA iPhone Safari; (b) máy tính 600×1100, `deviceScaleFactor: 2`, UA Chrome macOS. Mỗi trang:
1. `goto(url, { waitUntil: "domcontentloaded", timeout: 25000 })`; link `news.google.com` thì thêm `page.waitForURL((u) => !u.hostname.endsWith("news.google.com"), { timeout: 15000 })`; rồi chờ 2 giây.
2. Ẩn (`display: none !important`): mọi phần tử `position: fixed|sticky`; `audio, video, iframe`; phần tử có class/id chứa (không phân biệt hoa thường) `audio`, `player`, `share`, `social`, `ads`, `banner`, `cookie`, `popup`.
3. `h1` = thẻ `h1` hiện đầu tiên có chữ ≥ 15 ký tự. Không có thì không chụp.
4. Dòng ngày/tác giả: phần tử đầu tiên sau `h1` (theo thứ tự trong trang) có chữ khớp `/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{1,2}:\d{2}/` và đỉnh nằm trong 300 px dưới đáy `h1`. Chuyên mục: phần tử chữ ngắn (< 40 ký tự) nằm trong 80 px phía trên `h1`.
5. Vùng cắt: `x = 0`, `width` = bề rộng khung (cả cột, tránh cụt chữ bên phải); `top = min(chuyên mục, h1).top − 16`; `bottom = max(h1, dòng ngày).bottom + 16`; chiều cao giới hạn 80–700 px CSS.
6. Lấy kèm metadata: `og:site_name`, `og:title`, `h1`, ngày (`article:published_time` → `itemprop=datePublished` → `meta[name=pubdate]` → `time[datetime]` → chữ của `time`), tác giả (`meta[name=author]`, `article:author`), URL cuối, và `document.querySelector("article")?.innerText ?? document.body.innerText` (5.000 ký tự đầu).

A3. Ghép các ảnh thành một tờ (ffmpeg `hstack`/`vstack`), tự mở xem và chấm từng ảnh theo 4 tiêu chí: tiêu đề **đủ chữ, không cụt**; **không** bị thứ gì che (thanh dính, quảng cáo, hộp cookie); thấy được **ngày** đăng; không thừa quá nửa ảnh là thứ khác (trình phát, nút chia sẻ). Đo thời gian mỗi trang.

A4. Ghi kết quả vào **`docs/plan-video-ending-sources-trial.md`**: bảng mỗi link × hai khung (đạt/không, lý do, giây), tỉ lệ đạt, khung được chọn, các chỉnh sửa thuật toán đã làm (bộ chọn ẩn thêm, ngưỡng). Không chép ảnh vào repo.

**Đi tiếp sang pha B khi:** khung được chọn đạt ≥ 80% số trang (không tính trang lỗi mạng), cả 2 link Google News ra được bài gốc, mỗi trang ≤ 10 giây. **Không đạt thì dừng**, báo CEO kết quả pha A và chờ quyết định (không viết mã).

## 3. Pha B — mã và test

### Bước 1 — Luật kịch bản: cái kết và nguồn (`script.ts`, `collab.ts`, `types.ts`)

1. `types.ts`: `Scene` thêm `source?: string[]` (mã nguồn `"S1"`…`"S5"`, tối đa 2) kèm doc comment.
2. `script.ts`, cạnh `BEAT_RULE` (~39), thêm và export:
   ```ts
   export const CLOSE_RULE = `- The close: the story peaks near the end, then lands. The "peak" scene sits among the last three scenes; after it comes at most one short scene of practical information (a tip, a caution, what happens next), then the last scene. Long cautions, the rules of a competition and side numbers belong in the middle of the film, never trailing after the answer. The last scene is the close: 1–2 sentences, at most about 25 words, that hand the viewer the takeaway — it answers the opening question, turns the opening misconception around, or brings the opening image back changed by what the film showed. On a news topic (sport, prices, a new rule) it may end on what comes next ("Thứ Tư tới…"), once the opening question is answered. The voice pauses before the last scene and the film holds its closing picture for a few seconds after it: say the close once, plainly — never a list or a run of numbers.`;
   export const CLOSE_RULE_VI = `Cái kết: câu chuyện lên đỉnh ở gần cuối rồi mới hạ cánh. Cảnh "peak" nằm trong 3 cảnh cuối; sau nó tối đa một cảnh ngắn thông tin thực dụng (lời khuyên, lưu ý, điều sắp tới), rồi tới cảnh cuối. Cảnh báo dài, thể thức giải, số liệu phụ đặt ở giữa phim, không kéo dài sau lời giải. Cảnh cuối là câu kết: 1–2 câu, khoảng 25 từ trở xuống, trao cho người xem điều mang về — trả lời câu hỏi mở đầu, lật lại hiểu lầm ban đầu, hoặc gọi lại hình ảnh mở đầu đã đổi khác. Chủ đề thời sự (thể thao, giá cả, luật mới) được kết bằng điều sắp tới ("Thứ Tư tới…") khi câu hỏi mở đầu đã được trả lời. Giọng ngừng trước cảnh cuối và phim giữ hình kết vài giây sau đó: câu kết nói một lần, rõ ràng, không liệt kê, không dồn số.`;
   export const SOURCE_RULE = `- Sources aloud: a number, a quote or a claim taken from the owner's material is said with who says it the first time that source is used — the outlet, the organisation or the person, by name ("Theo Dân trí", "Theo Bộ Tài chính", "HLV Guardiola nói"); when the article itself quotes someone else, name that original ("Theo The Athletic"). Never a vague "theo báo Anh", "theo chuyên gia", "theo một nghiên cứu": name who it is, or drop the attribution if the brief does not say. Name each source aloud at most once; its date and headline go on screen, not into the voice.`;
   export const SOURCE_RULE_VI = `Nguồn trong lời đọc: con số, câu trích, nhận định lấy từ tài liệu của chủ kênh được nói kèm ai nói ở lần đầu dùng nguồn đó — tên báo, tổ chức hay người cụ thể ("Theo Dân trí", "Theo Bộ Tài chính", "HLV Guardiola nói"); bài báo dẫn lại nguồn khác thì nêu nguồn gốc ("Theo The Athletic"). Không nói mơ hồ "theo báo Anh", "theo chuyên gia", "theo một nghiên cứu": nêu tên, hoặc bỏ phần dẫn nguồn nếu bản nghiên cứu không nói ai. Mỗi nguồn đọc tên tối đa một lần; ngày và tiêu đề hiện trên hình, không đưa vào lời đọc.`;
   export const SOURCE_FIELD_RULE = `- source: on every scene whose facts come from the owner's material, the ids of its sources as the research brief marks them, e.g. "source": ["S2"] (at most two); leave the field out elsewhere. The film shows a small credit for them on screen.`;
   export const SOURCE_FIELD_RULE_VI = `"source": cảnh nào có thông tin lấy từ tài liệu của chủ kênh thì ghi mã nguồn như bản nghiên cứu đánh dấu, ví dụ "source": ["S2"] (tối đa hai); cảnh khác bỏ trống. Phim hiện một dòng ghi nguồn nhỏ trên hình theo trường này.`;
   ```
   Thêm hàm nhỏ `hasSourceRefs(job)` = `styledOf(job)` có và `(job.sourceDocs ?? []).some((d) => d.text)`.
3. Nối luật vào **đủ 4 prompt** (quy ước `AGENTS.md`), chỉ trong nhánh phim (`film`):
   - `scriptPrompt` (~387): sau dòng `${film ? FILM_TEXT_RULE : …}` (~443) thêm `CLOSE_RULE`, `SOURCE_RULE`, và `SOURCE_FIELD_RULE` khi `hasSourceRefs(job)`. Mẫu JSON cuối prompt (~450), nhánh `film`: khi `hasSourceRefs(job)` thêm `"source": ["S1"],` sau `"triggerWord": "...",`.
   - `polishPrompt` (~199): dòng ~220 thêm `CLOSE_RULE`, `SOURCE_RULE` (+ `SOURCE_FIELD_RULE` khi có nguồn). Nhiệm vụ 1 (~212) thêm vào danh sách chỗ người xem bỏ đi: "a close that trails off after the answer (cautions or side facts after the peak)". Nhiệm vụ 3 (~214), nhánh `film`: giữ cả `"source"` như `"kind"` và `"beat"`.
   - `styledCritiquePrompt` (`collab.ts` ~369): trong GỢI Ý, thay đoạn "câu cuối có đọng lại không — thường là khép lại câu hỏi mở đầu (lời dặn, lưu ý an toàn đứng trước nó)" bằng "cái kết có hạ cánh không: " + `CLOSE_RULE_VI`. Thêm `SOURCE_RULE_VI` (+ `SOURCE_FIELD_RULE_VI` khi có nguồn). Thêm vào danh sách PHẢI SỬA: "dẫn nguồn mơ hồ ("theo báo Anh", "theo chuyên gia") trong khi bản nghiên cứu ghi rõ ai nói".
   - `styledReviewPrompt` (`collab.ts` ~389): danh sách REJECT thêm "a vague attribution ("theo báo Anh", "theo chuyên gia") where the brief names who said it"; câu "does the ending stay with the viewer (…)" thay bằng tham chiếu `CLOSE_RULE` (nối nguyên văn `CLOSE_RULE.slice(2)` vào đoạn craft). Thêm `SOURCE_RULE` (+ field rule).
4. `parseScript` (~564): đọc `sc.source` (mảng hoặc chuỗi), giữ phần tử khớp `/^S[1-5]$/`, bỏ trùng, tối đa 2; chỉ ghi trường khi còn phần tử.
5. `scriptLint` (~128), chỉ với phim (cùng điều kiện đang dùng: `script.scenes.some((x) => x.triggerWord) && !script.scenes.some((x) => x.shotType)`):
   - Có cảnh `beat === "peak"` mà nằm trước 3 cảnh cuối → issue ở cảnh đó: `Cảnh "peak" ở cảnh ${i}/${n}: sau lời giải còn ${n - i} cảnh, phim dễ hụt ở cuối — dời phần thông tin phụ lên giữa phim.`
   - Cảnh cuối > 2 câu hoặc > 28 từ (tiếng Anh: > 24 từ) → issue: `Cảnh cuối ${k} câu, ${w} từ: câu kết nên 1–2 câu, khoảng 25 từ.`
   - Lời đọc có dẫn nguồn mơ hồ → issue ở cảnh đó: `Dẫn nguồn mơ hồ: "${m}" — nêu tên báo, tổ chức hay người, hoặc bỏ.` Regex (đã thử, chỉ tiếng Việt):
     ```ts
     const VAGUE_SOURCE = /(?:^|[^\p{L}])([Tt]heo\s+(?:một số |một |các |nhiều )?(?:báo chí|báo|truyền thông|chuyên gia|giới chuyên môn|nghiên cứu|nguồn tin)(?:\s+(?:Anh|Mỹ|nước ngoài|quốc tế|phương Tây))?)(?!\s+của)(?=\s*[,.;:!?]|\s+\p{Ll}|$)/u;
     ```
     Khớp: "Theo báo Anh, …", "Theo chuyên gia, …", "Theo một nghiên cứu, …", "Theo truyền thông quốc tế, …". Không khớp: "Theo Dân trí, …", "Theo chuyên gia Nguyễn Trí Hiếu, …", "theo báo Thanh Niên", "Theo nghiên cứu của Đại học Harvard, …", "Theo Bộ Tài chính, …".
6. Test mới `test/styledEnding.test.ts`:
   - Cả 4 prompt (`scriptPrompt`, `polishPrompt`, và `scriptCritiquePrompt`/`scriptReviewPrompt` export từ `collab.ts` — chúng tự rẽ sang bản `styled…` khi `styledOf(job)` có; mẫu ở `test/styledPhotos.test.ts` ~114) của job phim phong cách chứa câu đặc trưng của `CLOSE_RULE`/`CLOSE_RULE_VI` và `SOURCE_RULE`/`SOURCE_RULE_VI`; job `collab` **không** chứa. Prompt vẫn bắt đầu bằng đúng chữ đầu cũ (`VIDEO SCRIPT:`, `SCRIPT POLISH:`, `SCRIPT CRITIQUE:`, `SCRIPT REVIEW:`).
   - Có `sourceDocs` đọc được → có `SOURCE_FIELD_RULE` và mẫu `"source"`; không có → không.
   - `parseScript`: `"source": ["S2", "S2", "S9", "x", "S1", "S3"]` → `["S2", "S1"]`; `"source": "S4"` → `["S4"]`.
   - `scriptLint`: script 12 cảnh `peak` ở cảnh 10 → có issue; `peak` ở cảnh 11 → không; cảnh cuối 3 câu 30 từ → có issue; các câu khớp/không khớp ở mục 5.

Xong khi: `npx tsc -p . --noEmit` sạch; `npx vitest run test/styledEnding.test.ts test/styledPhotos.test.ts test/video.test.ts test/videoEnglish.test.ts test/styledUsage.test.ts` qua.

### Bước 2 — Cờ `ending`, quãng lặng trước cảnh cuối, mốc đuôi phim (`styledFilm.ts`, `service.ts`, `styledRun.ts`, `mixKit.py`)

1. `styledFilm.ts`:
   - `StyledState` (~152) thêm `ending?: 1` — doc comment: "Made under the ending rules of 2026-12-09: a pause before the last scene and an outro after the last word. Films built before it have none and are never rebuilt for it."
   - Export `OUTRO_SEC = 3` và `CLOSE_PAUSE_SEC = 1` kèm một dòng lý do (số đo 1,6–1,8 s ở D1).
2. `service.ts`:
   - `createExplainer`, chỗ dựng `styled: {…}` (~1089): thêm `ending: 1`.
   - `setFilmStyle` (~2008): giữ `ending: job.styled?.ending` khi dựng lại object `styled`.
   - `beatPauses` (~1462): với `job.engine === "styled"`, cảnh cuối (`i === n - 1`, `n ≥ 2`) khi `job.styled?.ending` → `CLOSE_PAUSE_SEC` (thắng cả `beat`); các cảnh khác giữ như cũ (`BEAT_PAUSE_SEC` khi có `beat`).
3. `styledRun.ts` (khối dựng `narration.json`, ~49–77): khi `job.styled?.ending`, thêm `"outro": { "start": at, "end": at + OUTRO_SEC }` (làm tròn 3 chữ số) vào `narration.json`. `seconds` giữ nguyên nghĩa (độ dài giọng). `FilmBrief` (~516 `styledFilm.ts`) thêm `outro?: number` (giây) và truyền `outro: job.styled?.ending ? OUTRO_SEC : undefined` ở chỗ dựng `brief` (~95–117).
4. `sceneSheet` (~494): nhận thêm tham số tuỳ chọn `outro?: { start: number; end: number }`; khi có: cảnh cuối thêm ` · close` vào tiêu đề cảnh, và cuối file thêm:
   ```
   ## Outro · <start>–<end> s
   - the narration has ended: the closing picture completes and holds; nothing new arrives; the score resolves to its final cadence and decays to silence on the last frame
   ```
   (+ dòng `- source line: <dòng nguồn>` khi bước 3 có dòng nguồn). Cập nhật chỗ gọi trong `styledRun.ts`.
5. `mixKit.py`: `load_voice()` đọc `narration.json`; có `outro` thì đệm số 0 tới `outro.end` giây (để `n = len(voice)` phủ cả đuôi phim). Sửa docstring đầu file: "n covers the outro too (narration.json "outro"): the score resolves there".
6. Test:
   - `test/videoTools.test.ts` (~975–981, luồng phim phong cách đầy đủ): kịch bản thử có 2 cảnh, cảnh 2 là cảnh cuối → đổi kỳ vọng `two.pauseBefore` từ `0.8` thành `CLOSE_PAUSE_SEC`, và `built.timings.seconds` cộng `CLOSE_PAUSE_SEC` thay cho `0.8`; thêm kỳ vọng `built.timings.outro.end - built.timings.outro.start ≈ OUTRO_SEC` và `outro.start ≈ seconds`.
   - `test/styledEnding.test.ts`: `beatPauses` với job có cờ (cảnh cuối 1,0; cảnh `turn` giữa phim 0,8) và job không cờ (như cũ); `setFilmStyle` giữ cờ (nếu test được bằng cách gọi hàm qua `VideoService` như các test khác làm, không thì bỏ qua); `sceneSheet` có mục Outro khi truyền `outro`, không có khi không truyền.
   - `test/mixKit.test.ts`: thêm một ca `narration.json` có `"outro": {"start": 6, "end": 9}` → `len(voice) == 9 * SR` (cùng `skipIf(!ready)`).

Xong khi: tsc sạch; `npx vitest run test/styledEnding.test.ts test/videoTools.test.ts test/mixKit.test.ts` qua.

### Bước 3 — Prompt dựng: đoạn kết, nhãn nguồn, dòng nguồn ở đuôi (`styledFilm.ts`)

Phần nguồn dùng `SourceRef` của bước 6; nếu làm bước này trước bước 6 thì khai báo kiểu trước ở `newsSources.ts` (bước 6.1) rồi điền hàm sau.

1. `FilmBrief` thêm `sources?: SourceRef[]` (mã, tên báo, tiêu đề, ngày, link — xem bước 6) và `sourceLine?: string` (dòng nguồn ở đuôi phim, đã định dạng).
2. `filmScenes` (~513): nhận thêm `refs?: SourceRef[]` và `lang`; mỗi cảnh có `source` thì thêm `sourceTag: sourceTag(sc.source, refs, lang)` (hàm ở bước 6).
3. `styledFilmPrompt` (~652):
   - Dòng "The film lasts the narration plus about one second." (~692): khi `o.outro` → `The film lasts the narration plus the outro: ${o.outro} s after the last word (narration.json "outro"), so it ends at about ${(o.seconds + o.outro).toFixed(1)} s.`; không có `outro` giữ câu cũ.
   - Khi `o.outro`, thêm một gạch đầu dòng sau "beat marks the turn…" (~696):
     ```
     - The ending (the last scene and the outro): the last scene is the close — the line the viewer leaves with. Before it the narration pauses (its "pauseBefore"): let the music and the foley fall away there so the line lands in near silence, then bring the score back under it. Over the outro nothing new arrives: the closing picture completes and holds — the film's main elements gathered into one final composition, or the opening picture returning changed by what the film showed — with only quiet ambient drift. The score reaches a final cadence in the style's instruments within the outro and decays naturally to silence on the last frame: never cut it off, never let it go silent before the outro is half over. The subtitles end with the voice. No end card, no call to subscribe, no channel logo.
     ```
     và khi có `o.sourceLine`: `During the outro a small line reads exactly "${o.sourceLine}": in the style's quiet type, inside the safe zone, away from the closing picture's focus, declared in window.TEXTS with pass: true.`
   - `soundCraft` (~613), câu "Let it open a little before the voice and tail off at the end." → nhận tham số `outro?: number`; có thì "Let it open a little before the voice and resolve over the outro (see "The ending").", không có giữ câu cũ.
   - Khi có cảnh mang `sourceTag`, thêm gạch đầu dòng:
     ```
     - Source tags: a scene with "sourceTag" shows it as written, small (about the size of a photograph's credit line), in the style's quiet type, inside the safe zone and clear of the subtitle box, from the scene's trigger (or its start) to its end; declare it in window.TEXTS with pass: true. A scene that also shows a photograph may put its credit and the tag on one line.
     ```
   - Thêm dòng "Script (JSON)" giữ nguyên, `filmScenes(o.script, o.sources, langOf(o))`.
4. `filmFixPrompt` (~976): khi `o.outro`, thêm vào câu "Keep everything else as it is…": "the pause before the close and the outro (narration.json "outro") with its closing picture and final cadence".
5. `sceneSheet`: cảnh có `source` thêm dòng `- source tag: <sourceTag>`.
6. `styledRun.ts` chỗ dựng `brief`: `sources: sourceRefs(job)`, `sourceLine: job.styled?.ending ? outroSourceLine(sourceRefs(job), langOf(job)) : undefined` (hàm ở bước 6; rỗng thì `undefined`).
7. Test (`test/styledEnding.test.ts`): `styledFilmPrompt` với `outro: 3` có "The ending (the last scene and the outro)" và không còn "plus about one second"; không `outro` → giữ câu cũ, không có mục kết; có `sourceLine` → chứa đúng chuỗi; cảnh có `source` → JSON kịch bản có `sourceTag` và prompt có "Source tags". Prompt vẫn bắt đầu bằng `STYLED FILM:`.

Xong khi: tsc sạch; `npx vitest run test/styledEnding.test.ts test/videoTools.test.ts test/styledPhotos.test.ts` qua.

### Bước 4 — Máy đo đuôi phim (`styledFilm.ts`, `styledRun.ts`)

1. `styledFilm.ts`, hàm thuần:
   ```ts
   /** ffmpeg astats output, one RMS level (dBFS) per 0.1 s window. */
   export function parseRmsSeries(text: string): number[]
   export function endingProblem(o: { duration: number; voiceEnd: number; outro: number; rms: number[] }): string | undefined
   ```
   - `parseRmsSeries`: mỗi dòng `lavfi.astats.Overall.RMS_level=<số>` → một số; `-inf` → `-120`.
   - `endingProblem` (chữ lỗi tiếng Việt, nối bằng "; "):
     - `duration - voiceEnd < outro - 0.5` → `Phim hết ${x} giây sau chữ cuối, cần khoảng ${outro} giây đuôi phim`.
     - trung bình 3 điểm cuối của `rms` > −38 → `Tiếng bị cắt ở khung cuối (${v} dBFS): nhạc phải tắt dần tới khung cuối`.
     - trung vị của nửa đầu `rms` < −55 → `Đuôi phim gần như im lặng: nhạc chưa có nốt kết`.
2. `styledRun.ts` `measureStyledFilm` (~220): khi `brief.outro`:
   - `voiceEnd` = `spans[spans.length - 1].end`; `duration` = `await host.clipTools().duration(film)`.
   - Lệnh (đã thử 09/12/2026 trên `dr8r`, ra 17 điểm cho 1,65 giây):
     ```
     ffmpeg -hide_banner -nostats -ss <voiceEnd> -i film.mp4 -vn -af "aresample=48000,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=-" -f null -
     ```
     chạy bằng `run(...)` như lệnh `blackdetect` cạnh đó (đọc stdout; nếu `run` chỉ trả stderr thì dùng `outputOf`).
   - Có lỗi → issue `{ scene: spans.length, at: +voiceEnd.toFixed(1), problem, fix: "Kéo dài phim tới hết đuôi phim (narration.json \"outro\"), giữ hình kết, cho nhạc đi tới nốt kết rồi tắt dần tới khung cuối; mux lại", source: "check" }`.
   - Luôn ghi một dòng nhật ký: `Máy đo đuôi phim: ${duration - voiceEnd} giây sau chữ cuối, tiếng ở khung cuối ${v} dBFS.`
   - Không đo được (ffmpeg lỗi) → nhật ký "⚠ …", bỏ qua.
3. Test (`test/styledEnding.test.ts`): `parseRmsSeries` với 5 dòng mẫu (có `-inf`); `endingProblem`: phim cũ (duration − voiceEnd = 1,65) → lỗi thiếu đuôi; đuôi 3,1 giây, cuối −50 → không lỗi; cuối −20 → lỗi bị cắt; nửa đầu −70 → lỗi im lặng.

Xong khi: tsc sạch; `npx vitest run test/styledEnding.test.ts test/videoTools.test.ts` qua.

### Bước 5 — Người xem chấm đoạn kết (`styledFilm.ts`, `styledRun.ts`)

1. `filmWatchPrompt` (~936): thêm tham số `outro?: { start: number; end: number; sourceLine?: string }`. Có thì thêm vào danh sách cảnh dòng `outro (${start}–${end} s)\n  the narration has ended: the closing picture holds and the music resolves${sourceLine ? `; a small line reads "${sourceLine}"` : ""}` và thêm tiêu chí:
   `- The ending: the last line should land and the film then hold and resolve for about ${end - start} seconds. Report a film that stops abruptly (picture or music cut while still moving), an outro that is a dead still frame in silence, or new information arriving in it.`
   Cảnh có `sourceTag` thì dòng "should show" của cảnh đó nối thêm `· source tag "<tag>"`; danh sách lỗi `reviewList` thêm "a source tag or photo credit that is missing or unreadable" khi có cảnh mang tag (truyền cờ).
2. `watchStyledFilm` (~393): truyền `outro` khi `job.styled?.ending` (start = `spans` cuối `.end`, end = start + `OUTRO_SEC`), `sourceLine` như bước 3.
3. Lượt xem khung (`reviewStyledFilm` ~306): khi `job.styled?.ending`, sau vòng `reviewTimes` thêm một khung ở `start + OUTRO_SEC * 0.7` (nếu `≤` độ dài phim − 0,2): `scene` = cảnh cuối, `said: ""`, `picture: "the outro: the closing picture of the film, complete and holding; nothing new arrives"` (+ dòng nguồn). `FilmFrame` thêm `outro?: true`; `filmReviewPrompt` (~892) in khung đó là `— outro, ${at} s (the narration has ended)` thay cho dòng "heard and subtitled now".
4. Test (`test/videoTools.test.ts` hoặc `test/styledEnding.test.ts`): `filmWatchPrompt` có/không `outro`; `filmReviewPrompt` với một khung `outro: true`. Các test cũ của hai prompt vẫn qua.

Xong khi: tsc sạch; `npx vitest run test/styledEnding.test.ts test/videoTools.test.ts` qua.

### Bước 6 — Metadata nguồn và mã nguồn S1–S5 (file mới `newsSources.ts`, `brief.ts`, `script.ts`)

1. File mới `src/integrations/video/newsSources.ts` (hàm thuần, không gọi mạng):
   ```ts
   export interface ArticleMeta { site: string; title?: string; published?: string; author?: string }
   export interface SourceRef { id: string; site: string; title?: string; date?: string; url: string }
   export const OUTLETS: Record<string, string>   // tên miền (không www) → tên hiển thị
   export function outletName(url: string, ogSiteName?: string): string
   export function articleMeta(html: string, url: string): ArticleMeta
   export function formatDate(published: string | undefined, lang: Language): string | undefined
   export function sourceRefs(job: VideoJob): SourceRef[]
   export function sourceTag(ids: string[] | undefined, refs: SourceRef[] | undefined, lang: Language): string | undefined
   export function outroSourceLine(refs: SourceRef[], lang: Language): string | undefined
   export function newsSourceLines(job: VideoJob): string[]
   ```
   - `OUTLETS`: `dantri.com.vn` Dân trí, `vnexpress.net` VnExpress, `tuoitre.vn` Tuổi Trẻ, `thanhnien.vn` Thanh Niên, `znews.vn` Znews, `tienphong.vn` Tiền Phong, `laodong.vn` Lao Động, `vietnamnet.vn` VietNamNet, `nld.com.vn` Người Lao Động, `vtv.vn` VTV, `vov.vn` VOV, `baochinhphu.vn` Báo Chính phủ, `cafef.vn` CafeF, `vneconomy.vn` VnEconomy, `bongda.com.vn` Bongda.com.vn, `thethao247.vn` Thể Thao 247, `24h.com.vn` 24h, `kenh14.vn` Kênh 14, `soha.vn` Soha, `bbc.com` BBC, `reuters.com` Reuters, `theguardian.com` The Guardian, `skysports.com` Sky Sports, `espn.com` ESPN. Tên miền con (`m.`, `www.`, `the-thao.`…) khớp theo đuôi.
   - `outletName`: bảng → `og:site_name` (≤ 40 ký tự; bỏ tiền tố "Báo điện tử ", "Báo ") → tên miền bỏ `www.`.
   - `articleMeta`: đọc bằng regex như `photoCandidates` (`sourcePhotos.ts`, tái dùng `attrs`/`decode` nếu export được, không thì viết lại nhỏ): `og:site_name`, `og:title` (không có thì chữ của `<h1>` đầu, không có nữa thì `<title>`), ngày theo thứ tự `article:published_time` → `itemprop="datePublished"` (`content` hoặc `datetime`) → `meta[name=pubdate]` → `<time datetime>`, tác giả `meta[name=author]` → `article:author` (bỏ giá trị là URL). Tiêu đề ≤ 200 ký tự.
   - `formatDate`: nhận ISO có múi giờ, "2026-12-09 05:46", "2026-12-09"; đổi về giờ Việt Nam (UTC+7) khi có múi giờ; vi → `09/12/2026`, en → `Dec 9, 2026`; không đọc được → `undefined`.
   - `sourceRefs`: từ `job.sourceDocs`, chỉ tài liệu có `text`; `id = "S" + (vị trí trong sourceDocs + 1)` (link lỗi vẫn chiếm số để mã ổn định); `site` = `meta.site` hoặc `outletName(url)`; `date = formatDate(meta.published)`.
   - `sourceTag`: `"Nguồn: Dân trí, 09/12/2026"`; hai nguồn → `"Nguồn: Dân trí, Znews"` (bỏ ngày khi hai ngày khác nhau); tiếng Anh `"Source: …"`; mã không có trong `refs` thì bỏ; không còn gì → `undefined`.
   - `outroSourceLine`: tên báo không trùng theo thứ tự xuất hiện, tối đa 4 (nhiều hơn: 4 tên + " và N nguồn khác" / " and N more"), kèm ngày (một ngày `· 09/12/2026`; khoảng `· 08–09/12/2026` khi cùng tháng, không thì `· 30/11–02/12/2026`); không có nguồn → `undefined`.
   - `newsSourceLines`: mỗi tài liệu đọc được một dòng `Dân trí — Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona (09/12/2026) — https://…` (thiếu tiêu đề/ngày thì bỏ phần đó).
2. `types.ts`: `sourceDocs` thêm `meta?: ArticleMeta; via?: string` (`via` = link CEO dán khi `url` là bài gốc đã mở ra từ đó, ví dụ link Google News). Import kiểu từ `newsSources.ts` hoặc khai báo ở `types.ts` rồi `newsSources.ts` import (chọn một, tránh import vòng).
3. `brief.ts`:
   - `fetchSources` (~202): trang HTML đọc được thì thêm `meta: articleMeta(body, currentUrl)`.
   - `sourceBlock` (~269): khi `job.engine === "styled"`, nhãn tài liệu đọc được thành `[S${i + 1} · ${site} · "${title}" · ${date} · ${url}]` (bỏ phần thiếu), link lỗi thành `[S${i + 1} ${url} could not be read: …]`. Kiểu dựng khác giữ nguyên `[Linked page …]`.
4. `script.ts` `researchPrompt` (~358): khi `job.engine === "styled"` và có tài liệu đọc được, mục 2 thêm: `Each fact taken from the owner's material carries its source id in brackets, e.g. [S2]; when the article itself quotes someone (a club, a ministry, another paper), name that original too: [S2, dẫn The Athletic].`
5. Test mới `test/newsSources.test.ts`: `articleMeta` trên HTML mẫu tự viết (og đủ; chỉ h1 + `<time datetime>`; `itemprop`); `outletName` (bảng, `m.dantri.com.vn`, og:site_name "Báo điện tử Tiền Phong" khi không có trong bảng → "Tiền Phong", tên miền lạ); `formatDate` ("2026-12-08T18:36:34+07:00" → "08/12/2026", "2026-12-08T20:00:00Z" → "09/12/2026", "2026-12-09 05:46", rác → undefined, en); `sourceRefs` (link lỗi vẫn chiếm số S2); `sourceTag`, `outroSourceLine` (1 nguồn, 2 nguồn cùng ngày, khoảng ngày, 6 nguồn); `sourceBlock` styled có `[S1 · Dân trí · …]`, `collab` vẫn `[Linked page`; `researchPrompt` styled có "[S2]", collab không.

Xong khi: tsc sạch; `npx vitest run test/newsSources.test.ts test/videoHardening.test.ts test/styledEnding.test.ts` qua.

### Bước 7 — Chrome chạy ngầm: đọc lại link lỗi + chụp tiêu đề (file mới `newsShots.ts`, `service.ts`, `config.ts`)

1. File mới `src/integrations/video/newsShots.ts`:
   ```ts
   export interface BrowsedDoc { index: number; finalUrl: string; meta?: ArticleMeta; text?: string; html?: string; shot?: { file: string; width: number; height: number }; error?: string }
   export async function browseSources(docs: { url: string; text?: string; error?: string }[], opts: { chrome: string; shotsDir?: string; signal?: AbortSignal; log?: (t: string) => void }): Promise<BrowsedDoc[]>
   ```
   - `import("playwright")` động (như `geminiWeb.ts`); `chromium.launch({ executablePath: opts.chrome, headless: true })` — **không** `launchPersistentContext`, không profile người dùng; `acceptDownloads: false`; khung và UA theo kết quả pha A.
   - Chặn mạng nội bộ: `context.route("**/*", …)` — `assertPublicUrl(url, false)` ném lỗi thì `route.abort()`, còn lại `route.continue()`. Link chính: `assertPublicUrl(url, true)` trước `goto`, và `assertPublicUrl(page.url(), true)` sau khi tải.
   - Mỗi tài liệu: mở khi (a) tài liệu lỗi (`error`), hoặc (b) có `shotsDir` (cần ảnh tiêu đề). Thuật toán mở trang, ẩn phần tử, cắt vùng: đúng như pha A đã chốt (ghi trong `plan-video-ending-sources-trial.md`). Hết giờ 25 giây mỗi trang; tối đa 5 trang; luôn đóng trình duyệt trong `finally`; `signal` huỷ thì đóng ngay.
   - Trả về: `finalUrl`; `meta` (chạy `articleMeta(await page.content(), finalUrl)`); `text` (chữ của `article` hoặc `body`, ≤ 5.000 ký tự, chỉ khi ≥ 200 ký tự) và `html` (để lấy ảnh nguồn) chỉ với tài liệu (a); `shot` khi chụp đạt kiểm tra chất lượng của pha A — file `headline-${index + 1}.png` trong `shotsDir`.
   - Mỗi lỗi từng trang ghi vào `error` của `BrowsedDoc`, không ném ra ngoài.
2. `newsSources.ts` thêm hàm thuần `mergeBrowsed(docs, browsed)`: tài liệu lỗi có `text` mới → đặt `text`, xoá `error`, `via = url cũ` (khi `finalUrl` khác), `url = finalUrl`, `photos = photoCandidates(html, finalUrl)`; mọi tài liệu thiếu `meta` mà có `meta` mới thì điền. Trả mảng mới, không sửa mảng vào.
3. `types.ts`: `SourcePhoto.kind` thêm `"headline"`; `SourcePhoto` thêm `published?: string`. `VideoJob` thêm `sourcesBrowsed?: true`.
4. `sourcePhotos.ts` `downloadSourcePhotos` (~137): `keep` giữ cả `kind === "headline"` (không chỉ `"commons"`), để ảnh tiêu đề không bị ghi đè.
5. `service.ts`:
   - `VideoDeps` (~66) thêm `newsBrowser?: typeof browseSources` (tiêm được trong test).
   - Bước đọc nguồn (~1640–1652), sau `fetchSources` và **trước** `downloadSourcePhotos`: nếu `job.engine === "styled" && this.deps.newsBrowser && !job.sourcesBrowsed && job.sourceDocs?.length` và (có tài liệu lỗi hoặc `job.sourcePhotos?.on`): gọi `newsBrowser(job.sourceDocs, { chrome, shotsDir: job.sourcePhotos?.on ? path.join(this.jobDir(job.id), "film", "sources") : undefined, signal, log })`; `job.sourceDocs = mergeBrowsed(...)`; ảnh chụp đạt → ghi vào `sources/photos.json` (đọc file, bỏ mục `headline` cũ, thêm mục mới `{ file, url: finalUrl, page: finalUrl, site, caption: title, kind: "headline", published, width, height }`, ghi bằng `writeFileAtomic`) và thêm vào `job.sourcePhotos.items` sau bước tải ảnh; `job.sourcesBrowsed = true`; `save()`. Nhật ký: `Mở lại bằng Chrome: đọc được N link lỗi (…), chụp M tiêu đề bài báo.` và mỗi link lỗi còn lại một dòng "⚠".
   - Lỗi cả bước (không mở được Chrome…) → nhật ký "⚠ Không mở được Chrome để đọc nguồn/chụp tiêu đề (…) — làm tiếp, các link chưa đọc được thì AI chỉ dùng phần chữ bạn dán.", không dừng video.
   - Chỗ gọi `downloadSourcePhotos` giữ nguyên; điều kiện `job.sourceDocs?.some((d) => d.photos?.length)` giờ tính cả ảnh của bài đã mở lại.
6. `config.ts` (chỗ dựng deps video, cạnh `filmWatch:` ~469): `newsBrowser` = `browseSources` gắn sẵn `chrome` khi file Chrome (`process.env.GEMINI_WEB_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`) tồn tại; không có thì `undefined`. Provider giả (mock) không bật.
7. Test:
   - `test/newsSources.test.ts`: `mergeBrowsed` (link Google News lỗi → `url` thành bài gốc, `via` giữ link cũ, `text` có, `error` mất, `photos` lấy từ `html`; tài liệu đọc được chỉ được điền `meta`).
   - `test/styledPhotos.test.ts`: `downloadSourcePhotos` giữ mục `headline` có sẵn trong `photos.json`.
   - Không chạy Chrome thật trong test. Nếu muốn một test luồng: tiêm `newsBrowser` giả vào `VideoService` của test phim phong cách có sẵn (`test/videoTools.test.ts`) và kiểm `job.sourcesBrowsed`, `photos.json` có mục `headline` — chỉ làm nếu thêm được gọn.

Xong khi: tsc sạch; `npx vitest run test/newsSources.test.ts test/styledPhotos.test.ts test/videoTools.test.ts` qua; **chạy tay một lần** `browseSources` trên 3 link của pha A (script nhỏ trong scratchpad gọi hàm qua `npx tsx`), mở xem ảnh ra đúng như pha A.

### Bước 8 — Luật ảnh tiêu đề trong prompt (`script.ts`, `styledFilm.ts`)

1. `filmPhotoRule` (`script.ts` ~59): tách ảnh `kind === "headline"` khỏi danh sách ảnh thường. Khi có, thêm (tiếng Anh / tiếng Việt cho bản `"vi"`):
   `Headline screenshots of the source articles (one per article): <file> · <site> · "<title>" · <date>. The first scene that cites such a source may show it ("photo: headline-1.png" in its "visual"): at most two in the whole film, counted apart from the six photographs, on screen long enough to read the headline (2.5 s or more).`
   Dòng ảnh thường giữ nguyên định dạng `photoLine`.
2. `photoSection` (`styledFilm.ts` ~638): thêm mục:
   ```
   · Headline screenshots (sources/headline-*.png, kind "headline" in photos.json): a cut of the article's own page — section, headline, author and date. Show it as an object of the style's world (a clipping, a printout, a phone screen), never filling the frame, never recoloured or retouched, for at least 2.5 s, and mark the words the narration quotes (underline or highlight in the style's own mark). Its credit reads "Ảnh chụp: <site>, <date>" ("Screenshot: …" in English). At most two in the film, apart from the six photographs. If a screenshot is unreadable, cut off or covered by the site's own interface, draw a headline card instead: the outlet's name, the exact headline and the date from photos.json in the style's own type — never a paraphrase, never the outlet's logo redrawn. Its CREDITS line: `photo: sources/<file> | <site> | © <site>, ảnh chụp tiêu đề, trích dẫn tin tức | <page url>`.
   ```
3. Hai prompt xem phim (`PHOTO_REVIEW` ~635): thêm "a screenshot of a news headline shown with its credit is not a fault either; one too small or too short to read is".
4. Test (`test/styledPhotos.test.ts`): job có một ảnh `headline` → 4 prompt kịch bản có "Headline screenshots" và tên file; `styledFilmPrompt` có "Headline screenshots" và "ảnh chụp tiêu đề"; job không có ảnh `headline` → không có các chữ đó.

Xong khi: tsc sạch; `npx vitest run test/styledPhotos.test.ts test/styledEnding.test.ts` qua.

### Bước 9 — Đăng bài: "Nguồn tin" và kiểm quyền (`seo.ts`, `service.ts`)

1. `seo.ts`:
   - `photoCredits` (~277): trả thêm `headlines: string[]` = dòng `photo:` có `sources/headline-`; các dòng này **không** nằm trong `news` hay `open`.
   - `photoCreditLines`: giữ thứ tự `open`, `news`, rồi `headlines`.
   - `rightsChecks` (~229–240): có `headlines` → thêm mục `ok: true`, chữ `Ảnh chụp tiêu đề: ${n} bài báo (trích dẫn tin tức, đã ghi nguồn trên hình và trong mô tả).` Phần `news` giữ nguyên `ok: false`. Câu "Hình: Claude dựng bằng code, có chèn ảnh thật…" chỉ xuất hiện khi có `news` hoặc `open`; chỉ có `headlines` thì dùng câu "Hình: Claude dựng cả phim bằng code, có ảnh chụp tiêu đề bài báo làm nguồn."
   - `publishText` (~318): thêm tham số tuỳ chọn `sources?: string[]`; khối `Nguồn tin:` (tiếng Anh `Sources:`), mỗi dòng `• …`, tối đa 10, đặt **trước** khối ảnh trong `credit` (không bị cắt bởi giới hạn 5.000 ký tự, như `credit` hiện tại).
2. `service.ts` hai chỗ gọi `publishText` (~1443 và ~2627): khi `job.engine === "styled"` truyền `newsSourceLines(job)`.
3. Test (`test/styledPhotos.test.ts`): `photoCredits` tách `headlines`; `rightsChecks` chỉ có ảnh chụp tiêu đề → mọi mục ảnh `ok: true`; có cả ảnh báo → mục ảnh báo vẫn `ok: false`; `publishText` có "Nguồn tin:" đứng trước "Nguồn ảnh:", bản tiếng Anh có "Sources:".

Xong khi: tsc sạch; `npx vitest run test/styledPhotos.test.ts test/videoHardening.test.ts` qua.

### Bước 10 — Giao diện (`video.js`)

1. Nhãn ô `#vid-source-photos` (~168): "Dùng ảnh thật: ảnh và logo từ các link nguồn, ảnh chụp tiêu đề bài báo, ảnh giấy phép mở từ Wikimedia Commons. Ảnh báo có bản quyền: phim chỉ trích dẫn và ghi nguồn trên hình, YouTube vẫn có thể báo vi phạm."
2. Không thêm điều khiển mới. Không emoji, chữ ≥ 12px ([dashboard-ui.md](dashboard-ui.md)).

Xong khi: `node --check src/dashboard/public/video.js`.

### Bước 11 — Tài liệu

1. [auto-video.md](auto-video.md), mục Phim phong cách: thêm hai đoạn ngắn **Đoạn kết** (cờ `styled.ending`, `CLOSE_RULE`, quãng lặng 1 giây, đuôi phim 3 giây, máy đo đuôi phim, người xem; số đo 1,6–1,8 giây làm lý do) và **Nguồn tin** (`meta`, `OUTLETS`, S1–S5, `SOURCE_RULE`, nhãn nguồn, dòng nguồn ở đuôi, Chrome chạy ngầm đọc link lỗi + chụp tiêu đề, giới hạn 2 ảnh, thẻ dự phòng, "Nguồn tin" trong mô tả, kiểm quyền). Sửa câu "Dựng… 0,8 giây" nếu cần cho đúng.
2. `AGENTS.md`, bảng "Muốn sửa X thì xem Y", dòng phim phong cách: thêm `CLOSE_RULE`/`SOURCE_RULE` (`script.ts`), `OUTRO_SEC`/`endingProblem` (`styledFilm.ts`), `newsSources.ts` (tên báo, mã nguồn, dòng nguồn), `newsShots.ts` (Chrome chạy ngầm, chụp tiêu đề). Luật kịch bản mới vẫn phải ở đủ 4 prompt (đã có quy ước, không cần thêm).
3. [operations.md](operations.md): một đoạn ngắn về Chrome chạy ngầm của bước đọc nguồn (dùng Chrome của máy qua `executablePath` vì bản trình duyệt của Playwright lệch phiên bản; profile tạm; không dùng chung profile Gemini web nên chạy được cùng lúc).
4. `PLAN.md`: cập nhật dòng việc 17 theo trạng thái thật (đã làm tới bước nào; còn chờ CEO gì); thêm vào cột "Đang chờ gì": "Sơ đồ `lemo-opuscar-*` chưa gắn bước đọc nguồn bằng Chrome và đuôi phim (làm sau commit)".

### Bước 12 — Kiểm tra cuối

- `npx tsc -p . --noEmit` sạch.
- `node --check` cho `video.js`; `for f in src/dashboard/public/company/*.js; do node --check $f; done`.
- `npx vitest run` cả bộ (5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox). Báo đúng số test qua/hỏng (trước việc này: 766 qua).
- **Không commit**: báo CEO và chờ lệnh.

## 4. Pha C — chờ CEO (sau khi mã xong)

1. Khởi động lại dashboard khi không có video đang chạy.
2. Dựng một phim phong cách từ một chủ đề tab Xu hướng có ≥ 4 link, trong đó có link `news.google.com` (nút "Làm video", ô "Dùng ảnh thật" bật). Xem nhật ký: "Mở lại bằng Chrome…", "Máy đo đuôi phim…".
3. Ở màn duyệt kịch bản: lời đọc có nêu tên báo cụ thể không, cảnh cuối có ngắn và khép lại câu mở đầu không, `peak` có nằm trong 3 cảnh cuối không.
4. Xem phim trên điện thoại: câu kết có rơi vào khoảng lặng không, 3 giây cuối hình có đứng và nhạc có nốt kết không, nhãn "Nguồn: …" và ảnh chụp tiêu đề có đọc được không, dòng nguồn ở đuôi phim.
5. Mô tả đăng có khối "Nguồn tin"; mục kiểm quyền ghi ảnh chụp tiêu đề là "đạt".
6. Quyết định sau khi xem: giữ hay chỉnh `OUTRO_SEC` (3 giây), `CLOSE_PAUSE_SEC` (1 giây), giới hạn 2 ảnh chụp tiêu đề.
