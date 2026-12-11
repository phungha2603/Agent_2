# Kế hoạch: phim phong cách — tiếng động dưới giọng + ảnh thật từ nguồn tin

> Opus 5.5 viết ngày 2026-12-09, Sonnet triển khai. CEO chốt cùng ngày. Làm theo đúng thứ tự các bước; mỗi bước xong khi lệnh ở "Xong khi" qua. Chỉ áp dụng cho **phim phong cách** (`job.engine === "styled"`), không đụng kiểu dựng khác.
> Đọc trước: `AGENTS.md` (quy ước), `docs/auto-video.md` mục "Phim phong cách". `service.ts`, `styledFilm.ts`, `script.ts`, `collab.ts` dài: Grep rồi Read có `offset`/`limit`.

## 0. Quyết định đã chốt (đừng hỏi lại)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Tiếng động chất liệu (bút, phấn, giấy…) đo bằng **LUFS ngắn hạn (3 s, ITU BS.1770 qua ffmpeg `ebur128`)**, không đo RMS nữa | Video "Vàng tăng 2,5 triệu…" (`data/video/jobs/vid-1796737532105-nw46/film`) đạt luật cũ (bút −14 dB RMS dưới giọng) mà người xem vẫn thấy bút to hơn giọng. Đo lại từng lớp âm thanh: bút trung bình thấp hơn giọng 11,3 LU, lúc gần nhất chỉ thấp hơn 4,4 LU; bút kêu suốt 98% thời gian giọng nói; trên loa điện thoại (bỏ dải dưới 500 Hz) khoảng cách còn khoảng 7 LU. Bút nằm ở 550–5200 Hz, trùng dải phụ âm của giọng |
| D2 | Luật mới: khi giọng nói, tiếng chất liệu thấp hơn giọng **20–24 LU**; không quãng 3 s nào gần giọng hơn **12 LU**; tiếng chất liệu tự nhỏ xuống trong lúc có lời (giống nhạc); khoét dải 2–4 kHz của tiếng chất liệu. Nhạc giữ 14–18 dưới giọng (CEO chốt ngày 2026-12-08) nhưng nay tính bằng LU | Xem D1 |
| D3 | Máy đo bằng mã: người dựng xuất thêm từng lớp âm thanh (stem) vào `out/stems/`; `measureStyledFilm` đo các file này và báo lỗi `source: "check"` để vòng sửa tự chạy | Không trông vào việc Claude tự giác |
| D4 | **Không** sửa lại video vàng cũ | CEO chốt |
| D5 | Số link nguồn đọc được tăng từ **3 lên 5** (`MAX_LINKS`) | Tin xu hướng thường có hơn 3 nguồn |
| D6 | Code của mình tải ảnh từ trang nguồn (ảnh đại diện `og:image` + ảnh trong bài kèm chú thích). **Giữ cả logo và ảnh đại diện tác giả** (ví dụ logo Man Utd); chỉ bỏ ảnh 1×1, ảnh `data:`, GIF, quảng cáo | CEO chốt |
| D7 | Thêm **Wikimedia Commons**: một công cụ dòng lệnh `commons-photo.mjs` (mã của mình) đặt vào thư mục phim; người dựng (Claude) gọi nó với từ khoá tiếng Anh khi cần ảnh minh hoạ chung. Công cụ chỉ nhận ảnh giấy phép CC0, Public domain, CC BY, CC BY-SA | Người dựng biết cảnh nào cần ảnh gì; giấy phép do mã kiểm, không do Claude |
| D8 | Bỏ lệnh cấm ảnh thật ("no photographs", "no logos, brands or real people") ở mọi prompt của phim phong cách **khi video bật ảnh thật**; thay bằng luật dùng ảnh có điều kiện. Vẫn không dùng ảnh do AI tạo | CEO chốt "cho phép dùng ảnh thật" |
| D9 | Có ô chọn "Dùng ảnh thật…" khi tạo video phim phong cách, **mặc định bật**; nút "Làm video" từ tab Xu hướng cũng bật | Đề xuất đã duyệt |
| D10 | Mỗi ảnh hiện trên hình phải có dòng ghi nguồn; ảnh dùng phải ghi vào `CREDITS`; mô tả YouTube có khối "Nguồn ảnh"; bước kiểm quyền (`rightsChecks`) cảnh báo khi có ảnh báo | Ảnh báo có bản quyền: chỉ trích dẫn tin tức (Điều 25 Luật SHTT), vẫn có thể bị khiếu nại trên YouTube. CC BY/BY-SA bắt buộc ghi công |
| D11 | Khi bật ảnh, ảnh dùng trong phim **không bị cắt méo, đổi màu hay sửa nội dung** (logo giữ nguyên tỉ lệ, màu). Được lồng vào thế giới phong cách (ảnh in dán băng keo, kẹp trên bảng, khung trong cảnh), không phủ kín khung. **Thay 2026-12-10 (việc 25, CEO chốt):** ở phim có `styled.viewer.photos`, ảnh báo đủ nét được làm ảnh chính cỡ lớn, tối đa `viewer.photos.max` ảnh mỗi phim; xem mục 4 của [plan-video-film-feedback.md](plan-video-film-feedback.md). Phim cũ giữ luật này | Giữ phong cách; trích dẫn hợp lý |

## 1. Việc không được làm

- Không đổi `FOOTAGE_CATEGORY` / `autoStyles`: AI vẫn không tự chọn nhóm `Edit & Documentary`.
- Không đổi `MIX_TARGET` (−14 LUFS, đỉnh −1 dBTP) hay `mux.sh` của thư viện. Không sửa gì trong thư mục Lemo-Opuscar (`LIB`), không chép nguyên văn `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md`.
- Giữ nguyên khối ghi đè Maps (mục 13) trong `styledFilmPrompt` và `userSettingsOnly: true` của lượt dựng.
- Không để Claude tự tải ảnh từ web bằng cách khác ngoài `sources/` và `commons-photo.mjs` (prompt phải nói rõ).
- Không ghi email hay tên người dùng vào User-Agent khi gọi Wikimedia/báo: dùng `AutoVideo/1.0 (styled film builder)`.
- Không đụng kiểu dựng `collab`, `lumreels`, series: luật ảnh chỉ thêm khi `styledOf(job)` có và `job.sourcePhotos?.on`.
- Không đếm token/chi phí (trừ phần đã có của phim phong cách).
- Không commit/push khi chưa được CEO bảo.

## 2. Các bước

### Bước 1 — Luật âm thanh mới trong prompt (`styledFilm.ts`)

Sửa `soundCraft` (khoảng dòng 551–565):
1. Dòng "Levels while the voice speaks (RMS against the voice)…" thay bằng (giữ giọng văn tiếng Anh):
   - Levels are short-term loudness (EBU R128, 3 s windows, K-weighted, e.g. ffmpeg `ebur128`), measured while the voice speaks: music bed 14–18 LU under the voice; the style's material foley 20–24 LU under, and in no 3-second window closer than 12 LU; accents 8–12 dB under by their own RMS (khoảnh khắc ngắn, không đo theo LU).
   - Lý do một câu: hiss of a pen or chalk sits in the 1–5 kHz band of the consonants and on a phone speaker sounds far louder than its RMS says.
2. Dòng "Ducking": thêm tiếng chất liệu: duck it 4–6 dB under each phrase with the same 0.3 s / 0.6 s ramps, back up in the gaps; cut 2–4 kHz on the foley as on the music (about 6 dB).
3. Dòng "Material foley… keep it as STYLE.md describes, running under the voice": sửa thành "keep its character as STYLE.md describes, but it lives in the gaps: under a phrase it is a texture, not a voice of its own; thin it out (fewer events) where it runs under speech for long stretches".
4. Thêm dòng "Stems": mix.py (hoặc script trộn tương đương) ghi thêm, cùng tần số mẫu và độ dài với bản mix, **sau khi đã áp mọi gain/duck/EQ, trước limiter**: `out/stems/voice.wav`, `out/stems/music.wav`, `out/stems/foley.wav` (tiếng chất liệu + ambience), `out/stems/accents.wav`. "The pipeline measures these against the rules above; a missing stem is reported as a fault." Gợi ý câu tự đo: `ffmpeg -i out/stems/foley.wav -af ebur128 -f null -`.
5. Thêm hằng số xuất ra:
   ```ts
   export const STEM_RULES = { musicUnder: [14, 18], foleyUnder: [20, 24], foleyClosest: 12, tolerance: 2 } as const;
   ```
   và dùng các số này trong chữ của `soundCraft` (không gõ tay số lần hai).
6. `filmFixPrompt` (khoảng dòng 926, câu "A note marked [measured by code]…"): thêm "or the stems in out/stems (music and foley against the voice, short-term loudness)" và nhắc: sửa mức ở script trộn, ghi lại stems, rồi mux lại.

Xong khi: `npx tsc -p . --noEmit` sạch; `npx vitest run test/video.test.ts test/styledUsage.test.ts` qua (nếu test nào kiểm chữ "RMS against the voice" thì sửa test theo chữ mới).

### Bước 2 — Máy đo stems (`music.ts` + `styledFilm.ts` + `service.ts`)

1. `music.ts`: thêm `shortTermLoudness(file, ffmpeg): Promise<{ integrated: number; s: number[] } | undefined>` — chạy `ffmpeg -hide_banner -nostdin -i <file> -af ebur128=metadata=1,ametadata=print:key=lavfi.r128.S:file=<tmp> -f null -` (đã thử tay, chạy được), đọc file tạm, mỗi dòng `lavfi.r128.S=<số>` là một điểm mỗi 100 ms; `integrated` lấy từ dòng `I:` trong khối `Summary` của stderr. Tách phần đọc chữ thành hàm thuần `parseShortTerm(text)` để test. Xoá file tạm trong `finally`. Dùng `spawn` riêng (đừng dùng `run()` vì nó cắt output 20 000 ký tự).
2. `styledFilm.ts`: thêm hàm thuần
   ```ts
   export function stemProblems(voice: { integrated: number; s: number[] }, other: { s: number[] }, under: readonly [number, number], closest?: number): { median: number; worst: number; worstAt: number } & { problem?: string }
   ```
   - Cửa sổ "đang nói": `voice.s[i] >= voice.integrated - 15` và `> -70`.
   - `diff = other.s[i] - voice.s[i]` trên các cửa sổ đó; `median`, `worst` (lớn nhất), `worstAt = i / 10` giây.
   - Lỗi khi `median > -(under[0] - STEM_RULES.tolerance)` (với foley: trung vị gần hơn 18 LU; nhạc: gần hơn 12 LU) hoặc (có `closest`) `worst > -closest`. Chữ lỗi tiếng Việt, ví dụ: `Tiếng động chất liệu chỉ thấp hơn giọng ${-median} LU (trung vị khi đang nói; mục tiêu 20–24), lúc gần nhất ${-worst} LU ở giây ${worstAt}`.
3. `service.ts` `measureStyledFilm` (khoảng dòng 2113–2138), sau phần `mixBad`:
   - Đọc `out/stems/voice.wav`, `music.wav`, `foley.wav` trong `brief.project`. Thiếu `voice.wav` hoặc `foley.wav` → một issue `{ scene: 1, at: 0, problem: "Thiếu out/stems/… nên máy không đo được tiếng động dưới giọng", fix: "Ghi stems như mục Sound craft rồi mux lại", source: "check" }`. Không có `music.wav` thì bỏ qua phần nhạc.
   - Có đủ: gọi `stemProblems` cho foley (`STEM_RULES.foleyUnder`, `STEM_RULES.foleyClosest`) và nhạc (`STEM_RULES.musicUnder`, không `closest`). Mỗi lỗi thành một issue `source: "check"`, `scene` = cảnh chứa `worstAt` (dùng `sceneAt` có sẵn), `fix`: "Hạ tiếng chất liệu, cho nó nhỏ xuống dưới mỗi câu nói và khoét 2–4 kHz; ghi lại stems rồi mux lại".
   - Ghi log một dòng số đo kể cả khi đạt: `Máy đo tiếng dưới giọng: tiếng động −X LU (gần nhất −Y), nhạc −Z LU.`
   - ffmpeg lỗi → log "⚠ …" và bỏ qua (như phần mix).
4. Test mới `test/styledStems.test.ts`:
   - `parseShortTerm` đọc đúng một mẫu output nhỏ (tự viết 5–6 dòng `lavfi.r128.S=`).
   - `stemProblems` với dãy giả có trung vị −11,3 và đỉnh −4,4 (số đo của video vàng) → có lỗi; dãy trung vị −22, đỉnh −14 → không lỗi; cửa sổ giọng im lặng không được tính.

Xong khi: `npx tsc -p . --noEmit` sạch; `npx vitest run test/styledStems.test.ts test/video.test.ts` qua.

### Bước 3 — 5 link nguồn (`brief.ts`, giao diện)

1. `brief.ts`: `MAX_LINKS = 5`. Vì có thể 5 bài × 6000 ký tự: đổi `MAX_DOC` 6000 → 5000 và `MAX_IN_PROMPT` 14 000 → 22 000.
2. `video.js` dòng ~193: chữ "tối đa 3 link" → "tối đa 5 link".
3. `trends.js` dòng ~459 (`t.items.slice(0, 3)` khi dựng chữ "Nguồn:") → `slice(0, 5)`. Không đổi dòng 76 (ghim).
4. Test (thêm vào `test/videoHardening.test.ts`): `linksIn` với 7 link trả về đúng 5 link đầu, không trùng.

Xong khi: tsc sạch; `npx vitest run test/videoHardening.test.ts` qua; `node --check src/dashboard/public/video.js && node --check src/dashboard/public/trends.js`.

### Bước 4 — Kiểu dữ liệu và cờ bật ảnh

1. `types.ts` (video, nơi có `sourceDocs?` dòng ~263):
   ```ts
   export interface SourcePhoto { file: string; url: string; page: string; site: string; caption?: string; alt?: string; kind: "og" | "figure" | "img"; width?: number; height?: number }
   // trên VideoJob:
   sourcePhotos?: { on: true; fetched?: boolean; items?: SourcePhoto[] };
   ```
   và `sourceDocs` thêm `photos?: { url: string; caption?: string; alt?: string; kind: SourcePhoto["kind"] }[]`.
2. `service.ts` hàm tạo video (khoảng dòng 960–1035): input thêm `sourcePhotos?: boolean | string`; chỉ khi `input.engine === "styled"` và giá trị là `true`/`"true"` thì `job.sourcePhotos = { on: true }`.
3. Kiểm `dashboard/server.ts` xem route tạo video có truyền nguyên body không; nếu lọc từng trường thì thêm `sourcePhotos`.

Xong khi: tsc sạch.

### Bước 5 — Lấy ảnh từ trang nguồn (`brief.ts` + file mới `sourcePhotos.ts`)

1. `brief.ts`:
   - Export `assertPublicUrl` (đang dùng nội bộ) để file mới dùng lại.
   - Trong `fetchSources`, khi trang là HTML: ngoài chữ, gọi `photoCandidates(body, currentUrl)` (bước 5.2) và trả về `photos` (tối đa 15 mỗi trang) cùng `text`. Không tải thêm trang nào.
2. File mới `src/integrations/video/sourcePhotos.ts`:
   - `photoCandidates(html, pageUrl)`: hàm thuần, thứ tự ưu tiên:
     1. `<meta property="og:image">` / `<meta name="twitter:image">` → `kind: "og"`.
     2. `<figure>…<img>…<figcaption>` → `kind: "figure"`, `caption` = chữ của `figcaption` (dùng `htmlText`).
     3. Các `<img>` còn lại → `kind: "img"`.
     - Lấy URL từ `src`, `data-src`, `data-original`, `data-lazy-src`, hoặc ứng viên rộng nhất của `srcset`/`data-srcset`; đổi thành URL tuyệt đối theo `pageUrl`.
     - **Giữ** logo và ảnh tác giả (D6). Bỏ: `data:`; đuôi `.gif`; `width`/`height` khai báo ≤ 2; host quảng cáo/đo lường (`doubleclick`, `googlesyndication`, `googletagmanager`, `facebook.com/tr`, `adtima`, `admicro`, `ads.`); URL trùng.
     - `alt` lấy từ thuộc tính `alt`.
   - `downloadSourcePhotos(docs, dir, opts: { fetchImpl?, signal?, log? }): Promise<SourcePhoto[]>`:
     - Tối đa 8 ảnh mỗi trang, 24 ảnh mỗi video; mỗi file ≤ 8 MB (đọc có giới hạn như `readCappedBuffer` của `sfx.ts`); hết 20 s mỗi ảnh.
     - Mỗi lần chuyển hướng đều qua `assertPublicUrl` (giống `fetchSources`, tối đa 5 lần).
     - Header: `User-Agent` như `fetchSources`, `Referer: <trang nguồn>` (nhiều CDN báo Việt chặn ảnh không có Referer), `Accept: image/*`.
     - Nhận `content-type` `image/jpeg|png|webp|avif|svg+xml`; loại khác bỏ qua.
     - Ảnh raster: đo kích thước bằng `imageSize` (`imageFix.ts`); nhỏ hơn 64 px cạnh ngắn thì bỏ (ảnh đệm); không đo được thì vẫn giữ.
     - Bỏ ảnh trùng theo sha1 nội dung.
     - Tên file `src-<số trang>-<số thứ tự>.<đuôi>`, ghi vào `dir`; ghi `photos.json` (mảng `SourcePhoto`, `file` là tên file tương đối) bằng `writeFileAtomic`.
     - Lỗi từng ảnh chỉ ghi log, không làm hỏng video.
3. `service.ts` ngay sau khối `fetchSources` (khoảng dòng 1557–1562): nếu `job.engine === "styled" && job.sourcePhotos?.on && !job.sourcePhotos.fetched` và có `sourceDocs` có `photos`: gọi `downloadSourcePhotos` vào `path.join(this.jobDir(job.id), "film", "sources")`, lưu `items`, `fetched = true`, `save()`, log `Đã lấy N ảnh từ các trang nguồn (giữ cả logo).`. Trường hợp `sourceDocs` đã có từ lần chạy trước mà chưa lấy ảnh vẫn phải chạy.
4. `styledFilm.ts`: thêm `"sources"` và `"commons-photo.mjs"` vào `OURS` (để lần dựng sau không coi là sản phẩm của lần chạy trước).
5. Test mới `test/styledPhotos.test.ts`:
   - HTML mẫu có og:image, figure + figcaption, `data-src`, `srcset`, logo (`/logo.png`), ảnh 1×1, ảnh `data:`, GIF, ảnh `doubleclick` → đúng danh sách, logo vẫn còn.
   - `downloadSourcePhotos` với `fetchImpl` giả: bỏ `text/html`, bỏ file quá 8 MB, chặn URL `http://127.0.0.1/…`, giới hạn 8 mỗi trang, ghi `photos.json`.

Xong khi: tsc sạch; `npx vitest run test/styledPhotos.test.ts test/videoHardening.test.ts` qua.

### Bước 6 — Công cụ Wikimedia Commons (`commonsPhoto.mjs`)

1. File mới `src/integrations/video/commonsPhoto.mjs` (JS thuần, Node 22, không thư viện ngoài), chạy: `node commons-photo.mjs "<english query>" [--max 4]` trong thư mục phim.
   - Gọi `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=<query> filetype:bitmap&gsrnamespace=6&gsrlimit=20&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1600`, header `User-Agent: AutoVideo/1.0 (styled film builder)`.
   - Export hàm thuần `allowedLicense(shortName)`: nhận `CC0`, `Public domain`/`PD…`, `CC BY x.y`, `CC BY-SA x.y`; từ chối mọi thứ có `NC`, `ND`, `GFDL` đơn thuần, `Fair use`, rỗng.
   - Bỏ ảnh cạnh ngắn < 600 px và `mime` không phải jpeg/png/webp.
   - Tải `thumburl` (tối đa `--max`, mặc định 4, trần 6) vào `sources/commons/<slug từ khoá>-<n>.<đuôi>`; trần 30 ảnh Commons mỗi phim (đếm file đã có).
   - Nối vào `sources/photos.json` mục `{ file, url, page: descriptionurl, site: "Wikimedia Commons", author (bỏ thẻ HTML của Artist), license, licenseUrl, caption (ImageDescription, bỏ HTML, ≤ 200 ký tự), kind: "commons", width, height }` (mở rộng `SourcePhoto.kind` thêm `"commons"` và trường tuỳ chọn `author`, `license`, `licenseUrl`).
   - In ra mỗi ảnh đã lưu một dòng JSON; không tìm được thì in `{"found":0}` và thoát mã 0.
   - Chạy được khi import để test (chỉ chạy `main` khi là file được gọi trực tiếp).
2. `service.ts` `produceStyled`: khi `job.sourcePhotos?.on`, chép file này vào `film/commons-photo.mjs` (giống `FILM_CHECK_SRC`, dòng ~1999) và truyền `photos` vào `FilmBrief` (bước 7).
3. Test (thêm vào `test/styledPhotos.test.ts`): `allowedLicense` với `"CC BY-SA 4.0"` → nhận, `"CC BY-NC 2.0"` → từ chối, `"Public domain"` → nhận, `"GFDL"` → từ chối, `""` → từ chối.

Xong khi: tsc sạch; test qua; `node --check src/integrations/video/commonsPhoto.mjs`. Không gọi mạng thật trong test.

### Bước 7 — Prompt (bỏ lệnh cấm ảnh khi bật ảnh)

Tạo ở `script.ts` một chỗ dùng chung:
```ts
export const photosOf = (job: object) => (job as VideoJob).sourcePhotos?.on ? ((job as VideoJob).sourcePhotos!.items ?? []) : undefined;
export const filmPhotoRule = (items: SourcePhoto[]) => `...`;
```
`filmPhotoRule` (tiếng Anh) nói: phim vẫn vẽ bằng code, nhưng một cảnh nói đúng về một sự vật/sự kiện/người/đội có trong ảnh nguồn được dùng ảnh thật hoặc logo đó; trong "visual" ghi `photo: <file>` và điều ảnh làm trong cảnh; một cảnh tối đa một ảnh, cả phim tối đa 6; ảnh chung chung (thỏi vàng, sân vận động…) người dựng có thể lấy từ Wikimedia Commons nên "visual" có thể ghi `photo: commons "<english words>"`; không bịa ảnh không có trong danh sách. Kèm danh sách tối đa 24 dòng `- <file> · <site> · <caption hoặc alt, ≤ 100 ký tự>`.

Luật kịch bản mới phải có ở **đủ 4 chỗ** (quy ước `AGENTS.md`): `scriptPrompt`, `styledCritiquePrompt`, `styledReviewPrompt`, `polishPrompt`. Cụ thể:
1. `script.ts` `scriptPrompt`: biến `visual` của nhánh `film` (dòng ~374) — khi `photosOf(job)` có thì thay "never a photograph or filmed footage" bằng "never filmed footage; a real photograph only as filmPhotoRule says"; tiêu đề "--- The film (drawn entirely in code, no photographs) ---" (dòng ~407) thành "(drawn in code, with real photographs from the sources where a scene is about them)" và nối `filmPhotoRule(...)` sau dòng phong cách.
2. `script.ts` `polishPrompt` (dòng ~177): cùng cách đổi tiêu đề + nối `filmPhotoRule`.
3. `collab.ts` `styledCritiquePrompt` (dòng ~369) và `styledReviewPrompt` (dòng ~388): câu "drawn entirely in code (animated graphics — no photographs, no footage)" đổi tương tự; ở danh sách REJECT (dòng ~397) "(a photograph, a real person, filmed footage)" thành "(filmed footage, or a photograph that is not in the photo list and not a Commons search)" khi bật ảnh. Nối `filmPhotoRule`.
4. `styledFilm.ts`:
   - `FilmBrief` thêm `photos?: { items: SourcePhoto[]; commons: boolean }`.
   - Prompt chọn phong cách (dòng ~252, "no photographs, no generated pictures"): khi bật ảnh thì "drawn in code, with a few real photographs or logos from the news sources placed in the style's world — no generated pictures". Lần theo `styleDebate` xem job/tham số tới đó thế nào và truyền cờ.
   - `styledFilmPrompt`: dòng "Story… no logos, brands or real people" (dòng ~619) khi bật ảnh đổi thành "no logos, brands or real people except in the photographs below". Thêm mục "- Real photographs" với: danh sách `sources/photos.json` (đường dẫn, số ảnh); mở xem từng ảnh (Read) trước khi dùng; dùng ở cảnh có `photo:` trong "visual" hoặc cảnh nói đúng sự vật đó; ảnh là một vật trong thế giới phong cách (STYLE.md quyết định cách: ảnh in dán, kẹp, khung…), không phủ kín khung; không cắt méo, đổi màu, sửa nội dung ảnh hay logo; tối đa một ảnh mỗi cảnh, sáu ảnh cả phim; dòng ghi nguồn đọc được (`Ảnh: <site>` hoặc `Ảnh: <author> / Wikimedia Commons, <license>`) nằm trong vùng an toàn và khai báo trong `window.TEXTS` với `pass: true` suốt lúc ảnh hiện; ảnh chung lấy bằng `node commons-photo.mjs "<english words>"` (chỉ công cụ này, không tải ảnh nào khác từ web, không ảnh do AI tạo); mỗi ảnh dùng một dòng trong CREDITS đúng dạng `photo: sources/<file> | <site hoặc author> | <license, hoặc "© <site>, trích dẫn tin tức"> | <page url>`; không ảnh nào hợp thì vẽ như cũ.
   - Hai prompt xem phim (dòng ~823 và ~867, "It was drawn entirely in code"): khi bật ảnh thêm "with real photographs from news sources or Wikimedia Commons placed in it on purpose: a photograph is not a fault; one without a readable credit line, stretched, recoloured or covering the whole frame is". Lần theo chỗ gọi để có cờ.
   - `filmFixPrompt`: khi `o.photos` có, nhắc giữ luật ảnh như bản dựng.
5. `service.ts` `produceStyled`: `brief.photos = job.sourcePhotos?.on ? { items: job.sourcePhotos.items ?? [], commons: true } : undefined`. Thêm `job.sourcePhotos?.on` vào chuỗi `key` của `hash("film", …)` để bật/tắt ảnh thì dựng lại.
6. Test (thêm vào `test/styledPhotos.test.ts`): với job phim phong cách có `sourcePhotos: { on: true, items: [1 ảnh] }`, cả 4 prompt kịch bản + `styledFilmPrompt` chứa tên file ảnh và không còn "no photographs"; với job không bật ảnh, các prompt giữ nguyên chữ cũ (chứa "no photographs"). Prompt vẫn bắt đầu bằng đúng chữ đầu cũ (`SCRIPT REVIEW:`, `STYLED FILM:`…).

Xong khi: tsc sạch; `npx vitest run test/styledPhotos.test.ts test/video.test.ts test/videoEnglish.test.ts test/styledUsage.test.ts` qua.

### Bước 8 — Giao diện

1. `video.js` trong khối `#vid-styled` (dòng ~153–158), sau ô "Tự duyệt": thêm
   `<label class="panel-sub vid-check"><input type="checkbox" id="vid-source-photos" checked /> Dùng ảnh thật: ảnh và logo từ các link nguồn, ảnh giấy phép mở từ Wikimedia Commons. Ảnh báo có bản quyền: phim chỉ trích dẫn và ghi nguồn trên hình, YouTube vẫn có thể báo vi phạm.</label>`
   - Sửa câu mô tả bên dưới "Không dùng ảnh hay video AI nên không bị "mùi AI"" thành "Không dùng ảnh hay video do AI tạo."
   - Gửi `sourcePhotos: engine === "styled" && $("#vid-source-photos").checked ? true : undefined` cạnh `autoApprove` (dòng ~1773). Nếu ô "Tự duyệt" được nhớ trong `saveFormChoices` thì nhớ ô này theo cùng cách.
   - `applyTrendHandoff`: đặt `$("#vid-source-photos").checked = true`.
   - Dòng tóm tắt video (dòng ~1068): thêm `· ảnh thật` khi `job.sourcePhotos?.on`.
2. Không emoji, chữ ≥ 12px ([docs/dashboard-ui.md](dashboard-ui.md)).

Xong khi: `node --check src/dashboard/public/video.js`.

### Bước 9 — Ghi công ảnh khi đăng (`seo.ts`, `service.ts`)

1. `seo.ts`:
   - Hàm thuần `photoCredits(credits: string): { news: string[]; open: string[] }` đọc các dòng bắt đầu bằng `photo:` trong CREDITS; `open` = dòng có CC0/Public domain/CC BY/CC BY-SA, còn lại là `news`.
   - `filmCreditsCheck`: bỏ qua dòng `photo:` (để `NEEDS_CREDIT` không bắt nhầm).
   - `rightsChecks` thêm mục ảnh khi có dòng `photo:`: có `news` → `ok: false`, chữ "Ảnh thật: N ảnh báo (bản quyền của báo, dùng để trích dẫn tin tức, đã ghi nguồn trên hình). YouTube vẫn có thể báo vi phạm; xem film/CREDITS." Chỉ `open` → `ok: true`, "Ảnh thật: M ảnh giấy phép mở từ Wikimedia Commons, đã ghi công trong mô tả."
   - `publishText`: thêm tham số tuỳ chọn `photos?: string[]` (các dòng credit đã rút gọn: `<site hoặc author> — <license> — <page url>`); thêm khối "Nguồn ảnh:" (tiếng Anh: "Photo credits:") ngay trước dòng nhạc, không bị cắt bởi giới hạn 5000 ký tự (cùng cách với `credit`).
2. `service.ts` dòng ~2903: đọc `film/CREDITS` (như dòng ~2822) và truyền danh sách ảnh vào `publishText` khi `job.engine === "styled"`.
3. Test: `photoCredits` + `publishText` có khối "Nguồn ảnh" (thêm vào `test/styledPhotos.test.ts`).

Xong khi: tsc sạch; test qua.

### Bước 10 — Tài liệu

1. [docs/auto-video.md](auto-video.md) mục Phim phong cách: thêm 2 đoạn ngắn: (a) luật tiếng dưới giọng (LU, stems, máy đo) kèm số đo video vàng làm lý do; (b) ảnh thật: nguồn, giới hạn, Commons, ghi công, cảnh báo bản quyền; sửa "3 link" thành "5 link" nếu có.
2. `AGENTS.md`, bảng "Muốn sửa X thì xem Y", dòng phim phong cách: thêm `sourcePhotos.ts` (ảnh từ trang nguồn), `commonsPhoto.mjs` (Wikimedia Commons), `stemProblems`/`STEM_RULES` (máy đo tiếng dưới giọng).
3. [docs/external-repos.md](external-repos.md): nếu file có mục dịch vụ ngoài (Openverse…) thì thêm Wikimedia Commons API (giấy phép nhận được, User-Agent chung). Không thêm vào `github-sources.json` (không phải repo).
4. Sơ đồ ở `/flows`: theo [docs/flow-diagrams.md](flow-diagrams.md), thêm bước "lấy ảnh nguồn" và "đo stems" vào sơ đồ phim phong cách nếu sơ đồ có các bước tương ứng (đọc nguồn, đo phim). Nếu việc này dài thì để lại, ghi vào `PLAN.md`.
5. `PLAN.md`: cập nhật dòng 11 theo trạng thái thật (đã làm tới bước nào; còn chờ CEO gì).

### Bước 11 — Kiểm tra cuối

- `npx tsc -p . --noEmit` sạch.
- `for f in src/dashboard/public/company/*.js; do node --check $f; done`; `node --check` cho `video.js`, `trends.js`, `commonsPhoto.mjs`.
- `npx vitest run` cả bộ (5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox). Báo đúng số test qua/hỏng.
- **Không commit**: báo CEO và chờ lệnh.

## 3. Chờ CEO (sau khi mã xong)

1. Khởi động lại dashboard.
2. Dựng một phim phong cách từ một chủ đề tab Xu hướng có ≥ 4 link (nút "Làm video", ô "Dùng ảnh thật" bật): xem log "Đã lấy N ảnh", "Máy đo tiếng dưới giọng", nghe tiếng động trên điện thoại, xem ảnh có ghi nguồn.
3. Quyết định sau khi nghe: giữ hay chỉnh các số 20–24 / 12 LU (`STEM_RULES`).
