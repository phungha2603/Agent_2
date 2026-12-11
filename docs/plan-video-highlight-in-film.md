# Kế hoạch: cắt bàn thắng từ highlight chính chủ và chèn vào phim

> Opus 5.5 viết ngày 2026-12-09. CEO chốt các quyết định ở mục 1 cùng ngày. Làm theo hai giai đoạn: **A thử ngoài repo → báo CEO → CEO "chốt" → B sửa code**. Không được nhảy sang B khi chưa có chữ "chốt".
> Đọc trước: `AGENTS.md`, [plan-video-highlight-embed.md](plan-video-highlight-embed.md) (việc 16, đã xong phần code), `src/integrations/video/highlights.ts`, `share.ts`. `service.ts`, `server.ts`, `video.js` dài: Grep rồi Read có `offset`/`limit`.

## 1. Quyết định đã chốt

| # | Quyết định | Lý do |
|---|---|---|
| H1 | Lật lại D1 của việc 16: highlight của kênh chính chủ (kênh giải, kênh đội trong `highlightClubs.json`) được **tải về, cắt đoạn bàn thắng và chèn vào phim**. Khung nhúng trên trang chia sẻ vẫn giữ | CEO yêu cầu 2026-12-09, đã được báo rủi ro bản quyền (Content ID, điều khoản YouTube cấm tải bằng công cụ ngoài) |
| H2 | **Dựng lại khi có**: phim vẫn dựng, duyệt như cũ. Khi `Highlights` tìm thấy highlight, code tự làm thêm một **bản có highlight** (file mới, bản gốc giữ nguyên), gửi Telegram để CEO duyệt | Highlight về muộn (Cúp C1 > 10 giờ, mục 5 của file thử việc 16); không chặn video nào |
| H3 | **Hỏi từng video**: ở màn duyệt bản có highlight, CEO chọn "Chỉ trang chia sẻ", "Cả YouTube/Facebook" hoặc "Bỏ". Video đã đăng rồi thì chỉ còn "Chỉ trang chia sẻ" và "Bỏ" (không đăng lại) | CEO chốt |
| H4 | **Thay hình cảnh nói về bàn đó**: đoạn highlight 3–6 giây thay hình của cảnh nhắc tới bàn thắng, lời đọc chạy tiếp, tiếng gốc vặn nhỏ dưới giọng. Độ dài phim không đổi; phụ đề và lời đọc không đổi | CEO chốt |
| H5 | Chỉ áp dụng cho phim phong cách (`job.engine === "styled"`) đã có `job.output` và `film/out/stems/` | Các kiểu dựng khác không có stems để trộn lại |
| H7 | **Kiểu đặt hình B** (cắt dọc 1080×1200 từ giữa khung 16:9, đặt ở y 250–1450, giữa nhãn nguồn và phụ đề) và **tiếng gốc thấp hơn giọng đọc 18 dB**. Trong cửa sổ: `foley` và `accents` tắt (ramp 0,2 giây), `music` −6 dB. Nhãn "Highlight: <tên kênh>" ở góc trái dưới khung. CEO chốt 2026-12-09 sau khi xem 3 file thử ở mục 5 | Kết quả giai đoạn A; script mẫu `~/highlight-cut-trial/build_cut.py`, `place.mjs`, `locate.mts`, `ask-claude.mjs` |
| H6 | Chỉ lấy video từ các kênh đã có trong `highlightClubs.json` hoặc link CEO dán tay đã xác nhận (`Highlights.attach`) | Giữ đúng ý "kênh chính chủ" |

## 2. Việc không được làm

- Giai đoạn A: **không sửa `src/`, `test/`, tài liệu khác**, không commit. Script thử để ở scratchpad hoặc `~/highlight-cut-trial/`. Chỉ ghi kết quả vào mục 5 file này.
- Không đăng gì lên YouTube/Facebook (kể cả để riêng tư) trừ khi CEO bảo rõ (bước A7).
- Không in `YOUTUBE_API_KEY`, `API_FOOTBALL_KEY`. API-Football dùng chung với FbPredict: giai đoạn A không quá 10 lần gọi.
- Không sửa file trong `data/video/jobs/<id>/` của video thật: chép ra thư mục thử rồi làm trên bản chép.
- Không dùng `search.list` của YouTube (giữ D2 của việc 16).

## 3. Giai đoạn A — thử ngoài repo

**A0. Cài `yt-dlp`** (`brew install yt-dlp`). Cần CEO đồng ý khi chốt giai đoạn A. Ghi phiên bản vào mục 5.
**Xong khi:** `yt-dlp --version` chạy.

**A1. Chọn trận thử.** Ưu tiên Barcelona 2-1 Man City (mã 1635626, phim `vid-1796806181630-naqz`) nếu lúc đó `npm run video:highlights -- find 2026-12-08 1635626` đã ra highlight. Nếu chưa có: lấy một trận LaLiga/Serie A đã có highlight ở mục 5 của [plan-video-highlight-embed-trial.md](plan-video-highlight-embed-trial.md) để thử bước A3, và dùng phim Barca (chép ra) cho bước A4–A6 dù nội dung không khớp (chỉ để thử kỹ thuật).
**Xong khi:** có mã trận, mã video YouTube, thư mục phim đã chép.

**A2. Danh sách bàn thắng.** Gọi API-Football `GET /fixtures/events?fixture=<mã>` (1 lần gọi). Giữ `type === "Goal"`, bỏ `detail === "Missed Penalty"`. Ghi `{ minute, extra, team, player, detail }`.
**Xong khi:** danh sách khớp tỉ số trận.

**A3. Tìm giây của từng bàn trong video highlight.**
1. Tải bản 360p: `yt-dlp -f "bv*[height<=360]+ba/b[height<=360]" -o hl.mp4 https://youtu.be/<mã>`. Tải thêm bản 1080p để cắt thật.
2. Gửi bản 360p cho Gemini qua `agy` (cách gửi file như `clipWatch.ts`, model `VIDEO_CLIP_WATCH_MODEL`), kèm danh sách bàn ở A2. Yêu cầu trả JSON: với mỗi bàn, `start`/`end` (giây) của pha quay chính, bắt đầu 2–3 giây trước khi bóng vào lưới, kết thúc 1–2 giây sau; không lấy cảnh quay chậm, không lấy cảnh ăn mừng dài.
3. Kiểm tra: `ffmpeg` lấy khung hình ở `start`, giữa và `end` của từng bàn, Claude mở bằng Read xem có đúng pha bóng đó không.
**Xong khi:** ghi được số bàn đúng / tổng số bàn, độ lệch (giây), thời gian chạy của `agy`. Nếu sai > 1/3 thì thử thêm cách hai: cho Gemini xem từng đoạn 60 giây.

**A4. Ghép bàn thắng với cảnh.** Đọc `film/SCENES.md` và `film/narration.json` (mốc giây từng từ). Với mỗi bàn, tìm câu nhắc tên cầu thủ ghi bàn hoặc phút ghi bàn (Barca: cảnh 5 nhắc bàn phút 34, cảnh 8 nhắc Haaland phút 73 và Raphinha phút 78). Đoạn chèn bắt đầu lúc từ đó được đọc, dài 3–6 giây, không vượt quá cuối cảnh, không đè lên khoảng `trigger` của chữ trên màn hình. Thử hai cách: luật đơn giản (khớp tên/phút trong câu) và hỏi Claude (không công cụ, trả JSON). Ghi cách nào đúng hơn.
**Xong khi:** có bảng `bàn → cảnh → giây bắt đầu/kết thúc trong phim`.

**A5. Cách đặt hình** (phim dọc 1080×1920, highlight ngang 16:9). Làm 2 bản bằng `ffmpeg` `overlay` với `enable='between(t,a,b)'` lên `film/out/video.mp4`:
- (a) Khung 16:9 rộng 1080 px đặt giữa màn hình (1080×608), phần phim phía trên và dưới vẫn thấy. Kiểm tra không che phụ đề (vùng an toàn trong `build.sh`: `--safe 56,150,56,280`).
- (b) Cắt giữa khung 16:9 thành 9:16 phủ toàn màn hình.

Ghi dòng ghi công nguồn nhỏ ("Highlight: <tên kênh>") ở góc khung chèn.
**Xong khi:** có 2 file mp4 để CEO xem; ghi nhận xét về việc thấy bóng, che chữ, ghi công.

**A6. Âm thanh.** Trộn lại từ `film/out/stems/` (`voice.wav`, `music.wav`, `foley.wav`, `accents.wav`): trong lúc chèn, `foley` và `accents` tắt dần trong 0,2 giây, tiếng gốc của highlight vào ở mức thấp hơn giọng đọc (thử −18 dB và −24 dB so với giọng), rồi chuẩn hoá −14 LUFS. Ghép với hình đã chèn bằng `ffmpeg`.
**Xong khi:** CEO nghe 2 mức và chọn một.

**A7. (Chỉ khi CEO bảo rõ) Content ID.** Tải bản thử lên kênh YouTube dưới dạng riêng tư, chờ YouTube Studio báo có khiếu nại bản quyền hay không. Không làm nếu CEO không yêu cầu.

**A8. Báo CEO** trong chat bằng một bảng ngắn: độ đúng A3, cách ghép A4, cách đặt hình chọn ở A5, mức âm A6, thời gian và chi phí mỗi video (lần gọi `agy`, lần gọi API-Football). Chờ CEO "chốt" giai đoạn B.

## 4. Giai đoạn B — sửa code

> Opus 5.5 viết lại mục này ngày 2026-12-09 theo kết quả giai đoạn A (mục 5) và H7. **Chỉ bắt đầu khi CEO nói rõ "làm giai đoạn B".** Làm theo đúng thứ tự B1 → B11; mỗi bước xong thì `npx tsc -p . --noEmit` phải sạch và file test của bước đó phải qua rồi mới sang bước sau. Script mẫu đã chạy được ở `~/highlight-cut-trial/` (`locate.mts`, `ask-claude.mjs`, `build_cut.py`): chép logic, đừng import từ đó.

### 4.0. Việc không được làm ở giai đoạn B

- Không thêm trường vào `VideoJob` (giữ D13 của việc 16): mọi trạng thái của bản có highlight nằm trong `data/video/highlights.json`.
- Không sửa, không ghi đè `job.output` và mọi file của phim gốc (`film/`, `film-*.mp4`). Bản có highlight là file mới.
- Không tự đăng gì. Không tự chọn "Cả YouTube/Facebook": chỉ CEO bấm.
- Không dùng model khác khi `agy` báo `AntigravityBlocked`/hết hạn mức: bản cắt thành "Lỗi", báo CEO (giống quy tắc chung của `agy`).
- Không dùng `search.list` của YouTube. Không đổi luật tìm trận/tìm highlight của việc 16 (`pickFixture`, `findHighlights`, `titleOk`).
- Không chạy dựng thật (`yt-dlp`, `ffmpeg`, `agy`, Claude) trong test: test dùng hàm giả.
- Không commit/push nếu CEO chưa bảo.

### 4.1. Thiết kế chốt (Sonnet làm theo, không tự đổi)

**Luồng một video**
1. `Highlights` gắn được một highlight cho video (tự tìm thấy hoặc CEO dán link) → nếu video chưa có bản cắt (`st.cut` chưa có) thì gọi `onItem(jobId)` → `HighlightCuts.request(jobId)`.
2. `HighlightCuts` (hàng đợi, **một video một lúc**) chạy: kiểm điều kiện → lấy danh sách bàn (API-Football) → tải highlight 360p + 1080p (`yt-dlp`) → Gemini tìm giây từng bàn (`agy`, gửi bản 360p) → Claude ghép bàn với cảnh (không công cụ) → dựng hình (ffmpeg) + trộn tiếng (python của lemo) + `mux.sh` → file `film-hl-<8 ký tự hash>.mp4` trong thư mục job.
3. Xong → `cut.status = "ready"`, Telegram "Auto Video · Có bản phim kèm highlight". Lỗi → `cut.status = "failed"`, `cut.error`, Telegram báo lỗi. Phim gốc không bị đụng.
4. CEO mở khối "Chia sẻ đường dẫn" của video, xem bản có highlight, bấm "Chỉ trang chia sẻ" / "Cả YouTube/Facebook" / "Bỏ" / "Làm lại".
5. `useFor = "share"`: trang chia sẻ phát bản có highlight. `useFor = "all"`: trang chia sẻ **và** lần đăng YouTube/Facebook sau đó dùng bản có highlight. Video đã đăng (có `publish.youtube.id` hoặc `publish.facebook.id`) thì không nhận `"all"`.

**Kiểu dữ liệu** (thêm vào `highlights.ts`):

```ts
export interface GoalEvent { minute: number; extra: number | null; team: string; player: string; detail: string }
export interface CutGoal extends GoalEvent { scene: number; from: number; to: number; srcStart: number; srcEnd: number }
export type CutStatus = "making" | "ready" | "failed" | "dismissed";
export interface HighlightCut {
  status: CutStatus;
  videoId: string;          // highlight YouTube đã dùng
  channelTitle: string;     // cho nhãn "Highlight: <kênh>"
  from: string;             // job.output lúc làm bản cắt: phim dựng lại thì bản cắt hết hiệu lực
  step?: string;            // đang làm gì (chỉ hiển thị): "Tải highlight", "Gemini tìm bàn thắng"…
  file?: string;            // film-hl-xxxxxxxx.mp4 khi ready
  goals: CutGoal[];         // bàn đã chèn
  skipped: string[];        // bàn không chèn được và lý do, tiếng Việt
  useFor?: "share" | "all";
  error?: string;
  at: string;               // ISO, lần đổi trạng thái gần nhất
}
// HighlightState thêm: cut?: HighlightCut
```

**Hằng số** (đầu `highlightCut.ts`): `WIN_MIN = 3`, `WIN_MAX = 6` (giây), `BOX = { w: 1080, h: 1200, y: 250 }`, `CROP_W = 972` (= 1080·1080/1200, chẵn), `UNDER_VOICE_DB = 18`, `MUSIC_DUCK = 0.5` (−6 dB), `RAMP = 0.2`, `LABEL_POS = { x: 24, yFromBoxBottom: 76 }`. Kiểu B, −18 dB do CEO chốt (H7): không đổi.

### B1. Kiểu dữ liệu và API bàn thắng (`highlights.ts`)

1. Thêm các kiểu ở 4.1 và `cut?: HighlightCut` vào `HighlightState`.
2. `HighlightApi.events(fixtureId: number): Promise<GoalEvent[]>`. Trong `createHighlightApi`: `count("af")`, gọi `https://v3.football.api-sports.io/fixtures/events?fixture=<id>`, xử lý lỗi y như `fixtures`; giữ `type === "Goal"` và bỏ `detail === "Missed Penalty"`; map `{ minute: time.elapsed, extra: time.extra ?? null, team: team.name, player: player.name, detail }`; xếp theo `minute`, rồi `extra`. Không cache (mỗi video gọi một lần).
3. `Highlights` thêm:
   - deps `onItem?: (jobId: string) => void`. Gọi ở **ba** chỗ: hai chỗ đang gọi `notify` trong `doRefresh`, và cuối `attach()` (sau `save`). Chỉ gọi khi `!st.cut`.
   - `cut(jobId): HighlightCut | undefined`.
   - `async setCut(jobId: string, cut: HighlightCut | undefined): Promise<void>`: ghi vào state của video rồi `save()`; video chưa có state thì không làm gì (bản cắt chỉ có sau khi đã có highlight).
   - `cutFile(jobId: string, use: "share" | "all", currentOutput: string | undefined): string | undefined`: trả `cut.file` khi `cut.status === "ready"`, `cut.from === currentOutput`, và (`use === "share"` ? `useFor` có giá trị : `useFor === "all"`); còn lại `undefined`.
   - `remove()`: nếu `videoId === st.cut?.videoId` thì `st.cut.status = "dismissed"`, xoá `useFor`.
4. Hàm thuần `clubMentioned(text: string, clubs: HighlightClubs): boolean`: dựng pool từ **mọi** đội trong file (mỗi đội `{ id, names: teamNames({ id, name }, clubMap) }`) rồi `mentions(text, pool).size > 0`. Dùng ở B6.

**Test** (thêm vào `test/videoHighlights.test.ts`): `events` với `fetchImpl` giả (2 bàn + 1 thẻ vàng + 1 phạt đền hỏng → còn 2 bàn, đúng thứ tự, `count` tăng 1); `onItem` được gọi khi tự tìm thấy và khi `attach`, không gọi khi đã có `cut`; `cutFile` cho 6 trường hợp (chưa ready, `from` lệch, share/all × useFor); `remove` đúng video đang dùng thì cut thành `dismissed`; `clubMentioned("Barca hạ Man City 2-1")` true, `clubMentioned("Khủng hoảng giá vàng")` false.
**Xong khi:** `npx vitest run test/videoHighlights.test.ts` qua.

### B2. Phần thuần của `highlightCut.ts` (file mới)

Chỉ hàm thuần, chưa gọi công cụ ngoài. Mọi hàm có test.

1. `locatePrompt(goals: GoalEvent[], fileName: string): string` — chép câu chữ của `~/highlight-cut-trial/locate.mts` (đã đúng 2/2), đổi đuôi thành "Answer with exactly one ```json block: [...]".
2. `parseLocate(text: string, goals: GoalEvent[], durationSec: number): { goal: number; start: number; end: number }[]` — đọc bằng `extractJson` (`script.ts`); nếu không ra thì thử khối `[...]` cuối cùng trong chữ. Giữ phần tử có `goal` trong 1..goals.length, `0 ≤ start < end ≤ durationSec`, `2 ≤ end − start ≤ 12`. Trùng `goal` thì giữ cái đầu.
3. `placePrompt(narration: Narration, goals: GoalEvent[]): string` — chép câu chữ của `~/highlight-cut-trial/ask-claude.mjs` (đã đúng 3/3; lời đọc theo cảnh kèm `word@giây`), thêm câu "Answer with exactly one ```json block" (lần thử đầu Claude trả hai khối). `Narration` = kiểu tối thiểu `{ scenes: { scene: number; start: number; end: number }[]; words: { text: string; start: number; end: number }[] }` khai trong file này.
4. `parsePlace(text: string, narration: Narration, goals: GoalEvent[]): { goal: number; scene: number; from: number; to: number }[]` — đọc như trên (**lấy khối JSON cuối**), rồi code tự kiểm, không tin Claude: `scene` có thật; cắt `from`/`to` vào trong cảnh; bỏ phần tử có `to − from < WIN_MIN`; `to − from > WIN_MAX` thì `to = from + WIN_MAX`; xếp theo `from`, phần tử chồng lên phần tử trước thì bỏ; mỗi `goal` một lần.
5. `sourceRange(win: { from: number; to: number }, loc: { start: number; end: number }): { srcStart: number; srcEnd: number }` — `L = to − from`; `srcEnd = loc.end`; `srcStart = max(0, loc.end − L)`; nếu `loc.end − 0 < L` thì `srcEnd = L` (đoạn nguồn luôn dài đúng `L`). Lý do: Gemini đặt `end` 1–2 giây sau khi bóng vào lưới, nên lấy từ cuối về là luôn có khoảnh khắc bàn thắng.
6. `cutVideoArgs(o: { base: string; src: string; label: string; goals: CutGoal[]; out: string }): string[]` — đối số ffmpeg giống `build_cut.py` kiểu B: mỗi bàn một input `-ss srcStart -t (to−from) -i src`; filter `setpts=PTS-STARTPTS+from/TB,crop=972:1080,scale=1080:1200,format=yuv420p` rồi `overlay=0:250:enable='between(t,from,to)':eof_action=pass`; nhãn PNG `overlay=24:(250+1200−76):enable=…` cho từng bàn; `-c:v libx264 -preset fast -crf 15 -r 24 -pix_fmt yuv420p`. Số in bằng `toFixed(3)` (không để locale chen dấu phẩy).
7. `cutName(videoId: string, goals: CutGoal[]): string` — `film-hl-` + 8 ký tự đầu sha1 của `videoId` + mốc các bàn, đuôi `.mp4` (phải khớp `FILE_RE` của `service.ts`).

**Test** (`test/videoHighlightCut.test.ts`, file mới; dữ liệu lấy từ lần thử, ghi thẳng trong test):
- `parseLocate` với đúng câu trả lời Gemini ở mục 5 → 2 phần tử; bỏ phần tử `end > duration`, `end − start = 1`, `goal = 9`.
- `parsePlace` với **đúng chữ Claude trả ở lần thử** (hai khối JSON, khối đầu có phần tử 2 giây) → lấy khối cuối: `[5, 43.2, 48.9]`, `[8, 73.05, 76.05]`, `[8, 76.2, 79.2]`. Thêm: phần tử vượt cuối cảnh bị cắt; chồng nhau bị bỏ; 7 giây bị cắt còn 6.
- `sourceRange({from: 73.05, to: 76.05}, {start: 80, end: 84.5})` → `{81.5, 84.5}`; đoạn sát đầu video không âm.
- `cutVideoArgs` cho 2 bàn: có `crop=972:1080`, `scale=1080:1200`, `overlay=0:250`, `between(t,73.050,76.050)`, đủ số input.
- `cutName` ổn định với cùng đầu vào, khớp `/^[\w.-]+\.mp4$/`.
**Xong khi:** `npx vitest run test/videoHighlightCut.test.ts` qua.

### B3. Trộn tiếng và nhãn (`src/integrations/video/highlightMix.py`, file mới)

Chép từ `build_cut.py` **phần tiếng và nhãn** (bỏ phần hình). Chạy bằng `<lib>/.venv/bin/python -I highlightMix.py <spec.json>`; `spec.json`: `{ stems: "<film>/out/stems", clips: [{ wav, from, to }], label: { text, font, out }, out: "<mix.wav>", underDb: 18, musicDuck: 0.5, ramp: 0.2 }`.
- Nhãn: PNG 360×52, nền đen alpha 150, chữ trắng `BeVietnamPro-Medium.ttf` cỡ 30 (font lấy từ `film/fonts/` của job; không có thì font mặc định của PIL).
- Tiếng: như `build_cut.py` (foley và accents về 0, music × 0,5 trong cửa sổ với ramp 0,2 giây; tiếng gốc thấp hơn RMS giọng trong cửa sổ 18 dB, fade 0,2 giây; cộng; đỉnh > 0,98 thì hạ). File `.wav` của từng đoạn do TypeScript cắt sẵn bằng ffmpeg (`-vn -ac 2 -ar 48000`).
- In một dòng JSON kết quả (`{"ok": true, "gains": [...]}`); lỗi thì thoát mã khác 0 kèm thông báo.
**Test:** không chạy python trong vitest. Kiểm tay một lần ở B5.
**Xong khi:** `python3 -m py_compile src/integrations/video/highlightMix.py` không lỗi.

### B4. Lớp `HighlightCuts` (`highlightCut.ts`)

```ts
export interface CutJob { id: string; dir: string; output?: string; engine?: string; stage: string; published: boolean; title: string }
export interface HighlightCutDeps {
  highlights: Pick<Highlights, "state" | "cut" | "setCut">;
  api: Pick<HighlightApi, "events">;
  job: (id: string) => CutJob | undefined;
  lib: string;                 // lemo-opuscar: mux.sh và .venv/bin/python
  ytdlp: string;               // VIDEO_YTDLP, mặc định "yt-dlp"
  ffmpeg: string;
  locate: (prompt: string, files: string[], signal: AbortSignal) => Promise<string>; // agy
  place: (prompt: string, signal: AbortSignal) => Promise<string>;                    // Claude không công cụ
  run?: (cmd: string, args: string[], signal: AbortSignal) => Promise<{ stdout: string }>; // test thay được
  lock?: HeavyLock;
  notify?: (jobId: string, title: string, body: string) => void;
  now?: () => number;
}
export class HighlightCuts { request(jobId: string, force?: boolean): void; busy(jobId: string): boolean; close(): void }
```

`request` đưa vào hàng (trùng thì bỏ qua; `force` dùng cho nút "Làm lại"). Hàng chạy tuần tự. Các bước của một video (cập nhật `cut.step` và `setCut` trước mỗi bước):
1. **Kiểm điều kiện (H5).** `job.engine === "styled"`, `job.output` có, tồn tại `film/narration.json`, `film/out/video.mp4`, đủ 4 stem trong `film/out/stems/`. State có `fixture` và ít nhất một `items`. Thiếu `film/out` → lỗi "Phim đã được dọn file trung gian (film/out) nên không làm được bản có highlight." Dùng `items[0]` (cùng video đang hiện trên trang chia sẻ).
2. **Bàn thắng:** `api.events(fixture.id)`. Rỗng → lỗi "Trận không có bàn thắng."
3. **Tải:** thư mục làm việc `<job>/highlight/`. `yt-dlp -f "bv*[height<=360]+ba/b[height<=360]" --merge-output-format mp4 -o src360.mp4 https://youtu.be/<id>` và `… height<=1080 … -o src.mp4`. `ENOENT` → lỗi "Chưa cài yt-dlp (brew install yt-dlp)." Mã thoát khác 0 → lỗi kèm dòng cuối stderr và gợi ý "brew upgrade yt-dlp". Độ dài lấy bằng ffprobe.
4. **Tìm giây:** `locate(locatePrompt(goals, "src360.mp4"), [src360], signal)` → `parseLocate`. Không bàn nào → lỗi "Gemini không tìm thấy bàn thắng trong highlight." Bàn thiếu → ghi vào `skipped` ("37' Kudus: không thấy trong highlight").
5. **Ghép cảnh:** `place(placePrompt(narration, goalsCóGiây), signal)` → `parsePlace`. Không cửa sổ nào → lỗi "Không cảnh nào nói về bàn thắng của trận." Bàn bị loại → `skipped` ("78' Raphinha: cảnh quá ngắn").
6. **Dựng** (trong `lock` nếu có): cắt wav từng đoạn; ghi `spec.json`; chạy `highlightMix.py` → `mix.wav`, `label.png`; ffmpeg `cutVideoArgs` → `video.mp4`; `sh <lib>/core/render/mux.sh <highlight/video.mp4> <highlight/mix.wav> <job>/<cutName> 24 0`. Kiểm file ra tồn tại và không rỗng.
7. `setCut({ status: "ready", file, goals, skipped, from: job.output, … })`; `notify(jobId, "Auto Video · Có bản phim kèm highlight", "<tiêu đề>\n<n> bàn: 37' Kudus, 74' Gabriel\nVào duyệt: Chỉ trang chia sẻ / Cả YouTube/Facebook / Bỏ")`.
Lỗi ở bước nào → `setCut({ status: "failed", error, step, … })` + `notify` "Auto Video · Không làm được bản có highlight". `AntigravityBlocked` cũng chỉ thành "failed" với thông báo của nó (không thử model khác). Xong (thành công hay lỗi) thì xoá thư mục `<job>/highlight/`; chỉ giữ file kết quả `film-hl-*.mp4`.

**Test** (thêm vào `test/videoHighlightCut.test.ts`, mọi thứ giả: `run` ghi lại lệnh và tạo file rỗng khi cần, `locate`/`place` trả chữ của lần thử, thư mục job tạm có `film/narration.json` rút gọn và `film/out/...` rỗng):
- đường thành công: thứ tự lệnh `yt-dlp` ×2 → ffmpeg (cắt wav) → python → ffmpeg (hình) → `sh mux.sh`; kết thúc `ready`, `from = job.output`, `notify` một lần;
- thiếu `film/out` → `failed` với đúng câu; `yt-dlp` ENOENT → `failed` "Chưa cài yt-dlp"; `locate` ném lỗi → `failed`, không gọi `place`;
- `request` hai lần cùng lúc → chạy một lần; `force` chạy lại khi đã `ready`.
**Xong khi:** test qua, `tsc` sạch.

### B5. Nối dây (`config.ts`, `service.ts`, `server.ts`)

1. `VideoDeps` thêm `heavyLock?: HeavyLock`; `buildVideoDeps` gán `heavyLock: lock` (biến `lock` đã có).
2. `config.ts`: `export function buildHighlightCutTools(video: VideoDeps): Omit<HighlightCutDeps, "highlights" | "api" | "job" | "notify"> | undefined` — trả `undefined` khi `VIDEO_HIGHLIGHT_CUT === "0"`, không có `video.styledFilm?.lib`, không có `video.claude`, hoặc không có `geminiStrong()`. `locate` = `geminiStrong()!.ask(prompt, signal, undefined, { model: process.env.VIDEO_HIGHLIGHT_LOCATE_MODEL || clipWatchModel(), files })` → `.text`; `place` = `video.claude!.send(prompt, { title: "Ghép bàn thắng vào cảnh" }, { signal })` → `.content`; `ytdlp = process.env.VIDEO_YTDLP || "yt-dlp"`; `ffmpeg` như phần còn lại của video; `lock = video.heavyLock`.
3. `service.ts`:
   - `cutSource(id: string): CutJob | undefined` (cạnh `highlightSource`): `dir = this.jobDir(id)`, `published = Boolean(job.publish.youtube?.id || job.publish.facebook?.id)`, `title` như `shareTarget`.
   - `highlightCandidates(hours = 72): { id: string; text: string }[]`: video `engine === "styled"`, có `output`, `stage` ∈ `final_review | approved | published`, tạo trong `hours` giờ; `text` = topic + title + sources.
   - Trường công khai `publishFileOverride?: (jobId: string) => string | undefined;` và trong `publishJob`: `const video = path.join(this.jobDir(job.id), this.publishFileOverride?.(job.id) ?? job.output!);`.
   - Ghi một dòng nhật ký khi đăng bằng bản có highlight: `this.log(job, "Đăng bản có highlight (CEO chọn Cả YouTube/Facebook).")`.
4. `server.ts`:
   - `activeJobs: () => [...new Set([...shareLinks.activeJobIds(), ...video.highlightCandidates().filter((c) => clubMentioned(c.text, clubs)).map((c) => c.id)])]` (`clubs = loadHighlightClubs()` một lần, dùng chung với `Highlights`).
   - Tạo `const cutTools = buildHighlightCutTools(video.deps)`; nếu có và `highlights.on` thì `cuts = new HighlightCuts({ ...cutTools, highlights, api: <cùng HighlightApi>, job: (id) => video.cutSource(id), notify: (id, t, b) => phone?.(t, b, `/video?job=${encodeURIComponent(id)}`) })`. `onItem: (id) => cuts?.request(id)` (khai `let cuts` trước `new Highlights` vì hàm gọi lúc chạy).
   - `ShareLinks` target: `(id) => { const t = video.shareTarget(id); const f = t && highlights.cutFile(id, "share", t.output); return t && f ? { ...t, output: f } : t; }`.
   - `video.publishFileOverride = (id) => highlights.cutFile(id, "all", video.shareTarget(id)?.output)`.
   - Route mới:
     - `POST /api/video/jobs/:id/highlights/cut/use` body `{ use: "share" | "all" }`: cần `cut.status === "ready"` và `cut.from === job.output` (không thì `UserError` "Phim đã dựng lại sau khi làm bản có highlight: bấm Làm lại."); `"all"` khi `cutSource(id).published` → `UserError` "Video đã đăng: bản có highlight chỉ dùng được cho trang chia sẻ."
     - `POST …/cut/unuse`: xoá `useFor` (quay về phim gốc).
     - `POST …/cut/dismiss`: `status = "dismissed"`, xoá `useFor`.
     - `POST …/cut/redo`: `cuts.request(id, true)`; không có `cuts` → `UserError` nói rõ thiếu gì (yt-dlp/lemo/agy/Claude, hoặc `VIDEO_HIGHLIGHT_CUT=0`).
     - `GET …/shares` trả thêm `cut: { on: Boolean(cuts), published, stale }`, trong đó `stale = Boolean(st.cut?.from && st.cut.from !== job.output)`.
   - Đóng: `cuts?.close()` cạnh `highlights.close()`.
5. `cleanup.ts`: với phim phong cách thêm `"highlight"` vào danh sách `rel` (thư mục làm việc tạm). Không xoá `film-hl-*.mp4`.

**Test:** `test/videoShare.test.ts`: target bị thay `output` khi `cutFile` có giá trị; `test/videoHighlightCut.test.ts`: `publishFileOverride` được `publishJob` dùng (xem cách test publish trong `test/video.test.ts`, dùng publisher giả); `highlightCandidates` lọc đúng engine/stage/tuổi.
**Xong khi:** `tsc` sạch; `npx vitest run test/videoHighlights.test.ts test/videoHighlightCut.test.ts test/videoShare.test.ts test/video.test.ts` qua (2 test cần cổng 127.0.0.1 trong `video.test.ts` có thể phải chạy ngoài sandbox).

### B6. Giao diện (`video.js`, `video.css`)

Trong `fillShare`, sau `highlightHtml(...)` thêm `cutHtml(job, data.highlights?.state?.cut, data.cut)`:
- Không có `cut` và `data.cut.on` false → một dòng `muted small`: "Bản có highlight đang tắt: cần yt-dlp, Lemo-Opuscar, agy và Claude CLI."
- `making` → "Đang làm bản có highlight: <step>…"; đặt `det.dataset.hlPending = "1"` để `fillShare` tự tải lại sau 6 giây như chỗ đang có.
- `failed` → câu lỗi (lớp `vid-warn`) + nút "Làm lại".
- `ready` → `<video controls preload="none" src="/api/video/file/job/<id>/<file>">` (chiều cao tối đa 360px), danh sách bàn ("37' Kudus · cảnh 5 · 43,2–48,9 giây"), dòng `skipped` nếu có, dòng nguồn "Highlight: <kênh>", rồi nút:
  - "Chỉ trang chia sẻ" (`vid-hlcut-use` `data-use="share"`),
  - "Cả YouTube/Facebook" (`data-use="all"`) — **ẩn khi `data.cut.published`**, bấm thì `confirm("Đăng bản có cảnh trận đấu lên YouTube/Facebook có thể bị Content ID chặn hoặc kênh bị cảnh cáo. Vẫn dùng?")`,
  - "Dùng phim gốc" khi `useFor` có giá trị, "Bỏ", "Làm lại".
  - Dòng trạng thái: "Đang dùng cho: trang chia sẻ" / "trang chia sẻ và YouTube/Facebook".
- `dismissed` → "Đã bỏ bản có highlight." + nút "Làm lại".
- Khi `data.cut.stale` → "Phim đã dựng lại sau khi làm bản có highlight." + "Làm lại".
- Xử lý nút cạnh nhánh `vid-hl-*` đang có. Theo [dashboard-ui.md](dashboard-ui.md): không emoji, chữ ≥ 12px, không glow/gradient.
**Xong khi:** `node --check src/dashboard/public/video.js`; mở dashboard (`npm run dashboard`) xem khối hiện đúng với một state giả (sửa tay `data/video/highlights.json` trên **bản chép** của thư mục `data`, hoặc kiểm bằng số liệu theo `dashboard-ui.md`), tối đa 1–2 ảnh chụp.

### B7. Bảng model (`modelMap.ts`)

Thêm hai dòng ở nhóm phim phong cách: "Tìm giây bàn thắng trong highlight" (Gemini qua `agy`, env `VIDEO_HIGHLIGHT_LOCATE_MODEL`, dự phòng "Không có thì bản có highlight thành Lỗi") và "Ghép bàn thắng với cảnh" (Claude không công cụ). Bật khi `buildHighlightCutTools` trả giá trị.
**Xong khi:** test của `modelMap` (nếu có) qua.

### B8. Tài liệu

- `docs/auto-video.md`, mục "Xuất bản và đo lường": một đoạn về bản có highlight (luồng 4.1, kiểu B, −18 dB, ba lựa chọn của CEO, file `film-hl-*.mp4`, thư mục tạm `highlight/`).
- `docs/plan-video-highlight-embed.md`: dòng D1 đã trỏ sang file này (giữ).
- `docs/operations.md`: `yt-dlp` (cài `brew install yt-dlp`, hỏng khi YouTube đổi thì `brew upgrade yt-dlp`), biến `VIDEO_HIGHLIGHT_CUT`, `VIDEO_YTDLP`, `VIDEO_HIGHLIGHT_LOCATE_MODEL`.
- `docs/external-repos.md` + `src/dashboard/public/github-sources.json`: thêm `yt-dlp/yt-dlp` (Unlicense; mục đích: tải highlight chính chủ để cắt bàn thắng; phiên bản 2026.12.06). `test/githubSources.test.ts` phải qua.
- `AGENTS.md`, bảng "Muốn sửa X thì xem Y": một dòng "Auto Video: cắt bàn thắng từ highlight vào phim" → `highlightCut.ts`, `highlightMix.py`, phần `cut` của `highlights.ts`, route `highlights/cut/*`, `cutHtml` ở `video.js`, file này.
- `README.md` nếu có mục biến `.env` của Auto Video: thêm 3 biến trên.
**Xong khi:** `npx vitest run test/githubSources.test.ts` qua.

### B9. Chạy cả bộ test

`npx tsc -p . --noEmit` sạch; `for f in src/dashboard/public/company/*.js; do node --check $f; done`; `node --check src/dashboard/public/video.js`; `npx vitest run` toàn bộ qua (5 test mở cổng 127.0.0.1 chạy ngoài sandbox).

### B10. Thử thật trên một video (cần CEO cho phép trước khi chạy)

1. Khởi động lại dashboard.
2. Chọn video phim phong cách có highlight thật: ưu tiên Barca–Man City (`vid-1796806181630-naqz`, sau khi `npm run video:highlights -- find 2026-12-08 1635626` ra kết quả); nếu chưa có thì báo CEO, không tự tạo video mới.
3. Trong khối "Chia sẻ đường dẫn": "Tìm lại" highlight (hoặc dán link) → chờ Telegram → xem bản có highlight; kiểm khung hình ở giữa từng cửa sổ (Read ảnh, tối đa 2 ảnh) và độ lớn tiếng (`ffmpeg -af ebur128` ra khoảng −14 LUFS).
4. Báo CEO: đường dẫn đầy đủ của file, bàn nào được chèn vào cảnh nào, thời gian từng bước. **Không** bấm "Cả YouTube/Facebook" thay CEO.
**Xong khi:** CEO xem và xác nhận.

### B11. Cập nhật `PLAN.md`

Việc 21 sang "Đã xong gần đây" (một dòng, kèm số test qua) khi CEO xác nhận ở B10; trước đó để "Đang làm" và ghi bước đang dừng.

## 5. Kết quả giai đoạn A

Sonnet 5.5 làm ngày 2026-12-09; script và file thử ở `~/highlight-cut-trial/` (không sửa `src/`, `test/`, không commit). Không bật VPN. API-Football khoảng 9 lần gọi, YouTube khoảng 8 đơn vị quota.

**A0.** Đã `brew install yt-dlp`, phiên bản 2026.12.06.

**A1.** Barcelona–Man City (mã 1635626): `npm run video:highlights -- find` lúc 17,2 giờ sau giờ bóng lăn vẫn "chưa có" → dùng Tottenham–Arsenal 1-1 (06/12, mã 1557506, bản 2 phút của Arsenal `GS6lpBFoaK0`). Nội dung highlight (Tottenham–Arsenal) không khớp phim Barca nên A4–A6 chỉ là thử kỹ thuật: bàn Tottenham–Arsenal được đặt vào phim Barca đúng cảnh nhắc tới bàn của Barca.

**A2.** `GET /fixtures/events?fixture=` ra đúng 2 bàn (Kudus 37', Gabriel 74'). 1 lần gọi.

**A3.** `yt-dlp` tải được cả bản 360p (5,8 MB) và 1080p (45 MB) trong vài giây, không cần đăng nhập. Gemini (`gemini-4-hydrogen-medium` qua `agy`, gửi bản 360p) trả giây của 2 bàn sau **17 giây** (bàn 1: 35,0–39,5; bàn 2: 80,0–84,5). Kiểm bằng khung hình và khung tỉ số trên màn: bóng vào lưới giữa giây 37 và 39,5 (0-0 → 1-0) và giữa 82 và 84,5 (1-0 → 1-1), tức **2/2 đúng**, đoạn 4,5 giây ôm trọn pha dựng bóng đến lúc bóng vào, không lấy quay chậm. Mới thử trên một video 2 phút có 2 bàn, chưa thử bản "Extended" 10 phút hay trận nhiều bàn (Atlético–Betis 5-6), nên cách hai (chia từng đoạn 60 giây) chưa cần.

**A4.** Thử trên phim Barca (bàn 34' Fermin Lopez, 73' Haaland, 78' Raphinha; mốc từng từ lấy từ `narration.json`, mục `words`):

| Cách | Kết quả | Thời gian |
|---|---|---|
| Luật đơn giản (tìm tên cầu thủ trong lời đọc) | **1/3 đúng**. Raphinha bị khớp nhầm ở cảnh 6 ("cản cú sút của Raphinha", không phải bàn thắng); Fermin Lopez được nói gần cuối cảnh 5 nên chỉ còn 2,5 giây | tức thì |
| Hỏi Claude (Sonnet, không công cụ, gửi lời đọc kèm mốc từng từ) | **3/3 đúng cảnh**: cảnh 5 (43,2–48,9), cảnh 8 (73,05–76,05 và 76,2–79,2). Phát hiện cảnh 8 dài 6,36 giây không chứa nổi hai đoạn ≥ 3 giây theo cách tự nhiên nên chia mỗi đoạn đúng 3 giây. Câu trả lời đầu vi phạm luật độ dài rồi tự sửa, **trả hai khối JSON** (cần lấy khối cuối) | 9,5 giây |

→ Dùng Claude. Quy tắc cần ghi vào prompt: đoạn 3–6 giây, nằm trong một cảnh, không chồng nhau, lúc bàn thắng được nói phải nằm trong đoạn, tên cầu thủ chỉ được nhắc trong câu về cú cản phá hay thống kê thì không tính. Cảnh nhắc hai bàn sát nhau thì mỗi bàn chỉ có 3 giây.

**A5.** Hai kiểu đặt hình (phim 1080×1920, highlight 1080p 16:9); cả hai giữ nguyên nhãn nguồn ở trên và phụ đề ở dưới, nhãn "Highlight: Arsenal" (PNG vẽ bằng PIL vì ffmpeg trên máy không có `drawtext`) ở góc trái dưới khung. Tổng thời lượng giữ nguyên 131,917 giây, màu ngoài cửa sổ không đổi so với bản gốc.
- **A, khung ngang** 1080×608, y 656–1264: thấy cả trận, nhưng giữ nguyên huy hiệu và bảng tỉ số của nhà đài trong hình (tỉ số hiện trước khi bàn thắng xảy ra), và để lộ mảnh hình vẽ của phim ở trên và dưới khung (chữ, nhãn "Olmo" cụt).
- **B, cắt dọc** 1080×1200, y 250–1450, cắt giữa khung 16:9: choán nhiều chỗ hơn, che gần hết hình vẽ, cắt mất bảng tỉ số và huy hiệu. Rủi ro: cắt giữa có thể cắt mất khung thành khi pha bóng ở sát biên (bàn 1: khung thành nằm sát mép trái nhưng vẫn thấy).
- Cả hai kiểu cần giữ khoảng giữa nhãn nguồn (y ≈ 190) và phụ đề (y ≈ 1470–1600).

**A6.** Dựng lại từ 4 stem (`voice`, `music`, `foley`, `accents`): trong cửa sổ, `foley` và `accents` tắt (ramp 0,2 giây), `music` −6 dB, tiếng gốc highlight vào ở mức bằng giọng đọc trừ 18 hoặc 24 dB (đo theo RMS giọng trong từng cửa sổ, fade 0,2 giây). Chạy `mux.sh` như `build.sh`: ra **−14,1 LUFS, đỉnh −1,5 dBFS**, đúng mục tiêu. Mỗi bản dựng khoảng 73 giây (phần lớn là mã hoá hình lại, phim 132 giây).

**Các file để CEO xem và nghe** (đều có tiếng):
- `/Users/phungha/highlight-cut-trial/out/cut_A_18dB.mp4`: khung ngang, tiếng gốc −18 dB
- `/Users/phungha/highlight-cut-trial/out/cut_A_24dB.mp4`: khung ngang, tiếng gốc −24 dB
- `/Users/phungha/highlight-cut-trial/out/cut_B_18dB.mp4`: cắt dọc, tiếng gốc −18 dB
- Bản gốc để so: `/Users/phungha/Agent_2/data/video/jobs/vid-1796806181630-naqz/film-8e63b8ae34a9.mp4`

**Chưa thử / còn mở**: bản "Extended" 10 phút và trận nhiều bàn; highlight thật của Barca–Man City (chưa có lúc thử); Content ID (A7 không làm); phim bị chèn nhiều đoạn quá thì nhịp thế nào (thử 3 đoạn trong 132 giây); `yt-dlp` hỏng khi YouTube đổi (phải cập nhật `brew upgrade yt-dlp`); điều khoản YouTube về việc tải video bằng công cụ ngoài.

**CEO chọn trước khi sang B**: kiểu đặt hình (A hay B), mức tiếng gốc (−18 hay −24 dB).

## 6. Nguồn highlight: 4 giải, FPT Bóng Đá, luật tiêu đề (CEO chốt 2026-12-09)

> Opus 5.5 viết sau khi đo (mục 6.1). Sonnet làm **sau khi CEO nói "làm mục 6"**, theo thứ tự M0 → M1 → M1b → M2 → M3 → M4 → M5 → M6; mỗi bước xong thì `npx tsc -p . --noEmit` sạch và test của bước đó qua. Không commit. Chỗ nào không rõ thì dừng và hỏi.

### 6.0. Quyết định

| # | Quyết định | Lý do |
|---|---|---|
| K1 | Video **không** cần chữ highlight trong tiêu đề. Ứng viên: kênh giải, kênh hai đội hoặc FPT Bóng Đá cho Ngoại hạng Anh (K6), thuộc 4 giải (K7), đăng từ bóng lăn + 105 phút đến + 96 giờ, tiêu đề có tên cả hai đội, tỉ số trong tiêu đề (nếu có) khớp, dài 60–1200 giây, tiêu đề không chứa từ loại (REJECT, mở rộng ở M1) | Các kênh đặt tên kiểu "FC BARCELONA 4 vs 1 CELTA DE VIGO", "Tottenham Hotspur 1-1 Arsenal", "… Match Recap", "… \| Extended" (mục 6.1) |
| K2 | Tiêu đề **có** chữ highlight (KEYWORD, thêm `recap`, `extended`): dùng ngay như hiện nay. Tiêu đề **không có**: phải được **Gemini xác nhận** — tải bản 360p, Gemini tìm bàn thắng của trận (đúng `locatePrompt`); tìm thấy ít nhất 1 bàn thì video mới thành highlight, không thì loại và nhớ lý do | Đo: Gemini đúng 2/2 với video không có chữ highlight của Tottenham, và trả "không thấy bàn nào" với vlog Barca (máy quay chỉ quay người dẫn) |
| K3 | Áp dụng **cả** khung trên trang chia sẻ (việc 16) **và** bản có highlight. Kết quả Gemini (giây từng bàn) được lưu và bản cắt dùng lại, không tải 360p và không hỏi Gemini lần hai | CEO chốt |
| K4 | Mỗi video Gemini xem **tối đa 4** ứng viên không có chữ highlight (tổng cả các lượt tìm). Không có công cụ cắt (`cuts` tắt: thiếu yt-dlp, agy, Claude CLI hoặc Lemo) thì ứng viên không có chữ highlight không bao giờ được dùng (như luật cũ) | Giới hạn chi phí: mỗi lần xem 20–45 giây `agy` + một lần tải 360p (5–50 MB) |
| K5 | *(Thay bằng K7: bỏ hẳn Cúp C1.)* Cúp C1 vẫn chỉ kênh câu lạc bộ: chấp nhận nhiều trận không có nguồn (trận Barca–Man City: kênh Barca chỉ có vlog không quay bàn thắng, Man City chỉ có phát trực tiếp ở trường quay; bản đầy đủ của CBS Sports Golazo chặn Việt Nam) | CEO chốt |
| K6 | Thêm **một** kênh nhà đài: FPT Bóng Đá (`@fptbongdaofficial`, `UC4LvrpNXujjbGOS4RDvr41g`), **chỉ** cho trận Ngoại hạng Anh (39), xếp **sau** kênh giải và hai kênh câu lạc bộ. Không thêm kênh nhà đài nước ngoài nào. Cúp C1 vẫn không có nguồn nhà đài (K5) | Đo 60 kênh (mục 6.1): mọi kênh nhà đài nước ngoài chặn Việt Nam 100% (khoảng 130/130 video highlight), nên không nhúng và không tải được; FPT (giữ bản quyền Ngoại hạng Anh ở VN từ 1/1/2026) có highlight 10/10 trận, xem được ở VN, nhúng được. CEO chốt "sau kênh câu lạc bộ" vì bình luận tiếng Việt nằm dưới lời đọc tiếng Việt trong bản cắt |
| K7 | Chỉ còn **4 giải**: Ngoại hạng Anh (39), LaLiga (140), Serie A (135), Bundesliga (78). **Bỏ Ligue 1 (61) và Cúp C1 (2)** cho cả trang chia sẻ lẫn bản có highlight | CEO chốt 2026-12-09. Cúp C1: không nguồn nào xem được ở VN, kể cả bản tóm tắt của câu lạc bộ (mục 6.1). Ligue 1: không có kênh giải đăng từng trận, kênh nhà đài chặn VN, chỉ còn trông vào kênh câu lạc bộ. 4 giải còn lại: 36/36 trận có highlight xem được ở VN (mục 6.1) |
| K8 | Làm **cả** K1–K4 (M2–M5) cùng đợt với M0, M1, M1b | CEO chốt 2026-12-09 sau khi xem số đo độ phủ (36/36 trận của 4 giải có video ghi chữ highlight): phòng khi một kênh đổi cách đặt tên. `REJECT` mở rộng ở M1 loại sẵn 7/8 video phỏng vấn đăng sớm (mục 6.1; còn `Cherries beaten for the first time since October…` của Bournemouth lọt qua và sẽ để Gemini loại), nên Gemini ít phải xem video vô ích |

### 6.1. Số đo ngày 2026-12-09 (script ở scratchpad, không sửa `src/`)

- 15 kênh (Barcelona, Real Madrid, Atlético, Arsenal, Tottenham, Liverpool, Man United, Bayern, Inter, Milan, PSG, Juventus, LaLiga, Serie A, Bundesliga), video 60–1500 giây từ 04/12. Highlight trận đấu **không** có chữ highlight/resumen: Barcelona `FC BARCELONA 4 vs 1 CELTA DE VIGO | LALIGA 2026/27 MD15` (189 s), `LIGA F | FC BARCELONA 4 vs 1 RCD ESPANYOL` (192 s); Tottenham `Tottenham Hotspur 1-1 Arsenal | Premier League` (128 s, đăng 17 giờ sau trận); Bayern `Defeat at the Allianz Arena | FC Bayern vs. Slavia Praha 3-5 | Champions League Match Recap` (120 s); Man United `Newcastle 2-1 Man Utd | Extended` (586 s). Video không phải highlight nhưng nêu tên hai đội: họp báo (`Press Conference: …`, `Rueda de prensa tras …`, `Pressekonferenz nach …`, `LA CONFERENZA STAMPA …`), `MATCH PREVIEW`, `VLOG`, `MATCHDAY LIVE`, `BARÇA LIVE`, `Inside Anfield: …` (đường hầm, 1015 s), `BENCH CAM`, `FOCUS CAM`.
- Barcelona–Man City (Cúp C1), từ bóng lăn tới 18 giờ sau: kênh Barcelona 8 video (vlog 736 s, phát trực tiếp, shorts), Man City 3 buổi `MATCHDAY LIVE`. Nhà đài: CBS Sports Golazo có `Barcelona vs. Manchester City: Extended Highlights` lúc 22:05 UTC (5 phút sau trận) nhưng **chặn Việt Nam**; TNT, UEFA, ESPN FC không có highlight.
- Gemini (`gemini-4-hydrogen-medium`, `agy`, `locatePrompt` của repo): vlog Barca 735 s → 45 giây, trả lời bằng chữ "không quay được bàn nào" (chỉ phản ứng của người dẫn ở 06:03, 08:49, 09:11), `parseLocate` → `[]`. Tottenham 127 s → `[{1, 34–39}, {2, 92–97}]`, kiểm bằng khung tỉ số trên màn: 0-0 → 1-0 giữa 36,5 và 39 giây, 1-0 → 1-1 giữa 94,5 và 97 giây: **2/2 đúng**.
- Kênh nhà đài (60 handle, 05–08/12, khoảng 141 đơn vị quota YouTube; trận đã đá: Ngoại hạng Anh 10, LaLiga 9, Serie A 9, Bundesliga 8, Ligue 1 8, Cúp C1 9). Có highlight từng trận nhưng **chặn Việt Nam toàn bộ**: CBS Sports Golazo (Serie A 9, Cúp C1 9, trễ 2,3 giờ), Sky Sport Ý (25 trận), DAZN Football (16, có Barca–Man City), CazéTV (12), NBC Sports và Sky Sports Premier League (Ngoại hạng Anh 10 mỗi kênh), beIN SPORTS USA (Ligue 1 8), ESPN FC/Deportes/Brasil (18), Sky Sports Football, Canal+ Sport, beIN France, TNT Brasil, Sky Sport DE (1–5 mỗi kênh). Không có highlight từng trận: TNT Sports (Anh), BBC, Movistar, Canal+, beIN (Qatar), Stan, SPOTV, Coupang Play, Fox Soccer; Sony Sports Network có "Key Moments" nhưng chặn VN. Kênh Việt Nam: **FPT Bóng Đá** (`@fptbongdaofficial`, 1,82 triệu người đăng ký): `HIGHLIGHTS: <NHÀ> - <KHÁCH> | <câu bình>` cho 10/10 trận Ngoại hạng Anh, 8–10 phút, đăng 6,1–12,4 giờ sau bóng lăn (trung vị 10 giờ), 10/10 xem được ở VN và nhúng được; thêm clip `… | HIỆP 1` hoặc `… | ĐIỂM NHẤN HIỆP 1` (2–4 phút) khoảng 1 giờ sau bóng lăn ở 4/10 trận. FPT Bóng Đá Việt (`@FPTBongDaViet`) không có highlight Ngoại hạng Anh; VTVcab (Cúp C1), TV360, MyTV không có kênh YouTube đăng highlight (`@tv360` là kênh Thổ Nhĩ Kỳ). Lần thử trước kết luận "kênh Việt Nam vô dụng" (D5) vì thử nhầm handle của FPT Play.
- VPN (CEO hỏi 2026-12-09): `regionRestriction` của highlight nhà đài là danh sách **chỉ cho phép**, không phải danh sách chặn: CBS Sports Golazo `US`; DAZN Football `CA,NZ`; Sky Sport `IT`; NBC Sports `US` + 4 lãnh thổ Mỹ; Sky Sports `GB,IE` + 4 đảo; CazéTV, ESPN Brasil, TNT Brasil `BR`; beIN SPORTS USA `US,CA,PR`; ESPN FC `US` + 2; ESPN Deportes 18 nước Mỹ Latinh; Canal+ Sport (tắt nhúng) và beIN France: Pháp và lãnh thổ hải ngoại; FPT Bóng Đá `VN`. Khung nhúng phát từ trình duyệt của **người xem**, YouTube xét IP của người xem (lần thử trước: video chặn VN báo lỗi 150 trong khung, mục 5.3 của file thử), nên bật VPN ở máy chạy dashboard không giúp người xem ở Việt Nam; họ phải tự bật VPN đúng nước đó. Vì vậy không ưu tiên kênh nước ngoài. Bản tóm tắt Cúp C1 của chính câu lạc bộ cũng loại Việt Nam: Bayern `Defeat at the Allianz Arena | FC Bayern vs. Slavia Praha 3-5 | Champions League Match Recap` cho 96 nước, PSG `Paris et Aston Villa se quittent dos à dos. Le résumé du match` cho 118 nước, cả hai không có VN (VTVcab giữ bản quyền Cúp C1 ở VN); bản tóm tắt Ligue 1 của PSG (`ET DE 10 ! LE RÉSUMÉ DE TOULOUSE - PSG`) không giới hạn vùng. Tải qua VPN để cắt là lách giới hạn vùng mà chủ kênh đặt rồi đăng lại hình của họ, nên không đưa vào kế hoạch.
- Độ phủ của 4 giải giữ lại (K7), mọi trận đã đá 05–08/12 (36 trận), nguồn = kênh giải + hai kênh câu lạc bộ + FPT cho Ngoại hạng Anh, cửa sổ bóng lăn + 105 phút → + 96 giờ, REJECT mở rộng của M1, 60–1200 giây, xem được ở VN và nhúng được: **36/36 trận có ít nhất một video, và cả 36 đều có chữ highlight/resumen trong tiêu đề** (không trận nào phải trông vào video không chữ). LaLiga 9/9 (kênh giải, trễ khoảng 2,2 giờ); Serie A 9/9 (bản tiếng Anh của kênh giải, khoảng 2,7 giờ); Ngoại hạng Anh 10/10 (kênh câu lạc bộ 4–11 giờ; **3 trận chỉ có FPT**: Bournemouth–Hull, Everton–Fulham, Man United–Coventry); Bundesliga 8/8 (4 trận sau khoảng 2 giờ, 4 trận đá cùng giờ chiều thứ Bảy 05/12 thì kênh giải đăng sau 32,5 giờ, câu lạc bộ không có bản sớm hơn xem được ở VN). Video không ghi chữ highlight đăng **sớm hơn** bản có chữ: 8/36 trận, đều không phải highlight: Chelsea `EMEGHA & ALONSO react post-Liverpool | Chelsea 3-0 Liverpool`, Deportivo `Comparecencia de Giacomo Quagliata tras el Real Racing Club…`, Leipzig `„Jetzt geht es darum…" | PK nach RB Leipzig…`, Köln `„Wir belohnen uns nicht…" - PK nach Augsburg…`, HSV `LAST-MINUTE-SIEG IN BERLIN! | Alle Momente nach Abpfiff`, Bournemouth `Cherries beaten for the first time…`, Leeds `"A top result" | Dominic Calvert-Lewin reacts…`, Sunderland `Regis Le Bris And Trai Hume React To Derby Day Victory…`.
- Lần tải thử video phân tích chiến thuật của CBS (`bvVxxtkDCi4`, xem được ở VN) bị bộ phân quyền của Claude Code chặn; không thử lách. Theo K5 không cần nữa.

### M0. Chỉ 4 giải (K7)

1. `highlights.ts`: `HIGHLIGHT_LEAGUES = [39, 140, 135, 78]`.
2. `highlightClubs.json`: xoá hai mục `leagues` có `id` 61 và 2, xoá 18 câu lạc bộ có `"league": 61` (để video nói về PSG, Marseille… không tốn lời gọi API-Football). Còn 78 câu lạc bộ.
3. `video.js` (khoảng dòng 976): câu "trận thuộc 5 giải lớn hoặc Cúp C1" đổi thành "trận thuộc Ngoại hạng Anh, LaLiga, Serie A hoặc Bundesliga".
4. `test/videoHighlights.test.ts`: test hình dạng file đổi tập giải thành `[39, 140, 135, 78]` và thêm: không còn mục `leagues` 61 hay 2; các test đang dựng trận giải 2 (Cúp C1, khoảng dòng 218) hoặc 61 đổi sang trận giải 39 hay 140, giữ nguyên điều đang kiểm; test `fixtures` ("filters leagues…") thêm một trận giải 61 và một trận giải 2 trong phản hồi giả → bị lọc. Các test khác có tên đội Ligue 1 (PSG, Paris FC…) chỉ để kiểm cách nhận tên thì dựng đội đó như đội ngoài file (có trong `fixtures`), không thêm lại vào file.
5. Không đụng `data/video/highlights.json` đang có: trạng thái cũ của trận giải 2/61 tự hết hạn như hiện nay.

**Xong khi:** `npx vitest run test/videoHighlights.test.ts test/videoShare.test.ts test/videoHighlightCut.test.ts` qua, `tsc` sạch, `node --check src/dashboard/public/video.js`.

### M1. Luật tiêu đề (`highlights.ts`)

1. `KEYWORD` thêm `recap` và `extended`.
2. `REJECT` thêm (so trên chữ đã chuẩn hoá bằng `tokens`, không dấu, chữ thường): `rueda de prensa`, `pressekonferenz`, `pk nach`, `conferenza stampa`, `conference de presse`, `comparecencia`, `interview`, `interviews`, `intervista`, `entrevista`, `react`, `reacts`, `nach abpfiff`, `vlog`, `watchalong`, `best of`, `top 5`, `top 10`, `entrenamiento`, `allenamento`. Giữ các từ cũ.
3. Hàm mới `titleKind(title: string, fixture: Fixture, pool: Pool): "keyword" | "plain" | undefined`: `undefined` khi dính `REJECT`, thiếu một trong hai đội, hoặc tỉ số trong tiêu đề lệch (giữ đúng cách đọc tỉ số của `titleOk`); `"keyword"` khi có `KEYWORD`; còn lại `"plain"`. `titleOk` giữ nguyên nghĩa cũ: `titleKind(...) === "keyword"`.
4. `findHighlights` dùng `titleKind(...) !== undefined`; ứng viên trả về thêm trường `kind`. Thứ tự: nhúng được trước, rồi `keyword` trước `plain`, rồi thứ tự kênh, rồi sớm nhất.

**Test** (`test/videoHighlights.test.ts`, bảng mới cho `titleKind`; mã đội: Barcelona 529, Celta 538, Tottenham 47, Arsenal 42, Man City 50, Man United 33, Newcastle 34, Bayern 157, Slavia Praha là đội ngoài file `{ id: 560, name: "Slavia Praha" }`, Atlético 530, Betis 543, Real Madrid 541, Leeds 63, Ipswich 57, Chelsea 49, Liverpool 40; bảng chỉ kiểm tiêu đề nên dùng được cả trận Cúp C1):

| Tiêu đề | Trận | Kết quả |
|---|---|---|
| `FC BARCELONA 4 vs 1 CELTA DE VIGO \| LALIGA 2026/27 MD15` | Barcelona–Celta 4-1 | plain |
| `Tottenham Hotspur 1-1 Arsenal \| Premier League` | Tottenham–Arsenal 1-1 | plain |
| `Every angle of Mohammed Kudus' acrobatic STUNNING goal! \| Tottenham 1-1 Arsenal` | Tottenham–Arsenal 1-1 | plain |
| `Defeat at the Allianz Arena \| FC Bayern vs. Slavia Praha 3-5 \| Champions League Match Recap` | Bayern–Slavia 3-5 | keyword |
| `Newcastle 2-1 Man Utd \| Extended` | Newcastle–Man United 2-1 | keyword |
| `FC BARCELONA 2 vs 1 MANCHESTER CITY \| VLOG \| Un Dia De Partit` | Barcelona–Man City 2-1 | undefined |
| `🔴 BARÇA LIVE \| FC Barcelona vs Manchester City \| UEFA Champions League 26/27 ⚽` | Barcelona–Man City 2-1 | undefined |
| `Press Conference: Arsenal vs Real Madrid \| Champions League \| UCL` | Arsenal–Real Madrid | undefined |
| `🎙️ SIMEONE \| Rueda de prensa tras el Atlético de Madrid-Real Betis \| LALIGA J15` | Atlético–Betis 5-6 | undefined |
| `Pressekonferenz nach FC Bayern 3-5 Slavia Praha \| Champions League` | Bayern–Slavia 3-5 | undefined |
| `🔥MATCH PREVIEW: FC BARCELONA vs MANCHESTER CITY 🔥\| UEFA CHAMPIONS LEAGUE 26/27` | Barcelona–Man City 2-1 | undefined |
| `EMEGHA & ALONSO react post-Liverpool \| Chelsea 3-0 Liverpool` | Chelsea–Liverpool 3-0 | undefined |
| `"A top result" \| Dominic Calvert-Lewin reacts to goals \| Leeds United 2-1 Ipswich Town` | Leeds–Ipswich 2-1 | undefined |
| `Tottenham Hotspur 2-1 Arsenal \| Premier League` | Tottenham–Arsenal 1-1 | undefined (tỉ số lệch) |

và với **mỗi** từ mới của `REJECT` một dòng dạng `Tottenham 1-1 Arsenal | <từ> | Highlights` (trận Tottenham–Arsenal 1-1) → undefined (dùng `it.each`). Bảng `titleOk` cũ phải vẫn qua nguyên vẹn. `findHighlights` (test có sẵn với `api` giả): thêm một video `plain` của kênh đội nhà → có trong kết quả với `kind: "plain"`, đứng sau video `keyword` nhúng được.
**Xong khi:** `npx vitest run test/videoHighlights.test.ts` qua, `tsc` sạch.

### M1b. Kênh nhà đài FPT Bóng Đá (K6; `highlights.ts`, `highlightClubs.json`)

1. `HighlightLeague` thêm `broadcasters?: { channelId: string; channelTitle: string }[]`. Trong `highlightClubs.json`, mục `{ "id": 39, … }` thêm `"broadcasters": [{ "channelId": "UC4LvrpNXujjbGOS4RDvr41g", "channelTitle": "FPT Bóng Đá" }]`. Không thêm cho giải nào khác.
2. `findHighlights`: `order` = kênh giải, kênh đội nhà, kênh đội khách, **rồi** các `broadcasters` của giải đó (bỏ trùng như hiện nay). Thứ tự sắp xếp giữ như M1 bước 4 (nhúng được → `keyword` trước `plain` → thứ tự kênh → sớm nhất), nên kênh câu lạc bộ đứng trước FPT khi cùng loại; một video có chữ highlight của FPT vẫn được gắn ngay dù câu lạc bộ chỉ có video không chữ (video đó phải chờ Gemini, M2).
3. `REJECT` thêm `hiep 1`, `hiep 2`, `diem nhan hiep` (clip một hiệp của FPT chỉ có bàn của hiệp đó).
4. Không đổi gì ở `clubMentioned`, `pickFixture`, `buildPool`.

**Test:** test hình dạng file (dòng 21 của `videoHighlights.test.ts`) thêm: mọi `broadcasters[].channelId` khớp `/^UC[\w-]{22}$/`, chỉ giải 39 có `broadcasters`. `findHighlights` với `api` giả cho một trận giải 39: kênh đội nhà có video `keyword` nhúng được và FPT có `HIGHLIGHTS: TOTTENHAM - ARSENAL | SIÊU PHẨM MÙA GIẢI, KỊCH TÍNH PHÚT CUỐI` → video câu lạc bộ đứng trước; chỉ FPT có → FPT là kết quả đầu, `channelTitle` "FPT Bóng Đá"; `uploads` được gọi với kênh FPT sau cùng. `titleKind`: `TOTTENHAM - ARSENAL | SIÊU PHẨM ĐỈNH CAO, PHÁO THỦ CHOÁNG VÁNG | HIỆP 1` → undefined; `HIGHLIGHTS: TOTTENHAM - ARSENAL | SIÊU PHẨM ĐỈNH CAO | HIỆP 1` → undefined; `HIGHLIGHTS: MAN UNITED - COVENTRY CITY | NHÀ HÁT MỞ HỘI, CƠN LỐC ĐỎ TRỞ LẠI` (Man United 33 – Coventry 1346, tỉ số 3-1) → keyword.
**Xong khi:** `npx vitest run test/videoHighlights.test.ts` qua, `tsc` sạch.

### M2. Trạng thái chờ xác nhận (`highlights.ts`)

1. Kiểu:
   ```ts
   export interface VerifiedGoal extends GoalEvent { start: number; end: number } // giây trong video highlight
   // HighlightItem thêm: kind?: "keyword" | "plain"; verified?: { goals: VerifiedGoal[]; at: string }
   // HighlightState thêm: pending?: Candidate[]  (ứng viên "plain" đang chờ Gemini, tốt nhất trước, tối đa 3)
   //                      checked?: { videoId: string; title: string; ok: boolean; reason?: string; at: string }[]
   ```
   `Candidate` (đã có, `Omit<HighlightItem, "source" | "addedAt">`) xuất ra (`export type`).
2. Deps của `Highlights` thêm `verify?: (jobId: string) => void` (nhờ `HighlightCuts` xem các ứng viên đang chờ).
3. `doRefresh`: phần ứng viên `keyword` làm **đúng như hiện nay** (chỉ xét ứng viên `kind === "keyword"` ở chỗ đang lấy `best`). Sau đó, nếu `st.items` **chưa có** mục `source === "auto"`, `deps.verify` có, và `(st.checked?.length ?? 0) < 4`: `st.pending` = các ứng viên `plain` không nằm trong `checked`, `dismissed`, `items`, lấy tối đa `4 − checked.length` (và ≤ 3); có phần tử thì sau `save()` gọi `deps.verify(jobId)`. Có mục `auto` rồi thì xoá `pending`.
4. Hàm mới `async verified(jobId: string, videoId: string, result: { ok: boolean; goals?: VerifiedGoal[]; reason?: string }): Promise<void>`: bỏ video khỏi `pending`; thêm vào `checked` (`title` lấy từ ứng viên); nếu `ok`, chưa có mục `auto` và `items.length < MAX_ITEMS` thì thêm mục `{ ...candidate, source: "auto", addedAt, verified: { goals, at } }`, gọi `notify` và (khi `!st.cut`) `onItem`, rồi xoá hết `pending`. `settle`, `save`. Video không còn trong `pending` (bị xoá giữa chừng) → bỏ qua.
5. `tick`: với state có `pending?.length` thì gọi `deps.verify?.(jobId)` (sau khởi động lại; `HighlightCuts` tự bỏ qua yêu cầu trùng).
6. `remove()` của mục `plain`: như mục `auto` khác (vào `dismissed`).

**Test:** ứng viên `plain` → vào `pending`, `verify` được gọi một lần, trang chia sẻ (`shown`) chưa có gì; `verified(ok)` → thành mục, `notify` và `onItem` được gọi, `pending` rỗng, `shown` có video đó; `verified(!ok)` → vào `checked` với lý do, ứng viên kế tiếp còn trong `pending`; đủ 4 lần `checked` thì lượt tìm sau không thêm `pending`; ứng viên `keyword` vẫn được gắn ngay không qua `verify`; khởi động lại (`make()` + `init()`) giữ `pending` và `tick` gọi lại `verify`.
**Xong khi:** test qua, `tsc` sạch.

### M3. Gemini xác nhận trong `HighlightCuts` (`highlightCut.ts`)

1. `HighlightCutDeps.highlights` thêm `"verified"` vào `Pick`. Hàng đợi chứa việc hai loại: `{ jobId, kind: "verify" }` và `{ jobId, kind: "cut", force }`; vẫn chạy tuần tự, một việc một lúc. `verify(jobId)`: bỏ qua khi đã có việc `verify` của video đó trong hàng hoặc đang chạy.
2. Việc `verify`: `st = highlights.state(jobId)`; không có `fixture` hoặc `pending` rỗng → thôi. `events = api.events(fixture.id)` một lần cho cả lượt (rỗng → mọi ứng viên `verified(…, { ok: false, reason: "Trận không có bàn thắng" })`). Với từng ứng viên trong `pending` (theo thứ tự): tải 360p vào `<job.dir>/highlight-check/` (`yt-dlp` như bước tải của bản cắt) → `ffprobe` độ dài → `locate(locatePrompt(events, "src360.mp4"), [file], signal)` → `parseLocate`. Có ít nhất 1 bàn → `verified(jobId, videoId, { ok: true, goals: [{ ...events[g.goal − 1], start, end }] })` và **dừng**; không có → `verified(…, { ok: false, reason: "Gemini không thấy bàn thắng nào trong video" })` và thử ứng viên kế. Xoá `highlight-check/` sau mỗi ứng viên. Lỗi công cụ (`yt-dlp`, `agy`, kể cả `AntigravityBlocked`) → **không** gọi `verified` (ứng viên ở lại `pending`, lượt `tick` sau thử lại), ghi `console.warn` một dòng, dừng lượt này.
3. Việc `cut` (bước "Tìm giây" hiện có): nếu `items[0].verified?.goals` có phần tử → **không** tải 360p, **không** gọi `locate`; dùng các bàn đó (khớp với `events` theo `minute` + `extra` + `player` để lấy `skipped` cho những bàn còn lại). Không có `verified` (video có chữ highlight) → làm như hiện nay.
4. Thứ tự với `onItem`: `verified(ok)` gọi `onItem` → `request(jobId)` đưa việc `cut` vào **sau** việc `verify` đang chạy; không cần làm gì thêm.

**Test** (`test/videoHighlightCut.test.ts`, giả như các test hiện có): `verify` thành công ở ứng viên thứ hai (Gemini trả rỗng cho ứng viên đầu) → `verified` được gọi hai lần (`ok: false` rồi `ok: true` với giây đúng), thư mục `highlight-check` không còn; `yt-dlp` lỗi → không gọi `verified`; `cut` với `items[0].verified` → không có lệnh `yt-dlp` 360p nào, không gọi `locate`, kết quả `ready` với đúng các bàn; yêu cầu `verify` hai lần cùng lúc → chạy một lần.
**Xong khi:** test qua, `tsc` sạch.

### M4. Nối dây (`server.ts`)

`new Highlights({ …, verify: (jobId) => cuts?.verify(jobId) })`. Không đổi gì khác. `cuts` tắt → `verify` là `undefined` → `doRefresh` không tạo `pending` (K4).
**Xong khi:** `tsc` sạch.

### M5. Giao diện (`video.js`, `highlightHtml`)

- Mục có `kind === "plain"` ghi thêm "Gemini đã xác nhận có bàn thắng".
- `pending` có phần tử: dòng `muted small` "Đang nhờ Gemini xem N video không ghi chữ highlight: <tiêu đề đầu>…".
- `checked` có mục `ok: false`: dòng `muted small` "Đã loại: <tiêu đề> (<lý do>)" (tối đa 3 dòng).
- Trạng thái `searching` giữ câu cũ. Theo [dashboard-ui.md](dashboard-ui.md): không emoji, chữ ≥ 12px.
**Xong khi:** `node --check src/dashboard/public/video.js`; chạy `highlightHtml` trong Node với 3 trạng thái giả (có `pending`, có `checked` bị loại, có mục `plain`) như cách đã kiểm `cutHtml` ở B6.

### M6. Tài liệu và cả bộ test

- K7 trong tài liệu: `docs/auto-video.md` (đoạn "Highlight trên trang chia sẻ": "5 giải vô địch quốc gia lớn của châu Âu + Cúp C1" → "Ngoại hạng Anh, LaLiga, Serie A, Bundesliga"), `docs/plan-video-highlight-embed.md` (thêm dòng đầu mục quyết định: "**Đổi 2026-12-09**: bỏ Ligue 1 và Cúp C1 — K7 ở mục 6 của plan-video-highlight-in-film.md").
- `docs/plan-video-highlight-embed.md`: dòng D5 thêm "**Đổi 2026-12-09**: thêm FPT Bóng Đá cho Ngoại hạng Anh, sau kênh câu lạc bộ (K6 ở mục 6 của [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md)); kênh nhà đài nước ngoài đều chặn Việt Nam".
- `docs/plan-video-highlight-embed.md`: dòng D9 thêm "**Đổi 2026-12-09**: không bắt buộc chữ highlight; video không có chữ đó phải được Gemini xác nhận có bàn thắng; thêm `recap`, `extended` và các từ loại họp báo/phỏng vấn/vlog — xem mục 6 của [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md)".
- `docs/auto-video.md`: đoạn "Highlight trên trang chia sẻ" sửa câu về luật tiêu đề theo K1–K4; đoạn "Bản có highlight" thêm: dùng lại giây Gemini đã tìm khi xác nhận.
- `docs/auto-video.md` hoặc `docs/operations.md`, chỗ đang nói nguồn highlight là "kênh giải và kênh câu lạc bộ": thêm "và FPT Bóng Đá cho Ngoại hạng Anh".
- `docs/operations.md`: dòng "Bản có highlight" thêm chi phí xác nhận (tối đa 4 lượt `agy` + 4 lần tải 360p mỗi video).
- `PLAN.md`: dòng việc 21 ghi mục 6 xong (số test qua), B10 vẫn chờ.
- `npx tsc -p . --noEmit`; `node --check` các file giao diện; `npx vitest run` toàn bộ qua.
**Xong khi:** tất cả qua; báo CEO số test và file đã đổi rồi **dừng**.

### 6.2. Còn mở

- B10 (thử thật) vẫn cần một video phim phong cách về một trận có nguồn. Barca–Man City không có nguồn xem được ở Việt Nam trên kênh giải/câu lạc bộ (K5), nên B10 chờ video bóng đá kế tiếp từ tab Xu hướng (trận giải quốc nội thường có highlight của câu lạc bộ trong 0,4–17 giờ; trận Ngoại hạng Anh có thêm FPT Bóng Đá sau 6–12 giờ).

## 7. Highlight dài hơn và tình huống nguy hiểm (G7 của việc 25, chuyển sang 2026-12-10)

> Góp ý G7 của [plan-video-film-feedback.md](plan-video-film-feedback.md): đoạn bàn thắng phải dài hơn (từ pha kiến tạo, giữ vài giây ăn mừng), thêm tình huống nguy hiểm và tình huống nổi bật. CEO chuyển phần này sang file này ngày 2026-12-10. Các quy ước của giai đoạn 0 bên file kia (mục 9.0: thư mục `~/film-feedback-trial/`, import tuyệt đối, `process.loadEnvFile`, `agy` với `workDir` riêng) áp dụng ở đây.

**Mốc** (đo 2026-12-10): đoạn bàn thắng dài 3,0–5,8 giây (`naqz` 5,8/3,0/3,0; `mwvo` 5,0/5,3). Nguyên nhân: `WIN_MIN`/`WIN_MAX` = 3/6 (`highlightCut.ts`) và cửa sổ nằm trong một cảnh; `locatePrompt` bảo lấy "2-3 seconds before … 1-2 seconds after the ball hits the net".

### 7.0. Phương án

| Kiểu | Cách làm | Được | Mất |
|---|---|---|---|
| **Chèn** | Ở cuối câu kể về bàn thắng, phim dừng; đoạn trận đấu chạy với tiếng gốc; phim chạy tiếp | Đoạn dài bao nhiêu cũng được, nghe được tiếng sân | Phim dài thêm; cần trộn lại các stem |
| **Thay hình kéo dài** | Như H4 hiện nay, nhưng cửa sổ được trải qua cảnh kể bàn thắng và cảnh kế tiếp | Độ dài phim, phụ đề, lời đọc giữ nguyên | Đoạn vẫn bị lời đọc giới hạn; tiếng gốc nhỏ |
| **Kết hợp** | Bàn thắng theo kiểu Chèn, tình huống theo kiểu Thay hình | | |
| Ô bàn thắng không lời, đặt sẵn lúc viết kịch bản | — | Không cần Chèn | Không làm được: highlight thường có sau khi phim đã dựng (H2) |

### 7.1. Bước 0: giữ tư liệu (làm trước lần bấm "Dọn dữ liệu" đầu tiên sau 2026-12-13)

Job `mwvo` có `updatedAt` 2026-12-10 02:53 UTC. Việc dọn chỉ chạy khi bấm nút "Dọn dữ liệu" (`POST /api/video/cleanup`, `CLEANUP_AFTER_DAYS = 3` ở `cleanup.ts`); từ khoảng 09:53 sáng 13/12 (giờ Việt Nam) nút này xoá được `film/out` và `highlight/` của job đó.
- Chép sang `~/film-feedback-trial/t5/`: `data/video/jobs/vid-1796832293008-mwvo/film/out/` (hình và 4 stem), `film/narration.json`, file `job.output`, thư mục `highlight/` nếu có, và mục `jobs["vid-1796832293008-mwvo"]` của `data/video/highlights.json` (ghi ra `t5/highlight-entry.json`).
- Chỉ chép, không sửa gì trong `data/`.
- **Xong khi**: `t5/README.md` liệt kê file đã chép và dung lượng.

### 7.2. T5. Thử hai kiểu chèn (ngoài repo)

- **Tư liệu**: bản chép ở 7.1. Tải lại highlight bản 360p và 1080p bằng `yt-dlp` đúng tham số trong `HighlightCuts.make` (`highlightCut.ts`).
- **Dùng lại**: `~/highlight-cut-trial/locate.mts` (mẫu gọi `agy`) và `goals.json`. `~/highlight-cut-trial/build_cut.py` viết cứng cho phim `naqz`: chép sang `t5/` rồi sửa đường dẫn và số giây. Chạy bằng `~/lemo-opuscar/.venv/bin/python -I`. ffmpeg trên máy không có `drawtext`: nhãn vẽ bằng PIL như `build_cut.py`.
- **Tìm giây mới**: viết `t5/locate2.txt`, gọi `agy` với bản 360p như `d.locate`, tối đa 3 lượt. Với mỗi bàn, Gemini trả:
  - `buildStart`: lúc bắt đầu pha tấn công dẫn tới bàn (đường chuyền hoặc pha đi bóng trước kiến tạo), không quá 12 giây trước bàn;
  - `goalAt`;
  - `end`: 3–5 giây sau bàn, gồm cả ăn mừng nếu cảnh quay trực tiếp có; không lấy đoạn quay chậm.
  - Thêm tối đa 4 `chances` (sút trúng cột/xà, cứu thua xuất sắc, bỏ lỡ khó tin, thẻ đỏ, VAR), mỗi tình huống có `start`, `end`, `kind`, `note`.
- **Dòng tỉ số**: tên cầu thủ và phút lấy từ `GoalEvent` (`player`, `minute`, `extra`); tỉ số tính theo thứ tự bàn và `team`. Không biết đội nhà/đội khách thì chỉ ghi "Kudus · phút 37".
- **Hai bản**:
  - `t5-chen.mp4` (kiểu Chèn): ở cuối câu kể về bàn thắng (câu kết thúc bằng `. ! ? …` đầu tiên tính từ `from` của cửa sổ đã đặt), phim dừng. Đoạn `buildStart → end` đặt trong khung `BOX` (1080×1200, y 250), nền là khung phim lúc đó làm mờ và tối. Giữ nhãn "Highlight: <kênh>", thêm dòng tỉ số ở dải phụ đề. Trong đoạn chèn: giọng, nhạc, tiếng động, tiếng nhấn tắt (dốc 0,3 giây); tiếng gốc to ngang giọng đọc của phim. Phụ đề đã in vào hình nên tự dừng theo; không cần file `.srt`.
  - `t5-thay.mp4` (kiểu Thay hình kéo dài): cùng đoạn đó đè lên lời đọc, cửa sổ kéo qua cảnh kể bàn thắng và cảnh kế tiếp, tiếng gốc thấp hơn giọng 18 dB như H7.
  - Mỗi bản thêm tối đa một tình huống nguy hiểm, chỉ khi lời đọc có nhắc tới (chọn tay, ghi lý do).
- **Giao nộp**: 2 file và `t5/README.md`. Với mỗi bàn: giây chèn hoặc thay, độ dài đoạn, tổng độ dài phim, phần hình hoặc lời bị che. Kèm danh sách `chances` Gemini tìm được, và độ dài thật của các đoạn (làm căn cứ cho `WIN_MIN`/`WIN_MAX` mới).
- **[dừng]** CEO chọn Chèn, Thay hình kéo dài hoặc Kết hợp, kèm trần tổng số giây highlight mỗi phim. Ghi vào bảng 7.5.

### 7.3. C4. Sửa code (sau T5, khi CEO bảo)

- **Không đụng luồng xác nhận.** `locatePrompt`/`parseLocate` còn phục vụ luồng "Gemini xác nhận" (M3), và `VerifiedGoal` chỉ có `start`/`end`. Thêm prompt và hàm đọc riêng cho bản cắt (`locateLongPrompt`, `parseLocateLong`: `buildStart`, `goalAt`, `end`, `chances`); hai hàm cũ giữ nguyên.
- `make()` đang dựng `known` từ `verified.goals`. Khi bản cắt chỉ có giây của luồng xác nhận: gọi `locateLongPrompt` một lần trên cùng file 360p; lỗi thì dùng `start`/`end` cũ như hiện nay.
- Thêm kiểu `Chance { start, end, kind, note }` (tối đa 4, mỗi tình huống 3–10 giây). `placePrompt` thêm danh sách tình huống: chỉ đặt một tình huống khi lời đọc kể đúng tình huống đó (tên cầu thủ hoặc loại tình huống).
- Trần tổng số giây `MAX_HL_SEC` theo CEO chốt ở T5.
- **Nếu Chèn** (hoặc Kết hợp, cho bàn thắng):
  - Hàm thuần `insertPoints(narration, placed)`: giây cuối câu kể về bàn thắng.
  - `insertVideoArgs`: ffmpeg `trim` + `concat` các phần phim và các đoạn trận đấu, đặt trong `BOX` trên nền khung phim làm mờ, tối; nhãn và dòng tỉ số vẽ bằng PIL (không có `drawtext`).
  - `highlightMix.py` thêm chế độ `inserts`: cắt các stem, chèn quãng lặng; tiếng gốc chỉnh to ngang giọng đọc, dốc 0,3 giây.
- **Nếu Thay hình kéo dài** (hoặc Kết hợp, cho tình huống): `WIN_MIN`/`WIN_MAX` lấy từ độ dài đo ở T5; `parsePlace` cho phép cửa sổ trải qua hai cảnh liền nhau; phần còn lại như cũ.
- Ghi quyết định mới, thay H4 và H7, kèm ngày vào mục 1 file này và vào `docs/auto-video.md`.
- **Test**: mở rộng `test/videoHighlightCut.test.ts`: đọc giây mới, tình huống, điểm chèn, tham số ffmpeg, trần tổng số giây; luồng xác nhận giữ nguyên kết quả.
- **Xong khi**: `npx tsc -p . --noEmit` sạch; `npx vitest run test/videoHighlightCut.test.ts` qua; báo CEO rồi **[dừng]**. Commit và thử thật chỉ khi CEO bảo (như B10).

### 7.4. Rủi ro

- **Content ID**: đoạn dài tới khoảng 20 giây, ở kiểu Chèn còn có tiếng gốc to ngang giọng, nên khả năng bị YouTube nhận diện tăng so với 3–6 giây tiếng nhỏ hiện nay. Màn duyệt vẫn hỏi từng video (H3); CEO cân nhắc "Chỉ trang chia sẻ" cho bản dài.
- Phim dài thêm ở kiểu Chèn: bản đăng có highlight dài hơn bản gốc.

### 7.5. Kết quả T5

| Mục | Kết quả | CEO chốt |
|---|---|---|
| 7.1 chép tư liệu | (chưa làm) | |
| T5 kiểu chèn, trần số giây | (chưa làm) | |
