# PLAN2 — Báo cáo Đánh giá & Đề xuất Nâng cấp Quy trình & Prompt Phim Phong cách Lemo-Opuscar (Tab Auto Video)

> **Phạm vi tuyệt đối**: Chỉ tập trung vào tab **Auto Video (`/video`)**, mục **Video giải thích (`niche = "explainer"`)**, kiểu dựng **Phim phong cách vẽ bằng code Lemo-Opuscar (`engine = "styled"`)**. Không đụng tới AI phối hợp (`collab`), LumReels, Phim dài tập (`series`), hay các tab khác.
> **Ngày lập**: 2026-12-08
> **Nguồn khảo sát**: Đọc trực tiếp toàn bộ mã nguồn thực thi (`styledFilm.ts`, `script.ts`, `collab.ts`, `service.ts`, `brief.ts`, `align.ts`, `music.ts`, `seo.ts`, `sandbox.ts`, `promptLibrary.ts`, `modelMap.ts`, `claude-cli.ts`, `geminiWebMcp.ts`, `video.js`), bộ hướng dẫn của `~/lemo-opuscar`, các file cứng (`AGENTS.md`, `CLAUDE.md`, `~/.claude/CLAUDE.md`, `docs/auto-video.md`, `PLAN.md`, `flow-diagrams/lemo-opuscar-*.archify.json`), và **dữ liệu thực chiến của 5 phim phong cách đã dựng thật** trong `data/video/jobs.json` + thư mục `film/` của chúng.

---

## 1. Tóm tắt Điều hành & Bằng chứng Thực chiến từ 5 Phim Đã Dựng

Hệ thống Lemo-Opuscar trong `Agent_2` đã có nền móng kiến trúc tốt (tách nhánh `styledOf`, bàn chọn phong cách mù lượt 1, cấp sẵn `narration.json` có mốc `triggerWord`, cách ly `CLAUDE.md` bằng `userSettingsOnly: true` và `sandbox-exec`, vòng soát hai mắt Gemini ↔ Claude). Tuy nhiên, khi đối chiếu chéo prompt của `Agent_2` với tài liệu gốc của `~/lemo-opuscar` và kiểm toán hiện trường 5 phim thật đã chạy, báo cáo phát hiện **15 vấn đề thực chứng**, trong đó có **4 vấn đề P0 nghiêm trọng**:

1. **Rủi ro pháp lý / địa chính trị chí mạng (`P0-1`)**: `styledFilmPrompt` yêu cầu Claude tuân theo `~/lemo-opuscar/DIRECTOR.md` nhưng **không ghi đè Mục 13 (`Maps`)** — mục này ép buộc vẽ "đường đứt đoạn trên Biển Đông" và dùng dữ liệu bản đồ chuẩn Trung Quốc khi khung hình có khu vực châu Á/Trung Quốc.
2. **Xung đột 4 chiều về âm thanh (`P0-2`)**: `SOUND_CRAFT` mới thêm (08/12/2026) va chạm trực diện với `TECHNIQUE.md`, `DIRECTOR.md §6`, `STYLE.md` và `mux.sh` về mức nhạc nền (18–20 dB vs 10 dB), đỉnh thật (−1,5 dBTP vs −1,2/−1,0 dBTP), luật foley vật liệu và bước tự đo ffmpeg thừa.
3. **Thiếu Safe Zone 9:16 & thiếu chốt chặn hình học tự động (`P0-3`)**: Cả 5/5 phim thật đều là khổ dọc `1080×1920`, nhưng prompt chưa đặt vùng an toàn Shorts/Reels và không ép chạy `window.TEXTS` + `readcheck.mjs` + kiểm tràn mép/đè phụ đề → **hơn 70% lỗi Gemini bắt ở vòng 1 là chữ cắt mép khung, chữ đè hình hoặc phụ đề đè hình vẽ**.
4. **Hợp đồng thời điểm `triggerWord` lỏng + lỗi đồng bộ chế độ xem cả phim (`P0-4`)**: Chụp khung cố định ở `triggerAt + 0.6s` trong khi prompt cho phép hiệu ứng vẽ chỉ mới "đang tới" (`arriving`) đã gây hàng loạt dương tính giả (3/3 lỗi ở `7y01`, 3 vòng render lại cả phim 285 giây ở `uq2u`); đồng thời `filmFixPrompt` vẫn khẳng định *"reviewer saw single frames"* ngay cả khi chạy chế độ `watchStyledFilm` (xem cả video có tiếng).

### 1.1. Bảng Số liệu Kiểm toán 5 Phim Phong cách Thực tế (`data/video/jobs.json`)

| Job ID | Chủ đề & Phong cách | Khổ / Thời lượng | Cảnh / Từ | Thời gian dựng (`producing`) | Vòng soát Gemini ↔ Claude | Lỗi vòng 1 (bản chất) | `window.TEXTS` / `readcheck` | Dung lượng `film.mp4` | Ghi chú đặc biệt |
|---|---|---|---|---|---|---|---|---|---|
| `vid-1796316447014-7krp` | Lốp xe đen & rãnh (`ipad-sketch`) | 9:16 · 1–2p (115,5s) | 13 / 398 | ~28 phút (sau 1 lần fail) | 1 vòng → sạch | **7 lỗi**: 5 cắt mép/đè chữ, 1 phụ đề đè hình, 1 bút che chữ | Có / **Không** | 57,9 MB | Có số đo token thật: **55 turns dựng** (115,9K output, 8,04M cacheRead) + **5 turns sửa** (2,7K output, 624K cacheRead). Claude tự viết script kiểm tràn mép ở vòng sửa! |
| `vid-1796305755070-35co` | Máy bay 280 tấn (`precise-mechanism`) | 9:16 · 2–3p (192,5s) | 20 / 644 | ~45 phút | 1 vòng → sạch | **5 lỗi**: 2 phụ đề đè hình + cắt mép, 1 đường dẫn cắt mép, 1 sai màu nhiên liệu, 1 thiếu mũi tên lực | **Không** / Có | 58,7 MB | 2/5 lỗi là mid-animation, nhưng lỗi 5 lộ ra bug vị trí thật ở cảnh 16 |
| `vid-1796298283344-uq2u` | Bầu trời & Mặt Trời (`flat-space-explainer`) | 9:16 · 3–5p (284,3s) | 26 / 924 | ~49 phút | **3 vòng** → sạch | **7 → 5 → 1 lỗi**: 4 cắt chữ/đè đường kẻ, 1 phụ đề đè tay áo, 2 thiếu/chậm vật ở trigger | **Không** / **Không** | 33,0 MB | Riêng hộp chữ `"TỚI M"` ở giây 1,33 đốt **3 vòng sửa & render lại cả phim 285 giây**! |
| `vid-1796292186862-7y01` | Cơ thể người & động vật (`colored-pencil`) | 9:16 · 60s (60,5s) | 8 / 220 | ~32 phút | 1 vòng → sạch | **3 lỗi**: **3/3 là dương tính giả mid-animation** (`"p-"`, xe đang phác, `">90"`) | Có / Có | **112,1 MB** | Phim 60s nặng **112 MB (~15 Mbps)** vì vẽ grain/nét nhiễu từng khung! `job.feedback` bị dính 2 dòng đổi phong cách cũ (`Sketchnote` + `Colored-Pencil`) |
| `vid-1796286035505-ioon` | Vì sao phải ngủ (`brick-toy`) | 9:16 · 60s (55,3s) | 9 / 202 | ~26 phút | Chưa có review | — | Có / Có | 30,9 MB | Bản cũ trước `styleDebate` & `reviewStyledFilm` (`narration.json` chưa có `scenes/trigger`) |

> [!NOTE]
> `docs/auto-video.md` (dòng 97) hiện vẫn ghi *"mới có một phim (Brick Toy) làm trước các bước này; phần xem bản dựng mới chạy bằng agent giả"*. Bảng trên chứng minh **đã có 5 phim thật chạy hoàn chỉnh** và 4 phim sau đã chạy thật cả `styleDebate` lẫn `reviewStyledFilm`/`fixStyledFilm`.

### 1.2. Bản đồ Luồng Hiện hành & Các Điểm Nghẽn

```mermaid
flowchart LR
  IN["Form /video\n(topic, notes, audience,\nmusicMood, reference, style)"] --> RES["1. Nghiên cứu\n(fieldResearch + researchDebate)\n⚠️ Mục 6 thiên ảnh chụp"]
  RES --> STY["2. Chọn phong cách\n(styleDebate, tối đa 5 lượt)\n⚠️ Gửi 96 styles/lượt\n⚠️ Cắt STYLE.md ở 6K\n⚠️ Chưa lọc Edit & Doc"]
  STY --> SCR["3. Kịch bản\n(scriptDebate + polishPrompt)\n⚠️ polish thiếu DIRECTED_RULE\n⚠️ polish cấm sửa visual"]
  SCR --> GATE1{"CEO duyệt\nhay Tự duyệt"}
  GATE1 -->|"Đổi phong cách"| STY
  GATE1 -->|"Duyệt"| VOI["4. Giọng VieNeu/EN\n+ narration.json\n⚠️ lines là chunk 3-4 từ\n⚠️ Không có khoảng thở giữa cảnh"]
  VOI --> BLD["5. Claude dựng phim\n(styledFilmPrompt, ≤400 turns)\n🔴 Không ghi đè DIRECTOR §13 Maps\n🔴 Xung đột SOUND_CRAFT vs Lemo\n🔴 Rơi 5 trường ngữ cảnh + bug feedback\n⚠️ Thiếu Safe Zone 9:16 & Preflight"]
  BLD --> REV["6. Gemini soát ↔ Claude sửa\n(≤4 vòng: filmWatch hoặc agy frames)\n🔴 filmFixPrompt vẫn báo 'single frames'\n⚠️ Dương tính giả triggerAt+0.6s\n⚠️ filmWatch chưa chấm motion/audio"]
  REV --> MIX["7. measureMix + Thumbnail + SEO\n⚠️ Bỏ phí film/poster.jpg\n⚠️ rightsChecks báo sai 'không nhạc'\n⚠️ Sửa ở final_review ép về writing"]
```

---

## 2. Điểm Mạnh Cần Giữ Vững

Trước khi sửa, cần khoá nguyên 5 thiết kế tốt đã chứng minh hiệu quả trên 5 phim thật:

1. **Rẽ nhánh sạch bằng `styledOf(job)` (`script.ts`, `collab.ts`)**: Phim vẽ bằng code hoàn toàn thoát khỏi các luật ảnh chụp AI (`shotType`, `realityAnchor`, `callout`, cấm chữ/số trong hình), thay bằng `ONE_BEAT_RULE` + `DIRECTED_RULE`.
2. **`styleDebate` mù lượt 1 + trích `STYLE.md` (`styledFilm.ts`)**: Claude (đạo diễn dựng code) và Gemini (giám đốc nghệ thuật) chọn độc lập trước khi thấy nhau, chốt thống nhất "hướng hình" (`idea`) trước khi viết kịch bản. Cả 4 phim mới đều đồng thuận trong 2–3 lượt với hướng hình giàu chi tiết và bám sát mục 6 bản nghiên cứu.
3. **Cấp sẵn giọng `narration.wav` + `narration.json` có `trigger` (`service.ts`, `align.ts`)**: Loại bỏ hoàn toàn bước TTS/Whisper bên trong Lemo-Opuscar, đảm bảo giọng Việt tự nhiên (VieNeu) và mốc thời gian đồng bộ hình–tiếng theo từng từ.
4. **Cách ly phiên dựng Claude CLI (`config.ts`, `claude-cli.ts`, `sandbox.ts`)**: Dùng `userSettingsOnly: true` (chặn nạp `CLAUDE.md`/`AGENTS.md` của repo `Agent_2` vào phiên 55–400 turns, đã giảm prompt từ 84 KB xuống 33 KB), `childEnv()` (lọc token nhạy cảm), và `sandbox-exec` (chỉ đọc `~/lemo-opuscar`, chỉ ghi trong `film/`).
5. **Vòng soát hai mắt hiệu suất cao (`reviewStyledFilm` ↔ `fixStyledFilm`)**: Ở `7krp`, bước dựng tốn 55 turns (115,9K output tokens), nhưng bước sửa 7 lỗi thật của Gemini chỉ tốn **5 turns (2,7K output tokens — chỉ bằng 2,3% chi phí dựng!)** và đưa phim về trạng thái sạch ngay sau 1 vòng.

---

## 3. Phân tích Chuyên sâu Các Vấn đề & Đề xuất Chỉnh sửa (P0 → P2)

### Nhóm P0 — Khẩn cấp (An toàn, Xung đột Trực tiếp, Chặn Lỗi Hệ thống)

#### `[P0-1]` Xung đột địa chính trị trong `~/lemo-opuscar/DIRECTOR.md §13` (Maps)
- **Hiện trạng**: `styledFilmPrompt` (`src/integrations/video/styledFilm.ts:409`) yêu cầu Claude đọc và làm theo `~/lemo-opuscar/DIRECTOR.md` *"except where this brief already answers their questions"*. Trong khi đó, `DIRECTOR.md §13` bắt buộc mọi khung hình có bản đồ/quả địa cầu phải áp dụng góc nhìn bản đồ chuẩn Trung Quốc (bao gồm đường đứt đoạn trên Biển Đông và dữ liệu `admin_0_countries_chn` / `bzdt.ch.mnr.gov.cn`).
- **Tác động**: Bất kỳ video giải thích nào về địa lý, thời tiết, khí hậu, hàng không, biển đảo, kinh tế khu vực hay dùng phong cách nhóm `Data & Maps` / `Instruments & Evidence` đều đối mặt rủi ro cực nghiêm trọng nếu đăng lên kênh tiếng Việt (vi phạm pháp luật và bay kênh ngay lập tức). Phim `uq2u` chỉ thoát vì tình cờ vẽ khối lục địa ước lệ ngoài không gian.
- **Đề xuất**:
  1. Thêm khối **`Overrides to Lemo-Opuscar guides`** ngay đầu `styledFilmPrompt`, ghi đè dứt khoát: **bỏ qua toàn bộ `DIRECTOR.md §13`**; tuyệt đối không dùng dữ liệu bản đồ "China view" / `bzdt.ch.mnr.gov.cn`, không vẽ đường đứt đoạn trên Biển Đông hay bất kỳ đường biên giới tranh chấp nào; khi chủ đề cần bản đồ thế giới/khu vực thì vẽ khối địa hình/bờ biển tối giản không biên giới quốc gia (nếu chủ đề nói riêng về lãnh thổ Việt Nam thì phải thể hiện đầy đủ chủ quyền theo chuẩn Việt Nam).
  2. Thêm 1 gạch đầu dòng kiểm tra bản đồ vào cả `filmReviewPrompt` và `filmWatchPrompt` để Gemini chặn ngay ở vòng soát nếu phát hiện đường biên giới/đường đứt đoạn bất thường trên bản đồ.

#### `[P0-2]` Xung đột 4 chiều về âm thanh (`SOUND_CRAFT` vs `TECHNIQUE.md` vs `DIRECTOR.md §6` vs `STYLE.md`)
- **Hiện trạng**: Khi dựng phim, Claude phải đọc cùng lúc 4 nguồn thông số mâu thuẫn nhau:
  - `styledFilm.ts:389–395` (`SOUND_CRAFT`): Nhạc thấp hơn giọng **18–20 dB**, true peak **≤ −1,5 dBTP**, hiệu ứng **0,4–0,5s**, đặt sớm **10–20 ms**, *"not on every move"*, và bảo Claude tự chạy `ffmpeg ebur128/loudnorm` để kiểm lại sau khi render.
  - `TECHNIQUE.md §4 & §6`: Giọng cao hơn nhạc **~10 dB (RMS)**; `mux.sh` đã tự chạy two-pass `loudnorm` về **−14 LUFS / true peak −1,2 dB** rồi giới hạn cứng **≤ −1 dBTP** và tự in kết quả đo.
  - `DIRECTOR.md §6`: *"Every visible action has a sound"*, bắt buộc có **ít nhất 2 khoảng lặng thật** và **J-cut / L-cut** ít nhất 2 lần.
  - `STYLE.md` (ví dụ `ipad-sketch §7`): Giọng cao hơn nhạc **~10 dB**, **true peak ≤ −1 dB**, foley bút chì phải chạy liên tục theo toàn bộ nét vẽ từ `window.EV` (chứ không phải one-shot 0,4–0,5s).
- **Tác động**: Claude bị nhiễu quy tắc; chỉ dẫn tự kiểm ffmpeg trùng lặp với `mux.sh`; trần −1,5 dBTP bị chính `mux.sh` chuẩn hoá đè lại lên −1,2/−1,0 dBTP; luật "not on every move" làm mất chất foley vật liệu đặc trưng của các phong cách như bút chì, phấn bảng, giấy cắt.
- **Đề xuất**:
  1. Thiết lập **Thứ tự ưu tiên tường minh (Precedence)** ở đầu `styledFilmPrompt`: `Channel brief > STYLE.md > DIRECTOR.md / TECHNIQUE.md`.
  2. Viết lại `SOUND_CRAFT` đồng bộ 100% với `mux.sh` và `STYLE.md`:
     - **Mức nền**: Với phim giải thích nói dày chữ, đặt nhạc nền thấp hơn giọng **14–18 dB RMS** khi đang nói (ghi rõ điều này *chủ động ghi đè* mức 10 dB của `TECHNIQUE.md`/`STYLE.md`), duck mượt 0,3s trước lời và 0,6s sau lời, cắt nhẹ vùng 2–4 kHz của nhạc để giọng nổi.
     - **Tách 2 loại tiếng động**: (a) **Foley vật liệu của phong cách** (tiếng chì cọ giấy, phấn, gạch nhựa, nước, gió từ `window.EV` theo `STYLE.md`) — giữ nguyên đặc trưng phong cách nhưng nén êm thấp hơn giọng **12–16 dB** để không át tiếng nói; (b) **Tiếng điểm nhấn (accent/pop/whoosh/tick)** — chỉ dùng cho các mốc thông tin quan trọng (`triggerWord`, số liệu chốt, chuyển cảnh), dài ≤ 0,5s, sớm hơn hình 10–20 ms, thấp hơn giọng **8–12 dB**, không spam mọi chuyển động nhỏ.
     - **Master**: Bắt buộc xuất qua `sh core/render/mux.sh` (đã tích hợp two-pass `loudnorm` −14 LUFS, true peak ≤ −1,2 dBTP) và đọc luôn số đo `mux.sh` in ra; bỏ bước bảo Claude tự chạy thêm lệnh ffmpeg đo lại thủ công. Giữ `measureMix()` ở `service.ts` làm chốt hậu kiểm độc lập; nâng cấp `MIX_TARGET` giữ nguyên `−14 ±2.5 LUFS, peak ≤ −1.0 dBTP`.

#### `[P0-3]` Thiếu Safe Zone 9:16 (Shorts/Reels) & Chưa ép Preflight Hình học Tự động (`window.TEXTS` + `readcheck.mjs`)
- **Hiện trạng**:
  - 5/5 phim thật là khổ `short` (`1080×1920`). Các file `STYLE.md` của Lemo-Opuscar được viết gốc cho khổ ngang `16:9` (ví dụ `ipad-sketch` chừa 160 px đáy cho phụ đề). Trên YouTube Shorts / Reels 9:16, giao diện ứng dụng che **~260–320 px ở đáy**, **~120–140 px bên phải (nửa dưới)** và **~140 px ở mép trên**. `styledFilmPrompt` hiện không có bất kỳ dòng nào về vùng an toàn 9:16!
  - `7krp` và `uq2u` không chạy `readcheck.mjs`; `35co` và `uq2u` không khai báo `window.TEXTS(t)`. Kết quả: **hơn 70% số lỗi vòng 1 ở `7krp` (6/7), `35co` (3/5), `uq2u` (5/7)** là lỗi hình học hoàn toàn bắt được bằng code (chữ bị mép khung cắt cụt `"ng khô"`, `"10 n"`, `"à, nứt"`; phụ đề đè hình vẽ; nhãn đè đường nét đứt). Ở vòng sửa `7krp`, chính Claude đã tự viết một script kiểm tra cắt mép & đè hộp phụ đề và phát hiện thêm 2 lỗi mà mắt người/Gemini chưa chụp tới!
- **Đề xuất**:
  1. Thêm mục **Safe Zone theo khổ khung** vào `styledFilmPrompt`:
     - Với `1080×1920 (vertical)`: mọi nội dung chính, nhãn và hộp phụ đề phải nằm gọn trong vùng an toàn **trái ≥ 56 px, phải ≥ 130 px (ở nửa dưới từ y ≥ 55%), trên ≥ 150 px, đáy ≥ 280 px** (đặt hộp phụ đề gọn trong dải `y ≈ 74%–84%`, chừa phía dưới cho thanh caption của Shorts/Reels, và chừa khoảng trống riêng cho phụ đề để hình vẽ chính nằm ở vùng `y ≈ 12%–72%`).
     - Với `1920×1080` và `1080×1080`: biên an toàn ≥ 5% mỗi cạnh; phụ đề cố định dải đáy 12% tách biệt với hình vẽ chính.
  2. Thêm **Cổng Preflight bắt buộc trước khi render full `video.mp4`** trong `styledFilmPrompt`:
     - Trang `index.html` **bắt buộc** triển khai `window.TEXTS(t)` trả về toạ độ màn hình (`x0, y0, x1, y1`) của mọi nhãn chữ trên tranh VÀ hộp phụ đề (với `id: "__subtitle__"`).
     - Chạy `node core/render/readcheck.mjs` + 1 kiểm tra hình học nhanh (lấy mẫu mỗi 0,25–0,5s): báo lỗi ngay nếu bất kỳ box chữ nào (a) lòi ra ngoài safe zone, (b) đè lên hộp `"__subtitle__"`, hoặc (c) hai nhãn chữ đè lên nhau. Chỉ chạy `video.mjs` render full khi kiểm tra hình học sạch (0 lỗi)!
     - Lưu ý: Có thể đóng gói 1 script Node nhỏ ~40 dòng ngay trong `Agent_2` (hoặc cấp mẫu trong prompt) để `produceStyled` có thể chạy kiểm tra độc lập cả trước lẫn sau `buildStyledFilm` mà không tốn 1 turn Claude nào!

#### `[P0-4]` Hợp đồng thời điểm `triggerWord` lỏng lẻo + Bug `filmFixPrompt` ở chế độ xem cả phim + `filmWatchPrompt` bỏ phí lợi thế video
- **Hiện trạng**:
  - `styledFilmPrompt:415` nói vật được gọi tên bởi `triggerWord` phải *"drawn, or arriving — at that second: never more than half a second late"*. `reviewTimes()` (`styledFilm.ts:482`) chụp đúng tại `triggerAt + 0.6s`. Vì Claude hay cho hiệu ứng vẽ nét/chữ chạy **bắt đầu** tại `triggerAt` và kéo dài 0,8–1,2s, khung chụp tại `triggerAt + 0.6s` luôn bắt trúng chữ/hình **đang vẽ dở** (`"p-"`, `">90"`, `"TỚI M"`, xe ô tô mới vẽ vài nét) → 3/3 lỗi vòng 1 của `7y01` là dương tính giả; riêng hộp `"TỚI M"` ở giây 1,33 của `uq2u` đốt **3 vòng sửa & render lại cả phim 285 giây**.
  - **Bug code ở `filmFixPrompt` (`styledFilm.ts:581, 585`)**: Câu prompt cố định là *"A second reviewer looked at frames of it... The reviewer saw single frames, so a note can be wrong (a drawing caught mid-animation...)"*. Khi bật `VIDEO_FILM_REVIEW_VIA=mcp|web` (`watchStyledFilm`), Gemini đã xem **toàn bộ video có tiếng**, nhưng `filmFixPrompt` vẫn bảo Claude rằng reviewer chỉ xem ảnh tĩnh → khiến Claude dễ bác bỏ oan lỗi nhịp/chuyển động thật!
  - `filmWatchPrompt` (`styledFilm.ts:543–562`) hiện sao chép y hệt 5 tiêu chí ảnh tĩnh của `filmReviewPrompt`, chưa tận dụng được khả năng xem chuyển động & nghe tiếng của Gemini web (chưa bắt giật khung, đứng hình lâu, hiệu ứng vẽ quá chậm so với lời đọc, tiếng nhạc đè giọng hay lệch foley).
- **Đề xuất**:
  1. Siết chặt **Hợp đồng `triggerWord`** trong `styledFilmPrompt`: hiệu ứng vẽ/xuất hiện của vật hoặc nhãn gắn với `triggerWord` nên **bắt đầu sớm 0,25–0,45s trước `triggerAt`** và **hoàn chỉnh đọc rõ toàn bộ chữ/hình chậm nhất tại `triggerAt + 0.4s`** (không có thẻ/nhãn nào mới hiện một nửa chữ ở `triggerAt + 0.6s`).
  2. Trong `filmFixPrompt`: thêm tham số `reviewMode: "frames" | "video"`.
     - Khi `"frames"`: giữ lưu ý reviewer chỉ xem khung đơn lẻ.
     - Khi `"video"`: ghi rõ *"A second reviewer watched the entire rendered video with sound from start to finish"* — yêu cầu Claude kiểm tra cả chuỗi khung quanh mốc `at` (không được viện cớ "chụp giữa animation" để bỏ qua lỗi xuất hiện chậm hoặc cắt chữ lúc mới mở hộp).
  3. Trong `reviewTimes()` (nhánh fallback `agy` frames): tăng độ trễ lấy mẫu sau trigger từ `+0.6s` lên `+0.85s` (nhưng vẫn kẹp trong `[triggerAt, scene.end - 0.15]`) để tránh bẫy đang vẽ nét cuối, đồng thời vẫn bắt được lỗi vật chưa hề hiện.
  4. Trong `filmWatchPrompt` (nhánh xem cả phim có tiếng): bổ sung 3 tiêu chí ngắn chỉ có video mới thấy được (sau khi kiểm nghiệm pha đầu ở Việc 6):
     - **Chuyển động & nhịp**: đoạn đứng hình bất thường (> 2,5s không có chuyển động nào kể cả camera/nhấn nhá), khung nhấp nháy/giật khựng (ví dụ camera bị step 12 fps thay vì mượt 24 fps), chuyển cảnh lỗi/chớp đen.
     - **Đồng bộ hình–tiếng & chữ vẽ dở**: nhãn chữ hoặc hình vẽ xuất hiện quá chậm so với câu đang nói, hoặc biến mất quá nhanh chưa kịp đọc.
     - **Âm thanh nghe được**: giọng nói bị rè/cắt cụt, nhạc nền hoặc tiếng động át lời đọc, tiếng động lệch rõ với hành động trên màn hình.

---

### Nhóm P1 — Quan trọng (Ngữ cảnh Bị Rơi, Bug Thực tế, Tối ưu Token & Chất lượng Xuất bản)

#### `[P1-1]` Năm trường ngữ cảnh của Job bị rơi mất trước `styledFilmPrompt`
- **Hiện trạng** (`service.ts:1951`): `brief` truyền vào `styledFilmPrompt` chỉ có `{ language, lib, style, project, script, format, seconds, idea, notes: job.feedback, library, model }`. Có tới **5 nguồn thông tin CEO/pipeline đã tạo nhưng không bao giờ tới tay Claude dựng phim**:
  1. **`job.notes`** (ghi chú lúc tạo video của CEO — khác `job.feedback` là ghi chú yêu cầu sửa sau đó!): nếu CEO dặn ngay khi tạo video *"chữ to cho người lớn tuổi"*, *"tông màu dịu mắt"*, *"ưu tiên nhấn vào con số so sánh"*, Claude dựng phim hoàn toàn không thấy.
  2. **`job.audience`** (`general` / `student` / `expert`): ảnh hưởng trực tiếp đến mật độ nhãn kỹ thuật, cách vẽ sơ đồ/đơn vị, độ tối giản của đồ hoạ — nhưng không truyền vào `stylePickPrompt` lẫn `styledFilmPrompt`.
  3. **`job.referenceBrief`** (phân tích nhịp & hình thức từ video mẫu CEO upload qua `rea-video`): đã có `referenceBlock(brief, "edit")` trong `brief.ts:257`, nhưng không truyền vào `styledFilmPrompt`.
  4. **`job.musicMood` và `script.music`**: CEO nhập tâm trạng nhạc ở form, kịch bản cũng sinh trường `music`, nhưng `styledFilmPrompt` bỏ qua cả hai.
  5. **Mục 6 bản nghiên cứu (`job.research` — "Ngoài đời trông ra sao")**: khi dựng mô hình chi tiết (động cơ máy bay, mặt cắt lốp, cấu tạo giải phẫu), `st.idea` chỉ dài 4–7 câu và `scene.visual` chỉ dài 20–40 từ nên hay rớt mất chi tiết vật lý đã tra cứu web.
- **Đề xuất**: Truyền bổ sung vào `FilmBrief` và `styledFilmPrompt`:
  - `ownerNotes: job.notes` (tách biệt với `revisionNotes: job.feedback` đã lọc).
  - `audience: job.audience` (chèn 1 dòng ngắn từ `AUDIENCE[job.audience].rule` vào cả `stylePickPrompt` và `styledFilmPrompt`).
  - `referenceBrief: job.referenceBrief` (chèn `referenceBlock(brief, "edit")` khi có).
  - `musicMood: job.musicMood || script.music` (chèn 1 dòng: *"Mood preference for the score (still use the instruments of STYLE.md's sound palette): …"*).
  - `realitySection`: hàm tách riêng Mục 6 của `job.research` (tối đa ~2.500 ký tự) đính kèm vào `styledFilmPrompt` như tài liệu tham chiếu cấu tạo vật thể (để hình vẽ chính xác từng bộ phận mà không làm phình prompt bằng toàn bộ bản nghiên cứu).

#### `[P1-2]` Bug tích luỹ ghi chú đổi phong cách cũ trong `job.feedback`
- **Bằng chứng thật** (`vid-1796292186862-7y01` trong `jobs.json`):
  ```json
  "feedback": [
    "Đổi phong cách phim sang \"Sketchnote\": giữ lời đọc, viết lại phần hình (\"visual\")...",
    "Đổi phong cách phim sang \"Colored-Pencil Science Illustration\": giữ lời đọc, viết lại phần hình (\"visual\")..."
  ]
  ```
- **Nguyên nhân**: `setFilmStyle()` (`service.ts:1893`) dùng `job.feedback.push(...)`. Khi CEO đổi phong cách 2 lần, cả 2 chỉ thị mâu thuẫn nhau vẫn nằm trong `job.feedback`, đi thẳng vào `styledFilmPrompt` (`o.notes`) và vào hàm băm `builtKey` (`service.ts:1953`).
- **Đề xuất**:
  1. Trong `setFilmStyle()`: xoá các mục `Đổi phong cách phim sang "` cũ trong `job.feedback` trước khi đẩy mục mới (hoặc lưu yêu cầu viết lại `visual` ở trường riêng `styled.rewriteVisualNote`, xoá sau khi viết xong kịch bản).
  2. Trước khi truyền `notes` vào `styledFilmPrompt` và tính `builtKey`, lọc bỏ các dòng hệ thống dạng `^Đổi phong cách phim sang ` (vì kịch bản đã được viết lại theo phong cách mới rồi, Claude dựng phim không cần nhận lệnh đổi phong cách).

#### `[P1-3]` Bỏ phí `film/poster.jpg` sạch của Lemo-Opuscar → Ảnh bìa dính phụ đề
- **Hiện trạng**: Cả 5/5 phim thật đều tự tạo `film/poster.jpg` sạch (khung hình tiêu biểu nhất, render bằng `--q 'clean=1'` không phụ đề). Nhưng `service.ts:2000` lại bỏ qua nó, cắt mù một khung ở `sec * 0.3` của `film.mp4` (luôn có phụ đề đốt cứng ở đáy!) rồi `redrawThumbnail()` lại đè `thumbnailText` lên trên.
- **Đề xuất**: Trong `produceStyled` (`service.ts:2000`), kiểm tra `path.join(project, "poster.jpg")` trước — nếu tồn tại và đọc được (> 5 KB), copy sang `thumb-${name}.jpg` làm `job.thumbnail` và `job.thumbFrame`; chỉ fallback sang `frameAt(film, sec * 0.3)` khi không có `poster.jpg`. Đồng thời nhắc rõ trong `styledFilmPrompt`: luôn xuất `poster.jpg` sạch không phụ đề (`clean=1`), có bố cục đẹp và khoảng trống sạch cho chữ ảnh bìa ở bước SEO.

#### `[P1-4]` `rightsChecks()` (`seo.ts:237–243`) báo sai tình trạng bản quyền âm nhạc cho phim phong cách
- **Hiện trạng**: Vì phim phong cách không dùng `ACE-Step` hay `Openverse` của `service.ts` (`job.musicUsed` rỗng), `rightsChecks()` luôn báo: *"Âm nhạc: không dùng nhạc nền; tiếng chuyển cảnh do hệ thống tự tạo (không có nguy cơ Content ID)."* — sai sự thật vì 5/5 phim Lemo-Opuscar đều dùng bộ mẫu nhạc cụ (FreePats, VSCO 2 CE, VCSL, Karoryfer, Salamander) và Google Fonts (OFL) ghi trong `film/CREDITS`.
- **Đề xuất**: Thêm nhánh riêng `job.engine === "styled"` trong `rightsChecks()`: đọc `film/CREDITS` (nếu có) và hiển thị đúng danh sách nguồn/giấy phép (ví dụ: *"Âm nhạc & font (Lemo-Opuscar): dựng từ bộ mẫu mở (xem film/CREDITS) — mọi nguồn CC0/OFL an toàn thương mại; nếu có nguồn CC BY hãy ghi credit trong mô tả"*). Nếu `film/CREDITS` chứa dòng `CC BY` (không phải `CC0`), đặt `ok: false` để nhắc CEO kiểm tra trước khi bấm Đăng.

#### `[P1-5]` Tối ưu Token, Độ ổn định & Dung lượng ở `styleDebate` và `buildStyledFilm`
1. **Lọc danh mục `listStyles()` & tránh gửi lặp 96 phong cách mỗi lượt**:
   - Lọc bỏ (hoặc gắn nhãn cảnh báo mạnh không đề xuất cho `style: "auto"`) nhóm **`Edit & Documentary`** (8 phong cách đòi tư liệu ảnh/video thật ngoài đời + `footage.py` trong `demo/tools/`) và các phong cách đòi dữ liệu quét thực (LiDAR/CAD) — trừ khi CEO tự chọn đích danh và cung cấp tư liệu.
   - Bổ sung vào mỗi dòng `catalog()` nhãn kỹ thuật ngắn `[2D Canvas]` / `[3D Three.js — nặng hơn]` / `[WebGL]` để Claude & Gemini cân nhắc chi phí dựng ngay từ lượt 1.
   - Ở `styleAnswerPrompt` (từ lượt 2 trở đi): chỉ gửi toàn bộ danh mục 1 lần ở lượt 1; từ lượt 2 chỉ gửi danh mục thu gọn (hoặc danh sách slug + tên trong cùng 2–3 nhóm liên quan) thay vì lặp lại toàn bộ 96 dòng mô tả dài ở mỗi lượt.
   - Nâng `GUIDE_CHARS` từ `6000` lên `11000` (hoặc trích lọc thông minh giữ trọn mục `§1 Essence`, `§4 Type`, `§5 Motion`, `§8 Native moves`, `§9 Pitfalls`) — hiện tại `brick-toy/STYLE.md` (~9.600 ký tự) và `ipad-sketch/STYLE.md` (~9.500 ký tự) đang bị cắt mất đúng `§8 Native moves` và `§9 Pitfalls`!
2. **Đưa sẵn 3–4 mẫu `promptLibrary.pick()` vào `styledFilmPrompt`**:
   - Hiện `styledFilmPrompt:426` chỉ đưa đường dẫn tới file 703 prompt (`prompt-library.md`). Gọi sẵn `o.library.pick(topic + style + visuals, 3)` để nhúng 3 ý tưởng bố cục/chuyển động gần nhất (rút gọn ~200 ký tự/mục) sẽ tiết kiệm cho Claude 2–4 turns Grep thừa.
3. **Bổ sung hướng dẫn Resume khi chạy lại dự án dở dang**:
   - Comment `styledFilm.ts:440` nói retry sẽ tiếp tục từ thư mục dự án, nhưng **prompt không nói câu nào**! Khi `buildStyledFilm` chạy lại trên thư mục `film/` đã có `TREATMENT.md`, `index.html`, `mix.py`… (như `7krp` từng lỗi sau 24 phút ở lần chạy đầu), cần tự động kiểm tra các file đã có trong `o.project` và nối đoạn: *"This project folder already contains files from an earlier run (`...`): inspect them first and resume from the incomplete step instead of rewriting finished work from scratch."*
4. **Cấp sẵn `cues` trong `narration.json` + Kho font tiếng Việt OFL dùng chung**:
   - Như đã phát hiện ở `7krp/film/tools/cues.py`: vì `narration.json` hiện lưu các cụm 3–4 từ của Remotion vào mảng `lines`, Claude phải tự viết 80 dòng script gom lại thành câu phụ đề ≥ 1,8s (theo `DIRECTOR.md §7`) trên **mọi phim**! Nếu `produceStyled` tính sẵn mảng `cues: [{ scene, start, end, text, lines }]` (gom theo ranh giới câu/mệnh đề, giữ ≥ 1,8s và ≥ `speech + 0.6s`, tránh tách từ ghép thông dụng, tối đa 2 dòng vừa khung `short`/`long`/`square`) và xuất sẵn `subtitles_vi.srt` (hoặc `subtitles_en.srt`), Claude không phải tốn turns viết `cues.py` nữa, phụ đề nhất quán 100% giữa mọi phim, và `filmReviewPrompt` có đúng chuỗi câu đang hiện trên màn hình!
   - Dựng sẵn thư mục đọc-chỉ `data/video/fonts/` chứa 4–5 họ font tiếng Việt OFL chuẩn (ví dụ: `Be Vietnam Pro`, `Noto Serif`, `Patrick Hand`, `IBM Plex Mono`, kèm file `OFL.txt`) và gắn vào `readDirs` của `filmSandbox()` → Claude chép từ đĩa trong 0,1 giây thay vì tải từ GitHub/Google Fonts qua mạng (tránh lỗi mạng, tránh thiếu dấu tiếng Việt).
5. **Kiểm soát dung lượng video (tránh vụ 112 MB cho 60 giây ở `7y01`)**:
   - Thêm 1 dòng vào `styledFilmPrompt`: tránh vẽ grain/nhiễu ngẫu nhiên biến thiên mỗi khung trên toàn màn hình trong canvas (giữ grain giấy cố định theo mặt giấy ở canvas space như `ipad-sketch §2`, hoặc để `mux.sh` thêm grain nhẹ ở bước nén ffmpeg với CRF hợp lý để phim 60s giữ dưới ~25–35 MB).

---

### Nhóm P2 — Nâng cao Chất lượng Đạo diễn, Kịch bản & Trải nghiệm Vận hành

#### `[P2-1]` Sửa mâu thuẫn nội bộ ở `polishPrompt` & giữ trường `kind` sang bước dựng
- **Hiện trạng**:
  - `polishPrompt` (`script.ts:157–181`) không nhận `film.name`, `film.idea`, và **không chèn `DIRECTED_RULE`** (dù vừa thêm vào `scriptPrompt`, `styledCritiquePrompt`, `styledReviewPrompt`).
  - Nghiêm trọng hơn: `scriptLint` kiểm tra lỗi lặp 3 từ đầu `visual` và `>60% onScreenText` rồi đưa vào danh sách `issues` của `polishPrompt`, nhưng dòng 171 của `polishPrompt` lại **cấm sửa `visual`** (*`keep ... each scene's "kind", ... and "visual" unless you merge or remove that scene`*)!
  - Ngoài ra, `filmScenes()` (`styledFilm.ts:352`) bỏ quên `s.kind` (`concept`/`compare`/`process`/`example`/`motion`) khi đưa kịch bản cho Claude dựng phim.
- **Đề xuất**:
  - Khi `styledOf(job)` tồn tại: (a) đưa `film.name`, `film.idea` và `DIRECTED_RULE` vào `polishPrompt`; (b) nới dòng 171 cho phép `polishPrompt` chỉnh lại `visual` và `onScreenText` khi `scriptLint` hoặc `GỢI Ý` của Claude chỉ ra bố cục lặp/thiên về chữ.
  - Thêm `kind: s.kind` vào mỗi phần tử của `filmScenes(script)` để Claude dựng phim biết ngay cảnh nào là so sánh, quy trình, hay chuyển động.

#### `[P2-2]` Làm rõ hợp đồng giữa chữ trong `visual` và `onScreenText` + cải tiến `scriptLint`
- **Hiện trạng**: Trong `7y01`, cảnh 1 lặp lại `'pH 1–2'` ở cả `visual` lẫn `onScreenText`, còn cảnh 2 ghi `'HÀNG TRĂM NGHÌN LẦN'` trong `visual` nhưng để trống `onScreenText`. `styledFilmPrompt` truyền cả hai trường nhưng không giải thích `onScreenText` có phải vẽ thành thẻ riêng trên đỉnh khung hay không. Đồng thời, `scriptLint` kiểm lặp 3 từ đầu của `visual` dễ hụt (đổi mạo từ `"A"`/`"The"`) và dễ báo nhầm ở phim một-tờ-giấy.
- **Đề xuất**:
  - Định nghĩa rõ cho nhánh phim phong cách (`scriptPrompt` & `styledFilmPrompt`): **`onScreenText` là con số / từ khoá nổi bật duy nhất (callout/hero number) của cảnh** (vẽ tích hợp theo phong cách `STYLE.md`, không phải thẻ hộp đen Remotion đè ở mép trên); còn các nhãn chú thích nhỏ trên sơ đồ nằm trong `visual`. Nếu cảnh đã có `onScreenText`, không lặp lại y nguyên mô tả hộp chữ đó trong `visual` mà chỉ nói vị trí tương tác của nó.
  - Bổ sung vào `scriptLint` (nhánh phim phong cách): kiểm tra thêm **tỷ lệ đa dạng `kind`** (cảnh báo nếu ≥ 4 cảnh liền nhau có cùng `kind`, ví dụ toàn `concept` mà không có `compare`/`process`/`motion` — phản ánh đúng bản chất "slides" hơn là chỉ so 3 từ đầu chuỗi `visual`).

#### `[P2-3]` Mở rộng Mục 6 nghiên cứu cho chủ đề cơ chế / mặt cắt (nhánh `styled`)
- **Hiện trạng**: `fieldResearchPrompt` (`looks`) và `researchPrompt` Mục 6 hiện hỏi *"what a person standing in front of it in Vietnam sees... no comparisons to other things"* — tối ưu cho ảnh chụp đời thực, chưa hỏi cấu tạo bên trong hay tỷ lệ kích thước.
- **Đề xuất**: Khi `job.engine === "styled"`, thêm 1 câu mở rộng ở cuối Mục 6: *"Vì phim vẽ bằng đồ hoạ code (có thể cắt mở và phóng đại), với vật có cơ chế bên trong hoặc so sánh kích thước, ghi thêm cấu tạo mặt cắt/các lớp bên trong và tỷ lệ tương đối chính xác (nếu đã tra cứu)."*

#### `[P2-4]` Tạo "Khoảng thở Đạo diễn" (`pauseBeforeSec`) trong `narration.wav`
- **Hiện trạng**: `narrationFile` (`service.ts:1354`) ghép các cảnh với `gap = 0` (chỉ có đuôi cảnh cố định `SCENE_TAIL_SEC`). Vì `narration.wav` bị khoá cứng không cho Claude cắt/chèn lặng, Claude rất khó thực hiện yêu cầu *"ít nhất 2 khoảng lặng thật trước cú ngoặt / cao trào"* của `DIRECTOR.md §6`.
- **Đề xuất**: Cho phép kịch bản phim phong cách đặt trường tuỳ chọn `beat?: "turn" | "peak"` (tối đa 2 cảnh mỗi video, ví dụ cảnh cú ngoặt bất ngờ và cảnh giải đáp chốt) → lúc ghép `narration.wav` trong `produceStyled`, tự động chèn thêm **0,7–0,9 giây khoảng lặng** trước cảnh đó (ghi rõ vào `narration.json` dưới dạng `pauseBefore`). Nhờ đó Claude có không gian thật cho âm thanh im bặt, native move chuyển cảnh và nhấn cao trào!

#### `[P2-5]` Thêm nút "Sửa bản dựng (giữ kịch bản & giọng)" ở `final_review`
- **Hiện trạng** (`service.ts:1194–1206`): Nếu CEO xem xong phim phong cách và thấy lời đọc đã hay, chỉ muốn chỉnh hình/màu/cỡ chữ/âm lượng, bấm **"Yêu cầu sửa"** sẽ đẩy lùi video về tận bước `writing` → viết lại kịch bản → duyệt lại → dựng lại cả phim từ đầu (tốn thêm 45–60 phút & 115K+ output tokens).
- **Đề xuất**: Thêm hành động `action: "revise_film"` (nút **"Sửa bản dựng (giữ lời & giọng)"** trên giao diện `/video` ở màn `final_review` của phim phong cách):
  - Không quay lại `writing`, không đổi `narration.wav`/`narration.json`.
  - Gọi thẳng `fixStyledFilm()` với ghi chú của CEO (đặt `reviewMode: "ceo"`), sau đó chạy lại tối đa 1 vòng `reviewStyledFilm` + `measureMix` + cập nhật `film-<hash>.mp4` và `poster.jpg`.
  - **Tiết kiệm ước tính**: giảm thời gian sửa từ ~45–60 phút xuống **5–10 phút**, giảm lượng token Claude tiêu thụ xuống còn **~5–10%** so với dựng lại từ đầu!

#### `[P2-6]` Thống nhất quy tắc FPS (`24 fps` vs `STYLE.md`) & rút gọn `styleDebate`
- **FPS**: Ghi rõ trong `styledFilmPrompt` là **luôn chốt 24 fps** (ghi đè `DIRECTOR.md §1`) để ổn định thời gian render (30–60 fps nhân 1,25×–2,5× thời gian render mà video giải thích YouTube/Shorts không cần), trừ các phong cách thuộc nhóm `Games` hoặc `Screens & Interfaces` nếu sau này muốn cho phép `30 fps` qua cấu hình.
- **`styleDebate`**: Khi lượt 1 cả Claude và Gemini đã chọn **cùng một phong cách** (như thực tế hay xảy ra), giới hạn tối đa còn **2 lượt** nữa để hợp nhất `idea`, và ở lượt cuối cho phép bên trả lời gộp phần hay của cả hai thành bản chốt luôn thay vì đòi thêm 1 lượt chỉ để xác nhận `agree: true`.

---

## 4. Bản thiết kế Nâng cấp Prompt (Khung Đề xuất Cụ thể)

> Dưới đây là khung cấu trúc prompt mục tiêu để thay thế/cập nhật trong `src/integrations/video/styledFilm.ts` và `script.ts`. Toàn bộ lời văn được viết mới hoàn toàn, **không chép nội dung CC BY-NC 4.0 từ `~/lemo-opuscar`**.

### 4.1. Khung `styledFilmPrompt` Mới (Rõ Precedence, Đầy đủ Override, Preflight Gate & Resume)

```text
STYLED FILM: Make a finished explainer film in the "${style.name}" style of the Lemo-Opuscar library (${lib}) for ${langLabel}. You work alone: this brief is complete — never ask questions, never pause for storyboard approval.

1. GUIDES & PRECEDENCE (strict order: this brief > STYLE.md > DIRECTOR.md / TECHNIQUE.md)
Read first: ${lib}/AGENTS.md, ${lib}/DIRECTOR.md, ${lib}/TECHNIQUE.md, ${lib}/core/README.md, and ${lib}/styles/${style.slug}/STYLE.md. Never edit anything inside ${lib}; work only in ${project} (LIB=${lib}).
Mandatory overrides to the library guides:
- Skip interactive setup/briefing/voice-tier/TTS/ASR steps: narration.wav and narration.json are already finalized.
- IGNORE DIRECTOR.md §13 (Maps) completely. Never use China-view border datasets or bzdt.ch.mnr.gov.cn, and never draw dashed sea lines or disputed national borders. For world/regional views, draw simplified coastlines/terrain with no borders; if Vietnam is depicted, follow Vietnam's standard sovereignty representation.
- Frame rate: fixed at 24 fps (overrides any higher fps in STYLE.md).
- Keep sound levels to the Sound Craft targets below (overrides the 10 dB ratio in TECHNIQUE.md/STYLE.md).
${existingFilesNote /* Tự động chèn nếu thư mục film/ đã có file từ lần chạy lỗi trước để resume */}

2. BRIEF & CONTEXT
- Story: approved script below. Keep scene order and narration. Facts/numbers/names only from the script; no logos, brands, real people, or LemoLab sign-offs.
- Audience: ${audienceRule}
- Visual direction (settled with art director): ${idea}
- Physical reality reference (from research section 6 — use for accurate anatomy, cross-sections, proportions): ${realitySection}
- Channel owner notes at creation: ${ownerNotes}
- Revision requests (apply every visual/audio/subtitle item): ${revisionNotes}
- Reference pacing/form (if provided): ${referenceEditBlock}
- Language & Fonts: ${langLine}. Reusable Vietnamese OFL fonts are pre-cached in ${sharedFontsDir} — copy from there into ${project}/fonts/ instead of downloading when a matching family is available.

3. VOICE, TIMING & TRIGGER CONTRACT
- Audio: ${project}/narration.wav (${seconds} s). Never modify or re-synthesize.
- Timings: ${project}/narration.json contains `scenes` (start, end, trigger, optional pauseBefore), `cues` (pre-grouped readable subtitle cues ≥ 1.8 s), `lines`, and `words`. Use `cues` directly for burned-in subtitles and ${srt} (no need to re-group chunks from scratch).
- Trigger completion rule: for each scene's `trigger` (`showsWhenSaid`), start drawing/animating the named subject or hero number 0.25–0.45 s BEFORE `trigger.at` so that by `trigger.at + 0.4 s` it is already clearly recognizable and any text/number on it is 100% complete (never half-written at +0.6 s).
- `onScreenText` in the script JSON is the scene's single hero number or key label — integrate it natively in STYLE.md's typography (not a generic dark bar), and never duplicate it as a second floating card.

4. FRAME, SAFE ZONES & COMPRESSION
- Frame: ${SIZE[format]} at 24 fps. Pass --size to every render tool; lay out from innerWidth × innerHeight.
- Safe zones (hard bounds for ALL labels, hero numbers, key visual focal points, and subtitles):
  · 1080×1920 (vertical Shorts/Reels): left ≥ 56 px, top ≥ 150 px, bottom ≥ 280 px, right ≥ 130 px in the lower half (y ≥ 55%). Place subtitles in y ≈ 74%–83% and keep main drawings above y ≈ 72% so subtitles never overlap key visuals.
  · 1920×1080 / 1080×1080: margin ≥ 5% on all edges; reserve bottom 12% band cleanly for subtitles.
- Compression hygiene: keep paper/surface grain anchored in canvas space (not random per-frame full-screen noise) and let mux.sh apply subtle film grain when appropriate, so output stays compact.

5. MOTION CRAFT & 3D NOTES
- ${MOTION_CRAFT} (giữ nguyên 5 gạch đầu dòng hiện tại)
- ${THREE_NOTES} (chỉ nối khi category === "3D & Miniature")

6. SOUND CRAFT (unified with STYLE.md & mux.sh)
- Score mood hint: ${musicMood} (still use the acoustic/style instruments from STYLE.md; never generic piano + strings).
- Levels: voice foreground; music bed 14–18 dB RMS under voice while speaking (duck 0.3 s before speech, release 0.6 s after, dip 2–4 kHz); style material foley (pencil/chalk/bricks/water from window.EV) 12–16 dB under voice; key event accents (whoosh/pop/tick on major beats/triggers only, ≤ 0.5 s, placed 10–20 ms early) 8–12 dB under voice. Use real near-silences at `pauseBefore` / turn moments.
- Mastering: render final mix + picture via `sh core/render/mux.sh` (which runs two-pass loudnorm to −14 LUFS and limits true peak ≤ −1.2 dBTP). Verify the printed loudness is within −14 ±2.5 LUFS and peak ≤ −1.0 dBTP; fix mix if out of range. Record all libraries/fonts in CREDITS.

7. MANDATORY PREFLIGHT BEFORE FULL RENDER
- Implement `window.TEXTS(t)` returning screen pixel boxes for every visible on-screen text AND the subtitle box (with `id: "__subtitle__"`).
- Before running `video.mjs`: (a) run `node core/render/readcheck.mjs` with `--size`, (b) run a quick geometry check across the timeline (step ≤ 0.5 s) verifying zero texts outside the safe zone, zero overlaps with `"__subtitle__"`, and zero text-on-text collisions; (c) inspect key stills from every scene. Fix every geometry/clipping/overlap defect BEFORE full render.
- Deliver: ${project}/film.mp4, ${project}/${srt}, ${project}/poster.jpg (clean hero frame with `--q 'clean=1'`, no subtitles, clean headroom for thumbnail title), ${project}/CREDITS, ${project}/build.sh.

Script (JSON): { title, scenes: [{ scene, kind, beat?, narration, onScreenText?, picture, showsWhenSaid }] }
Inspiration snippets (3 nearest from prompt library — adapt, never copy): ...
Finish with one line: FILM: ${project}/film.mp4
```

### 4.2. Nâng cấp `filmReviewPrompt`, `filmWatchPrompt` và `filmFixPrompt`

| Prompt | Chỉnh sửa cụ thể | Lý do |
|---|---|---|
| **`filmReviewPrompt`** (ảnh khung qua `agy`) | 1. Thêm kiểm tra **Safe Zone 9:16** (nhãn/phụ đề quá sát đáy dưới 280 px hoặc sát mép phải nửa dưới).<br>2. Thêm kiểm tra **Bản đồ/Biên giới**: báo lỗi ngay nếu thấy đường đứt đoạn bất thường trên biển hoặc biên giới tranh chấp.<br>3. `said` lấy từ `cues` đầy đủ (không lấy chunk 3 từ) để Gemini so phụ đề khớp 100% với lời đang hiện. | Bắt sạch lỗi che UI Shorts/Reels, phòng tuyến lớp 2 cho `P0-1`, bỏ nhiễu so phụ đề bị cắt ngắn. |
| **`filmWatchPrompt`** (xem cả phim qua MCP/Web) | Ngoài 3 bổ sung trên, thêm nhóm tiêu chí **Động & Âm** (sau khi xác nhận chất lượng xem video ở Việc 6):<br>- Đứng hình quá lâu (> 2,5s không biến chuyển) hoặc camera giật/step lỗi.<br>- Chữ/vật xuất hiện chậm hẳn so với lúc đọc `triggerWord` hoặc tắt quá nhanh chưa kịp đọc.<br>- Nhạc nền/foley át tiếng đọc, lệch âm thanh rõ rệt, hoặc chớp khung đen giữa cảnh. | Khai thác đúng giá trị thật của việc gửi cả file MP4 có tiếng lên Gemini web thay vì chỉ xem như ảnh tĩnh. |
| **`filmFixPrompt`** | Thêm nhánh `mode: "frames" \| "video" \| "ceo"`:<br>- `"frames"`: giữ lưu ý reviewer chỉ nhìn khung đơn lẻ.<br>- `"video"`: nói rõ reviewer đã xem **toàn bộ video có tiếng**, yêu cầu kiểm tra cả chuỗi khung quanh `at`, không bác oan lỗi nhịp/vẽ chậm.<br>- `"ceo"`: nhận trực tiếp danh sách yêu cầu chỉnh sửa từ CEO, giữ nguyên `narration.wav` và `narration.json`, sửa trực tiếp trong `film/`, chạy lại preflight + render lại `film.mp4` + `poster.jpg`. | Sửa bug nói dối "saw single frames" khi dùng `watchStyledFilm` và mở khoá tính năng sửa bản dựng cực nhanh cho CEO. |

---

## 5. Nâng cấp Quy trình & Hạ tầng Kỹ thuật (Pipeline Upgrades)

```mermaid
flowchart LR
  S1["1. Nghiên cứu\n(Mục 6 mở rộng mặt cắt/tỷ lệ)"] --> S2["2. styleDebate tinh gọn\n(lọc Edit&Doc, thêm tag 2D/3D,\nSTYLE.md 11K, gọn lượt 2+)"]
  S2 --> S3["3. Kịch bản + polish\n(polish có DIRECTED_RULE,\nđược sửa visual, thêm beat)"]
  S3 --> S4["4. Voice + narration.json v2\n(chèn pauseBefore 0.8s ở beat,\ntính sẵn cues ≥1.8s + .srt)"]
  S4 --> S5["5. Claude dựng phim\n(Override §13, Safe Zone 9:16,\nShared Fonts, Preflight Gate,\nResume nếu có file cũ)"]
  S5 --> S6["6. Preflight độc lập (Code, 0 token)\nreadcheck + safe-zone + overlap\n+ blackdetect + measureMix"]
  S6 -->|"Pass"| S7["7. Gemini soát ↔ Claude sửa\n(video mode có motion/audio;\nframes mode chụp +0.85s)"]
  S6 -->|"Fail hình học"| S7
  S7 --> S8["8. Poster + SEO + Rights\n(dùng film/poster.jpg sạch;\nđọc film/CREDITS cho rightsChecks)"]
  S8 --> S9{"CEO xem video\n(final_review)"}
  S9 -->|"Sửa bản dựng\n(giữ lời & giọng)"| FIX["fixStyledFilm (ceo mode)\n5–10 phút, ~5 turns"] --> S7
  S9 -->|"Sửa kịch bản"| S3
  S9 -->|"Đăng"| PUB["Xuất bản\n(+ YouTube chapters)"]
```

### Chi tiết 5 Hạng mục Hạ tầng Mới

1. **Bộ đệm Font Tiếng Việt OFL Dùng chung (`data/video/fonts/`)**:
   - Lưu sẵn 4 họ font OFL có đủ dấu tiếng Việt (`Be Vietnam Pro`, `Noto Serif`, `Patrick Hand`, `IBM Plex Mono`, kèm file bản quyền `OFL.txt`).
   - Gắn `data/video/fonts` vào `readDirs` của `filmSandbox()` (`styledFilm.ts:434`). Không tốn thời gian tải mạng, không bao giờ lỗi thiếu dấu tiếng Việt.
2. **Nâng cấp `narration.json` v2 (`service.ts:1933–1946`)**:
   - Giữ nguyên `seconds`, `scenes`, `lines`, `words` để tương thích ngược; **bổ sung thêm**:
     - `cues`: mảng phụ đề đã gom đúng luật `DIRECTOR.md §7` (≥ 1,8s, ≥ `speech + 0.6s`, tối đa 2 dòng theo khổ `short`/`long`/`square`, không ngắt giữa từ ghép).
     - `scenes[i].pauseBefore`: khoảng lặng (giây) đã chèn trước cảnh `beat: "turn" | "peak"` lúc nối `narration.wav`.
   - Xuất sẵn file mẫu `subtitles_vi.srt` (hoặc `subtitles_en.srt`) trong `film/` trước khi gọi Claude.
3. **Bộ Kiểm tra Hình học Độc lập (Zero-Token Preflight Gate)**:
   - Viết 1 tiện ích nhỏ trong `Agent_2` (chạy trên cùng hạ tầng headless Chrome của `~/lemo-opuscar` hoặc nhận báo cáo từ `window.TEXTS(t)` + `ffmpeg blackdetect` + `measureMix`):
     - Nếu `film.mp4` sau khi dựng vẫn còn khung đen (`blackdetect`), lệch âm lượng ngoài `−14 ±2.5 LUFS`, hoặc vi phạm safe zone / tràn mép / đè phụ đề từ `window.TEXTS(t)` → **tự động gộp thẳng danh sách lỗi máy bắt được vào vòng sửa 1 của `fixStyledFilm` cùng với lỗi của Gemini**!
     - Lợi ích: bắt được cả lỗi âm thanh (mà hiện tại `measureMix` chỉ log cảnh báo chứ không sửa!) và lỗi hình học ở mọi giây (không phụ thuộc 1–2 khung chụp mỗi cảnh).
4. **Hành động `revise_film` ở `final_review` (`service.ts`, `server.ts`, `video.js`)**:
   - Giao diện màn xem video của phim phong cách thêm lựa chọn **"Sửa hình/âm (giữ nguyên kịch bản & giọng)"** cạnh nút **"Yêu cầu sửa kịch bản"** hiện có.
   - Cho phép CEO chỉnh nhanh màu sắc, cỡ chữ, tốc độ, âm lượng, chi tiết hình chỉ trong 1 lượt `fixStyledFilm` (~5 phút) thay vì chạy lại toàn bộ chuỗi nghiên cứu/kịch bản/giọng/dựng 60 phút.
5. **Tách sạch `film/poster.jpg` & đọc `film/CREDITS` trong `rightsChecks`**:
   - Ưu tiên `film/poster.jpg` làm ảnh gốc thumbnail (tránh dính phụ đề).
   - `rightsChecks()` đọc `film/CREDITS` để hiện minh bạch nhạc cụ, font, giấy phép CC0/CC BY/OFL.

---

## 6. Đề xuất Chỉnh sửa Các File Cứng & Tài liệu Hệ thống

| File | Cần sửa không? | Nội dung đề xuất sửa & Lý do |
|---|---|---|
| **`AGENTS.md`** | **Có (Quan trọng)** | 1. Trong bảng **"Muốn sửa X thì xem Y"**, thêm 1 dòng riêng cho **Phim phong cách Lemo-Opuscar**: trỏ tới `styledFilm.ts`, `script.ts` (`styledOf`), `collab.ts` (`styledCritiquePrompt`/`styledReviewPrompt`), `service.ts` (`chooseStyle`, `produceStyled`, `reviewStyledFilm`, `watchStyledFilm`).<br>2. Trong **"Quy ước cốt lõi"**, bổ sung 3 luật cứng ngắn gọn:<br>   - *Lemo-Opuscar (CC BY-NC 4.0)*: không chép nguyên văn nội dung `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md` vào repo; mọi prompt dựng phải giữ nguyên khối ghi đè `DIRECTOR.md §13` (Maps) và giữ `userSettingsOnly: true` để `CLAUDE.md` của repo không lọt vào phiên dựng.<br>   - *Đồng bộ 4 điểm kịch bản phim phong cách*: mọi luật kịch bản mới cho phim phong cách phải kiểm tra đủ 4 chỗ (`scriptPrompt`, `styledCritiquePrompt`, `styledReviewPrompt`, `polishPrompt`).<br>   - *Giữ `~/.claude/CLAUDE.md` ngắn gọn*: vì Claude CLI dựng phim chạy `--setting-sources user`, file này được nạp vào mọi lượt trong phiên 55–400 turns. |
| **`CLAUDE.md`** | **Giữ nguyên (`@AGENTS.md`)** | Thiết kế trỏ `@AGENTS.md` là tối ưu (1 nguồn sự thật duy nhất cho mọi AI, tránh lệch giữa Claude Code và Gemini/Antigravity). **Không tách nội dung riêng vào `CLAUDE.md`**. |
| **`~/.claude/CLAUDE.md`** | **Giữ nguyên (Theo dõi độ dài)** | Hiện chỉ dài 8 dòng (~800 byte, quy tắc `skillevaluator`), tác động token không đáng kể. Chỉ cần lưu ý không biến file toàn cục này thành kho hướng dẫn dài dòng vì nó đi kèm mọi lượt dựng Lemo-Opuscar qua `--setting-sources user`. |
| **`docs/auto-video.md`** | **Có** | 1. Cập nhật dòng 97 đã lỗi thời (từ *"mới có 1 phim Brick Toy, review mới chạy mock"* → ghi nhận 5 phim thật, số đo token thật ở `7krp` và các lỗi thực chứng).<br>2. Cập nhật tài liệu mục **"Phim phong cách"** sau khi áp dụng các đợt P0–P2 (override `§13`, safe zone 9:16, `SOUND_CRAFT` thống nhất với `mux.sh`, `narration.json` có `cues`, `poster.jpg`, `CREDITS` trong `rightsChecks`, nút sửa bản dựng giữ kịch bản). |
| **`PLAN.md`** | **Có** | Gom gọn việc **5, 6, 7, 8** (đều là các mảnh nâng cấp rời rạc của phim phong cách chưa đo trên phim thật) thành 1 dòng trỏ tới **`PLAN2.md`** làm kế hoạch tổng thể trước khi dựng lại phim đối chứng (`Brick Toy` hoặc phim mới), tránh tình trạng sửa chắp vá từng mảnh gây xung đột prompt như `SOUND_CRAFT` và `DIRECTED_RULE`. Giữ riêng việc **9** (biểu đồ giữ chân YouTube) vì phụ thuộc CEO nối kênh & đăng phim. |
| **`src/dashboard/public/flow-diagrams/lemo-opuscar-*.archify.json` & `.html`** | **Có (sau khi xong code)** | Cập nhật lại cả 2 sơ đồ luồng (theo `docs/flow-diagrams.md`): bổ sung nhánh `watchStyledFilm` (MCP/Web → fallback `agy`), bước `measureMix` + Preflight hình học, nhánh `revise_film` (sửa bản dựng giữ kịch bản), và cập nhật lại số dòng `sources[].line` cho khớp code mới. |
| **`docs/operations.md`** | **Tuỳ chọn (Nhẹ)** | Thêm 1 ghi chú ngắn về `data/video/fonts/` (cách thêm font tiếng Việt OFL mới) và giới hạn kích thước `~/.claude/CLAUDE.md` khi chạy phiên dựng dài. |

---

## 7. Lộ trình Triển khai Đề xuất (4 Đợt) & Bộ Chỉ số Kiểm chứng

Để kiểm soát rủi ro và dễ kiểm thử (`npx tsc -p . --noEmit` + `npx vitest run`), chia triển khai thành **4 đợt độc lập**:

| Đợt | Trọng tâm | File tác động chính | Tiêu chí Nghiệm thu / Test |
|---|---|---|---|
| **Đợt 1 (P0 — An toàn & Chữa xung đột prompt)** | `P0-1` Override `DIRECTOR.md §13` Maps · `P0-2` Thống nhất `SOUND_CRAFT` với `mux.sh` & `STYLE.md` · `P0-3` Safe Zone 9:16 + Preflight Gate trong prompt · `P0-4` Hợp đồng `triggerWord` + nhánh `reviewMode` trong `filmFixPrompt` + tăng mẫu `reviewTimes` + tiêu chí motion/audio cho `filmWatchPrompt` | `styledFilm.ts`, `service.ts`, `test/videoTools.test.ts`, `test/videoHardening.test.ts` | Unit test kiểm tra mọi từ khoá bắt buộc/ghi đè trong prompt; kiểm tra `filmFixPrompt` không nói *"single frames"* khi `mode = "video"`; kiểm tra `reviewTimes` nằm gọn trong biên cảnh. |
| **Đợt 2 (P1 — Sửa bug & Đóng lỗ hổng ngữ cảnh)** | `P1-1` Truyền đủ 5 trường ngữ cảnh (`notes`, `audience`, `referenceBrief`, `musicMood`, Mục 6) · `P1-2` Dọn bug `job.feedback` đổi phong cách · `P1-3` Ưu tiên `film/poster.jpg` · `P1-4` `rightsChecks` đọc `film/CREDITS` · `P1-5` Lọc `Edit & Documentary`, tăng `GUIDE_CHARS = 11000`, nhúng 3 mẫu `promptLibrary.pick()`, thêm hướng dẫn Resume, kho font `data/video/fonts/` + `cues` sẵn trong `narration.json` | `styledFilm.ts`, `service.ts`, `seo.ts`, `sandbox.ts`, `script.ts`, `data/video/fonts/`, tests | Test `setFilmStyle` 2 lần không làm bẩn `styledFilmPrompt` hay `builtKey`; test `produceStyled` chọn `poster.jpg` khi có; test `rightsChecks` đọc đúng `CREDITS` (CC0 vs CC BY); test `narration.json` sinh đủ `cues` ≥ 1,8s. |
| **Đợt 3 (P2 — Đạo diễn & UX sửa nhanh)** | `P2-1` Sửa `polishPrompt` (`DIRECTED_RULE`, được sửa `visual`, truyền `kind` vào `filmScenes`) · `P2-2` Hợp đồng `onScreenText` vs `visual` + `scriptLint` kiểm lặp `kind` · `P2-3` Mở rộng Mục 6 cho mặt cắt/tỷ lệ · `P2-4` `beat: "turn" \| "peak"` → chèn `pauseBefore` vào `narration.wav` · `P2-5` Nút `revise_film` (sửa bản dựng giữ kịch bản & giọng) · `P2-6` Rút gọn `styleDebate` | `script.ts`, `collab.ts`, `styledFilm.ts`, `service.ts`, `server.ts`, `video.js`, tests | Test luồng `revise_film` gọi thẳng `fixStyledFilm` không đổi `narration.wav`; test `beat` chèn đúng khoảng lặng & cập nhật đúng `spans/trigger`; `node --check src/dashboard/public/video.js`. |
| **Đợt 4 (P3 — File cứng, Sơ đồ & Đo thực chiến)** | Cập nhật `AGENTS.md`, `docs/auto-video.md`, `PLAN.md`, `docs/operations.md`, 2 sơ đồ `lemo-opuscar-*.archify.json` → Chạy **1 phim đối chứng thật** (dựng lại `Brick Toy` hoặc 1 phim 60–90s dọc bật `VIDEO_FILM_REVIEW_VIA=mcp`) | `AGENTS.md`, `docs/*.md`, `PLAN.md`, `flow-diagrams/*` | Toàn bộ test qua (`tsc` + `vitest`), chạy thực tế đo đủ 6 chỉ số đối chứng dưới đây. |

### Bộ 6 Chỉ số Định lượng để Đánh giá Trước / Sau trên Phim Thật

| Chỉ số | Mốc nền hiện tại (từ 5 phim cũ) | Mục tiêu sau nâng cấp |
|---|---|---|
| **1. Tỷ lệ lỗi hình học vòng 1** (cắt mép, đè chữ, phụ đề đè hình) | 50%–85% tổng số lỗi vòng 1 (`7krp`: 6/7, `35co`: 3/5, `uq2u`: 5/7) | **≤ 1 lỗi/phim** (gần 0 nhờ Safe Zone + Preflight `window.TEXTS`) |
| **2. Tỷ lệ dương tính giả `mid-animation`** | Cao (`7y01`: 3/3 = 100%; `uq2u`: kéo dài 3 vòng) | **0%** nhờ hợp đồng hoàn tất trước `triggerAt + 0.4s` + chế độ xem cả video |
| **3. Số vòng sửa Gemini ↔ Claude** | 1–3 vòng | **≤ 1 vòng** (phần lớn phim ngắn đạt sạch ngay vòng 1) |
| **4. Độ ổn định âm thanh (`measureMix`)** | Chưa đo tự động trên 5 phim cũ; prompt xung đột 10 vs 18 dB | **100% đạt −14 ±1,5 LUFS, true peak ≤ −1,0 dBTP**, tự gộp vào vòng sửa nếu lệch |
| **5. Hiệu suất token & thời gian dựng** | `7krp` (115s): 55 turns, 115,9K output, 8,04M cacheRead | Giảm **15–25% turns** nhờ có sẵn `cues`, kho font local, `promptLibrary.pick()`, và hướng dẫn resume |
| **6. Thời gian sửa theo góp ý CEO ở `final_review`** | ~45–60 phút (quay lại `writing` + dựng lại từ đầu) | **5–10 phút (~5 turns)** với nút "Sửa bản dựng (giữ kịch bản & giọng)" |

---

## 8. Các Quyết định Cần CEO Chốt Trước Khi Triển Khai

1. **Lọc nhóm phong cách `Edit & Documentary` khỏi chế độ `style = "auto"`**:
   - *Đề xuất*: **Loại khỏi danh sách tự chọn (`auto`)** vì nhóm này cần tư liệu ảnh/video ngoài đời thật; vẫn cho phép CEO chọn thủ công trên dropdown nếu muốn (kèm ghi chú cần tư liệu). Bạn đồng ý chứ?
2. **Chốt khung hình cố định `24 fps` hay tôn trọng `STYLE.md` (`30/60 fps`)**:
   - *Đề xuất*: **Chốt `24 fps` cho mọi phong cách** (ghi đè tường minh `DIRECTOR.md §1`) để giữ thời gian dựng và hạn mức Claude ổn định; ngoại lệ duy nhất nếu sau này bạn muốn bật `30 fps` cho nhóm `Games` / `Screens & Interfaces`.
3. **Mức nhạc nền so với giọng nói trong `SOUND_CRAFT`**:
   - *Đề xuất*: Thống nhất ở **14–18 dB RMS dưới giọng nói** khi đang đọc (giữa mức 10 dB hơi to của `TECHNIQUE.md` và mức 18–20 dB hơi chìm của `SOUND_CRAFT` hiện tại), kèm ducking và cắt 2–4 kHz.
4. **Hành động "Sửa bản dựng (giữ kịch bản & giọng)" ở màn `final_review`**:
   - *Đề xuất*: **Làm ngay ở Đợt 3** vì mã nguồn `fixStyledFilm` đã có sẵn, tiết kiệm tới ~90% hạn mức Claude mỗi lần bạn chỉ muốn chỉnh hình/chữ/âm.
5. **Thứ tự thực hiện**:
   - *Đề xuất*: Làm trọn **Đợt 1 + Đợt 2** (chặn rủi ro `§13 Maps`, chữa xung đột `SOUND_CRAFT`, sửa bug `feedback`/`poster`/`rightsChecks`, thêm Safe Zone 9:16 + Preflight + `cues` + kho font local) → sau đó mới chạy phim đối chứng `Brick Toy` (hoặc 1 phim 60–90s mới với `VIDEO_FILM_REVIEW_VIA=mcp`) để đo hiệu quả tổng thể một lần cho đỡ tốn hạn mức Claude. Bạn chốt triển khai từ Đợt 1 luôn hay muốn điều chỉnh điểm nào trước?
