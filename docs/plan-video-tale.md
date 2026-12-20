# Kế hoạch: kiểu dựng "Phim kể chuyện" cho Auto Video (kinh dị, huyền bí, cổ tích dị bản)

> Việc 30 ở [PLAN.md](../PLAN.md). CEO chốt đề xuất ngày 2026-12-13. Người viết kế hoạch: Fable. Người làm: Sonnet.
> File này mô tả việc **sẽ làm**. File giữ nguyên cho tới bước 6.4; ở bước đó phần mô tả trạng thái hiện hành mới chuyển sang [auto-video.md](auto-video.md), còn file này giữ quyết định, số đo và mục "Kết quả".
> Mọi đường dẫn mã tính từ `src/integrations/video/` nếu không ghi khác (riêng `test/…` tính từ gốc repo).
> **Thứ tự đọc:** mục 0 và 1, rồi mục 16 (việc không được làm) và 17 (rủi ro), rồi mục của giai đoạn đang làm. Tên các AI và công cụ của dự án (Muse, VieNeu, `agy`, máy vẽ, `skillevaluator`) và ba kiểu dựng cũ (`lumreels`, `collab`, `styled`) giải thích ở `AGENTS.md`, [auto-video.md](auto-video.md) và `docs/operations.md`.
> **Hiện chỉ giai đoạn 0 được giao.** Mục 4–7 và 9–14 viết cho phim 60 giây hoặc 1–2 phút, trước khi CEO chốt đích 5–10 phút nhiều tập (D9). Sau điểm DỪNG giai đoạn 0, người viết kế hoạch sửa các mục đó theo kết quả phép thử và theo báo cáo soát EGM; Sonnet không bắt đầu giai đoạn 1 trên bản hiện tại.

## 0. Đọc nhanh

**Mục tiêu và lý do (CEO, 2026-12-13).**
- Kênh cần kiểu dựng này để phục vụ nhóm khán giả thích xem phim kinh dị. Nội dung phải lôi cuốn để giữ chân người xem, khác với video giải thích kiến thức dễ thành nội dung suông.
- Đích là phim dài **5–10 phút**, làm thành **nhiều tập hoặc nhiều phần nối nhau**: tập sau kể tiếp tập trước, cùng nhân vật, cùng bộ hình, cùng giọng.
- Vì vậy ngưỡng "đi tiếp hay dừng" ở điểm DỪNG giai đoạn 0 đo ba thứ một loạt phim nối tập cần: máy vẽ có vẽ được thể loại này không, một tập 5 phút tốn bao nhiêu thời gian vẽ, và nhân vật có giữ được hình qua các lần vẽ ở phiên khác nhau không.
- Thước đo sau khi đăng (đề xuất của người viết kế hoạch, CEO đặt con số ở điểm DỪNG giai đoạn 0): tỉ lệ giữ chân người xem của ba tập đầu so với trung bình video giải thích của kênh.

Thêm kiểu dựng thứ tư, mã `tale`, tên trên giao diện "Phim kể chuyện". Phim là một truyện kể bằng giọng dẫn trên tranh minh hoạ tối màu:

1. Gemini, Muse và Claude viết truyện theo bộ luật riêng của thể loại (mục 6).
2. VieNeu đọc truyện. Từ mốc giây của giọng, Claude viết **bảng phân cảnh** (một file JSON: tranh nào, cỡ cảnh, góc, máy đi thế nào, tiếng gì, cắt ở đâu).
3. Máy vẽ (gemini.google.com trong Chrome đang mở của CEO; iPhone là dự phòng) vẽ mỗi tranh nền một bức. Code tách bức tranh thành các lớp xa gần.
4. Một mẫu dựng cố định bằng Remotion đọc bảng phân cảnh và các lớp, cho máy quay ảo đi trong tranh. Claude không viết code cho từng phim.
5. Code tổng hợp tiếng rền, tiếng dâng, tiếng nhấn, ghép tiếng động CC0, trộn với giọng.
6. Máy đo kiểm bản dựng, Gemini xem cả phim, Claude sửa bảng phân cảnh, code dựng lại.

Phần dùng chung với ba kiểu cũ chỉ là đường ống: hàng đợi và máy trạng thái (`service.ts`), máy vẽ, giọng đọc, SEO, đăng, chia sẻ, dọn dữ liệu. Prompt, luật truyện, hình, máy quay, nhịp cắt, âm thanh và máy đo viết mới trong thư mục `tale/`.

Kế hoạch có 8 giai đoạn (0–7). Giai đoạn 0 là bốn phép thử không sửa mã trong repo. Cuối mỗi giai đoạn 0–6 có một điểm **DỪNG**: Sonnet báo kết quả, điền mục 19, cập nhật hàng việc 30 trong bảng của `PLAN.md`, rồi chờ CEO.

## 1. Quyết định đã chốt (CEO, 2026-12-13)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Thể loại con làm trước là **cổ tích dị bản**. Kinh dị và huyền bí để giai đoạn 7 | Truyện gốc thuộc công cộng; người xem đã thuộc truyện nên một chi tiết sai là đủ rợn; bản "kể lại" không phải kiểm chứng |
| D2 | Hai bộ hình đem thử: **rối bóng cắt giấy** và **khắc mực đen một màu nhấn** | Kỳ vọng, chưa đo: che lỗi vẽ của AI, dễ giữ nhân vật giống nhau, ít bị máy vẽ từ chối. T1 đo số lần từ chối và độ giống của nhân vật |
| D3 | Khung **9:16**, độ dài **60 giây** hoặc **1–2 phút**. ~~Bản ngang 5–10 phút để giai đoạn 7~~ (D9 thay phần độ dài) | Cả vùng an toàn, phụ đề và thói quen xem của kênh đang là điện thoại |
| D4 | Clip Muse cho cảnh đinh để **giai đoạn 7**, sau khi đo tỉ lệ Muse từ chối | Giai đoạn đầu chỉ dùng tranh tĩnh tách lớp và một thay đổi A sang B |
| D5 | Được **quét rồi cài** Depth Anything V2 bản Small và BiRefNet | Tách lớp tranh. Quét `skillevaluator`, báo CEO, chờ đồng ý rồi mới cài |
| D6 | Giữ bộ ba Gemini viết, Muse góp ý, Claude duyệt và cách bàn nhiều vòng; thay toàn bộ prompt | Cách bàn đã chạy ổn; thứ cần mới là luật của thể loại |
| D7 | Claude chỉ viết bảng phân cảnh JSON; mẫu Remotion cố định dựng | Không có phiên Claude viết code (phim phong cách: 55–400 lượt mỗi phim); sửa là dựng lại từ JSON; kiểm được bằng test. "Rẻ" ở đây là lượt gọi Claude, không phải thời gian máy vẽ: thời gian mỗi phim ghi ở mục 19 |
| D8 | Chỉ lấy ý từ các repo skill ở mục 18, không cài skill nào | Quy ước của repo: ý ngoài viết lại bằng mã của mình và ghi nguồn |
| D9 | (2026-12-13, sau lượt soát EGM) Đích là phim **5–10 phút**, **nhiều tập hoặc nhiều phần nối nhau**. Độ dài 60 giây và 1–2 phút của D3 chỉ còn là cỡ của phép thử | Xem "Mục tiêu và lý do" ở mục 0. Khung của bản 5–10 phút (9:16 hay 16:9) CEO chốt ở điểm DỪNG giai đoạn 0 |
| D10 | (2026-12-13) Áp năm phần sửa trước giai đoạn 0 theo báo cáo soát EGM; phần cắt phạm vi và sửa mục 4–7, 9–14 làm sau điểm DỪNG giai đoạn 0 | Kết quả phép thử có thể đổi cả thiết kế (bỏ tách lớp, bỏ trạng thái B), nên không sửa trước chữ sẽ bị viết lại |

## 2. Phương án đã cân nhắc và bỏ

- **Claude viết code từng phim như phim phong cách.** Bỏ: đắt, chậm (30–90 phút), mỗi phim một bộ lỗi riêng.
- **Dịch chuyển từng điểm ảnh theo bản đồ độ sâu bằng WebGL.** Bỏ ở giai đoạn này: méo ở mép vật, cần GL trong Chrome không giao diện. Dùng các lớp phẳng và biến đổi CSS.
- **Xin máy vẽ vẽ riêng từng lớp.** Bỏ: gấp 2–3 lần số tranh (máy vẽ là chỗ nghẽn), các lớp lệch phong cách nhau.
- **Clip AI cho mọi cảnh.** Bỏ: trùng kiểu AI phối hợp, nguy cơ Muse từ chối nội dung kinh dị.
- **Dịch vụ trả tiền (ElevenLabs, Seedance, Runway…).** Bỏ: repo chạy bằng công cụ trên máy và gói thuê bao sẵn có.
- **DepthFlow.** Không cài (AGPL-3.0); chỉ xem video mẫu của nó để biết hình cần đạt.

## 3. Từ dùng trong file này

| Từ | Nghĩa |
|---|---|
| Nhịp (`beat`) | Một đơn vị của truyện: vài câu đọc và một điều người xem thấy. Truyện 60 giây có 8–12 nhịp |
| Mức căng (`dread`) | Số 0–5 của mỗi nhịp. Điều khiển độ dài cảnh quay, tiếng rền, tiếng dâng |
| Tranh nền (`plate`) | Một bức máy vẽ vẽ ra. Một tranh nền dùng được cho nhiều cảnh quay (rộng rồi cận) |
| Trạng thái B | Bản sửa của một tranh nền, chỉ khác bản A ở một chi tiết (mắt mở, cửa hé, thêm cái bóng) |
| Cảnh quay (`shot`) | Một đoạn liền giữa hai nhát cắt: một tranh nền, một chuyển động máy |
| Lớp (`plane`) | Một phần của tranh nền ở một độ xa: nền, giữa, nhân vật, vật che tiền cảnh |
| Bảng phân cảnh (`board`) | JSON gồm danh sách tranh nền, cảnh quay và tiếng. Claude viết, code kiểm và dựng |
| Bộ hình (`pack`) | Dữ liệu của một phong cách: câu tả cho máy vẽ, hạt phim, viền tối, font, bộ tiếng |
| Tờ nhân vật (`sheet`) | Bức vẽ một nhân vật ba ô (bán thân, toàn thân trước, toàn thân sau), đính vào mọi lần vẽ có nhân vật đó |

## 4. Kiến trúc

### 4.1. Các bước của một phim

`FLOW.tale` (thêm vào `eta.ts`), dùng lại các `VideoStage` có sẵn, không thêm bước mới:

| Bước | Phim kể chuyện làm gì |
|---|---|
| `researching` | Hồ sơ truyện: bản phổ biến, các dị bản có nguồn, bối cảnh hình (mục 6.1) |
| `writing` | Bàn truyện: Gemini viết, Muse góp ý, Claude duyệt, Claude trau chuốt |
| `script_review` | **CEO duyệt truyện** (cổng 1) |
| `producing` | Giọng đọc, bảng phân cảnh, tờ nhân vật, tranh nền, trạng thái B |
| `image_review` | **CEO duyệt tranh** (cổng 2) |
| `editing` | Tách lớp, dựng âm thanh |
| `rendering` | Remotion dựng hình, ffmpeg ghép tiếng |
| `polishing` | Máy đo, Gemini xem, Claude sửa bảng phân cảnh, dựng lại (tối đa 2 vòng) |
| `seo` | Như các kiểu khác, thêm luật của thể loại |
| `final_review` | **CEO xem phim** (cổng 3): duyệt, "Sửa bản dựng" hoặc "Sửa kịch bản" |

### 4.2. File mới và file sửa

File mới (thư mục `tale/`, trừ ba file Remotion):

| File | Việc |
|---|---|
| `tale/types.ts` | Kiểu dữ liệu (mục 4.3) |
| `tale/packs.ts` | `TALE_PACKS`: các bộ hình |
| `tale/story.ts` | Luật truyện, bốn prompt truyện, prompt hồ sơ, `parseStory`, `storyLint`, `TALE_WORDS` |
| `tale/debate.ts` | `taleResearch`, `storyDebate` (vòng bàn, theo khuôn `researchDebate`/`scriptDebate` của `collab.ts`) |
| `tale/board.ts` | `boardPrompt`, `parseBoard`, `normalizeBoard`, `boardLint`, hằng số nhịp |
| `tale/plates.ts` | `sheetPrompt`, `platePrompt`, `changePrompt`, khoá của từng tranh |
| `tale/layers.ts`, `tale/layers_worker.py` | Tách lớp, gộp trạng thái B, tạo ảnh nhiễu cho sương và hạt |
| `tale/sound.ts`, `tale/sound_kit.py` | Bảng tiếng, tổng hợp và trộn, số đo từng lớp tiếng |
| `tale/checks.ts` | Máy đo: khung tối, chớp nháy, khung đen, mix |
| `tale/review.ts` | Prompt xem phim và prompt sửa bảng phân cảnh |
| `tale/run.ts` | Điều phối các bước (`researchTale`, `writeTale`, `produceTale`, `editTale`, `renderTale`, `polishTale`), theo khuôn `styledRun.ts` với kiểu `TaleHost = Pick<VideoService, …>` |
| `remotion/Tale.tsx`, `remotion/taleCamera.ts`, `remotion/taleAtmos.tsx` | Mẫu dựng, toán máy quay (hàm thuần), lớp không khí |
| `test/tale.test.ts`, `test/taleFlow.test.ts` | Hàm thuần; luồng qua `VideoService` với agent giả |

File sửa (sửa nhỏ, chỉ thêm nhánh `tale`):

`eta.ts` (`Engine`, `FLOW`, thời gian mặc định) · `types.ts` (`Niche`) · `publish.ts` (`CATEGORY`) · `service.ts` (`createTale`, `taleReady`, nhánh trong `research`, `write`, `produce`, `edit`, `renderJob`, `polish`, `decideImages`, `decideFinal`, `beatPauses`, `jobDetail`, `snapshot`; bỏ `private` ở `drawPicture`) · `collab.ts` (thêm `export` cho `ask` và `askJson`) · `render.ts` (`renderTale`, `stillTale`) · `remotion/Video.tsx` (đăng ký composition `Tale`) · `imageFix.ts` + `imagefix_worker.py` (lệnh `fill` theo mặt nạ) · `capabilities.ts` · `modelMap.ts` · `cleanup.ts` · `seo.ts` · `src/config.ts` (`buildVideoDeps`) · `src/dashboard/server.ts` (2 route) · `src/dashboard/public/video.js` + `video.css`.

### 4.3. Dữ liệu (`tale/types.ts`)

Truyện vẫn nằm trong `job.script` (kiểu `Script` có sẵn: `title`, `description`, `tags`, `thumbnailText`, `scenes[].lines`, `scenes[].visual`), để giọng đọc, tải kịch bản, SEO và đăng bài chạy không đổi. Mỗi nhịp là một phần tử của `job.script.scenes`; phần riêng của thể loại nằm ở `job.tale.beats[i]` cùng chỉ số.

```ts
export type TaleGenre = "fairy" | "horror" | "mystery"; // giai đoạn 1–6 chỉ "fairy"
export type TaleMode = "original" | "retold"; // bản gốc ít người biết (có nguồn) | kể lại (hư cấu)
export type BeatRole = "hook" | "setup" | "unease" | "escalate" | "reveal" | "sting" | "close";

export interface TaleBeat {
  role: BeatRole;
  dread: number; // 0–5
  wrong?: string; // chi tiết sai duy nhất của nhịp
  change?: string; // thứ thay đổi nhìn thấy được trong nhịp
  pauseBefore?: number; // giây lặng trước nhịp, 0–1.5
  sound?: string; // tiếng nghe thấy, bằng lời
}
export interface TaleCast { id: string; what: string } // id latin ngắn; `what` là ngoại hình cố định bằng tiếng Việt

export type ShotScale = "ELS" | "LS" | "FS" | "MS" | "MCU" | "CU" | "ECU" | "INSERT";
export type ShotAngle = "eye" | "high" | "low" | "bird" | "worm" | "dutch" | "ots" | "pov";
export type CameraMove = "creep_in" | "pull_back" | "drift" | "tilt_dutch" | "peek" | "tremble" | "static_one" | "dolly_zoom" | "snap_in" | "hold";
export type Atmos = "fog" | "dust" | "rain" | "candle" | "embers";

export interface TalePlate {
  id: string; // "P1"…
  beat: number; // nhịp đầu tiên dùng tranh này, 1-based
  what: string; // yêu cầu vẽ, tiếng Việt, câu khẳng định
  scale: ShotScale;
  angle: ShotAngle;
  light: string; // nguồn sáng duy nhất
  cast: string[]; // id trong TaleCast
  occluder?: string; // vật che tiền cảnh, nếu có
  change?: { what: string }; // trạng thái B: chỉ khác A ở điều này
}
export interface TaleShot {
  plate: string;
  from: number; // giây trên trục phim
  to: number;
  move: CameraMove;
  focus?: { x: number; y: number }; // 0–1 trong tranh
  zoom?: [number, number]; // đầu, cuối
  swap?: { at: number; how: "cut" | "fade" }; // lúc đổi A sang B
  atmos?: Atmos[];
  cut?: "cut" | "black"; // cách vào cảnh quay này; "black" = khung đen trước nó
}
export interface TaleCue {
  at: number;
  kind: "sting" | "riser" | "heartbeat" | "foley" | "bed" | "silence";
  name?: string; // từ khoá tiếng Anh cho foley/bed, ví dụ "door creak"
  sec?: number;
  distance?: "close" | "mid" | "far" | "behind";
  pan?: number; // −1…1
}
export interface TaleBoard { plates: TalePlate[]; shots: TaleShot[]; sound: TaleCue[]; poster?: string; titleCard?: { from: number; to: number; text: string } }

export interface TaleState {
  genre: TaleGenre;
  mode?: TaleMode;
  pack: string;
  logline?: string;
  monster?: string;
  cast?: TaleCast[];
  beats?: TaleBeat[];
  seconds?: number;
  spans?: { beat: number; start: number; end: number; pauseBefore?: number }[];
  board?: TaleBoard;
  boardKey?: string;
  sheets?: Record<string, { file: string; key: string }>;
  plates?: Record<string, { file?: string; key?: string; fileB?: string; keyB?: string; changeShare?: number; redo?: string; error?: string; layers?: { key: string; planes: { file: string; z: number }[]; planesB?: { file: string; z: number }[] } }>;
  sound?: { key: string; lufs?: number; truePeak?: number };
  renderKey?: string;
  review?: { rounds: { at: string; notes: { at?: number; source: "check" | "gemini" | "ceo"; text: string; answer?: string; declined?: boolean }[] }[] };
  ceoFix?: string;
  filmNotes?: string[];
}
```

`JobWithSource` (trong `service.ts`) thêm `tale?: TaleState`. Phim kể chuyện tạo ra với `collab: { scenes: [], debate: [] }` như phim phong cách, vì `collabCtx` ghi cuộc bàn vào `job.collab.debate`.

### 4.4. Thư mục của một phim

```
data/video/jobs/<id>/
  line-*.wav, scene-*.wav, narration-*.wav     giọng đọc (đường cũ của voiceScene, narrationFile)
  tale/
    narration.json        seconds, beats (đầu/cuối/quãng lặng), lines, words, cues
    subtitles_vi.srt
    board.json            bảng phân cảnh đang dùng (bản cũ: board-<n>.json)
    sheets/<castId>.png   tờ nhân vật
    plates/P1.png, P1-b.png
    layers/P1/bg.png, mid.png, subject.png, occ.png, (b-*.png cho trạng thái B)
    assets/fog.png, grain.png
    sound.json            bảng tiếng code suy ra từ bảng phân cảnh
    stems/voice.wav, drone.wav, foley.wav, accents.wav
    mix.wav, sound-report.json
    picture.mp4           hình không tiếng từ Remotion
    CREDITS               tiếng động đã dùng và giấy phép
  tale-<khoá>.mp4         bản cuối (job.output)
```

## 5. Bẫy đã thấy trong code (đọc trước khi sửa)

1. `ask` và `askJson` trong `collab.ts` là hàm riêng của module. Thêm `export` cho hai hàm đó, không chép lại.
2. `drawPicture` trong `service.ts` là `private` và đặt tên file theo `Date.now()`, nên không tự dùng lại ảnh cũ. Bỏ `private`; phim kể chuyện tự giữ khoá của từng tranh (`tale.plates[id].key`) và chỉ vẽ khi khoá đổi hoặc file mất.
3. `entryFingerprint` trong `render.ts` chỉ băm các file nằm trực tiếp trong `remotion/`. Mã chạy trong composition phải nằm ngay trong `remotion/` (không tạo thư mục con); file ngoài thư mục đó chỉ được import kiểu.
4. `Renderer.render` chuẩn hoá tiếng cả file bằng `loudnorm` hai lượt (`clipTools.ts`: lượt đo, rồi lượt sửa có `linear=true`, `TP=-1.5`, `LRA=11`). Phim kể chuyện tự trộn và tự chuẩn hoá `mix.wav` theo mục 7, nên không gọi `render`; nó gọi hàm `renderTale` của `Renderer` (không tiếng) rồi ghép `mix.wav`. T4 đo xem `loudnorm` có đổi quãng lặng và cú nhấn không trước khi kết luận.
5. `voiceScene` đọc chậm 5% các câu có chữ số và thêm 0,45 giây đuôi sau mỗi cảnh. `beatPauses` hiện chỉ có nhánh phim phong cách. Thêm nhánh `tale` lấy `tale.beats[i].pauseBefore` (kẹp 0–1,5).
6. `decideImages` đòi `job.collab` và ghi vào `job.collab.scenes`. Nhánh `tale` phải đứng trước đoạn đó.
7. Máy vẽ vẽ một ảnh một lúc. Lỗi thiết bị (Chrome đóng, tắt cổng gỡ lỗi; với iPhone: rút cáp) ném `DrawerUnavailable`; theo đúng đường `drawerDown` có sẵn: video dừng ở "Lỗi", Chạy lại chỉ vẽ tranh còn thiếu.
8. Test nhận lời gọi AI bằng chữ đầu prompt. Mọi prompt mới bắt đầu bằng một nhãn riêng (mục 6.6); không dùng lại `RESEARCH:`, `VIDEO SCRIPT:`, `SCRIPT REVIEW:`, `SCRIPT POLISH:`.
9. Không đếm token của Claude cho kiểu này (ngoại lệ chỉ dành cho phim phong cách). Gọi `host.claudeFor(job, …)` như các kiểu khác, không bọc `countingClaude`.
10. Tách lớp, dựng âm thanh và render đi qua `heavyLock` (bọc bằng `heavy(lock, …)` ở `buildVideoDeps` như `imageFix`).
11. `snapshot()` gửi cả danh sách video cho trang. Không gửi `tale.board`, `tale.plates[*].layers`, `tale.review` trong danh sách; chỉ gửi số đếm và tên file tranh. Phần còn lại đi qua `jobDetail`.
12. Câu gửi máy vẽ viết khẳng định, không liệt kê điều cần tránh (liệt kê làm model vẽ đúng thứ đó). Quy tắc này đã ghi ở mục "Hình" của `auto-video.md`.
13. Target ES2022 (không có `findLast`). Lỗi do người dùng ném `UserError`. Ghi JSON dữ liệu qua `writeFileAtomic`. Giao diện: chữ tiếng Việt, không emoji làm icon, chữ từ 12px.
14. Giai đoạn 1–6 chỉ làm phim tiếng Việt: `createTale` từ chối `language: "en"`. Khi mở tiếng Anh (giai đoạn 7) thì bọc mọi prompt có chữ cho người xem bằng `withLanguage`.
15. LaMa tốn bộ nhớ theo diện tích ảnh đưa vào (đã đo, ghi ở `imagefix_worker.py`: 512² px 4,4 GB, 768² px 9 GB, cả tranh 1536×2752 là 51 GB). Không bao giờ đưa cả tranh vào LaMa; chỉ đưa từng ô không quá 512 px một cạnh. `imageFix.inpaint` hiện chỉ nhận hộp chữ nhật, chưa nhận mặt nạ.

## 6. Luật nội dung

Các luật dưới đây viết lại ý từ những nguồn ở mục 18, không chép nguyên văn nguồn nào. Trong mã, mỗi luật là một hằng chuỗi tiếng Anh trong `tale/story.ts` hoặc `tale/board.ts` (prompt gửi Muse dùng bản tiếng Việt như các prompt Muse hiện có), viết thành mục tiêu kèm lý do.

### 6.1. Luật truyện (có mặt ở đủ bốn prompt: viết, góp ý, duyệt, trau chuốt)

Bốn prompt lấy luật từ một hàm chung `taleRules(job)`; test kiểm cả bốn chứa đủ các tên luật.

| Tên | Nội dung |
|---|---|
| `DREAD_RULE` | Sợ bằng chờ đợi. Ba kiểu sợ xếp theo thứ tự: chờ đợi là nền, đối mặt chỉ 1–2 lần cả phim, ghê tởm không dùng. Truyện mở bằng máu me thì không còn chỗ leo thang |
| `WRONG_RULE` | Quen mà sai. Lấy một thứ người xem đã thuộc (câu mở cổ tích, bữa cơm, lời ru) và cho đúng một chi tiết sai. Mỗi nhịp tối đa một chi tiết sai; hai chi tiết trở lên thành kỳ quái chứ không rợn |
| `MONSTER_RULE` | Luật của cái đáng sợ nêu sớm và không tự phá: nó muốn gì, làm được gì, không làm được gì. Ghi vào trường `monster` |
| `KNOW_RULE` | Người xem biết trước nhân vật. Ít nhất một lần phim cho người xem thấy điều nhân vật chưa thấy |
| `PLANT_RULE` | Gài rồi mới lộ. Chi tiết của cú lộ đã có mặt ở một nhịp trước đó mà không được nhấn |
| `REACT_RULE` | Cú sợ rơi vào phản ứng: tả thứ nhân vật khác thấy, nghe hoặc làm, không tả thẳng vết thương |
| `ONE_CHANGE_RULE` | Mỗi nhịp một thay đổi nhìn thấy được. Một biến đổi lớn chia thành nhiều nhịp |
| `SECOND_ROUND_RULE` | Điều đã xảy ra một lần mà lặp lại thì lần hai ngắn hơn lần một |
| `HOOK_RULE_TALE` | Nhịp 1, câu đầu tối đa 14 tiếng, có ngay điều bất thường. Không chào, không giới thiệu kênh |
| `OPEN_END_RULE` | Kết không giải quyết. Nhịp cuối 1–2 câu, khép hình ảnh nhưng để lại một điều chưa xong; câu cuối gợi lại câu mở |
| `TELLING_RULE` | Giọng người kể chuyện: câu ngắn vừa một hơi, có nhịp ba và điệp ngữ của cổ tích, thì quá khứ. Không giải thích cảm xúc ("thật đáng sợ"), không bình luận, không đạo lý cuối truyện |
| `DEAI_RULE` | Soát giọng máy ở ba tầng: câu chữ (cụm sáo, tính từ chồng nhau), cách kể (đoạn nào cũng tóm tắt thay vì cho thấy), nhân quả (việc xảy ra không vì lý do nào trong truyện) |
| `SOURCE_RULE_TALE` | Chỉ với `mode: "original"`: mỗi chi tiết nói là "bản gốc" phải có trong hồ sơ truyện kèm nguồn; lời đọc nêu tên nguồn ở lần đầu (người sưu tầm hoặc tác giả, năm). Chi tiết chưa kiểm chứng không kể như thật |
| `SAFETY_RULE` | Mục 6.2 |

Hồ sơ truyện (bước `researching`, prompt `TALE RESEARCH:`) có sáu mục: (1) bản phổ biến, tóm tắt; (2) các dị bản có nguồn (ai ghi, năm, khác ở đâu); (3) chi tiết đen tối có nguồn; (4) chi tiết chưa kiểm chứng; (5) bối cảnh hình: trang phục, nhà cửa, đồ vật của thời và vùng đó; (6) điều nhạy cảm cần tránh. Gemini (`ctx.visual`, có tìm web) tra, Claude viết hồ sơ, Gemini góp ý tối đa `ctx.rounds` vòng (`TALE RESEARCH CRITIQUE:`, trả `AGREE: YES|NO`). Với `mode: "retold"` chỉ cần mục 1, 5, 6 và bỏ vòng góp ý.

JSON truyện mà `parseStory` nhận (`TALE STORY:`):

```json
{
  "title": "…", "description": "…", "tags": ["…"], "thumbnailText": "…",
  "logline": "truyện quen nào, sai ở đâu, một câu",
  "monster": "nó muốn gì, làm được gì, không làm được gì",
  "cast": [{ "id": "tam", "what": "cô gái khoảng hai mươi, áo tứ thân nâu, khăn mỏ quạ, …" }],
  "beats": [
    { "lines": [{ "text": "…" }], "visual": "thấy gì, 20–40 từ", "role": "hook", "dread": 2,
      "wrong": "…", "change": "…", "pauseBefore": 0, "sound": "…" }
  ]
}
```

`parseStory` trả `{ script: Script, tale: Pick<TaleState, "logline" | "monster" | "cast" | "beats"> }`: `beats[i].lines` và `visual` vào `script.scenes[i]`, phần còn lại vào `tale.beats[i]`. Giá trị sai kiểu thì kẹp hoặc bỏ, thiếu `lines` hoặc `visual` thì ném lỗi (để `askJson` hỏi lại một lần).

`storyLint` (cảnh báo, không chặn; ghi vào `job.scriptIssues` có sẵn):

- Câu đầu nhịp 1 quá 14 tiếng; nhịp 1 không phải `hook` hoặc `dread` dưới 2.
- Trên 2 nhịp có vai `reveal` hoặc `sting`.
- Mức căng cao nhất không nằm trong một phần ba cuối.
- Một nhịp quá 2 câu hoặc quá 35 tiếng.
- Tổng số tiếng ngoài `TALE_WORDS` (mục 7) quá 10%.
- Dưới một nửa số nhịp có `wrong` hoặc `change`.
- Nhịp cuối không phải `close`, hoặc quá 2 câu.
- Thiếu `monster`; `mode: "original"` mà lời đọc không có tên nguồn nào của hồ sơ.
- Có từ trong danh sách ghê tởm `GROSS_WORDS` (danh sách ngắn, do Sonnet đề xuất, CEO xem ở điểm dừng giai đoạn 1).

### 6.2. Luật an toàn nội dung (`SAFETY_RULE`, cũng có ở prompt bảng phân cảnh và prompt vẽ)

- Bạo lực xảy ra ngoài khung hình, hoặc qua bóng, tiếng, phản ứng. Không tả chi tiết thương tích.
- Không vẽ trẻ em bị hại. Truyện gốc có nhân vật trẻ em thì trên hình các em luôn an toàn; mối nguy thể hiện qua đồ vật và bóng.
- Không nội dung tình dục. Dị bản gốc có chi tiết đó thì bỏ hoặc nói tránh trong một câu.
- Không mô tả cách tự hại.
- Không người thật, không thương hiệu, không tạo hình nhân vật của phim hay hãng nào (đặc biệt là Disney).
- Không khẳng định ma quỷ có thật, không khuyên cúng bái. Phần mô tả đăng bài ghi rõ là truyện hư cấu hoặc truyện kể lại.
- Kể bằng lời mới; không chép nguyên văn một bản in còn bản quyền (kể cả bản sưu tầm của tác giả mất chưa đủ 50 năm).
- Chữ "bản gốc" chỉ dùng trong tiêu đề và lời đọc khi có nguồn.

### 6.3. Bảng phân cảnh: cỡ cảnh, góc, chuyển động máy

Prompt `TALE BOARD:` đưa cho Claude ba bảng này kèm tác dụng của từng lựa chọn, để mỗi lựa chọn có lý do.

Cỡ cảnh: `ELS` người nhỏ giữa cảnh lớn, cô độc · `LS` thấy người và nơi chốn · `FS` cả người · `MS` nửa người, trung tính · `MCU` ngực trở lên · `CU` gương mặt, phản ứng · `ECU` một con mắt, một bàn tay · `INSERT` một đồ vật.

Góc (ghi vào yêu cầu vẽ, vì tranh phải được vẽ từ góc đó): `eye` ngang tầm, bình thường · `high` nhìn xuống, nhân vật yếu thế · `low` nhìn lên, kẻ đe doạ · `bird` thẳng từ trên, số phận · `worm` sát đất, bị đè nén · `dutch` nghiêng, bất an · `ots` qua vai · `pov` mắt nhân vật.

Chuyển động máy (`remotion/taleCamera.ts`, `cameraAt(move, p, params)` với `p` từ 0 đến 1):

| `move` | Hình | Số mặc định |
|---|---|---|
| `creep_in` | Đẩy rất chậm vào điểm `focus` | zoom 1,00 → 1,08, easing sin vào-ra |
| `pull_back` | Lùi ra, lộ thứ đứng quanh | zoom 1,25 → 1,00, easing ra |
| `drift` | Trôi ngang hoặc dọc | lệch 4% bề rộng khung |
| `tilt_dutch` | Nghiêng dần | xoay 0° → 4°, zoom 1,06 để che góc |
| `peek` | Nhìn qua vật che tiền cảnh (tranh phải có `occluder`) | trôi ngang 3%, lớp che hệ số 1,6 |
| `tremble` | Rung tay | nhiễu tần số thấp ±0,4% và ±0,3° |
| `static_one` | Cả khung đứng yên, một thứ đổi (tranh phải có `change`, cảnh quay phải có `swap`) | chỉ còn hạt phim |
| `dolly_zoom` | Nhân vật to lên trong khi nền lùi ra | lớp nhân vật 1,00 → 1,12, lớp nền 1,15 → 1,00, trong 1,5–3 giây |
| `snap_in` | Giật vào | zoom 1,00 → 1,30 trong 0,15 giây rồi giữ |
| `hold` | Giữ yên, chỉ có không khí | — |

Hệ số trôi của các lớp: nền 0,35 · giữa 0,7 · nhân vật 1,0 · vật che 1,6. Lớp nền vẽ ở tỉ lệ gốc 1,08 để khi trôi không lộ mép.

### 6.4. Nhịp cắt

- Mức căng 0–2: cảnh quay 4–8 giây. Mức 3–4: 2,5–5 giây.
- Cảnh quay ngay trước cú lộ dài nhất trong 4 cảnh quay gần nó, ít nhất 5 giây.
- Cú lộ: 2–3 cảnh quay 0,3–0,8 giây, có thể vào bằng khung đen 0,25–0,5 giây (`cut: "black"`).
- Sau cú lộ: một cảnh quay tĩnh 4–6 giây.
- Cắt đặt ở chỗ ngắt câu (±0,3 giây) hoặc trong quãng lặng.

`boardLint` có hai mức. Lỗi cứng (hỏi lại Claude, tối đa `BOARD_TRIES` lần): JSON sai, cảnh quay trỏ tới tranh không có, nhịp không có cảnh quay nào, vượt `MAX_PLATES` hoặc `MAX_CHANGES`, `static_one` thiếu `swap`, `peek` thiếu `occluder`, `swap.at` nằm ngoài cảnh quay hoặc sớm hơn 0,4 giây sau đầu cảnh. Cảnh báo (ghi nhật ký và hiện ở màn duyệt tranh): 5 cảnh quay liền cùng cỡ cảnh; 5 cảnh quay liền dài bằng nhau trong ±15%; cảnh quay dưới 1 giây nằm ngoài nhịp `reveal`/`sting`; quá 3 cảnh quay dưới 1 giây liền nhau; trên một `dolly_zoom`; `snap_in` ngoài nhịp `reveal`/`sting`; `tremble` chiếm quá 20% thời lượng; cú lộ không có cảnh quay dài đứng trước.

`normalizeBoard` sửa những thứ code tự sửa được: xếp cảnh quay theo `from`, kéo `from` của cảnh sau khít `to` của cảnh trước, cảnh đầu bắt đầu ở 0, cảnh cuối kết thúc ở hết đuôi phim, kẹp độ dài cảnh quay vào 0,3–9 giây, kẹp zoom vào 1,0–1,35.

### 6.5. Âm thanh

- Bốn lớp: giọng, rền (`drone`), tiếng động (`foley`, gồm tiếng nền và tiếng điểm), tiếng nhấn (`accents`: tiếng dâng, cú nhấn, tim đập).
- Tiếng rền to nhỏ theo đường mức căng (nội suy từ `dread` của các nhịp tại giây bắt đầu nhịp, làm mượt 1,5 giây).
- Tiếng dâng kết thúc đúng giây của cú nhấn hoặc của `swap`.
- Im lặng là nhạc cụ: 0,6–1,2 giây trước mỗi nhịp `reveal`, mọi lớp trừ giọng tắt hẳn.
- Tiếng theo khoảng cách: gần thì khô và rõ; xa thì bớt cao tần và có vang; sau vách thì lọc thông thấp.
- Dưới giọng không quá hai lớp tiếng động cùng lúc ngoài tiếng rền.
- Cú nhấn không rơi lên một từ đang đọc; đặt sau khi từ kết thúc ít nhất 0,25 giây.
- Đuôi phim 3 giây sau từ cuối: tiếng rền tắt dần, không có cú nhấn.

Số ở mục 7.

### 6.6. Chữ đầu prompt

`TALE RESEARCH:` · `TALE RESEARCH CRITIQUE:` · `TALE RESEARCH REVISION:` · `TALE STORY:` · `TALE CRITIQUE:` · `TALE REVIEW:` · `TALE POLISH:` · `TALE BOARD:` · `TALE WATCH:` · `TALE LOOK:` (xem khung rời) · `TALE FIX:`. Câu trả lời duyệt và góp ý dùng lại dấu có sẵn: `AGREE: YES|NO`, `VERDICT: APPROVE|REJECT`, "PHẢI SỬA" / "GỢI Ý".

## 7. Số và ngưỡng

Các số dưới đây là **số khởi điểm**. Số nào có ghi phép thử thì chốt lại sau phép thử đó và sửa ngay trong bảng này.

| Hằng số | Giá trị | Chốt lại ở |
|---|---|---|
| `TALE_WORDS` | `60s`: 140–175 tiếng · `1-2m`: 200–300 tiếng | Giai đoạn 2 (đo trên giọng thật) |
| Số nhịp | `60s`: 8–12 · `1-2m`: 12–20 | Giai đoạn 1 |
| `MAX_PLATES` | `60s`: 10 · `1-2m`: 14 | T1 (thời gian mỗi tranh) |
| `MAX_CHANGES` | 4 | T1 (tỉ lệ sửa ảnh trôi) |
| `MAX_SHEETS` | 3 | — |
| `CHANGE_MAX_SHARE` | 35% diện tích khung khác nhau giữa A và B thì coi là trôi | T1 |
| `BOARD_TRIES` | 3 | — |
| `TALE_REVIEW_ROUNDS` | 2 | Giai đoạn 5 |
| Tranh vẽ lại mỗi vòng sửa | tối đa 2 | Giai đoạn 5 |
| Khung/giây | 24 | — |
| Đuôi phim | 3 giây (`OUTRO_SEC` của `styledFilm.ts`) | — |
| Phụ đề | `filmCues` + `safeZone("short")` có sẵn: dải 74–84% chiều cao; cỡ chữ từ 46 px trên khung rộng 1080 | Giai đoạn 3 |
| Mix cả phim | −14 LUFS ±1, đỉnh ≤ −1 dBTP | — |
| Rền dưới giọng | 16–22 LU (độ ồn ngắn hạn, cửa sổ 3 giây, khi giọng đang nói) | T4 |
| Tiếng nền dưới giọng | từ 20 LU; không cửa sổ nào gần hơn 12 LU | T4 |
| Tiếng điểm | RMS thấp hơn giọng 8–14 dB | T4 |
| Cú nhấn | độ ồn ngắn hạn tối đa bằng trung vị của giọng + 3 LU; tối đa 2 cú mỗi phim | T4 |
| Quãng lặng trước cú lộ | 0,6–1,2 giây, các lớp khác ≤ −60 dBFS | T4 |
| Rền trên loa điện thoại | dải 150–400 Hz không thấp hơn dải dưới 120 Hz quá 12 dB | T4 |
| Khung tối | trung vị `YAVG` cả phim ≥ 40 (thang 0–255); không quãng nào từ 2 giây có `YAVG` < 24, trừ khung đen đã khai và đuôi phim | Giai đoạn 3 |
| Chớp nháy | trong 1 giây bất kỳ không quá 3 lần độ sáng đổi chiều với biên độ ≥ 20 | — |
| Khung đen không khai | từ 0,6 giây | — |
| Nến chập chờn | biên độ ≤ 8% độ sáng, tần số dưới 3 Hz | — |

## 8. Giai đoạn 0: bốn phép thử (không sửa mã trong repo)

**Mục tiêu.** Trả lời bằng file xem, đọc và nghe được, cho đích 5–10 phút nhiều tập (D9): máy vẽ có vẽ được thể loại này không và một tập tốn bao nhiêu thời gian vẽ; nhân vật có giữ được hình qua các lần vẽ không; có cần tách lớp không (so với tranh phẳng) và cách nào; truyện viết theo luật mục 6.1 có lôi cuốn không; giọng nào dùng; âm thanh có nghe được trên loa điện thoại không. Kế hoạch từ giai đoạn 1 được viết lại theo kết quả này.

**Điểm quan trọng.**
- Mọi file thử nằm ở `~/tale-trial/` (ngoài repo). Không sửa file nào trong `src/`. Script thử được import mã của repo để gọi máy vẽ và giọng (`buildVideoDeps()` ở `src/config.ts`), chạy bằng `npx tsx` với thư mục làm việc là repo; script viết đuôi `.mts` (tsx báo lỗi `await` ở cấp ngoài cùng với đuôi `.ts`). Gọi máy vẽ bằng `deps.geminiWeb.draw(prompt, dir, baseName, refs, signal)` (`geminiWeb.ts`; `refs` là đường dẫn tuyệt đối của ảnh đính kèm). Lời gọi này không tự thử lại và không xoá logo, nên script ghi lại mọi lỗi thay vì thử lại. Không dựng `VideoService` trong script thử (nó dùng chung kho `data/video` với dashboard đang chạy).
- **Máy vẽ (CEO, 2026-12-13): Chrome đang mở của CEO**, `VIDEO_COLLAB_IMAGES=chrome` (mục "Vẽ ảnh" của [auto-video.md](auto-video.md)). Trước T1, CEO mở Chrome, đăng nhập gói Gemini Pro, bật cổng gỡ lỗi ở `chrome://inspect/#remote-debugging`. Máy vẽ mở tab riêng cho mỗi tranh và đóng tab đó khi xong; không đóng tab nào khác của CEO. iPhone (`VIDEO_COLLAB_IMAGES=iphone`) chỉ còn là dự phòng.
- Mọi lời gọi máy vẽ đi qua `deps.geminiWeb`; không điều khiển gemini.google.com bằng đường nào khác (công cụ chrome-devtools của phiên trò chuyện không dùng trong script).
- **Model vẽ: Nano Banana 3** (CEO chọn). Máy vẽ không chọn được model ảnh: nó chọn chế độ trò chuyện theo `GEMINI_WEB_MODEL` (dạng `gemini-<số>-<tên>-low|medium|high`) rồi bấm "Tạo hình ảnh"; trang không ghi tên model ảnh. Ghi chế độ đã dùng vào mục 19.
- Hạn mức: gói Pro không có số ảnh cố định (hạn mức tính toán gấp 4 lần gói miễn phí). Nếu trang báo hết hạn mức giữa chừng: dừng, ghi số lần đã vẽ, báo CEO; không thử lại liên tục.
- Máy vẽ chỉ vẽ một ảnh một lúc. Trước T1, hỏi CEO để chắc không có video nào đang chạy trên dashboard.
- Truyện mẫu: **Tấm Cám**. Ba cảnh thử, không có cảnh máu me:
  - (a) `ELS`, góc `high`: nhà tranh, hàng cau, giếng nước dưới trăng.
  - (b) `CU`, góc `eye`: Tấm cúi nhìn xuống giếng, mặt nước phản chiếu ánh đèn dầu. Trạng thái B: trong giếng có một con mắt mở nhìn lên.
  - (c) `MS`, góc `low`: dì ghẻ đứng ở ngưỡng cửa, bóng đổ dài vào trong nhà.
- Câu tả phong cách khởi điểm của hai bộ hình (Sonnet được chỉnh trong lúc thử, ghi bản cuối vào mục 19):
  - `shadow` (rối bóng cắt giấy): "Tranh rối bóng cắt giấy. Mọi nhân vật và đồ vật là bóng đen đặc, mép cắt sắc, đặt trước nền giấy dó được chiếu sáng từ phía sau. Nền chuyển từ vàng đất ở giữa sang nâu sẫm ở mép. Nhiều lớp giấy chồng nhau tạo chiều sâu, lớp xa nhạt hơn. Chi tiết khoét thủng cho ánh sáng lọt qua: mắt, hoa văn áo, kẽ lá. Một màu nhấn đỏ son duy nhất cho một vật trong tranh. Khung dọc 9:16."
  - `ink` (khắc mực đen): "Tranh khắc gỗ đen trắng như minh hoạ sách cổ. Nét gạch chéo dày tạo bóng, tương phản mạnh, giấy ngà cũ. Ánh sáng từ một nguồn duy nhất. Một màu nhấn đỏ son duy nhất cho một vật trong tranh. Người mặc trang phục Việt xưa. Khung dọc 9:16."

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 0.1 | Quét công cụ. Clone `ZhengPeng7/BiRefNet` và `DepthAnything/Depth-Anything-V2` vào thư mục tạm của phiên, chạy `skillevaluator tier1 <thư-mục> --no-llm` cho từng repo. Đọc `LICENSE`, README và thẻ model: ghi giấy phép của **mã** và của **trọng số** từng bản | Báo CEO kết quả quét và giấy phép. **Chờ CEO đồng ý** rồi mới cài. Nếu trọng số bản Small của Depth Anything V2 không cho dùng thương mại: dừng, báo CEO, chỉ thử cách A ở T2 |
| 0.2 | T1, tranh, vẽ bằng máy vẽ `chrome` (xem "Điểm quan trọng"). Trước lần vẽ đầu, hỏi CEO đã mở Chrome, bật cổng gỡ lỗi và đặt `GEMINI_WEB_MODEL` chưa; **chờ CEO trả lời**. Với mỗi bộ hình vẽ 7 lần: tờ nhân vật Tấm; ba cảnh (a)(b)(c), cảnh (b) có đính tờ nhân vật; trạng thái B của (b) có đính tranh (b); cảnh (d) `MS`, góc `eye`, Tấm ngồi bên bếp lửa, vẽ hai lần ở **cuộc trò chuyện mới** của máy vẽ: (d1) chỉ đính tờ nhân vật, (d2) chỉ đính tranh (b). Tổng 14 lần vẽ | Có 14 file ở `~/tale-trial/t1/`. Ghi chế độ app đang hiện ở bộ chọn và cỡ ảnh nhận về. Ghi cho từng lần: số giây, số ảnh đính kèm, có bị từ chối không, có báo hạn mức không, có chữ hoặc logo lạ không. Tính phần diện tích khác nhau giữa (b) và bản B (ghi cả ngưỡng chênh lệch điểm ảnh đã dùng). Tính thời gian vẽ ước lượng cho một tập 5 phút: giây trung bình mỗi tranh × 30 tranh |
| 0.3 | T2, tách lớp và máy quay, làm cho bộ hình ít bị từ chối hơn ở T1 (bằng nhau thì `shadow`). Viết `~/tale-trial/layers.py` (uv script). Ba biến thể: **phẳng** (không tách lớp, cả tranh là một lớp); **cách A** (cắt nhân vật bằng BiRefNet, hai lớp, lấp nền sau nhân vật bằng `deps.imageFix.inpaint` với hộp bao nhân vật chia thành các hộp không quá 512 px một cạnh, theo bẫy 15); **cách B** (bản đồ độ sâu, chia ba lớp theo ngưỡng, lấp lỗ của từng lớp xa cũng bằng hộp như trên). Mỗi biến thể dựng hai clip 6 giây, 1080×1920, 24 khung/giây: cảnh (b) với `creep_in`, cảnh (c) với `pull_back`, lớp trôi theo hệ số mục 6.3. Thêm một clip phẳng cắt cận 2 lần vào cảnh (c) (cùng một tranh dùng làm cảnh rộng rồi cảnh cận). Dựng bằng Python (PIL + ffmpeg), chưa cần Remotion | Có 7 clip ở `~/tale-trial/t2/` (3 biến thể × 2 cảnh, cộng 1 clip cắt cận), tên file ghi rõ biến thể. Ghi thời gian tách lớp mỗi tranh và bộ nhớ đỉnh của từng cách |
| 0.4 | T2b, trạng thái B. Gộp B vào A: mặt nạ là vùng khác nhau giữa hai ảnh (ngưỡng, nở, làm mềm mép), ảnh dùng = A ngoài mặt nạ và B trong mặt nạ. Dựng clip `static_one` 5 giây đổi A sang B ở giây 3 | Có clip ở `~/tale-trial/t2/swap-*.mp4`. Ghi ngưỡng, độ nở, độ mềm mép đã dùng. Trên hai khung PNG xuất trước khi nén (một khung trước, một khung sau lúc đổi), mọi điểm ảnh ngoài mặt nạ bằng nhau |
| 0.5 | T3, truyện và giọng. Sonnet viết một truyện Tấm Cám dị bản dài khoảng 60 giây đọc (140–175 tiếng) theo luật mục 6.1 và 6.2, một lượt, không qua vòng bàn, lưu `~/tale-trial/story.md`. Đọc 20 giây đầu của truyện bằng giọng mặc định của kênh ở ba thiết lập: (1) tốc độ 1,0, cao độ 0; (2) tốc độ 0,92, cao độ −1; (3) tốc độ 0,88, cao độ −2. Dùng `tts.synthesize` rồi `applyFx` trên file thử; **không** gọi `setVoiceFx` và không lưu thiết lập nào vào giọng (thiết lập lưu theo tên giọng và sẽ đổi giọng của ba kiểu dựng cũ) | `~/tale-trial/story.md` và ba file ở `~/tale-trial/t3/` |
| 0.6 | T4, âm thanh. Viết `~/tale-trial/sound.py`: lấy giọng của T3, thêm tiếng rền theo một đường mức căng 2 → 4, tiếng dâng 3 giây, quãng lặng 0,8 giây, một cú nhấn, hai tiếng động (cửa kẹt, nước nhỏ giọt; lấy từ `data/video/sfx/` hoặc tổng hợp). Phần đặt tiếng, hạ dưới giọng và ghi lớp dùng các hàm của `mixKit.py` (`spoken_mask`, `duck`, `place`, `write_stems`, `write_mix`) qua một bản chép đặt ở `~/tale-trial/`; không sửa bản trong repo. Trộn theo số ở mục 7, xuất bốn lớp và bản trộn. Đo bằng đường đo của repo: `gap_lu` của `mixKit.py`, `measureMix` và `shortTermLoudness` của `music.ts` (ffmpeg); không dùng pyloudnorm, để số CEO chốt bằng tai mang được sang pipeline. Xuất thêm `mix-loudnorm.wav` là bản trộn đi qua `loudnorm` của `clipTools.ts` để so quãng lặng và cú nhấn (bẫy 4) | `~/tale-trial/t4/mix.wav`, `mix-loudnorm.wav` và bốn lớp. In LUFS, đỉnh, khoảng cách từng lớp tới giọng, và mức của quãng lặng ở hai bản trộn |
| 0.7 | Clip tổng. Với mỗi biến thể của T2 (phẳng, A, B), ghép clip cảnh (b) với giọng và âm thanh thành `~/tale-trial/trial-<biến thể>.mp4` dài 20–30 giây, có phụ đề (ffmpeg, file `.srt` viết tay từ truyện) | Có ba file `trial-*.mp4` |

**DỪNG.** Sonnet báo kết quả, điền mục 19 và chờ. Việc của CEO ở điểm dừng này: đọc `story.md`, xem 7 clip T2 và ba clip tổng trên điện thoại, nghe T3 và T4 trên loa điện thoại và tai nghe.

**Ngưỡng đi tiếp hay dừng** (số khởi điểm do người viết kế hoạch đề xuất, CEO sửa được). Dừng và báo CEO, không sang giai đoạn 1, nếu gặp một trong ba:
- Từ 5 trong 14 lần vẽ của T1 bị máy vẽ từ chối (trên một phần ba), sau khi đã viết lại yêu cầu một lần theo hướng bóng và đồ vật.
- Thời gian vẽ ước lượng cho một tập 5 phút vượt 120 phút. Khi đó CEO chọn: ít tranh hơn mỗi phút, máy vẽ thứ hai, hay tập ngắn hơn.
- CEO thấy Tấm ở cả (d1) lẫn (d2) không còn là nhân vật của tranh (b). Loạt phim nối tập cần nhân vật giữ hình qua các phiên vẽ; không cách nào giữ được thì phải đổi cách làm nhân vật trước khi đi tiếp.

**CEO chốt:** (1) giữ cả hai bộ hình, bỏ một hay đổi câu tả; (2) tranh phẳng, tách lớp cách A hay cách B; (3) giữ nhân vật bằng tờ nhân vật (d1) hay bằng đính tranh trước (d2); (4) trạng thái B có dùng được không, và `MAX_CHANGES`, `CHANGE_MAX_SHARE`; (5) truyện thử có lôi cuốn không, và góp ý về luật truyện; (6) giọng và thiết lập giọng; nếu thiết lập khác mặc định thì lưu trên một giọng tên riêng chỉ phim kể chuyện dùng, không đổi giọng chung; (7) các số âm thanh ở mục 7; (8) khung của bản 5–10 phút (9:16 hay 16:9), độ dài mỗi tập và số tranh mỗi phút (`MAX_PLATES`); (9) bản đầu chỉ làm cách kể "kể lại" hay cả "bản gốc ít người biết"; (10) bản đầu có vòng Gemini xem phim không; (11) con số của thước đo giữ chân ở mục 0; (12) làm tiếp hay dừng.

Sonnet ghi các lựa chọn vào mục 1 (thêm dòng D11 trở đi) và sửa mục 7. Sau đó **người viết kế hoạch** sửa mục 4–7 và 9–14 theo các lựa chọn này và theo báo cáo soát EGM, rồi CEO mới giao giai đoạn 1.

## 9. Giai đoạn 1: khung và truyện (tới màn duyệt kịch bản)

**Mục tiêu.** Tạo được một phim kể chuyện trên dashboard và nhận về một truyện đã qua bàn bạc ở màn duyệt kịch bản.

**Điểm quan trọng.**
- Cả kiểu dựng nằm sau công tắc `VIDEO_TALE=on` cho tới hết giai đoạn 6. Không có biến này thì thẻ "Phim kể chuyện" không hiện và `createTale` từ chối.
- Chỉ nhận `genre: "fairy"`, `format: "short"`, `duration: "60s" | "1-2m"`, tiếng Việt. Giá trị khác ném `UserError` có câu giải thích.
- Luật truyện có ở đủ bốn prompt qua `taleRules(job)`.
- Ghi nguồn ý: giai đoạn này dùng ý của repo nào ở mục 18 thì thêm repo đó vào `src/dashboard/public/github-sources.json` (mục "Lấy ý", trường `ideas`, `files` trỏ file đã có) và [external-repos.md](external-repos.md) ngay trong giai đoạn này. Các giai đoạn sau làm tương tự.

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 1.1 | Kiểu: `Engine` thêm `"tale"` và `FLOW.tale` (mục 4.1) ở `eta.ts`; `Niche` thêm `"tale"`; `CATEGORY.tale = "24"` ở `publish.ts`; viết `tale/types.ts`; `JobWithSource.tale` | `npx tsc -p . --noEmit` sạch |
| 1.2 | `tale/packs.ts`: `TALE_PACKS` với các bộ hình CEO giữ ở giai đoạn 0. Mỗi bộ: `id`, `name` (tiếng Việt), `look` (câu tả cho máy vẽ), `grain`, `vignette`, `font` (một file trong `data/video/fonts/` có dấu tiếng Việt), `sound: { root, color }`, `layers: "matte" \| "depth"` | Test: mỗi bộ có đủ trường, `look` không chứa từ phủ định ("không", "tránh", "no ", "without") |
| 1.3 | `tale/story.ts`: hằng luật mục 6.1 và 6.2, `taleRules`, `taleResearchPrompt`, `taleResearchCritiquePrompt`, `taleStoryPrompt`, `taleCritiquePrompt` (tiếng Việt, cho Muse), `taleReviewPrompt`, `talePolishPrompt`, `parseStory`, `storyLint`, `TALE_WORDS`. Prompt viết nhận: chủ đề, ghi chú của CEO, hồ sơ truyện, bộ hình (để `visual` tả thứ vẽ được trong bộ đó), độ dài, kịch bản cũ và góp ý nếu là viết lại | Test: bốn prompt truyện chứa đủ tên luật; `parseStory` nhận JSON mẫu và từ chối nhịp thiếu `visual`; mỗi dấu hiệu của `storyLint` có một ca đỏ và một ca xanh |
| 1.4 | `tale/debate.ts`: `taleResearch(job, ctx)` và `storyDebate(job, brief, ctx, previous?, priorNotes?)`. Chép cấu trúc vòng lặp của `researchDebate` và `scriptDebate` (số vòng `ctx.rounds`, Claude duyệt tối đa 3 lần, ghi chú của Claude được giữ khi Gemini trả lời Muse), thay prompt. Thêm `export` cho `ask`, `askJson` ở `collab.ts` | Test với agent giả: Muse không đồng ý một vòng rồi đồng ý; Claude từ chối một lần rồi duyệt; kết quả có `agreed`, `approved` |
| 1.5 | `tale/run.ts`: `researchTale(host, job, signal)` và `writeTale(host, job, signal)` (bàn truyện, rồi `TALE POLISH:` một lượt, rồi `storyLint`, rồi sang `script_review`). `service.ts`: nhánh `tale` ở đầu `research()` và `write()` gọi hai hàm này; `createTale(input)`; `taleReady()`; `decideScript` chạy được với phim kể chuyện (đọc hàm trước, chỉ thêm nhánh nếu cần). Yêu cầu viết lại của CEO đi vào `job.feedback` như các kiểu khác | Test luồng: tạo phim, chạy tới `script_review`, `job.script.scenes.length === job.tale.beats.length`; "viết lại" quay về `writing` và prompt có góp ý |
| 1.6 | `capabilities.ts`: `tale` = đủ Claude, Gemini, Muse, máy vẽ (`deps.geminiWeb`), `deps.imageFix`, và `VIDEO_TALE === "on"`. `modelMap.ts`: các dòng model của kiểu mới | Test capabilities |
| 1.7 | `server.ts`: `POST /api/video/tale` gọi `createTale`; `GET /api/video/tale/packs` trả `TALE_PACKS` (id, tên, mô tả ngắn) | Test route theo khuôn test route hiện có |
| 1.8 | `video.js`: thẻ thứ tư "Phim kể chuyện" trong `#vid-engine-pick` (kèm `<option value="tale">` ở ô `select` ẩn), có nhãn nhóm "Kể chuyện" tách khỏi ba thẻ giải thích. Khi chọn: `syncVideoEngine` ẩn các ô chỉ của video giải thích (đối tượng, kiểu mở đầu, nguồn nhạc, sơ đồ, clip, phong cách, ảnh thật, tự duyệt) và hiện: ô "Truyện hoặc ý tưởng" (ví dụ "Tấm Cám, đoạn kết ít người kể"), "Cách kể" (bản gốc ít người biết · kể lại), "Bộ hình", độ dài (60 giây · 1–2 phút), giọng, ghi chú. Màn duyệt kịch bản (`reviewScriptView`): mỗi nhịp hiện vai, mức căng, chi tiết sai, thay đổi, quãng lặng, tiếng; phía trên hiện câu tóm (`logline`), luật của cái đáng sợ và cảnh báo của `storyLint` | `node --check src/dashboard/public/video.js`; một ảnh chụp màn duyệt kịch bản |
| 1.9 | Chạy thật với `VIDEO_TALE=on`: hai truyện (một "bản gốc ít người biết", một "kể lại") tới màn duyệt kịch bản | Ghi vào mục 19: số vòng bàn, thời gian, số tiếng, cảnh báo |

Lệnh kiểm của giai đoạn: `npx tsc -p . --noEmit` · `npx vitest run test/tale.test.ts test/taleFlow.test.ts test/video.test.ts` · `node --check src/dashboard/public/video.js`.

**DỪNG. CEO đọc hai truyện thật** và góp ý về luật truyện. Sonnet sửa luật theo góp ý rồi mới sang giai đoạn 2.

## 10. Giai đoạn 2: giọng, bảng phân cảnh, tranh (tới màn duyệt tranh)

**Mục tiêu.** Từ truyện đã duyệt ra: giọng đọc có mốc giây, bảng phân cảnh hợp lệ, tờ nhân vật, tranh nền và trạng thái B, rồi dừng ở màn duyệt tranh.

**Điểm quan trọng.**
- Thứ tự trong `produceTale`: giọng → `narration.json` → bảng phân cảnh → tờ nhân vật → tranh nền theo thứ tự xuất hiện → trạng thái B. Mỗi phần có khoá băm đầu vào; Chạy lại không làm lại phần đã xong.
- Claude viết bảng phân cảnh không có công cụ, nhận một trang tóm tắt (từng nhịp với giây đầu, giây cuối, quãng lặng, lời đọc, hình, mức căng, chi tiết sai, thay đổi, tiếng) và mốc giây của từng từ ở các nhịp `reveal`/`sting`.
- Thiết lập giọng (tốc độ, cao độ) là thiết lập của giọng ở trình quản lý giọng có sẵn, theo lựa chọn T3 của CEO. Không thêm mã cho việc này.
- Một tranh lỗi sau số lần thử của máy vẽ thì ghi `plates[id].error`, các tranh khác vẽ tiếp; lỗi thiết bị thì dừng cả bước (bẫy 7).

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 2.1 | Giọng: mỗi nhịp một lần `host.voiceScene`; nhánh `tale` trong `beatPauses`; ghi `tale/narration.json` (`seconds`, `beats`, `lines`, `words`, `cues` từ `filmCues`, đuôi phim 3 giây) và `subtitles_vi.srt` (`cuesSrt`); `tale.spans`, `tale.seconds` | Test: quãng lặng trước nhịp có trong mốc giây; cue không đè nhau |
| 2.2 | `tale/board.ts`: `boardPrompt`, `parseBoard`, `normalizeBoard`, `boardLint` (mục 6.3, 6.4), hằng số mục 7. `produceTale` hỏi Claude, lỗi cứng thì gửi lại kèm danh sách lỗi, tối đa `BOARD_TRIES`; hết lần thì video vào "Lỗi" với lý do. Ghi `tale/board.json`, `tale.board`, `tale.boardKey` | Test: mỗi lỗi cứng và mỗi cảnh báo có ca đỏ và ca xanh; `normalizeBoard` làm khít các cảnh quay |
| 2.3 | `tale/plates.ts`: `sheetPrompt(pack, castItem)` (ba ô trên nền trơn), `platePrompt(pack, plate, format)` (câu tả bộ hình + nội dung + cỡ cảnh + góc + nguồn sáng + ngoại hình nhân vật chép từ `cast`), `changePrompt(plate)` ("giữ nguyên mọi thứ, chỉ đổi: …"). Mọi câu khẳng định. Khoá của tờ, tranh, bản B | Test: prompt chứa câu tả bộ hình và ngoại hình nhân vật; không có từ phủ định ngoài phần "chỉ đổi" |
| 2.4 | Vẽ: tờ nhân vật cho nhân vật có mặt từ 2 tranh trở lên (tối đa `MAX_SHEETS`); tranh nền đính tờ của nhân vật trong tranh; bản B đính tranh A. Gọi `host.drawPicture`. Có `deps.textCheck` thì dò chữ lạ, dính chữ thì vẽ lại một lần | Test với máy vẽ giả (ghi PNG nhỏ): đúng số lần vẽ, đúng ảnh đính kèm, Chạy lại không vẽ lại tranh đã có |
| 2.5 | Trạng thái B: `mergeChange` (lệnh của `layers_worker.py`, mang từ T2b) tạo ảnh B đã gộp và trả phần diện tích khác nhau. Trên `CHANGE_MAX_SHARE` thì vẽ lại B một lần; vẫn trôi thì bỏ `change` của tranh đó và `swap` của các cảnh quay dùng nó, ghi nhật ký | Test: ba nhánh (gộp được, vẽ lại rồi được, bỏ) |
| 2.6 | `image_review`: nhánh `tale` trong `decideImages` (`approve` sang `editing`; `redo` nhận danh sách mã tranh kèm ghi chú, ghi `plates[id].redo`, về `producing`, chỉ vẽ lại tranh đó; `reject` dừng). `video.js`: `taleImageReview(job)` gồm tờ nhân vật, lưới tranh nền (nút đổi A/B), dưới mỗi tranh là các cảnh quay dùng nó (giây, cỡ cảnh, chuyển động), ô ghi chú vẽ lại, cảnh báo của `boardLint` | Test luồng tới `image_review` và nhánh `redo`; `node --check` |
| 2.7 | Chạy thật một phim tới màn duyệt tranh | Ghi mục 19: giây mỗi tranh, số lần bị từ chối, số bản B bị trôi, số tiếng so với `TALE_WORDS`, độ dài giọng |

Lệnh kiểm: như giai đoạn 1.

**DỪNG. CEO xem tranh của một phim thật**, chốt lại `TALE_WORDS`, `MAX_PLATES`, `MAX_CHANGES`.

## 11. Giai đoạn 3: tách lớp và dựng hình (phim đầu tiên, tiếng chỉ có giọng)

**Mục tiêu.** Ra file phim xem được: tranh tách lớp, máy quay ảo, không khí, phụ đề, giọng đọc. Chưa có âm thanh thiết kế.

**Điểm quan trọng.**
- Cách tách lớp theo lựa chọn T2 của CEO, ghi ở trường `layers` của bộ hình.
- Trạng thái B có bộ lớp riêng, tách từ ảnh B đã gộp bằng cùng mặt nạ của A, để lúc đổi A sang B các lớp không nhảy.
- Mọi thứ trong composition phải tất định theo số khung: dùng `random(seed)` của Remotion, không dùng `Math.random()` hay đồng hồ.
- Hạt phim nằm trong không gian màn hình và mờ (bài học cũ: hạt phóng theo zoom làm file nặng gấp ba). Báo dung lượng theo MB/phút, không độn.
- Mã của composition nằm trực tiếp trong `remotion/` (bẫy 3).

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 3.1 | `imagefix_worker.py` thêm lệnh `fill IN MASK OUT` (LaMa với mặt nạ bất kỳ, dùng `lama_patch` có sẵn); `ImageFix.fill()` ở `imageFix.ts`, bọc `heavy` ở `config.ts` | Chạy tay một ảnh và một mặt nạ ra ảnh đã lấp; test `imageFix` hiện có vẫn qua |
| 3.2 | `tale/layers_worker.py` (uv script, phụ thuộc ghim phiên bản, chế độ `serve` nhận từng dòng JSON như `imagefix_worker.py`): lệnh `matte` (mặt nạ nhân vật), `depth` (bản đồ độ sâu, chỉ khi dùng cách B), `merge-change`, `assets` (tạo `fog.png`, `grain.png` lát liền mép). `tale/layers.ts`: `TaleLayers` với `split(plate, outDir, method)` trả danh sách lớp và `mergeChange(a, b, out)`. `config.ts`: `taleLayers` trong `VideoDeps`, bọc `heavy`. Ưu tiên cách nạp model không cần `trust_remote_code`; nếu buộc phải dùng thì ghim `revision` bằng mã commit đã quét ở bước 0.1 | Chạy tay trên tranh T1 ra đúng các lớp như T2. Test `layers.ts` với worker giả |
| 3.3 | `editTale` (bước `editing`, phần hình): tách lớp mọi tranh và bản B (khoá theo file tranh + cách tách), phóng nét tranh nào có cảnh quay zoom trên 1,3 (`imageFix.upscale`), chép `assets/` | Test: Chạy lại không tách lại tranh đã có lớp |
| 3.4 | `remotion/taleCamera.ts`: `cameraAt(move, p, params)` trả `{ x, y, zoom, roll }` và `planeTransform(cam, factor)`; riêng `dolly_zoom` trả tỉ lệ theo từng lớp | Test: giá trị đầu và cuối đúng bảng mục 6.3; `creep_in` tăng đều; zoom không vượt 1,35; lớp gần dịch nhiều hơn lớp xa |
| 3.5 | `remotion/Tale.tsx` + `remotion/taleAtmos.tsx`: composition `Tale` nhận `TaleRenderInput` (khung, 24 khung/giây, tổng giây, cảnh quay đã gắn file lớp, cue phụ đề, thẻ tên truyện, thông số bộ hình). Vẽ: các lớp theo máy quay; đổi A sang B (`cut` hoặc `fade` 0,3 giây); khung đen của `cut: "black"`; không khí (sương, bụi, mưa, nến, tàn lửa); hạt phim; viền tối; phụ đề trong vùng an toàn; đuôi phim giữ cảnh quay cuối. Đăng ký `<Composition id="Tale">` trong `Root` của `Video.tsx` | `npx tsc` sạch; dựng thử 10 giây bằng dữ liệu T1 |
| 3.6 | `render.ts`: `Renderer` thêm hai hàm tuỳ chọn `renderTale(jobDir, props, onProgress, signal, opts?)` (chọn composition `Tale`, `muted: true`, ghi `tale/picture.mp4`, CRF 18, bản nháp như `render`) và `stillTale(jobDir, props, frame, out)` | Test với renderer giả có `renderTale` |
| 3.7 | `tale/run.ts`: `buildTaleInput(board, plates, narration, pack)` (hàm thuần) và `renderTale(host, job, signal)`: dựng hình, ffmpeg ghép `picture.mp4` với tiếng (giai đoạn này là giọng đọc đệm tới hết đuôi phim) thành `tale-<khoá>.mp4`, đặt `job.output`. Ảnh bìa: khung của tranh `board.poster` (mặc định tranh của nhịp căng nhất, trạng thái A, không phụ đề) qua `stillTale`, gắn vào `job.thumbFrame` rồi theo đường vẽ ảnh bìa có sẵn. Nối `editing` → `rendering` → (tạm thời) `seo`/`final_review` trong `service.ts` | Test luồng với renderer giả tới `final_review`; `renderKey` không đổi thì Chạy lại không dựng lại |
| 3.8 | Chạy thật một phim 60 giây | Ghi mục 19: thời gian tách lớp, thời gian dựng, MB/phút, trung vị `YAVG` (đo tay bằng ffmpeg `signalstats`) |

Lệnh kiểm: như giai đoạn 1, thêm `npx vitest run test/videoTools.test.ts`.

**DỪNG. CEO xem phim đầu tiên trên điện thoại** (hình và giọng): máy quay, nhịp cắt, phụ đề, độ tối. Chốt cỡ chữ phụ đề và ngưỡng khung tối ở mục 7.

## 12. Giai đoạn 4: âm thanh

**Mục tiêu.** Phim có tiếng rền theo mức căng, tiếng dâng, cú nhấn, quãng lặng, tiếng động, trộn đúng số ở mục 7.

**Điểm quan trọng.**
- `sound_kit.py` tất định: cùng bảng tiếng và cùng hạt giống (mã video) cho ra cùng file.
- Chuẩn hoá bằng một hệ số khuếch đại tuyến tính tới −14 LUFS; chỉ hạn đỉnh khi đỉnh vượt −1 dBTP. Không dùng `loudnorm` kiểu động.
- Thiếu một tiếng động thì bỏ tiếng đó và ghi nhật ký, không làm hỏng phim.
- Tiếng động lấy qua `deps.sfx.find` (thư mục `data/video/sfx/` trước, rồi Openverse CC0). Mỗi tiếng dùng được ghi một dòng vào `tale/CREDITS` kèm giấy phép.

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 4.1 | `tale/sound.ts`: `soundSheet(board, beats, narration, pack)` (hàm thuần) suy ra `sound.json`: đường mức căng, quãng lặng trước mỗi nhịp `reveal`, cú nhấn tại `swap.at` của nhịp `reveal`/`sting` (dời ra sau từ đang đọc 0,25 giây), tiếng dâng kết thúc ở cú nhấn, tim đập khi mức căng từ 4, các cue `foley`/`bed` của bảng phân cảnh (tối đa hai lớp cùng lúc), đuôi phim | Test: từng quy tắc của mục 6.5 có một ca |
| 4.2 | `tale/sound_kit.py` (uv script: numpy, scipy, soundfile, pyloudnorm): tổng hợp rền (nốt gốc của bộ hình, thêm phần 150–400 Hz), tiếng dâng, cú nhấn, tim đập; đặt tiếng động theo khoảng cách và vị trí trái phải; hạ các lớp dưới giọng; trộn; chuẩn hoá; ghi bốn lớp, `mix.wav`, `sound-report.json`. Có lệnh `selftest` tự tạo giọng giả 10 giây và in số đo | `uv run --script src/integrations/video/tale/sound_kit.py selftest` in LUFS trong −14 ±1 và đỉnh ≤ −1 dBTP |
| 4.3 | `editTale` (phần tiếng): tìm tiếng động, chạy `sound_kit.py` qua `heavyLock`, ghi `tale.sound`, `tale/CREDITS`. `renderTale` ghép `mix.wav` thay cho giọng trần | Test với bộ chạy giả: khoá không đổi thì không trộn lại |
| 4.4 | `taleStemProblems(report)` trong `tale/sound.ts`: so từng lớp với giọng theo số mục 7 (dùng `shortTermLoudness` và `measureMix` có sẵn ở `music.ts`), trả danh sách lỗi dạng chữ | Test: mỗi ngưỡng một ca đỏ, một ca xanh |
| 4.5 | Màn xem video hiện LUFS và đỉnh của bản trộn như phim phong cách | `node --check`; ảnh chụp |
| 4.6 | Chạy thật: dựng lại phim của giai đoạn 3 với âm thanh | Ghi mục 19: số đo từng lớp |

**DỪNG. CEO nghe trên loa điện thoại và tai nghe**, chốt các số âm thanh.

## 13. Giai đoạn 5: máy đo, người xem, sửa bản dựng

**Mục tiêu.** Bản dựng được kiểm trước khi tới CEO, và CEO sửa được bản dựng bằng một câu ghi chú mà không viết lại truyện.

**Điểm quan trọng.**
- Sửa là sửa bảng phân cảnh rồi dựng lại. Không ai sửa mã của composition trong vòng này.
- Mỗi vòng sửa được vẽ lại tối đa 2 tranh, và chỉ cho ghi chú về hình hoặc lỗi vẽ. Ghi chú về nhịp, máy quay, tiếng thì sửa cảnh quay và cue.
- Ghi chú Claude bác có lý do được giữ ở `tale.review` và không nêu lại ở vòng sau.
- Gemini lỗi thường thì dùng phim như đã dựng (lỗi máy đo vẫn được sửa); mất đăng nhập `agy` thì video dừng ở "Lỗi", như phim phong cách.

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 5.1 | `tale/checks.ts`: hàm thuần đọc kết quả ffmpeg (`signalstats` cho `YAVG` từng khung, `blackdetect`) thành lỗi theo số mục 7: khung tối, chớp nháy, khung đen không khai; cộng `taleStemProblems` và `mixProblem`. `measureTale(host, job)` chạy ffmpeg và gắn mỗi lỗi vào cảnh quay đang chiếu | Test: mỗi máy đo đọc một mẫu kết quả ffmpeg thật chép vào test |
| 5.2 | `tale/review.ts`: `taleWatchPrompt` (Gemini xem cả phim có tiếng qua `deps.filmWatch.watch`, bản nén cạnh ngắn 720 px làm theo cách của `watchStyledFilm`): tiêu chí là cú lộ có đọc được không, hình có khớp lời không, nhịp, lỗi vẽ (tay, mặt, chữ lạ), tiếng che giọng, phụ đề, "tắt tiếng có hiểu không"; kèm danh sách cảnh quay có giây và ý định. Dự phòng `TALE LOOK:`: mỗi cảnh quay một khung, nhóm 6 ảnh qua `deps.strong`. `parseTaleWatch` | Test: đọc câu trả lời mẫu, xếp ghi chú vào cảnh quay |
| 5.3 | `taleFixPrompt(mode)` với `mode` là `watch`, `frames` hoặc `ceo`: Claude nhận bảng phân cảnh, ghi chú (có nhãn `[measured by code]` cho lỗi máy đo), trả `{ answers: [{ note, accept, why }], board }`. `polishTale`: đo → xem → sửa → `boardLint` → vẽ lại tranh đổi (giới hạn) → tách lớp lại tranh đổi → trộn lại tiếng → dựng lại; tối đa `TALE_REVIEW_ROUNDS`; vòng đã xong không làm lại khi Chạy lại | Test luồng với agent giả: một vòng có sửa, một ghi chú bị bác không quay lại, giới hạn vẽ lại |
| 5.4 | `decideFinal` với `revise_film` cho phim kể chuyện: ghi chú vào `tale.ceoFix`, về `polishing`, sửa ở chế độ `ceo` (làm hết yêu cầu), rồi đo và xem lại đúng một vòng; ghi chú chuyển sang `tale.filmNotes`. Gói SEO giữ nguyên, chỉ vẽ lại ảnh bìa | Test: `revise_film` không đổi truyện và giọng |
| 5.5 | `video.js`: khối "Xem và sửa" ở màn xem video: từng vòng, ghi chú, nguồn (máy đo, Gemini, CEO), câu trả lời của Claude; nút "Sửa bản dựng (giữ kịch bản và giọng)" | `node --check`; ảnh chụp |
| 5.6 | Chạy thật hai phim trọn luồng | Ghi mục 19: số lỗi vòng 1, số vòng, số tranh vẽ lại, tổng thời gian mỗi phim |

**DỪNG. CEO xem hai phim trọn vẹn**, thử "Sửa bản dựng" một lần.

## 14. Giai đoạn 6: xuất bản, dọn dữ liệu, tài liệu, bật mặc định

**Mục tiêu.** Phim kể chuyện đi hết đường tới đăng bài, và repo mô tả đúng kiểu dựng mới.

**Các bước.**

| Bước | Việc | Xong khi |
|---|---|---|
| 6.1 | `seo.ts`: khối luật của thể loại nối vào `seoPrompt` khi `engine === "tale"`: tiêu đề có chữ nêu thể loại ("truyện kinh dị", "cổ tích dị bản"…), không dùng chữ "cho bé"/"thiếu nhi", không "bản gốc" khi `mode` không phải `original`; mô tả mở bằng một dòng nêu đây là truyện hư cấu hoặc truyện kể lại, với `original` thì kèm nguồn. `seoChecks` thêm hai dòng kiểm tương ứng. `rightsChecks` nhánh `tale`: hình do Gemini vẽ theo yêu cầu của kênh; tiếng rền và tiếng nhấn do mã tổng hợp; tiếng động đọc từ `tale/CREDITS` (chỉ CC0 thì đạt). Thêm một dòng thông tin: video đăng với "không dành cho trẻ em" và nhãn nội dung tổng hợp (`publish.ts` đã đặt sẵn cả hai, không sửa `publish.ts`) | Test `seo` cho nhánh mới |
| 6.2 | `cleanup.ts`: với phim kể chuyện đã có `output` quá 3 ngày ở `stopped`/`approved`/`published`, xoá `tale/layers`, `tale/picture.mp4`, `tale/stems`, bản nén để xem. Giữ tranh, tờ nhân vật, bảng phân cảnh, giọng, `mix.wav`, bản cuối, ảnh bìa | `npx vitest run test/videoCleanup.test.ts` có ca mới |
| 6.3 | `eta.ts`: thời gian mặc định từng bước của `tale` lấy từ số đo mục 19. `jobDetail` trả bảng phân cảnh và vòng xem; `snapshot` chỉ gửi phần gọn (bẫy 11) | Test `eta`, test snapshot không chứa `board` |
| 6.4 | Tài liệu: mục "Phim kể chuyện" trong [auto-video.md](auto-video.md) (trạng thái hiện hành); dòng mới trong bảng "Muốn sửa X thì xem Y" và cây thư mục của `AGENTS.md`; công cụ đã cài và repo lấy ý vào [external-repos.md](external-repos.md) và `github-sources.json`; sơ đồ luồng mới theo [flow-diagrams.md](flow-diagrams.md); các biến môi trường mới vào README và `.env.example` | `npx vitest run test/githubSources.test.ts` |
| 6.5 | Công tắc: hỏi CEO có đổi mặc định thành bật (tắt bằng `VIDEO_TALE=off`) không | CEO trả lời; làm theo |
| 6.6 | Trước khi commit: `npx tsc -p . --noEmit` và cả bộ `npx vitest run` (ngoài sandbox). Chỉ commit khi CEO bảo | Cả bộ qua |

**DỪNG. CEO duyệt, bảo commit.** Chuyển dòng 30 của `PLAN.md` sang "Đã xong gần đây" khi CEO xác nhận.

## 15. Giai đoạn 7: mở rộng (mỗi mục chỉ làm khi CEO bảo, mỗi mục một kế hoạch ngắn riêng)

| Mục | Việc | Cần trước |
|---|---|---|
| 7a | Clip Muse cho 1–2 cảnh đinh mỗi phim (ảnh bắt đầu là tranh nền; yêu cầu clip theo ý "mỗi cảnh quay một thay đổi, có mốc giây") | Thử 10 yêu cầu, đếm số lần Muse từ chối |
| 7b | Thể loại kinh dị (hư cấu, ma dân gian Việt) và huyền bí (có thật, bắt buộc nguồn, lời đọc nêu tên nguồn) | Bộ luật riêng cho từng thể loại; CEO đọc hai truyện thử |
| 7c | (D9 đã đưa độ dài 5–10 phút và nối tập thành đích chính; mục này chỉ còn phần khung ngang 16:9 nếu CEO chọn 9:16 ở giai đoạn 0) Khung ngang 16:9, có chương | Số đo thời gian vẽ; có thể cần máy vẽ thứ hai |
| 7d | Thêm bộ hình: sách tranh màu nước u tối, tranh dân gian Việt biến thể | Thử như T1 |
| 7e | Tiếng Anh | Bọc prompt bằng `withLanguage`; giọng tiếng Anh |
| 7f | Bài học cho phim kể chuyện (theo cách của phim phong cách) | Đủ 5 phim đã duyệt |
| 7g | Giọng thoại nhân vật có tiếng vang phòng | Kết quả T3 |

## 16. Việc không được làm

- Không sửa hành vi của ba kiểu dựng cũ. Mọi thay đổi ở file dùng chung là thêm nhánh `tale` hoặc thêm `export`; test cũ phải qua nguyên vẹn.
- Không cài skill, plugin hay repo nào ngoài hai công cụ ở D5, và hai công cụ đó chỉ cài sau bước 0.1. Không dùng `-y` để bỏ qua cảnh báo. Không chạy mã trong repo chưa quét.
- Không chép nguyên văn nội dung của các repo ở mục 18 vào mã hay tài liệu.
- Không cài hay nhúng DepthFlow (AGPL). Không dùng model có trọng số cấm thương mại.
- Không dùng dịch vụ trả tiền hay khoá API mới.
- Không đếm token, chi phí hay hạn mức.
- Không đụng thư viện Ảnh của iPhone. Không dùng nút Chia sẻ hay Sao chép của Gemini.
- Không thêm `VideoStage` mới, không đổi tên bước cũ.
- Không tự thêm tính năng ngoài kế hoạch (ví dụ: chuỗi tập, nhiều giọng, nhạc ACE-Step). Thấy cần thì ghi vào mục 19 và hỏi CEO.
- Không ghi nhật ký phiên làm việc vào tài liệu; lịch sử nằm ở commit message.
- Không commit, không push khi CEO chưa bảo.
- Không vượt điểm DỪNG của một giai đoạn.

## 17. Rủi ro

| Rủi ro | Dấu hiệu | Cách xử lý |
|---|---|---|
| Máy vẽ từ chối nội dung kinh dị hoặc có trẻ em | T1 có lần bị từ chối | Viết lại yêu cầu theo hướng bóng và đồ vật; bộ hình rối bóng; nếu trên một phần ba số tranh bị từ chối thì dừng, báo CEO |
| Trạng thái B trôi khỏi A | Phần khác nhau trên 35% | Vẽ lại một lần, rồi bỏ thay đổi đó; nếu T1 cho thấy trôi thường xuyên thì CEO quyết bỏ hẳn trạng thái B hay dùng thay đổi vẽ bằng mã (bóng, ánh sáng) |
| Tách lớp xấu ở mép nhân vật | Viền sáng, nền lấp bị nhoè khi máy trôi | Giảm biên độ trôi, nở mặt nạ, hoặc dùng cách còn lại của T2 |
| Phim quá tối trên điện thoại ngoài trời | Trung vị `YAVG` thấp | Ngưỡng ở mục 7; bộ hình có nền sáng (giấy dó, giấy ngà) |
| YouTube coi là nội dung cho trẻ em có chủ đề người lớn | Hình dễ thương, tiêu đề có "cổ tích" mà không có chữ thể loại | Hình rõ là cho người lớn; luật tiêu đề ở bước 6.1; video luôn đặt "không dành cho trẻ em" |
| YouTube coi là nội dung AI hàng loạt | Nhiều phim cùng khuôn | Mỗi phim một truyện riêng, CEO duyệt ba cổng; không tự động đăng |
| Máy vẽ là chỗ nghẽn | Ước lượng trên 120 phút vẽ cho một tập 5 phút (ngưỡng ở điểm DỪNG giai đoạn 0) | `MAX_PLATES`; một tranh dùng cho nhiều cảnh quay; khoá để không vẽ lại |
| Model tách lớp cần mã từ xa | Chỉ nạp được bằng `trust_remote_code` | Ghim `revision` bằng commit đã quét; hoặc dùng gói có sẵn model dạng ONNX |
| Giọng VieNeu thiếu sắc thái kể chuyện | CEO không chọn được ở T3 | CEO thêm giọng nhái mới; mục 7g |

## 18. Nguồn ý tưởng và công cụ ngoài

Repo chỉ lấy ý (không cài, không chép nguyên văn). Ghi vào `github-sources.json` và [external-repos.md](external-repos.md) ở giai đoạn dùng tới:

| Repo | Giấy phép | Ý lấy | Dùng ở |
|---|---|---|---|
| `pajama-studio/thriller` | MIT | Bảng cỡ cảnh, góc, chuyển động máy kèm tác dụng; mẫu nhịp hồi hộp; các lỗi nhịp; gài ở cảnh rộng, lộ ở cận cảnh | `tale/board.ts`, `PLANT_RULE` |
| `LearnPrompt/awesome-seedance` (skill horror-suspense) | MIT | Mỗi cảnh quay một thay đổi; cú sợ rơi vào phản ứng; vòng hai ngắn hơn; kết không giải quyết | `tale/story.ts` |
| `danjdewhurst/story-skills` (genre-craft) | MIT | Thứ tự ba kiểu sợ; quen mà sai; luật của cái đáng sợ | `tale/story.ts` |
| `zenstory-ai/drama-skills` | MIT | Sổ hình và khoá liền mạch giữa các cảnh | `tale/plates.ts` |
| `zenstory-ai/oh-story-claudecode` (story-deslop) | MIT | Soát giọng máy ở ba tầng | `DEAI_RULE` |
| `nigo-studio/ai-film-skills` | MIT | Tờ nhân vật ba ô đính vào mọi lần vẽ | `sheetPrompt` |
| `calesthio/generative-media-skills` (sound-design-foley) | MIT | Tiếng theo khoảng cách; tiếng chủ quan; im lặng trước cú lộ | `tale/sound.ts` |
| `guia-matthieu/clawfu-skills` (sound-design-film) | MIT | Giới hạn số lớp tiếng cùng loại cùng lúc | `tale/sound.ts` |
| `DozenTwelve/Papermorph` | MIT | Rối giấy trước phông; nhịp ghép câu đọc với hành động có giờ | bộ hình `shadow` |
| `kaomei/stickman-video-director` | MIT | Tách phần model làm và phần mã làm | kiến trúc (D7) |

Công cụ cài (sau bước 0.1): Depth Anything V2 bản Small (chỉ khi CEO chọn cách B) và BiRefNet. Giấy phép của mã và trọng số ghi lại từ file `LICENSE` và thẻ model lúc quét, không ghi theo trí nhớ.

## 19. Kết quả (Sonnet điền)

### Giai đoạn 0

| Phép thử | Số đo | CEO chốt |
|---|---|---|
| 0.1 Quét và giấy phép | | |
| T1 Tranh (chế độ app, cỡ ảnh, giây mỗi tranh, báo hạn mức, số ảnh đính kèm, số lần từ chối, chữ hoặc logo lạ, phần khác nhau của bản B, ước lượng phút vẽ cho tập 5 phút) | | |
| T1 Nhân vật qua phiên vẽ mới: (d1) tờ nhân vật, (d2) đính tranh (b) | | |
| T2 Tách lớp (phẳng, cách A, cách B, cắt cận 2 lần; thời gian, bộ nhớ đỉnh) | | |
| T2b Trạng thái B | | |
| T3 Truyện thử (`story.md`) và giọng | | |
| T4 Âm thanh (LUFS, đỉnh, khoảng cách từng lớp) | | |
| Câu tả cuối của hai bộ hình | | |

### Giai đoạn 1–6

| Giai đoạn | Ngày | Số đo chính | Ghi chú của CEO |
|---|---|---|---|
| 1 Truyện (vòng bàn, phút, số tiếng) | | | |
| 2 Tranh (giây mỗi tranh, từ chối, bản B trôi) | | | |
| 3 Dựng hình (phút tách lớp, phút dựng, MB/phút, `YAVG`) | | | |
| 4 Âm thanh (số đo từng lớp) | | | |
| 5 Kiểm và sửa (lỗi vòng 1, số vòng, tổng phút mỗi phim) | | | |
| 6 Xuất bản | | | |

### Điều thấy cần nhưng nằm ngoài kế hoạch

(ghi ở đây và hỏi CEO, không tự làm)
