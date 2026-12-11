# Kế hoạch: bài học cho Auto Video (học từ lỗi của các phim trước)

> Opus viết ngày 2026-12-10 (việc 24 trong `PLAN.md`), sửa cùng ngày sau đợt soát EGM. CEO chốt L1–L6 ở mục 1.
> **Giao làm hai lần.** Lần 1: phần A (A1–A4), dừng ở A4 và báo CEO. Lần 2: phần B (B1–B10), chỉ bắt đầu khi CEO bảo "làm tiếp phần B". Mỗi bước có tiêu chí "Xong khi". Các chỗ phải dừng chờ CEO ở mục 6.
> Đọc trước: `AGENTS.md`, [auto-video.md](auto-video.md) (mục "Phim phong cách"), `src/integrations/video/styledFilm.ts`, `styledRun.ts`, `filmCheck.mjs`, `filmMetrics.ts`. `service.ts`, `video.js`, `server.ts`, `test/videoTools.test.ts` rất dài: Grep rồi Read có `offset`/`limit`.

Từ dùng trong file: **phim phong cách** là video có `job.engine === "styled"` (Claude vẽ phim bằng code theo một phong cách của thư viện Lemo-Opuscar ở `LEMO_OPUSCAR_DIR`). **Vòng xem** là một lượt Gemini xem bản dựng rồi Claude sửa (`job.styled.review.rounds`, mỗi vòng có `issues` và `answer`). **Ghi chú máy đo** là ghi chú có `source: "check"`, do code đo chứ không do Gemini thấy. **Ghi chú bị bác** là ghi chú mà câu trả lời của Claude có dòng `N. Không sửa — …`.

## 0. Vì sao làm, và vì sao làm thế này

Mỗi phim phong cách được dựng lại từ đầu, và người dựng không biết các phim trước đã sai gì. Cùng một kiểu lỗi vì thế lặp lại: đè chữ gặp ở 7/10 phim, và mỗi phim còn 4,4 lỗi thật ở vòng xem đầu (mục 3). Lỗi đo được bằng code thì làm máy đo (phần A), vì máy đo chạy trên mọi phim, không cần Claude đọc kỹ prompt. Lỗi không đo được thì dặn bằng bài học trong prompt (phần B). Bài học do Claude đề xuất từ ghi chú của Gemini, nên CEO phải duyệt rồi mới dùng (L2). Lưu riêng ở `data/video/` (L4): bài học của công ty AI gắn theo vị trí và đi qua playbook, còn bài học video gắn theo chặng làm phim và phải được chụp vào từng phim. Rủi ro chính là một bài học sai làm hỏng mọi phim sau. Để chặn rủi ro này, mỗi phim ghi lại nó đã dùng bài nào, và CEO sửa hay xoá bài ở tab "Bài học".

## 1. Quyết định đã chốt

CEO chốt ngày 2026-12-10:

| # | Quyết định | Lý do |
|---|---|---|
| L1 | Chỉ áp dụng cho phim phong cách. AI phối hợp (`collab`), LumReels, phim dài tập không đổi | 17/21 video là phim phong cách; các kiểu kia gần như không còn chạy (video `collab` gần nhất 03/12) |
| L2 | Bài học do AI đề xuất luôn ở trạng thái **chờ duyệt** (`pending`). Chỉ bài CEO đã chấp nhận (`accepted`) mới vào prompt. Bài CEO tự viết ở tab "Bài học" thì chấp nhận ngay | Claude bác 9/71 ghi chú của Gemini (13%); đề xuất tự áp dụng thì một ghi chú sai có thể thành luật |
| L3 | Làm **2 máy đo** (phần A) trong cùng việc này, **trước** phần bài học | Hai nhóm lỗi đo được bằng code |
| L4 | Lưu ở `data/video/lessons.json`, module riêng `src/integrations/video/lessons.ts`. Không đụng `src/org/lessons.ts`, `data/lessons.json`, tab công ty AI | Không lẫn với bài học của 16 vị trí |
| L5 | Chỉ có hai chặng nhận bài học: `script` và `build`. **Không** có chặng cho Gemini xem bản dựng, **không** có trường phong cách (`style`) trên bài học. Cả hai ghi ở mục 8 | Chưa có bài nào cho chặng xem; mọi kiểu lỗi đều lặp qua nhiều phong cách (mục 3) |
| L6 | Ghi chú bị bác do **code** nhận ra, **không** đưa vào lượt đề xuất bài học, và được hiện cho CEO trong khung "Gemini xem phim…" của Ngăn chi tiết | Claude vừa bác ghi chú vừa viết đề xuất; không để nó tự rút bài học từ những gì nó đã bác. Hiện nay khung đó ghi mọi vòng là "Claude đã sửa rồi dựng lại", kể cả ghi chú bị bác |

Opus chọn khi viết kế hoạch. Muốn đổi điểm nào thì hỏi CEO trước:

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Chặng `script`: 4 prompt `scriptPrompt`, `polishPrompt`, `styledCritiquePrompt`, `styledReviewPrompt` (AGENTS.md bắt luật kịch bản mới phải có ở đủ 4 prompt này). Chặng `build`: `styledFilmPrompt`, `filmFixPrompt` | Hai chỗ tạo ra lỗi |
| D2 | Mỗi bài dài tối đa **300 ký tự** (cả bài CEO viết). Mỗi chặng gửi tối đa **8 bài**, tổng **1.500 ký tự**. Bài mới duyệt nhất đứng trước; bài làm vượt tổng thì bị bỏ qua (xét tiếp bài sau), và tab "Bài học" ghi nó là "Ngoài trần" | Prompt dựng được gửi lại ở mỗi lượt của phiên 55–400 lượt |
| D3 | Lúc dùng, bài học được **chụp vào video** (`job.styled.lessons`) và **không** tính vào `builtKey`/`buildingKey` | Chạy lại thì dùng đúng bài cũ; duyệt thêm bài không làm dựng lại phim đã xong; biết phim nào dùng bài nào |
| D4 | Đề xuất tự động **một lần mỗi video**, khi CEO bấm "Duyệt xong" hoặc khi đăng xong (lần nào tới trước). Có nút "Rút bài học" trong Ngăn chi tiết để chạy lại tay, kể cả cho video cũ | Lúc đó mọi vòng xem và góp ý đã có đủ |
| D5 | Người đề xuất là Claude, không công cụ, qua `claudeFor(job, "lesson")` và `askJson`, như bước trau chuốt kịch bản (`service.ts`, quanh dòng 1851) | `agy` hay bị chặn (4/21 video dừng vì nó) |
| D6 | Đề xuất trùng ý một bài đã có thì AI trả `same_as`; code **cộng thêm video nguồn** vào bài đó thay vì tạo bài mới. Trùng bài đã bỏ (`dismissed`) thì bỏ qua | Danh sách chờ duyệt không đầy bài lặp; "gặp N lần" cho biết bài nào quan trọng |
| D7 | Không gửi Telegram khi có bài chờ duyệt; chỉ hiện số đếm trên tab "Bài học" | Không thêm tính năng ngoài yêu cầu |
| D8 | Bài học đứng sau mọi thứ khác: luật cố định trong prompt, brief, góp ý của CEO, con số đã cho. Chỗ nào khác nhau thì những thứ đó thắng. Câu này nằm trong khối bài học (B1) | Một bài học không được lật một luật đã chốt (ví dụ `BREATH_RULE`) |

## 2. Việc không được làm

- Không sửa `src/org/lessons.ts`, `src/org/playbooks.ts`, `data/lessons.json`, `playbooks/*.md`, giao diện công ty AI.
- Không đưa bài học vào `builtKey`, `buildingKey` hay hash nào khác.
- **Prompt không có bài học phải giống hệt từng byte như hiện nay.** Khối bài học chỉ xuất hiện khi có ít nhất một bài. Có test kiểm (B9).
- Không sửa `filmReviewPrompt`, `filmWatchPrompt` và chỗ gọi chúng (không có chặng cho người xem bản dựng, L5).
- Không đổi ngưỡng của các máy đo đã có: `--hold 0.75` và vùng an toàn của `filmCheck.mjs`, khung đen, độ to, stems, đuôi phim. A1 chỉ thêm dòng ghi công vào danh sách chữ được đo; A2 thêm một máy đo mới.
- Không tự xoá bài học (không có hạn 30 ngày). Không tự chấp nhận bài học: lô đầu (B6) nạp ở trạng thái `pending`.
- Không chép nội dung `STYLE.md`, `DIRECTOR.md`, `TECHNIQUE.md` của Lemo-Opuscar vào bài học, test hay repo (giấy phép CC BY-NC).
- Không áp dụng cho `collab`, `lumreels`, phim dài tập.
- Không sửa file trong `data/video/jobs/<id>/` của video thật, không dựng lại phim cũ. Các bước đo thử chỉ **đọc** `film.mp4`; file tạm để ở scratchpad.
- Không đếm token ở chỗ mới. Lượt "lesson" tự vào `styled.usage` qua `countingClaude`; đó là ngoại lệ đã có của phim phong cách.
- Không commit `data/`. Chỉ commit khi CEO bảo (nhánh `claude/eager-ramanujan-ek5fpm`, commit tiếng Anh).

## 3. Bối cảnh: số đo ngày 2026-12-10

Đọc `data/video/jobs.json`: 21 video (29/11–09/12), 13 phim phong cách dùng 11 phong cách (thư viện có 100 phong cách, 15 nhóm). 10 phim có vòng xem. 6 phim mới nhất được Gemini web xem cả phim (`filmWatchPrompt`); 4 phim cũ được `agy` xem từng khung hình (`filmReviewPrompt`, nay chỉ là đường dự phòng).

- 71 ghi chú; 51 ghi chú ở vòng 1, trong đó 1 ghi chú máy đo và 6 ghi chú bị bác. **Mốc so sánh: 4,4 lỗi thật ở vòng 1 mỗi phim** (44/10; riêng 6 phim xem cả phim là 4,3). "Lỗi thật" = ghi chú của Gemini mà Claude không bác.
- Claude bác 9 ghi chú, mỗi lần kèm số đo: 4 lần ảnh chụp đúng lúc chữ hay hình đang được vẽ (chỉ ở chế độ khung hình), 2 lần Gemini ước lượng sai vị trí so với vùng an toàn, 1 lần đọc nhầm chữ, 2 lần "chữ chạm viền bảng" trong cùng một phim. Khoảng 7 ghi chú khác tả sai một nửa nhưng chỉ ra lỗi thật ở ngay đó.

| Kiểu lỗi thật | Số ghi chú | Phim | Phong cách | Xử lý |
|---|---|---|---|---|
| Đường kẻ, mũi tên, con dấu, nam châm, bút vẽ đè chữ | khoảng 21 | 7 | 6 | Bài học lô đầu (B6) |
| Cả khung đứng yên 3–6 giây khi giọng còn đọc | 11 | 3 (`xqhg`, `naqz`, `dr8r`) | 3 | **A2**. Chỉ người xem cả phim thấy được lỗi này |
| Dòng nguồn, nhãn cố định sát mép trên hoặc đè chữ khi máy quay lia | 6 | 2 (`naqz`, `6j4w`) | 2 | **A1** |
| Hình thiếu thứ lời đọc nhắc tới, hoặc hiện muộn | khoảng 7 | 4 | 4 | Bài học lô đầu |
| Chữ, vật bị cắt ở mép khung khi máy quay phóng to hoặc lia | khoảng 7 | 2 (`7krp`, `35co`) | 2 | Bài học lô đầu |
| Phụ đề che ảnh hoặc hình | 5 | 3 | 3 | Bài học lô đầu |
| Nhãn cũ đọng lại khi thẻ mới dán lên | 3 | 3 | 3 | Bài học lô đầu |
| Chữ viết tay nhỏ bị đọc nhầm (chữ trong mã vẫn đúng) | 2 | 2 (`dr8r`, `nw46`) | 2, cùng nhóm "Sketch & Board" | Bài học lô đầu |

Một ghi chú có thể thuộc hai kiểu. Lỗi quay lại ở vòng sau trong cùng một phim: `uq2u` một khung chữ qua 3 vòng, `i72z` nhãn cảnh 10 qua 3 vòng, `naqz` hộp nguồn qua 2 vòng. Lỗi vận hành (agy bị chặn, Muse treo, iPhone, Claude CLI chạy quá 3 giờ) không phải bài học. CEO chưa dùng "Sửa bản dựng" lần nào.

**Lỗ hổng 1 (A1).** `filmCheck.mjs` dòng 89 (`read = boxes.filter((b) => b.id !== SUBTITLE && !b.pass)`) bỏ qua mọi chữ khai `pass: true`. Brief dựng lại bắt dòng nguồn (`sourceTag`), dòng ghi ảnh và dòng nguồn ở đuôi phim khai `pass: true`, nên máy đo không bao giờ kiểm các dòng này. `pass: true` vốn chỉ để `core/render/readcheck.mjs` của thư viện không tính thời gian đọc; thư viện chỉ đọc trường `pass`.

**Lỗ hổng 2 (A2).** Người xem cả phim được dặn báo "đứng yên quá khoảng 2,5 giây", nhưng brief dựng không dặn người dựng tránh, và không máy đo nào đo.

**Đo thử `freezedetect` ngày 10/12.**
- Trên `film.mp4` hiện có (bản cuối, đã sửa): ở `n=0.003`, `dr8r` giây 28,3–31,6 và `nw46` giây 36,0–39,6 bị báo đứng yên, nhưng xem 3 khung thì cả hai có chuyển động thật (nhãn đang được viết, quả bóng lăn). Ở `n=0.001` (mặc định của ffmpeg), `dr8r` không còn quãng nào. Chọn `n=0.001`, `d=2.5`.
- Trên video tự tạo 1080×1920: khung đứng yên 3 giây giữa hai đoạn chuyển động thì bắt đúng. Ô đen 120×120 điểm ảnh chạy 40 px/giây trên nền trắng thì **không** bị báo. Ô 40×40 chạy 400 px/giây thì **bị** báo đứng yên, ở cả `n=0.001` lẫn `n=0.0003`. Nghĩa là: vật chiếm dưới khoảng 0,1% khung không được tính là chuyển động. Điều này khớp với cách Gemini nhìn (`dr8r` vòng 3: "nét vẽ quá mảnh và nhỏ nên nhìn như đứng yên").
- Nhật ký thật của ffmpeg (bộ lọc ghép `blackdetect,freezedetect`):
  ```
  [Parsed_freezedetect_1 @ 0x7a6500e280] lavfi.freezedetect.freeze_start: 1.958333
  [Parsed_freezedetect_1 @ 0x7a6500e280] lavfi.freezedetect.freeze_duration: 3.041667
  [Parsed_freezedetect_1 @ 0x7a6500e280] lavfi.freezedetect.freeze_end: 5
  ```
  Phim hết khi khung còn đứng yên thì chỉ có dòng `freeze_start`.

## 4. Phần A: hai máy đo (lần giao 1)

File sửa: `src/integrations/video/filmCheck.mjs`, `styledFilm.ts`, `styledRun.ts`, `filmMetrics.ts`, `test/videoTools.test.ts`.

### A1. `filmCheck` kiểm dòng ghi công (`credit: true`)

1. `src/integrations/video/filmCheck.mjs`:
   - Dòng 54, trong `boxes: (window.TEXTS(t) || []).map(...)`: thêm `credit: Boolean(b.credit)` cạnh `pass: Boolean(b.pass)`.
   - Dòng 89 đổi thành `const read = boxes.filter((b) => b.id !== SUBTITLE && (!b.pass || b.credit));`. Chữ ghi công được đo như chữ thường: ngoài vùng an toàn, bị phụ đề đè, đè chữ khác, cùng ngưỡng `--hold`.
   - Chú thích đầu file (dòng 4–12): thêm hợp đồng `credit: true` ("a credit line: not timed by readcheck, but held to the safe zone and kept clear of other text and of the subtitles").
2. `src/integrations/video/styledFilm.ts`, đổi "declared in window.TEXTS with pass: true" thành "declared in window.TEXTS with pass: true and credit: true" ở ba chỗ: dòng ghi ảnh (dòng 685), dòng nguồn của đuôi phim và "Source tags" (cả hai ở dòng 738). Hộp phụ đề ở dòng 750 giữ `pass: true` như cũ. Cuối mục 1 của "Before the full render" (dòng 750) thêm: "Credit lines (source tags, photo credits, the outro's source line) carry credit: true as well: they are not timed for reading, but the check holds them to the safe zone, off other text and out from under the subtitles." Grep `pass: true` lại để chắc không sót.
3. `filmFixPrompt` (dòng 1042): sau "text the viewer is not meant to read in full may carry pass: true" thêm "; a credit line keeps credit: true".
4. Test trong `test/videoTools.test.ts`:
   - Cạnh test prompt dựng (dòng 396): `styledFilmPrompt` có `outro: OUTRO_SEC` và `sourceLine: "Nguồn: Dân trí, 09/12/2026"` thì chứa `pass: true and credit: true`. Không truyền `outro` thì dòng nguồn đuôi phim không hiện.
   - Ca mới chạy thẳng `filmCheck.mjs`: dựng thư viện giả có `core/render/page.mjs` theo mẫu ở dòng 908 (`openDemo` gán `globalThis.window`). `window.DUR = 3`. `TEXTS` trả ba hộp: hộp phụ đề như mẫu; `{ id: "src", text: "Nguồn: X", x0: 60, y0: 20, x1: 500, y1: 60, pass: true, credit: true }`; `{ id: "deco", text: "trang trí", x0: 600, y0: 20, x1: 900, y1: 60, pass: true }`. Hai hộp sau đều nằm trong 150 px trên cùng, tức ngoài vùng an toàn. Chạy `execFile(process.execPath, ["src/integrations/video/filmCheck.mjs", <thư mục phim tạm>, "--lib", <lib>, "--size", "1080x1920", "--safe", safeArg("short"), "--json"])`, đọc bằng `parseFilmCheck`. Kết quả phải có lỗi `outside`, mép `top` cho "Nguồn: X", và không có lỗi nào cho "trang trí".

**Xong khi:**
- `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoTools.test.ts` qua.
- Chạy `node src/integrations/video/filmCheck.mjs data/video/jobs/vid-1796806181630-naqz/film --lib "$LEMO_OPUSCAR_DIR" --size 1080x1920 --safe 56,150,56,280,0.55,130` (lấy `LEMO_OPUSCAR_DIR` từ `.env`; `56,150,56,280,0.55,130` là `safeArg("short")`) trước và sau khi sửa: kết quả **giống hệt**, vì phim cũ không khai `credit`. Lệnh này chỉ đọc.

### A2. Máy đo đứng hình

1. `src/integrations/video/styledFilm.ts`, cạnh `parseBlack` (cuối file):
   ```ts
   /** A still stretch: the whole frame unchanged at ffmpeg's default noise (−60 dB) for at least this long. Why 0.001: docs/plan-video-lessons.md, section 3. */
   export const FREEZE = { noise: 0.001, minSec: 2.5 } as const;
   /** The start of every freeze note, so the metrics can tell it from a note about where text sits. */
   export const FREEZE_NOTE = "Cả khung hình đứng yên";
   export function parseFreeze(log: string, fallbackEnd: number): { start: number; end: number }[];
   export function freezeIssues(
     stills: { start: number; end: number }[],
     spans: { scene: number; start: number; end: number; pauseBefore?: number }[],
     black: { start: number; end: number }[],
     max = 6,
   ): FilmIssue[];
   ```
   - `parseFreeze`: đọc các dòng `lavfi.freezedetect.freeze_start: X` và `lavfi.freezedetect.freeze_end: Y` theo thứ tự (mẫu ở mục 3). Một `freeze_start` không có `freeze_end` theo sau thì `end = Math.max(start, fallbackEnd)`.
   - `freezeIssues`. Kiểu `spans` là kiểu cấu trúc, để `styledFilm.ts` không phải import `service.ts` (`FilmSpan` ở `service.ts:237` khớp kiểu này).
     - **Thời gian giọng đọc** là các đoạn `V_k = [spans[k].start, spans[k].end − (spans[k + 1]?.pauseBefore ?? 0)]`. Quãng lặng trước cảnh k+1 nằm ở cuối cảnh k: test ở `test/videoTools.test.ts` quanh dòng 975 kiểm `one.end === two.start` và `two.pauseBefore`. Mỗi quãng lặng chỉ bị trừ một lần. Đuôi phim nằm sau `end` của cảnh cuối nên tự bị loại.
     - Với mỗi quãng đứng yên `[a, b]`: tổng phần trùng với `black` lớn hơn `0,5 × (b − a)` thì bỏ. Khung đen đứng yên là việc của máy đo khung đen, hoặc là chỗ mờ dần có chủ ý ở đầu và cuối phim.
     - `voiced` = tổng phần trùng của `[a, b]` với các `V_k`. Giữ quãng có `voiced ≥ FREEZE.minSec`.
     - Cảnh của ghi chú = `scene` của `V_k` đầu tiên có trùng với `[a, b]`.
     - Giữ tối đa `max` quãng có `voiced` lớn nhất, rồi xếp lại theo `a`.
     - Mỗi ghi chú: `{ scene, at: +a.toFixed(1), problem: \`${FREEZE_NOTE} ${(b - a).toFixed(1)} giây (giây ${a.toFixed(1)} tới ${b.toFixed(1)}) trong khi giọng vẫn đọc\`, fix: "Giữ cảnh chuyển động: đánh dấu cụm đang được đọc, vẽ thêm chi tiết nhỏ, hoặc cho lớp chuyển động nền chạy; chỉ đứng yên ở quãng lặng trước beat và ở đuôi phim", source: "check" }`. Số viết bằng dấu chấm (`toFixed`), như ghi chú khung đen và `checkIssues`.
2. `src/integrations/video/styledRun.ts`, `measureStyledFilm` (dòng 229):
   - Lời gọi ffmpeg ở dòng 248 giữ nguyên, chỉ đổi giá trị `-vf` thành `` `blackdetect=d=1:pic_th=0.995:pix_th=0.06,freezedetect=n=${FREEZE.noise}:d=${FREEZE.minSec}` ``. Phim chỉ được giải mã một lần. Biến `black` (chuỗi stderr) giữ tên; `run(..., 20_000, ...)` giữ nguyên, vì cả hai bộ lọc in ra stderr.
   - Vòng lặp khung đen giữ nguyên. Ngay sau nó:
     ```ts
     if (!black) host.log(job, "⚠ Máy chưa đo được đứng hình (ffmpeg không chạy được).");
     else {
       const still = freezeIssues(parseFreeze(black, seconds), spans, parseBlack(black));
       host.log(job, still.length ? `Máy đo đứng hình: ${still.length} quãng cả khung đứng yên từ ${FREEZE.minSec} giây khi giọng đang đọc.` : "Máy đo đứng hình: không quãng nào cả khung đứng yên khi giọng đang đọc.");
       issues.push(...still);
     }
     ```
     `seconds` ở đây là lúc giọng đọc xong, đủ dùng làm `fallbackEnd`, vì chỉ phần trùng với thời gian giọng đọc mới được tính.
   - Sửa chú thích đầu hàm (dòng 222–227): thêm máy đo đứng hình.
3. `styledFilmPrompt`, mục "Motion craft" (bắt đầu ở cuối dòng 738): thêm một gạch đầu dòng tiếng Anh, cùng kiểu các dòng trong mục: "Never let the whole frame stand still for 2.5 s or more while the voice speaks: once a drawing or a label is complete, keep the scene alive in the style's own way — mark the phrase being said, add the next small detail, let the supporting layer settle or the camera drift slowly. A full hold belongs only to the silence before a beat and to the outro. The pipeline measures this on the finished film."
4. `filmFixPrompt` (dòng 1042): trong "or ffmpeg measured the film (black frames, loudness, …)", thêm "stretches where the whole frame stands still while the voice speaks" sau "black frames".
5. `filmMetrics.ts`: `isGeometry` (dòng 43) hiện coi mọi ghi chú máy đo là lỗi vị trí chữ. Giữ nguyên hành vi đó, chỉ loại ghi chú đứng hình: `export const isGeometry = (x: FilmIssue): boolean => !(x.source === "check" && x.problem.startsWith(FREEZE_NOTE)) && (x.source === "check" || GEOMETRY.test(x.problem));` (import `FREEZE_NOTE` từ `./styledFilm.js`). Test ở `test/videoTools.test.ts` dòng 517 vẫn phải ra `geometry: 2`.
6. Test trong `test/videoTools.test.ts`, cạnh test `parseBlack`:
   - `parseFreeze` đọc đúng 3 dòng mẫu ở mục 3 (`[{ start: 1.958333, end: 5 }]`). Một dòng `freeze_start: 40` đứng cuối, với `fallbackEnd = 45`, ra `{ start: 40, end: 45 }`.
   - `freezeIssues`, với `spans = [{ scene: 1, start: 0, end: 10 }, { scene: 2, start: 10, end: 20, pauseBefore: 1 }]`:
     - `[3, 6.2]`: một ghi chú, cảnh 1, `at: 3`, `problem` bắt đầu bằng `FREEZE_NOTE` và có "3.2 giây".
     - `[8.5, 11.4]`: không có ghi chú (giọng đọc chỉ trùng 0,5 + 1,4 giây vì 9–10 là quãng lặng).
     - `[19, 24]`: không có (đuôi phim sau giây 20).
     - `[12, 15]` khi có khung đen `[11.5, 15]`: không có.
     - `[12, 14.4]`: không có (ngắn hơn 2,5 giây).
     - 8 quãng 3 giây rời nhau trong thời gian đọc: ra 6 ghi chú, xếp theo thời gian.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoTools.test.ts` qua.

### A3. Thử máy đo đứng hình trên video thật

1. Ba video tự tạo trong scratchpad (`S` là thư mục scratchpad):
   ```sh
   ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=s=1080x1920:d=2:r=24 -f lavfi -i testsrc2=s=1080x1920:d=2:r=24 -filter_complex "[0]tpad=stop_mode=clone:stop_duration=3[a];[a][1]concat=n=2:v=1[v]" -map "[v]" -pix_fmt yuv420p $S/mid.mp4
   ffmpeg -hide_banner -loglevel error -y -f lavfi -i color=c=white:s=1080x1920:d=6:r=24 -f lavfi -i color=c=black:s=120x120:d=6:r=24 -filter_complex "[0][1]overlay=x='100+t*40':y=900" -pix_fmt yuv420p $S/big.mp4
   ffmpeg -hide_banner -loglevel error -y -f lavfi -i color=c=white:s=1080x1920:d=6:r=24 -f lavfi -i color=c=black:s=40x40:d=6:r=24 -filter_complex "[0][1]overlay=x='100+t*400':y=900" -pix_fmt yuv420p $S/tiny.mp4
   ```
   Với mỗi file chạy `ffmpeg -hide_banner -nostats -i <file> -vf "blackdetect=d=1:pic_th=0.995:pix_th=0.06,freezedetect=n=0.001:d=2.5" -an -f null - 2>&1 | grep freeze_`. Kết quả phải như lần đo ngày 10/12: `mid` có một quãng từ khoảng 1,96 tới 5; `big` không có quãng nào; `tiny` có một quãng từ 0 (giới hạn đã biết, mục 3). Khác thì dừng và báo CEO.
2. Chạy máy đo trên mọi phim còn `film.mp4` (`ls data/video/jobs/*/film/film.mp4`; ngày 10/12 có 10 phim: `mwvo 9utg xqhg naqz dr8r 6j4w i72z nw46 7krp 35co`). Viết một script tạm trong scratchpad, chạy bằng `npx tsx`. Script chạy lệnh ffmpeg ở bước 1 trên từng phim, rồi gọi `parseFreeze` + `freezeIssues` với `styled.spans` của video đó trong `data/video/jobs.json`. Như vậy nó in đúng các ghi chú mà máy đo sẽ đưa cho người dựng. Chỉ đọc.
3. Với mỗi ghi chú, làm ảnh 3 khung (đầu, giữa, cuối quãng) rồi xem bằng Read: `ffmpeg -hide_banner -loglevel error -y -ss <a> -i film.mp4 -ss <m> -i film.mp4 -ss <b> -i film.mp4 -filter_complex "[0:v]trim=end_frame=1,scale=360:-1[x];[1:v]trim=end_frame=1,scale=360:-1[y];[2:v]trim=end_frame=1,scale=360:-1[z];[x][y][z]hstack=3" -frames:v 1 $S/still-<id>-<a>.jpg`.
4. Xếp mỗi ghi chú vào một trong hai loại. **Đứng yên thật**: ba khung giống nhau, hoặc chỉ một vật rất nhỏ đổi. **Báo nhầm**: thấy rõ chuyển động, như một nhãn đang được viết, hay một vật cỡ từ khoảng 1% khung trở lên đang di chuyển. Ghi bảng kết quả vào mục 7.

**Xong khi:** ba video tự tạo ra đúng kết quả, và không ghi chú nào trên phim thật là báo nhầm. **Có ghi chú báo nhầm thì dừng, báo CEO kèm ảnh 3 khung** (mục 6, chỗ dừng 1). Không tự đổi `FREEZE.noise`.

### A4. Báo CEO (hết lần giao 1)

Báo trong chat, ngắn: A1 (kết quả ca `filmCheck`), A2 (số test), bảng A3, kết quả `npx tsc` và các file test đã chạy. Rồi **dừng**, chờ CEO bảo "làm tiếp phần B". Chỉ commit khi CEO bảo.

## 5. Phần B: bài học (lần giao 2)

File tạo: `src/integrations/video/lessonBlock.ts`, `lessons.ts`, `lessonSeeds.ts`, `src/scripts/videoLessons.ts`, `test/videoLessons.test.ts`. File sửa: `styledFilm.ts`, `styledRun.ts`, `script.ts`, `collab.ts`, `service.ts`, `filmMetrics.ts`, `src/scripts/filmMetrics.ts`, `src/dashboard/server.ts`, `src/dashboard/public/video.js`, `package.json`, `docs/auto-video.md`, `AGENTS.md`, `test/videoTools.test.ts`.

**Tránh vòng import.** `lessonBlock.ts` không import gì. `script.ts`, `collab.ts`, `styledFilm.ts` chỉ import `lessonBlock.ts`, **không** import `lessons.ts`. `lessons.ts` được import `script.ts` (`extractJson`), `styledFilm.ts` (kiểu `FilmIssue`), `lessonBlock.ts`, `../../orchestrator/scheduler.js` (`UserError`), `../../store/atomicWrite.js` (`writeFileAtomic`). `service.ts` import `lessons.ts`.

### B1. Kho bài học

`src/integrations/video/lessonBlock.ts` (hàm thuần, không import):

```ts
export type LessonStage = "script" | "build";
export const LESSON_STAGES: readonly LessonStage[] = ["script", "build"];
export interface LessonRef { id: string; text: string }
export type LessonBlockKind = "build" | "script" | "script-critique" | "script-review";
export function lessonBlock(texts: string[], kind: LessonBlockKind): string;
```

`lessonBlock` trả `""` khi `texts` rỗng. Còn lại, đúng từng ký tự (`<bài>` là từng phần tử, mỗi bài một dòng):
- `build`: `- Lessons from earlier films (approved by the owner; follow them — where one differs from this brief, a rule above, the owner's notes or a number given, those win):\n  · <bài>\n`
- `script` (cho `scriptPrompt`, `polishPrompt`): `- Lessons from earlier videos (approved by the owner; the rules above, the research brief and the owner's notes win where they differ):\n  · <bài>\n`
- `script-critique` (prompt tiếng Việt): `Bài học từ các video trước (CEO đã duyệt; luật ở trên và góp ý của CEO thắng khi khác nhau):\n- <bài>\nKịch bản làm trái một bài học chỉ ghi ở GỢI Ý, không là mục PHẢI SỬA.\n`
- `script-review`: `Lessons from earlier videos (approved by the owner; the rules above and the owner's notes win where they differ):\n- <bài>\nA script that goes against one goes under GỢI Ý, never a reason to reject.\n`

Ở hai prompt duyệt kịch bản, làm trái bài học chỉ là gợi ý, vì đã có 5 lần "Claude chưa duyệt sau 3 lần"; bài học không được làm vòng duyệt kẹt thêm.

`src/integrations/video/lessons.ts`:

```ts
export interface VideoLesson {
  id: string;            // "vl-" + randomBytes(4).toString("hex"); trùng thì sinh lại
  stage: LessonStage;
  text: string;          // một dòng, tối đa LESSON_LIMITS.textChars
  status: "pending" | "accepted" | "dismissed";
  by: "ai" | "ceo" | "seed";
  createdAt: string;
  decidedAt?: string;
  /** The videos whose problems led to it, first one first; their count is "seen N times". */
  sources: { jobId: string; title: string }[];
  /** A short quote of the problems it was written from (≤ 200 characters). */
  evidence?: string;
}
export const LESSON_LIMITS = { textChars: 300, perStage: 8, stageChars: 1500 } as const;
```

File `data/video/lessons.json` có dạng `{ "lessons": VideoLesson[], "seededAt"?: string }`.

Lớp `VideoLessons`, cách ghi theo `ShareLinks` (`share.ts:46`, `save` ở dòng 63). `constructor(file: string, now: () => number = Date.now)`:
- `init()`: không có file (`ENOENT`) thì danh sách rỗng. Đọc hoặc phân tích JSON lỗi thì chép file sang `<file>.corrupt-<now()>` bằng `copyFile`, `console.warn` một dòng, rồi bắt đầu rỗng. Phải sao lưu trước khi có lần ghi nào. Bỏ những mục thiếu `id`, có `stage` ngoài `LESSON_STAGES`, hoặc `text` rỗng.
- `list(): VideoLesson[]`: bản sao, `createdAt` mới nhất trước.
- `add(o: { stage; text; status?; by; sources?; evidence? }): Promise<VideoLesson>`: `stage` phải thuộc `LESSON_STAGES`. `text` được gom khoảng trắng (`replace(/\s+/g, " ").trim()`); ngắn hơn 10 ký tự thì ném `UserError("Bài học quá ngắn.")`; dài quá `textChars` thì cắt. `evidence` cắt ở 200 ký tự. `status` mặc định `pending`; `accepted` thì đặt luôn `decidedAt`.
- `decide(id, decision: "accept" | "dismiss" | "remove", edit?: { text?: string; stage?: LessonStage }): Promise<void>`: id không có thì ném `UserError("Không tìm thấy bài học.")`.
  - `accept`: áp `edit`, kiểm như `add`. Bài chưa `accepted` thì đổi `status` thành `accepted` và đặt `decidedAt = now`. Bài đã `accepted` thì giữ `decidedAt` (sửa chữ không đổi thứ tự).
  - `dismiss`: `status = "dismissed"`, `decidedAt = now`.
  - `remove`: xoá hẳn.
- `merge(id, source): Promise<boolean>`: thêm `source` nếu `jobId` chưa có. Bài `dismissed` hoặc id không có thì không làm gì, trả `false`.
- `forPrompt(stage): LessonRef[]`: các bài `accepted` đúng `stage`, `decidedAt` mới nhất trước. Duyệt lần lượt: bài nào thêm vào làm tổng `text.length` vượt `stageChars` thì **bỏ qua và xét bài sau**; đủ `perStage` bài thì dừng.
- `counts(): { pending: number; accepted: number }`.
- `seed(items: { stage; text; evidence; sources }[]): Promise<number>`: đã có `seededAt` thì trả `0`. Chưa có thì thêm hết ở trạng thái `pending`, `by: "seed"`, đặt `seededAt`, trả số bài đã thêm. Vì vậy chạy lại không sinh bài trùng, kể cả khi CEO đã bỏ hay xoá bài lô đầu.
- Mọi lần ghi đi qua chuỗi `chain` + `writeFileAtomic`, như `ShareLinks.save`.

**Xong khi:** test kho ở B9 qua.

### B2. Chụp bài học vào video

1. `StyledState` (`styledFilm.ts:162`) thêm `lessons?: { script?: LessonRef[]; build?: LessonRef[] }` (bài học đã dùng cho phim này) và `lessonsAt?: string` (lúc đã rút bài học từ phim này, D4). Import kiểu `LessonRef` từ `./lessonBlock.js`.
2. `VideoService` (`service.ts`): thêm `readonly lessons: VideoLessons`, tạo trong constructor sau khi có `this.dataDir` (dòng 303): `new VideoLessons(path.join(this.dataDir, "lessons.json"))`. Gọi `await this.lessons.init()` trong `init()` (dòng 330). Thêm `"lessons"` vào `StyledHost` (`styledRun.ts:16`).
3. **Kịch bản.** Trong `write()` (`service.ts:1770`), ngay sau `await this.chooseStyle(job, signal)` và chỗ kiểm `signal.aborted` (dòng 1775), với phim phong cách: `job.styled!.lessons = { ...job.styled!.lessons, script: this.lessons.forPrompt("script") };`. Mỗi lần viết lại kịch bản đều lấy danh sách mới nhất.
4. **Dựng.** Trong `produceStyled` (`styledRun.ts`), sau dòng `const built = …` (dòng 90) và **trước** khi tạo `brief` (dòng 102):
   ```ts
   // The lessons of a build are fixed when it starts: a resumed or finished build keeps its own, so a lesson approved later never rebuilds a film.
   if (!built && st.buildingKey !== key) st.lessons = { ...st.lessons, build: host.lessons.forPrompt("build") };
   ```
   Thêm `lessons: st.lessons?.build?.map((l) => l.text)` vào `brief`. Danh sách được lưu cùng lần `st.buildingKey = key; await host.save()` ngay sau (dòng 132). Các trường hợp:

   | Trường hợp | Điều kiện | Bài học dùng |
   |---|---|---|
   | Dựng mới | `!built && st.buildingKey !== key` | Danh sách đã duyệt lúc này |
   | Chạy tiếp lần dựng dở | `!built && st.buildingKey === key` | Danh sách đã chụp. Phim bắt đầu dựng trước khi có tính năng này thì không có bài nào |
   | Phim đã dựng: các vòng sửa, sửa theo góp ý của CEO (`ceoFix`) | `built` | Danh sách đã chụp |

5. `FilmBrief` (`styledFilm.ts:531`) thêm `lessons?: string[]`. **Không** cộng nó vào biến `key` (`styledRun.ts:89`).

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### B3. Chèn vào prompt

Dùng `lessonBlock`. Danh sách rỗng hoặc không có thì không thêm gì (byte giống hệt).

| Prompt | File | Chỗ chèn | Nguồn, loại khối |
|---|---|---|---|
| `styledFilmPrompt` | `styledFilm.ts` | Sau gạch đầu dòng "Ideas" (dòng 754), ngay trước dòng `Script (JSON): …` (dòng 755) | `o.lessons`, `build` |
| `filmFixPrompt` | `styledFilm.ts` | Dòng 1042, ngay trước chữ "Keep everything else as it is" | `o.lessons`, `build` (cả 3 chế độ) |
| `scriptPrompt` | `script.ts:508` | Trong nhánh phim: `` `${FILM_TEXT_RULE}\n${closeRules(job)}${khối}`.trimEnd() ``. Khối phải nằm **trong** chuỗi, trước `.trimEnd()` | `scriptLessonTexts(job)`, `script` |
| `polishPrompt` | `script.ts:285` | Trong nhánh phim, ngay sau `${closeRules(job)}` | như trên |
| `styledCritiquePrompt` | `collab.ts:371` | Ngay trước dòng 389 "Nếu không có mục PHẢI SỬA nào…". Câu này còn có ở dòng 347 và 429 của prompt khác: chỉ sửa trong hàm này | như trên, `script-critique` |
| `styledReviewPrompt` | `collab.ts:393` | Ngay trước dòng 408 "When you reject: …". Câu này còn có ở dòng 365 và 445: chỉ sửa trong hàm này | như trên, `script-review` |

- Thêm hàm nhỏ trong `script.ts`, cạnh `closeRules` (dòng 61): `export const scriptLessonTexts = (job: object): string[] => (styledOf(job) ? ((job as { styled?: { lessons?: { script?: LessonRef[] } } }).styled?.lessons?.script ?? []).map((l) => l.text) : []);`. Cả 4 prompt kịch bản đều dùng hàm này; hai prompt ở `collab.ts` đã nhận `job`.
- `closeRules` luôn kết thúc bằng `\n`, và khối cũng kết thúc bằng `\n`, nên ghép thẳng không cần thêm ký tự.
- Chữ đầu prompt (`STYLED FILM:`, `STYLED FILM FIX:`, `VIDEO SCRIPT:`, `SCRIPT CRITIQUE:`, `SCRIPT REVIEW:`…) không đổi: test và agent giả nhận loại lời gọi bằng chữ đầu.

**Xong khi:** test B9 (mục prompt) qua, và các file test video hiện có qua.

### B4. Đề xuất bài học

1. `styledFilm.ts`, cạnh `filmFixPrompt`: `export function declinedNotes(answer: string): number[]` trả số thứ tự các ghi chú bị bác, đọc từng dòng theo `/^\s*(\d+)\.\s*Không sửa/`. Đây là mẫu `filmFixPrompt` bắt Claude dùng (dòng 1046), và `filmMetrics.ts` (quanh dòng 53) đang đọc bằng chính biểu thức này. Đổi chỗ đó trong `filmMetrics.ts` sang dùng `declinedNotes`; chỉ số 2 không được đổi kết quả. Dòng không có chữ "Không sửa" (kể cả "Đã sửa một phần" hay dòng không theo mẫu) thì tính là đã sửa. Code không đoán. Trên dữ liệu ngày 10/12, hàm này phải bắt đúng 9/71.
2. `lessons.ts`:
   - `lessonProposalPrompt(o: { title: string; styleName: string; rounds: { issues: FilmIssue[]; answer: string }[]; ownerNotes: string[]; scriptIssues: string[]; scriptNotApproved: boolean; existing: VideoLesson[] }): string`. `rounds` truyền vào đã được lọc ở bước 3. Prompt viết tiếng Việt, **bắt đầu bằng `VIDEO LESSON:`**, gồm:
     - Hai chặng và ai làm: `script` là người viết và duyệt kịch bản; `build` là Claude dựng và sửa phim bằng code.
     - Các vòng xem: mỗi ghi chú một dòng `n. [máy đo] Cảnh x, giây y — problem → fix` (`[máy đo]` khi `source === "check"`), rồi "Người dựng trả lời:" với 1.500 ký tự cuối của `answer`.
     - Góp ý của CEO, cảnh báo kịch bản, và dòng "Claude chưa duyệt kịch bản" khi `scriptNotApproved`.
     - Các bài đang có, mỗi bài một dòng `id · chặng · trạng thái · nội dung`, gồm cả `accepted`, `pending`, `dismissed`.
     - Yêu cầu, viết đủ trong prompt:
       1. Chỉ rút từ lỗi gặp từ 2 lần trong phim này, lỗi trùng một bài đang có, hoặc góp ý của CEO. Lỗi gặp một lần ở một cảnh thì bỏ.
       2. Mỗi bài là một quy tắc chung cho các phim sau: tiếng Việt, 1–2 câu, tối đa 300 ký tự, bắt đầu bằng động từ hoặc "Khi …" hoặc "Ở phong cách …". Nói việc cần làm, không kể lại lỗi. Không nhắc tên phim, số cảnh, số giây, tên người hay đội. Bài chỉ đúng với một kiểu phong cách thì tự nói ra trong câu.
       3. Bài học không được trái luật cố định của prompt kịch bản và prompt dựng (ví dụ luật lấy hơi: câu liệt kê từ ba vế thì mỗi vế ngắn, ngăn bằng dấu phẩy). Trái thì không viết.
       4. Bỏ qua lỗi môi trường (agy, Muse, iPhone, mạng, hết giờ, mất đăng nhập).
       5. Máy đo đã tự bắt các lỗi sau ở mọi phim: chữ (kể cả dòng nguồn và dòng ghi ảnh) ngoài vùng an toàn, đè chữ khác hoặc bị phụ đề đè; khung đen; độ to; tiếng động dưới giọng; đuôi phim; cả khung đứng yên khi giọng đọc; số từ của kịch bản. Chỉ viết bài học cho các lỗi này khi nó dạy **cách tránh từ đầu**.
       6. Trùng ý một bài đang có (kể cả bài đã bỏ) thì không viết lại; ghi `same_as` là id bài đó.
       7. Tối đa 3 bài. Không có gì đáng rút thì trả `"lessons": []`.
     - Khối trả lời: đúng một khối ```json `{"lessons": [{"stage": "build", "text": "…", "evidence": "trích ngắn lỗi đã gặp, tối đa 200 ký tự", "same_as": null}]}`.
   - `parseLessonProposal(text: string, existingIds: Set<string>)`: dùng `extractJson`. `lessons` không phải mảng thì ném `Error` (để `askJson` hỏi lại). Bỏ mục có `stage` ngoài `LESSON_STAGES`. Gọn chữ của `text`: bỏ `**`, bỏ gạch đầu dòng ở đầu, gom khoảng trắng. Bỏ mục ngắn hơn 15 ký tự; cắt `text` ở 300, `evidence` ở 200. `same_as` không có trong `existingIds` thì thành `null`. Giữ tối đa 3 mục.
3. `VideoService.proposeLessons(id: string, opts: { force?: boolean } = {}): Promise<{ added: number; merged: number; declined: number }>` trong `service.ts`:
   - **Phần chạy đồng bộ, trước mọi `await`:** `const job = this.needJob(id)`. Không phải phim phong cách thì ném `UserError("Chỉ rút được bài học từ phim phong cách.")`. `!opts.force && job.styled.lessonsAt` thì trả `{ added: 0, merged: 0, declined: 0 }`. `this.proposing.has(id)` (một `Set<string>` riêng của lớp) thì ném `UserError("Đang rút bài học cho video này.")`. Rồi `this.proposing.add(id)`, và mọi phần sau nằm trong `try { … } finally { this.proposing.delete(id) }`. Hai lần kích hoạt (duyệt và đăng) vì vậy không chạy chồng nhau.
   - Gom dữ liệu:
     - Với mỗi vòng `r` trong `job.styled.review?.rounds ?? []`: `no = new Set(declinedNotes(r.answer))`; `issues = r.issues.filter((_, k) => !no.has(k + 1))`; `answer` = `r.answer` bỏ các dòng khớp mẫu "Không sửa". `declined` = tổng `no.size`. Claude không thấy ghi chú bị bác (L6).
     - `ownerNotes` = `job.feedback` bỏ câu đổi phong cách (`isStyleChange`), cộng `job.styled.filmNotes`, cộng `job.styled.ceoFix` nếu có. Mỗi mục cắt ở 600 ký tự; tổng quá 3.000 ký tự thì bỏ các mục sau.
     - `scriptIssues = job.scriptIssues?.map((x) => x.text) ?? []`. `scriptNotApproved = job.collab?.claudeApproved === false` (trường ở `collab.ts:102`).
   - Sau khi lọc mà không còn ghi chú nào và không có góp ý của CEO: ghi nhật ký "Không có lỗi nào để rút bài học (N ghi chú Claude bác, xem ở khung Gemini xem phim)." (bỏ phần trong ngoặc khi N = 0), đặt `lessonsAt`, lưu, trả kết quả. **Không gọi Claude.**
   - Gọi `this.askJson(this.claudeFor(job, "lesson"), prompt, \`${title} · bài học\`, (t) => parseLessonProposal(t, ids))`, với `title = job.script?.title || job.topic`. Không truyền `signal`: lượt này chạy sau khi video đã duyệt, ngoài các vòng chạy có thể huỷ. Gọi xong, video không còn (bị xoá trong lúc chờ) thì bỏ kết quả.
   - Mục có `same_as` thì `this.lessons.merge(same_as, { jobId: job.id, title })`. Còn lại thì `this.lessons.add({ ...mục, status: "pending", by: "ai", sources: [{ jobId: job.id, title }] })`.
   - Đặt `job.styled.lessonsAt = now()`, `await this.save()`. Ghi nhật ký "Rút bài học: N bài mới chờ duyệt, M bài trùng bài đã có (cộng thêm video này); K ghi chú Claude bác không dùng để rút bài học, xem ở khung Gemini xem phim." (bỏ vế sau khi K = 0). Rồi `this.emit("change")`.
   - Lỗi: `askJson` hỏi lại 2 lần vẫn sai thì ném lỗi có chữ "Kịch bản không hợp lệ sau 2 lần" (`service.ts:3584`). Chữ này sai nghĩa ở đây, nên khi gặp nó thì ghi "⚠ Không rút được bài học: Claude trả lời sai mẫu JSON sau 2 lần.". Lỗi khác thì ghi "⚠ Không rút được bài học: <lỗi>". Ghi xong thì ném tiếp. Không đặt `lessonsAt`, để lần kích hoạt sau thử lại. Hàm này **không bao giờ đổi `stage` của video**.
4. Tự chạy (D4): trong `decideFinal`, nhánh `approve`, sau lần `await this.save()` của nhánh đó (quanh dòng 1305), và ngay sau `this.setStage(job, "published", "Đã đăng.")` (quanh dòng 2755): `if (job.engine === "styled" && this.deps.claude) void this.proposeLessons(job.id).catch(() => {});`. Test cũ có duyệt hoặc đăng với agent giả có thể bị lượt gọi thêm này làm lệch số lượt gọi. Chạy cả `test/video*.test.ts` và `test/styled*.test.ts`; lệch thì sửa test cho đúng hành vi mới, không tắt tính năng.

**Xong khi:** test B9 (mục đề xuất) qua.

### B5. API và giao diện

1. `src/dashboard/server.ts`, cạnh các route `/api/video/cleanup` (dòng 627), cùng kiểu `route(...)`, `ok(...)`, `str(...)`:
   - `GET /api/video/lessons` trả `{ lessons: video.lessons.list(), sent: { script: ids, build: ids } }`, trong đó `ids` là `video.lessons.forPrompt(stage).map((l) => l.id)`.
   - `POST /api/video/lessons`, body `{ stage, text }`: `video.lessons.add({ stage, text, status: "accepted", by: "ceo" })`, rồi `video.emit("change")`. `VideoService` kế thừa `EventEmitter` nên `emit` dùng thẳng được.
   - `POST /api/video/lessons/:id/:decision`, `decision` thuộc `accept|dismiss|remove`, body `{ text?, stage? }`: gọi `decide`, rồi `emit("change")`. `decision` khác thì `UserError`.
   - `POST /api/video/jobs/:id/lessons`: `await video.proposeLessons(id, { force: true })`, trả `{ added, merged, declined }`. Lượt này mất khoảng 30–90 giây.
2. `snapshot()` (`service.ts:762`) thêm `lessons: this.lessons.counts()`.
3. `src/dashboard/public/video.js`:
   - **Ngăn Cài đặt:**
     - Thêm tab thứ năm `data-action="vid-settings-tab" data-tab="lessons"`, chữ "Bài học", cạnh tab "Giọng đọc" (dòng 270). Có bài chờ duyệt thì thêm số đếm `<span class="muted">n</span>`.
     - Thêm `<section data-set-panel="lessons" hidden><div id="vid-lessons"></div></section>` cạnh các panel ở dòng 274–286.
     - `setSettingsTab("lessons")` (dòng 1729) gọi `GET /api/video/lessons` rồi vẽ ba phần:
       - **Chờ duyệt (n):** mỗi bài có ô chọn chặng (Kịch bản / Dựng phim), `textarea` sửa được (tối đa 300 ký tự), dòng `evidence` chữ mờ, và các video nguồn. Bấm tên video nguồn thì mở Ngăn chi tiết, dùng `data-action="vid-detail" data-tab="overview" data-job="<id>"` như các nút ở dòng 1282. Nút "Chấp nhận" gửi kèm chữ và chặng đã sửa; nút "Bỏ".
       - **Đang áp dụng**, nhóm theo chặng: chữ bài học, "gặp N lần" (`sources.length`), nhãn "Ngoài trần, chưa gửi" khi id không có trong `sent[stage]`. Nút "Sửa" mở `textarea` tại chỗ và lưu bằng `accept` kèm `text`; nút "Xoá" hỏi xác nhận rồi `remove`.
       - **Thêm bài học:** chọn chặng, `textarea`, nút "Thêm".
   - **Ngăn chi tiết** của phim phong cách có `styled.review` hoặc có góp ý của CEO:
     - Thêm nút "Rút bài học" ở hàng nút của tab tổng quan. Bấm thì khoá nút, gọi `POST /api/video/jobs/:id/lessons`, rồi báo "Có N bài mới chờ duyệt, M bài trùng bài đã có" theo cách báo đang dùng ở trang.
     - Có `styled.lessons` thì thêm dòng chữ nhỏ "Bài học đã dùng: kịch bản a · dựng b".
   - **Ghi chú bị bác (L6)**, trong `filmReviewBlock` (dòng 887):
     - Thêm hàm nhỏ đọc `round.answer` bằng cùng biểu thức với `declinedNotes`. Hàm trả, cho mỗi số thứ tự bị bác, lý do = phần sau "Không sửa" (bỏ dấu "—" hoặc "-" ở đầu), cắt ở 200 ký tự.
     - Dòng đầu vòng: có ghi chú bị bác thì ghi `Vòng k: N lỗi, Claude sửa a, bác b`; không có thì giữ chữ như hiện nay.
     - Dưới mỗi ghi chú bị bác (vẫn giữ nút tua `vid-seek`) thêm `<div class="muted">Claude bác: <lý do></div>`.
   - Theo [dashboard-ui.md](dashboard-ui.md): không emoji làm icon, chữ ≥ 12px, không glow/gradient. Dùng lại lớp có sẵn (`panel-title`, `btn btn-small`, `btn-danger-ghost`, `muted small`, `vid-voice-row`). CSS mới, nếu cần, để ở `video.css`.

**Xong khi:**
- `node --check src/dashboard/public/video.js` qua; `npx tsc -p . --noEmit` sạch.
- Chạy `MOCK_DELAY_MS=1200 npm run dashboard` (cổng `DASHBOARD_PORT`, mặc định 4000), mở `/video` → Cài đặt → Bài học. Chụp 1 ảnh: thấy đủ ba phần; thêm một bài, sửa rồi xoá được. Xong thì tắt dashboard thử.

### B6. Lô bài học đầu (chờ CEO duyệt)

1. `src/integrations/video/lessonSeeds.ts` chỉ chứa dữ liệu: `export const LESSON_SEEDS: { stage: LessonStage; text: string; evidence: string; tails: string[] }[]`, chép nguyên văn từ bảng dưới. `tails` là đuôi id video.
2. `src/scripts/videoLessons.ts`, và thêm `"video:lessons": "tsx src/scripts/videoLessons.ts"` vào `package.json`:
   - `list`: in bài học theo chặng và trạng thái.
   - `seed`:
     - Trước khi ghi, thử nối tới `127.0.0.1:${DASHBOARD_PORT ?? 4000}`. Nối được thì dừng, báo "Tắt dashboard trước khi nạp (dashboard đang giữ danh sách bài học trong bộ nhớ và sẽ ghi đè)".
     - Đổi `tails` thành `sources`: tìm video trong `data/video/jobs.json` có `id` kết thúc bằng `-<đuôi>`, `title` = `script.title` hoặc `topic`. Đuôi không tìm thấy thì bỏ qua đuôi đó và in cảnh báo.
     - Gọi `VideoLessons.seed` với file `data/video/lessons.json`, rồi in số bài đã thêm.
3. Bảy bài, đều thuộc chặng `build`; tổng 1.139 ký tự, nằm trong trần 8 bài / 1.500 ký tự:

| # | Bài học (`text`) | `evidence` | Video nguồn |
|---|---|---|---|
| 1 | Đường kẻ, mũi tên, vòng khoanh, con dấu, nam châm và bút vẽ không được đi qua hay che chữ: chừa khoảng hở quanh chữ hoặc đổi đường đi, xét cả khung cuối của mỗi chuyển động. | Khoảng 21 lần ở 7 phim, 6 phong cách (đường quỹ đạo cắt chữ "3%", con dấu đè "19 MU") | uq2u, 6j4w, naqz, nw46, 7krp, i72z, xqhg |
| 2 | Khi máy quay phóng to hoặc lia, mọi nhãn và vật đang được gọi tên phải nằm trọn trong khung ở cả khung đầu lẫn khung cuối của cú máy; xem ảnh tĩnh ở hai khung đó trước khi render. | Khoảng 7 lần ở 2 phim ("đường khô" chỉ còn "ng khô", máy bay mất đuôi) | 7krp, 35co |
| 3 | Khi chuyển cảnh hoặc dán thẻ mới lên chỗ cũ, cho nhãn cũ rời đi hết rồi nhãn mới mới hiện ở chỗ đó; không để nhãn cũ đọng lại cạnh hay dưới thẻ mới. | 3 lần ở 3 phim; một nhãn lỗi qua 3 vòng sửa | i72z, 6j4w, xqhg |
| 4 | Đặt ảnh thật, hình chính và nhãn của chúng phía trên dải phụ đề, xét cả lúc chúng đang rơi hay trượt vào và lúc máy quay lùi ra toàn cảnh. | 5 lần ở 3 phim (phụ đề đè ảnh ăn mừng, đè chân quạt) | naqz, 7krp, 35co |
| 5 | Lời đọc nêu bao nhiêu vật (bốn lực, ba yêu cầu) thì hình phải có đủ bấy nhiêu, và vật vừa được gọi tên phải hiện ngay lúc lời đọc nói tới. | Khoảng 7 lần ở 4 phim ("bốn lực" mà chỉ có 2 mũi tên) | xqhg, 35co, uq2u, dr8r |
| 6 | Ở phong cách chữ viết tay (phấn, bút dạ, bút chì), nhãn có dấu tiếng Việt hoặc chữ số phải đủ to để không bị đọc nhầm trên điện thoại; trước khi render, xem ảnh tĩnh thu nhỏ cỡ điện thoại của các nhãn đó. | "mủ cao su" bị đọc thành "má cao su", "3.750" thành "3.150"; chữ trong mã đúng, chữ trên hình quá nhỏ | dr8r, nw46 |
| 7 | Khi sửa một lỗi bố cục ở một cảnh, soát mọi cảnh dùng cùng kiểu bố cục hoặc cùng đoạn mã và sửa luôn; lỗi chỉ sửa đúng chỗ được chỉ thường quay lại ở vòng sau. | Một khung chữ lỗi qua 3 vòng; một nhãn qua 3 vòng; hộp nguồn qua 2 vòng | uq2u, i72z, naqz |

Không có bài nào cho lỗi đứng hình: A2 đã đo nó và đã dặn trong "Motion craft". Không có bài nào cho chặng `script`: số từ đã được `scriptLint` kiểm (`script.ts:180`, cho lệch 5%), còn chuyện tách câu liệt kê thì trái `BREATH_RULE`.

**Xong khi:** `npm run video:lessons -- seed` (dashboard đang tắt) rồi `npm run video:lessons -- list` in đủ 7 bài `pending`. Chạy `seed` lần hai thì không thêm gì.

### B7. Số đo

1. `filmMetrics.ts`:
   - Chỉ số 1 `round1` thêm `real`: số ghi chú vòng 1 có `source !== "check"` và không bị bác (`declinedNotes` của vòng 1).
   - `FilmMetrics` thêm chỉ số 7, `lessons?: { script: number; build: number }`, lấy từ `st.lessons` (độ dài từng mảng).
   - `formatFilmMetrics`: hàng 1 thêm "thật N". Thêm hàng "7. Bài học đã dùng: kịch bản a, dựng b" hoặc "chưa dùng".
   - `METRIC_TARGETS` thêm "7. Lỗi thật ở vòng 1 (Gemini báo, Claude không bác; không tính máy đo) ở phim có bài học dựng: theo dõi, mốc 10/12 là 4,4 mỗi phim (6 phim xem cả phim: 4,3)". Đây là số để quan sát, không phải điều kiện xong việc. Ghi chú máy đo bị loại vì A1, A2 thêm ghi chú máy đo mới vào vòng 1.
   - Đổi chữ "six indicators" thành "seven indicators" ở dòng 4 và 47.
2. `src/scripts/filmMetrics.ts`: đổi "six indicators" (chú thích dòng 7) thành "seven indicators" và "6 chỉ số" (dòng 23) thành "7 chỉ số". Cuối bản in thêm một dòng: trung bình `round1.real` của phim có `lessons.build > 0` và của phim không có, kèm số phim mỗi bên.
3. `test/videoTools.test.ts` dòng 496: tên test "reads the six indicators" đổi thành "seven". Ca đó so bằng `toMatchObject` (dòng 517), nên thêm `real` không làm hỏng nó; thêm `real` vào giá trị mong đợi để kiểm luôn. Thêm một ca cho hàng 7.

**Xong khi:** `npm run video:film-metrics` chạy được; `npx vitest run test/videoTools.test.ts` qua.

### B8. Tài liệu

- `docs/auto-video.md`, mục "Phim phong cách":
  - Đoạn "Máy đo bản dựng": thêm máy đo đứng hình (`FREEZE`, `n=0.001`, vật dưới khoảng 0,1% khung không tính là chuyển động; lý do ở mục 3 file này), và việc `filmCheck` kiểm dòng ghi công (`credit: true`).
  - Đoạn mới "**Bài học** (10/12/2026)": hai chặng; khi nào đề xuất; ghi chú bị bác không dùng để đề xuất và hiện ở khung "Gemini xem phim"; duyệt ở đâu; trần; chụp vào `styled.lessons`, không tính vào `builtKey`; `npm run video:lessons`.
- `AGENTS.md`, bảng "Muốn sửa X thì xem Y", thêm một hàng "Auto Video: bài học từ lỗi cũ (đề xuất, duyệt, chèn vào prompt)" → `integrations/video/lessons.ts` (`VideoLessons`, `forPrompt`, `lessonProposalPrompt`), `lessonBlock.ts`, `lessonSeeds.ts`, `declinedNotes` ở `styledFilm.ts`, `proposeLessons` ở `service.ts`, tab "Bài học" ở `video.js`, `npm run video:lessons`, trỏ về file này.
- Không ghi diễn biến phiên vào tài liệu: lịch sử nằm ở commit message.

### B9. Test

Phần lớn ở `test/videoLessons.test.ts` (thư mục tạm bằng `mkdtemp`, như các test video khác). Ca nào cần `VideoService` chạy hết luồng dựng giả thì đặt ở `test/videoTools.test.ts`, vì các hàm `deps()`, `tmp()`, `until()` nằm ở đó và không được export.

1. **Kho:**
   - Bài `pending` không có trong `forPrompt`; `accept` xong thì có.
   - 9 bài cùng chặng thì chỉ trả 8. Một bài làm vượt 1.500 ký tự thì bị bỏ qua, còn bài sau nó (ngắn hơn) vẫn được trả.
   - `decide` `accept` kèm `edit` đổi chữ và chặng. Sửa bài đã `accepted` thì giữ `decidedAt`.
   - `remove` xoá hẳn. `merge` thêm nguồn một lần; gọi lần hai cùng `jobId` không thêm; với bài `dismissed` thì trả `false`.
   - JSON hỏng thì có file `.corrupt-*`, danh sách rỗng, và file gốc chưa bị ghi đè trước khi sao lưu.
   - `add` sai (chặng lạ, chữ dưới 10 ký tự) thì ném `UserError`.
   - `seed` lần hai trả `0`.
   - Lô đầu: chấp nhận cả 7 bài trong `LESSON_SEEDS` thì `forPrompt("build")` trả đủ 7.
2. **Prompt không đổi khi không có bài học:** với một job phim phong cách dựng như `prompts(job)` ở `test/styledEnding.test.ts:13`, so 4 prompt kịch bản khi `styled.lessons` không có và khi `styled.lessons = { script: [] }`: bằng nhau từng ký tự. Làm tương tự cho `styledFilmPrompt` và `filmFixPrompt` (`lessons` không có và `[]`).
3. **Prompt có bài học:** bài chặng `script` có ở đủ 4 prompt kịch bản, và hai prompt duyệt có câu "GỢI Ý". Bài chặng `build` có trong `styledFilmPrompt` (đứng trước `Script (JSON):`) và trong `filmFixPrompt`. Chữ đầu mỗi prompt không đổi.
4. **Ghi chú bị bác và đề xuất:**
   - `declinedNotes("1. Đã sửa — x\n2. Không sửa — y\n3. Đã sửa một phần — z\n4. Nhãn được dời")` trả `[2]`.
   - `lessonProposalPrompt` bắt đầu bằng `VIDEO LESSON:`, chứa id các bài đang có, nhãn `[máy đo]`, góp ý của CEO.
   - `parseLessonProposal`: JSON hợp lệ ra đúng các mục; `stage` lạ (kể cả `"review"`) bị bỏ; quá 3 mục bị cắt; `same_as` không có thì thành `null`; `text` quá 300 ký tự bị cắt; `lessons` không phải mảng thì ném lỗi.
5. **`proposeLessons`** với Claude giả, dùng job phim phong cách đã có vòng xem:
   - Video có ghi chú: tạo bài `pending` và đặt `lessonsAt`. Gọi lần hai không có `force` thì không gọi Claude.
   - Vòng có ghi chú bị bác (`answer` có dòng "2. Không sửa — …"): prompt gửi Claude không chứa chữ của ghi chú 2 và không chứa "Không sửa"; kết quả trả `declined: 1`.
   - Mọi ghi chú đều bị bác và không có góp ý của CEO: không gọi Claude.
   - Hai lần gọi cùng lúc: lần thứ hai ném `UserError`; Claude chỉ được gọi một lần.
   - Video `collab`: `UserError`. `same_as` trỏ bài có sẵn: bài đó thêm nguồn, không có bài mới.
6. **Chụp bài học và `builtKey`** (trong ca dựng giả ở `test/videoTools.test.ts`, dòng 908):
   - Thêm một bài chặng `build` đã `accepted` ngay sau `svc.init()`: prompt `STYLED FILM:` chứa bài đó, và `job.styled.lessons.build` có nó.
   - Trước bước sửa theo góp ý của CEO trong cùng ca, chấp nhận thêm một bài `build` thứ hai: `builds` vẫn là 1 (không dựng lại), `job.styled.lessons.build` giữ đúng một bài cũ, và prompt `STYLED FILM FIX:` của lần sửa đó không chứa bài thứ hai.
7. Phần A đã có test ở A1, A2.

**Xong khi:**
- `npx vitest run test/videoLessons.test.ts test/videoTools.test.ts` qua.
- Các file test video qua: `test/video.test.ts`, `videoEnglish`, `videoHardening`, `styledUsage`, `styledEnding`, `styledPhotos`, `plainWriting`.
- `npx tsc -p . --noEmit` sạch.
- **Cả bộ** `npx vitest run` qua, chạy ngoài sandbox (5 test mở cổng 127.0.0.1), trước khi báo xong.

### B10. Báo CEO

Báo trong chat, ngắn:
- Số test.
- 1 ảnh tab "Bài học".
- Việc CEO cần làm: tắt dashboard, chạy `npm run video:lessons -- seed`, mở lại dashboard, vào Cài đặt → Bài học, duyệt 7 bài.

Chỉ commit khi CEO bảo.

## 6. Chỗ phải dừng chờ CEO

1. **A3:** có ghi chú đứng hình báo nhầm trên phim thật, hoặc video tự tạo cho kết quả khác. Gửi ảnh 3 khung; CEO chọn ngưỡng.
2. **A4:** phần A xong. Chờ CEO bảo "làm tiếp phần B".
3. **Sau B10:** CEO nạp và duyệt lô đầu (chấp nhận, sửa hoặc bỏ từng bài).
4. **Theo dõi sau đó** (không thuộc lần giao nào): sau 5 phim mới dùng bài học dựng, chạy `npm run video:film-metrics`. So `round1.real` với mốc 4,4 và đọc các bài AI mới đề xuất. Ghi vào mục 7, rồi hỏi CEO có chuyển việc 24 sang "Đã xong" không. Đây là số quan sát, không phải điều kiện xong việc. Bài nào đứng vững qua nhiều phim thì đề xuất CEO chuyển thành luật cứng trong code (như `CLOSE_RULE`); đó là một việc riêng.

## 7. Quan sát

**A3 (2026-12-10, `n=0.001`, `d=2.5`).** Ba video tự tạo ra đúng như lần đo trước: `mid` một quãng 1,96→5; `big` không có; `tiny` một quãng từ 0 (giới hạn đã biết). Chạy trên 10 phim còn `film.mp4` (bản cuối đã sửa):

| Phim | Quãng đứng yên (thô) | Ghi chú máy đo | Ba khung | Loại |
|---|---|---|---|---|
| `mwvo` `9utg` `xqhg` `naqz` `dr8r` `i72z` `nw46` | không | không | — | — |
| `6j4w` | 18,0→20,8 | cảnh 2, 2,8 giây | giống hệt nhau (hồ sơ, 5 áo, con dấu "156 triệu bảng", phụ đề không đổi) | Đứng yên thật |
| `7krp` | không | không (phim không lưu `styled.spans`) | — | — |
| `35co` | 30,0→32,7 | không (phim không lưu `styled.spans` nên không biết giọng có đọc không) | giống hệt nhau (sơ đồ máy bay, mũi tên) | Đứng yên thật, máy chưa xét được vì thiếu spans |

Không có ghi chú báo nhầm. Các phim `xqhg`, `naqz`, `dr8r` (nơi Gemini từng báo đứng hình) giờ không còn quãng nào vì bản cuối đã được sửa. Phần B9: chưa có.

**Số đo sau 5 phim mới (2026-12-11, `npm run video:film-metrics`, 5 phim `pa5a` `0lnz` `evb0` `vv32` `28xu`, đều có 6 bài học Dựng).** Lỗi thật ở vòng 1: có bài học dựng 1,6 mỗi phim (4, 2, 2, 0, 0); không có 4,2 mỗi phim (13 phim); mốc 10/12 là 4,4. Cả 5 phim âm thanh đạt; 4/5 phim cần tối đa 1 vòng sửa, `pa5a` cần 3 vòng (6 lỗi vòng 1, 3/11 ghi chú bị bác). Mẫu nhỏ và chưa đo riêng ảnh hưởng của kịch bản, nhưng kịch bản của 5 phim này không đổi so với mốc (T0).

## 8. Việc làm sau (không làm trong việc 24)

- **Chặng cho người xem bản dựng (Gemini).** Chỉ thêm khi đủ cả bốn điều kiện:
  - Đ1. Chỉ cho loại lỗi đã có máy đo chặn phía sau: vùng an toàn và đè chữ (`filmCheck`, sau A1 có cả dòng nguồn), đứng hình (A2). Bài học có làm Gemini báo ít đi thì máy đo vẫn bắt lỗi thật. Loại không có máy đo (đọc nhầm chữ, hình không khớp lời) thì không có bài học cho Gemini. Theo số liệu 10/12, chỉ kiểu "vùng an toàn" đủ điều kiện.
  - Đ2. Gemini phải tự xác nhận: chỉ đề xuất bài cho chặng này khi chính Gemini, được xem lại ghi chú của nó, lý do Claude bác và khung hình ở giây đó, đồng ý là nó báo nhầm. Claude một mình không đề xuất được bài cho chặng này.
  - Đ3. Bài dạy cách soát trước khi báo, không dạy bỏ qua. Code loại bài có cụm "không báo", "đừng báo", "bỏ qua".
  - Đ4. Thẻ chờ duyệt hiện cả số lần Gemini báo nhầm và số lần báo đúng của loại lỗi đó trong các phim gần đây (vùng an toàn ngày 10/12: bác 2 lần, đúng 2 lần).

  Lý do chưa làm: ngày 10/12 chưa có bài nào. Ghi chú bị bác đã được khối `earlier` của prompt xem chặn lặp lại trong một phim. Một bài "đừng báo X" sẽ bỏ cả những lần Gemini báo X đúng.
- **Gắn bài học theo nhóm phong cách** (`category`, 15 nhóm), không theo từng phong cách (100 phong cách). Làm khi có từ 3 bài chỉ đúng với một nhóm. Bài cũ không có trường này áp cho mọi phong cách.
- **Một câu cố định trong prompt xem phim** về vùng an toàn, sau A1, nếu Gemini còn ước lượng sai vị trí.
- **Máy đo vật cản:** khai đường kẻ, mũi tên, con dấu trong `window.TEXTS` để `filmCheck` đo cả chuyện chúng đè chữ (khoảng 21 lỗi hiện chỉ có bài học 1 chặn).
