# Phim phong cách: ảnh chủ kênh đính kèm, có chú thích (việc 28)

> Trạng thái: code xong và đã commit 2026-12-12; còn chạy thật (mục 10). Người làm: Sonnet, theo đúng thứ tự mục 8.
> File này đủ để làm mà không phải hỏi lại. Chỗ nào ghi **[dừng]** thì báo CEO rồi chờ.

## 0. Đọc nhanh

CEO muốn đưa ảnh của mình (tải file, kéo thả, hoặc dán từ bộ nhớ tạm) kèm chú thích vào một video giải thích dựng bằng phim phong cách, để kịch bản và hình bám vào tư liệu đó.

Cách làm: ảnh đính kèm đi chung đường với ảnh thật đang có (`film/sources/photos.json`, `job.sourcePhotos.items`) nhưng mang loại mới `kind: "own"`. Khác ảnh báo ở bốn điểm:

1. Được ưu tiên cao: cảnh nào nói về thứ trong ảnh thì dùng ảnh đó, thay cho cảnh vẽ và thay cho ảnh báo cùng nội dung.
2. Chú thích là dữ kiện CEO đã xác nhận, ngang hàng bản nghiên cứu.
3. Không cần dòng ghi nguồn. Chỉ ghi khi CEO điền ô "Nguồn ảnh".
4. Thêm được sau khi video đã tạo, ở hai cổng duyệt của CEO.

Quy ước chữ: "ảnh own" là ảnh CEO đính kèm; "ảnh báo" là ảnh tải từ link nguồn (`og`/`figure`/`img`); "chủ kênh" và "CEO" là một người.

## 1. Quyết định đã chốt (CEO, 2026-12-12)

| # | Quyết định | Hệ quả trong code |
|---|---|---|
| Q1 | Ảnh own **ưu tiên cao, không bắt buộc** | Luật trong prompt nói "dùng khi có cảnh hợp, bỏ khi không cảnh nào hợp". Không có máy đo nào làm phim rớt vì thiếu ảnh own. Chỉ đếm "đã dùng a/b" để CEO thấy |
| Q2 | Chú thích **là dữ kiện** cho kịch bản | Khối ảnh own trong prompt kịch bản ghi rõ chú thích ngang hàng bản nghiên cứu; người duyệt không bác một câu lấy từ chú thích |
| Q3 | Để trống ô nguồn thì **không ghi nguồn**, chỉ đưa ảnh vào | Ảnh own không có `credit` thì không có dòng ghi nguồn trên hình, không có dòng trong mô tả. Người xem phim (bước review) không được báo lỗi "thiếu dòng ghi nguồn" cho ảnh own |
| Q4 | Cho **thêm ảnh sau khi tạo video**, chấp nhận viết lại kịch bản và tốn thêm token Claude | Hành động mới ở bước duyệt kịch bản và duyệt video: thêm ảnh, đưa video về bước viết kịch bản, phim dựng lại |

Lý do của Q4 (lời CEO): video làm ra chưa được CEO đồng ý thì CEO đưa ảnh đề xuất để thay một số khung cảnh, ảnh nguồn hoặc cảnh vẽ.

## 2. Phương án đã cân nhắc

| Phương án | Vì sao không chọn |
|---|---|
| Ảnh own là một hệ riêng (thư mục riêng, prompt riêng) | Phải lặp lại luật kích thước, `MAIN_PHOTOS`, `filmCheck --photos`, `CREDITS`. Đi chung `photos.json` thì các máy đo có sẵn dùng lại được |
| Thêm ảnh sau chỉ sửa bản dựng (`revise_film`), giữ kịch bản | Rẻ hơn, nhưng lời đọc không đổi nên ảnh mới có thể không khớp câu nào. CEO chọn viết lại kịch bản (Q4) |
| Cho AI viết kịch bản nhìn ảnh | Bước Claude viết và duyệt kịch bản không có công cụ (quy ước lõi). Chỉ người dựng mở được file ảnh; người viết kịch bản đọc chú thích |
| Máy đo bắt buộc mọi ảnh own xuất hiện | Trái Q1 |

## 3. Giới hạn và số

| Thứ | Giá trị | Ghi chú |
|---|---|---|
| Số ảnh own mỗi video | tối đa 8 (cộng dồn cả lần thêm sau) | `OWN_MAX = 8` |
| Dung lượng mỗi ảnh | 8 MB | cùng mức `MAX_PHOTO_BYTES` của ảnh báo |
| Loại file | jpg, jpeg, png, webp | HEIC bị từ chối với câu "Ảnh HEIC chưa nhận được: đổi sang JPG hoặc chụp màn hình rồi dán." |
| Cạnh ngắn tối thiểu | 64 px | như ảnh báo |
| Chú thích | bắt buộc, 10–300 ký tự | sau khi `trim` và gộp khoảng trắng |
| Nguồn ảnh (`credit`) | tuỳ chọn, tối đa 80 ký tự | |
| "Dùng cho" (`use`) | tuỳ chọn, tối đa 200 ký tự, chỉ có khi thêm sau | ví dụ "thay cảnh vẽ sân vận động ở cảnh 3" |
| Tổng ảnh trong phim | vẫn theo `PhotoRules.max` (12) hoặc 6 với phim không có `viewer` | ảnh own tính trong tổng này |

## 4. Dữ liệu

### 4.1. Kiểu (`src/integrations/video/types.ts`)

```ts
/** A photograph the owner attached to a styled film, with the caption the writers treat as fact. */
export interface OwnPhoto {
  /** File name in film/sources and in <job>/own: own-1.jpg, own-2.png… The number never changes once given. */
  file: string;
  caption: string;
  /** Shown as the credit line only when the owner wrote one. */
  credit?: string;
  /** Added after the film was made: what the owner wants it to stand in for. */
  use?: string;
  width?: number;
  height?: number;
  /** ISO time when it was added after the order; absent for photographs attached at the order. */
  added?: string;
}
```

- `SourcePhoto.kind` thêm `"own"`. Thêm hai trường tuỳ chọn vào `SourcePhoto`: `credit?: string`, `use?: string`.
- `VideoJob.sourcePhotos` thành `{ on: true; fetched?: boolean; items?: SourcePhoto[]; own?: OwnPhoto[] }`.

### 4.2. Nơi lưu file

| Nơi | Nội dung | Ai ghi |
|---|---|---|
| `data/video/photos/<16 ký tự sha1>.<đuôi>` | Ảnh vừa tải lên, chưa thuộc video nào (chỗ tạm) | route tải lên |
| `data/video/jobs/<id>/own/own-<n>.<đuôi>` | Bản gốc của video. Nguồn sự thật | `createExplainer`, `addOwnPhotos` |
| `data/video/jobs/<id>/film/sources/own-<n>.<đuôi>` + mục `kind: "own"` trong `photos.json` | Bản người dựng đọc | `syncOwnPhotos` |

Vì sao giữ bản gốc ở `<job>/own/`: thư mục `film/` có thể bị dọn hoặc dựng lại; `syncOwnPhotos` chép lại khi thiếu.

Chỗ tạm `data/video/photos/` được dọn theo tuổi: mọi file cũ hơn 7 ngày bị xoá khi dashboard khởi động (video đã có bản riêng nên không cần biết file còn được trỏ tới không).

## 5. Bẫy đã thấy trong code (đọc trước khi sửa)

1. `downloadSourcePhotos` (`sourcePhotos.ts`, dòng `const keep = …filter((p) => p.kind === "commons" || p.kind === "headline")`) ghi đè `photos.json` và bỏ mọi loại khác. Phải thêm `"own"` vào điều kiện giữ.
2. `service.ts` quanh dòng 1705: `job.sourcePhotos.items = await downloadSourcePhotos(…)` gán đè `items`. Ảnh own phải được gộp lại **sau** dòng này (bước 3 của mục 8).
3. Khối lấy ảnh ở dòng 1704 chỉ chạy khi có link nguồn có ảnh. Ảnh own phải vào `film/sources` cả khi video không có link nào: `syncOwnPhotos` gọi ngoài khối `if` đó.
4. `addHeadlineShots` dựng lại `items` từ "không phải headline" cộng headline: ảnh own nằm trong nhóm "không phải headline" nên được giữ. Đừng đổi hàm này.
5. `photoLine` (`script.ts`) và `photoSection` (`styledFilm.ts`) cắt chú thích còn 100 ký tự và in `p.site`. Ảnh own cần đủ 300 ký tự và không có `site`: viết dòng riêng cho ảnh own, không dùng lại `photoLine`.
6. `filmPhotoRule` và `photoSection` chỉ lấy 24 ảnh đầu (`slice(0, 24)`). Ảnh own đứng **đầu** `items` để không bị cắt.
7. `photoCredits` (`seo.ts`) xếp mọi dòng `photo:` không có giấy phép mở vào `news`, và `rightsChecks` báo `ok: false` cho `news`. Dòng của ảnh own phải được tách ra trước, nếu không CEO thấy cảnh báo bản quyền ảnh báo cho ảnh của chính mình.
8. `photoReview` (`styledFilm.ts`) bảo người xem phim rằng ảnh "without a readable credit line" là lỗi. Với Q3 phải có ngoại lệ cho ảnh own, nếu không mỗi phim mất một vòng sửa oan.
9. Dòng prompt sửa phim (`styledFilm.ts` quanh dòng 1085, "a credit line on screen for each") cũng cần ngoại lệ đó.
10. Bản nghiên cứu (`job.research`) chỉ viết một lần. Ảnh thêm sau không đi qua bước nghiên cứu, nên dữ kiện của chú thích phải tới người viết qua khối ảnh own trong prompt kịch bản (mục 6.1), không trông vào bản nghiên cứu.
11. `scriptPrompt` và `polishPrompt` ghi "Research brief (the only source of facts)", và `styledReviewPrompt` bác "a claim that does not match the brief (a new fact…)". Khối ảnh own phải nói rõ chú thích là ngoại lệ, đặt trong `filmPhotoRule` để có mặt ở cả 4 prompt.
12. Khi video có ảnh own mà `sourcePhotos` đang tắt (CEO bỏ chọn "Dùng ảnh thật" hoặc thêm ảnh sau): bật `{ on: true, fetched: true }`. Đặt `fetched: true` để không kéo theo việc tải ảnh báo mà CEO đã không chọn. Không đổi gì khi `sourcePhotos` đã bật.
13. `tsconfig` không bật `allowJs`: không import file `.mjs` vào TypeScript.
14. `commonsPhoto.mjs` đọc và ghi lại `photos.json`. Trước khi làm bước 3, đọc đoạn quanh dòng 66 của nó để chắc nó giữ nguyên các mục không phải của nó; nếu nó lọc theo `kind` thì sửa cho giữ `own` và ghi vào báo cáo.

## 6. Luật trong prompt

Mọi câu dưới đây là bản để chép; giữ ý, được sửa chữ cho khớp giọng prompt quanh nó. Phim không có ảnh own thì prompt **không đổi một ký tự** (có test).

### 6.1. Kịch bản: `filmPhotoRule` (`script.ts`)

`filmPhotoRule` đang được gọi ở đủ 4 chỗ bắt buộc: `scriptPrompt` và `polishPrompt` (qua `filmSection`), `styledCritiquePrompt`, `styledReviewPrompt` (`collab.ts`). Sửa một hàm là đủ; test phải kiểm cả 4.

- Tách `all` thành ba nhóm: `own` (`kind === "own"`), `heads` (`headline`), `items` (còn lại). Danh sách "Ảnh có trong phim" chỉ in `items` như cũ.
- Khi `own.length > 0`, chèn một khối **trước** danh sách `items`:

Tiếng Việt:
```
Ảnh chủ kênh đính kèm (ưu tiên cao): chủ kênh tự đưa các ảnh này vào và viết chú thích. Chú thích là dữ kiện chủ kênh đã xác nhận, ngang hàng bản nghiên cứu: lời đọc được dùng tên, con số, ngày tháng trong chú thích dù bản nghiên cứu không có; chỗ chú thích và bản nghiên cứu nói khác nhau thì theo chú thích. Không nói thêm điều chú thích không ghi về ảnh. Mỗi ảnh nên có một cảnh nói đúng về thứ trong ảnh ("visual" ghi "photo: <tên file>"); cảnh đó dùng ảnh này, không vẽ lại và không dùng ảnh báo cùng nội dung. Chỉ bỏ một ảnh khi không cảnh nào của video nói về nó. Dòng "Dùng cho" là điều chủ kênh muốn ảnh thay thế: làm theo. Ảnh này không cần dòng ghi nguồn, trừ khi có ghi "nguồn".
- own-1.jpg · <chú thích đủ 300 ký tự>[ · nguồn: <credit>][ · Dùng cho: <use>]
```

Tiếng Anh: cùng nội dung, mở đầu `Photographs the owner attached (high priority): …`, dòng ảnh dùng `credit:` và `Use for:`.

- Câu sẵn có "ảnh luôn có dòng ghi nguồn trên hình" / "each with a credit line on screen": khi có ảnh own thì nối thêm "(ảnh chủ kênh đính kèm thì theo khối riêng ở trên)" / "(the owner's attached photographs follow their own block above)". Không có ảnh own thì giữ nguyên câu cũ.
- Ảnh own đủ rộng vẫn mang dấu `[main]` như ảnh khác (`isMainPhoto` không đổi).

### 6.2. Người phê bình và người duyệt (`collab.ts`)

- `styledCritiquePrompt`: khi có ảnh own, thêm vào phần GỢI Ý (không phải PHẢI SỬA): "ảnh chủ kênh đính kèm có cảnh hợp mà chưa được dùng". Thêm vào PHẢI SỬA: "câu nói trái với chú thích của ảnh chủ kênh đính kèm".
- `styledReviewPrompt`: khi có ảnh own, thêm một câu sau danh sách REJECT: "A claim taken from the caption of a photograph the owner attached matches the brief by definition. An attached photograph left unused although a scene is about it is craft, not a reason to reject; a line that contradicts such a caption is a reason to reject."

### 6.3. Nghiên cứu (`researchPrompt`, `script.ts`)

Chỉ có tác dụng với ảnh đính kèm lúc tạo. Khi `photosOf(job)` có ảnh own, chèn trước dòng "Write a research brief…":

```
--- Photographs the owner attached, with the owner's captions ---
- own-1.jpg: <caption>
The captions are facts the owner confirms: use them as key facts, marked "chủ kênh xác nhận". Do not correct them; where your own knowledge disagrees, keep the caption and add one line saying what differs.
```

Không sửa `fieldResearchPrompt`.

### 6.4. Dựng: `photoSection` (`styledFilm.ts`)

- Danh sách sẵn có chỉ in ảnh không phải own. Câu "N were downloaded from the news pages…" đếm theo nhóm đó; khi nhóm đó rỗng mà có ảnh own thì không in câu "None could be downloaded from the sources."
- Khi có ảnh own, thêm một gạch đầu dòng con:

```
  · The owner attached ${n} photograph(s) of their own (sources/own-*, kind "own" in photos.json). They come first: a scene whose "visual" names one, or whose narration is about the thing in it, shows it — instead of drawing that thing and instead of a news photograph of the same thing. Follow "use for" where it is given. Leave one out only when no scene is about it, and name the ones you left out in your final answer. No credit line on screen for these, unless "credit" is given: then exactly that text, as a credit line (credit: true). Each one used gets a CREDITS line: `photo: sources/<file> | owner | attached by the owner | -`.
    · sources/own-1.jpg [main] · <caption, full> · credit: <credit> · use for: <use>
```

- Ảnh own khai trong `window.TEXTS` như mọi ảnh (`id: "photo:own-1.jpg"`, `photo: true`): luật kích thước `bigPhotoRule` và `filmCheck --photos` áp dụng nguyên như cũ. `MAIN_PHOTOS` (`styledRun.ts` dòng 105) đọc `items` nên tự có ảnh own, không cần sửa.

### 6.5. Người xem phim và prompt sửa (`styledFilm.ts`)

- `photoReview(big?: boolean, own?: boolean)`: khi `own`, nối "; a photograph the owner attached may carry no credit line — that is not a fault". Hai chỗ gọi (`filmReviewPrompt`, `filmWatchPrompt`) truyền `own` = phim có ảnh own. Thêm trường tuỳ chọn tương ứng vào kiểu tham số của hai prompt đó (cạnh `bigPhotos`) và điền ở nơi gọi trong `styledRun.ts`.
- Prompt sửa phim (dòng "keep the rules of the build — a credit line on screen for each…"): khi có ảnh own thì nối "(the owner's attached photographs, sources/own-*, carry a credit only where one was given)".

## 7. Giao diện và API

### 7.1. API

| Route | Thân | Trả về | Ghi chú |
|---|---|---|---|
| `POST /api/video/photos?ext=<đuôi>` | bytes thô của ảnh (`express.raw({ type: () => true, limit: "9mb" })`, theo mẫu route `/api/video/voices`) | `{ id, width, height }` | `video.addPhotoUpload(buf, ext)`; sai loại, quá 8 MB, hỏng, quá nhỏ thì `UserError` |
| `POST /api/video/explainer` (có sẵn) | thêm `ownPhotos?: { id, caption, credit? }[]` | như cũ | chỉ có nghĩa khi `engine` là `styled` |
| `POST /api/video/jobs/:id/photos` | `{ photos: { id, caption, credit?, use? }[], note?: string }` | `ok` | `video.addOwnPhotos(id, photos, note)` |
| `GET /api/video/jobs/:id/own/:file` | — | file ảnh | chỉ nhận tên khớp `/^own-\d+\.(jpg|png|webp)$/`; đường dẫn dựng từ `jobDir` + `own/`, không ghép chuỗi người dùng đưa vào chỗ khác |

Mọi route nằm sau lớp xác thực sẵn có của dashboard (không thêm route công khai; đừng đặt dưới ứng dụng chia sẻ `createShareApp`).

### 7.2. Hộp thoại tạo video (`video.js`)

- Khối "Ảnh đính kèm" ngay dưới ô nguồn (`#vid-sources`), chỉ hiện khi kiểu dựng là phim phong cách.
- Vùng nhận ảnh: nút chọn file (`multiple`, `accept="image/jpeg,image/png,image/webp"`), kéo thả, và dán (⌘V) khi con trỏ nằm trong hộp thoại. Dán chữ vào các ô nhập khác vẫn hoạt động bình thường: chỉ chặn sự kiện `paste` khi bộ nhớ tạm có file ảnh.
- Mỗi ảnh một hàng: ảnh thu nhỏ (URL tạm của trình duyệt), ô "Chú thích" (bắt buộc), ô "Nguồn ảnh (tuỳ chọn, để trống thì không ghi)", nút "Bỏ".
- Chữ hướng dẫn dưới khối: "Chú thích là dữ kiện cho kịch bản: ghi rõ ảnh chụp gì, ở đâu, khi nào. AI viết kịch bản chỉ đọc chú thích, không nhìn ảnh."
- Ảnh tải lên máy chủ khi bấm tạo (như video mẫu), không tải lúc chọn. Thiếu chú thích hoặc chú thích dưới 10 ký tự thì báo và không tạo.
- Ô chủ đề có nhiều dòng (nhiều video một lần) mà có ảnh: báo "Ảnh đính kèm chỉ dùng khi tạo một video." và không tạo.
- Có ảnh thì ô "Dùng ảnh thật" không cần bật: máy chủ tự xử lý (bẫy 12).
- Tạo xong thì xoá danh sách ảnh trong hộp thoại. Ảnh không lưu vào bản nháp (`saveDrafts`).
- Thêm "ảnh đính kèm" vào huy hiệu của `syncMoreBadge` nếu khối nằm trong phần "Thêm".

Viết phần chọn ảnh thành một hàm dùng lại được (ví dụ `photoPicker(root, { withUse })` trả về `{ items(), clear() }`): mục 7.3 dùng cùng hàm.

### 7.3. Thêm ảnh sau khi tạo (`video.js`)

- Ở màn duyệt kịch bản (`script_review`) và màn duyệt video (`final_review`) của phim phong cách: một khối gập "Thêm ảnh thay thế".
- Bên trong: cùng bộ chọn ảnh, mỗi ảnh thêm ô "Dùng cho (tuỳ chọn): ảnh này thay cảnh nào, ảnh nào"; một ô ghi chú chung; nút "Thêm ảnh và viết lại kịch bản".
- Trước khi gửi, hỏi xác nhận bằng hộp thoại sẵn có của trang: "Kịch bản sẽ được viết lại và phim dựng lại từ đầu (thường 30–90 phút, tốn thêm hạn mức Claude). Tiếp tục?"
- Ở tab chi tiết của video: dòng "Ảnh đính kèm" liệt kê ảnh thu nhỏ (route `own/`), chú thích, và khi phim đã dựng thì "đã dùng a/b" (mục 7.4). Đặt trong phần tải khi mở (`lazyBlock`/`jobDetail`) nếu danh sách nằm ở đó.
- Quy ước giao diện: không emoji làm icon, chữ ≥ 12 px, không glow/gradient ([dashboard-ui.md](dashboard-ui.md)). Class mới đặt trong `video.css`.

### 7.4. "Đã dùng a/b"

`jobDetail` thêm `ownUsed?: string[]`: tên các file own có dòng `photo: sources/own-…` trong `film/CREDITS`. Tính bằng `photoCredits(credits).own`. Chỉ để hiển thị; không chặn bước nào (Q1). Sau mỗi lần dựng xong, ghi một dòng nhật ký: "Ảnh đính kèm: dùng a/b" kèm tên file chưa dùng.

## 8. Các bước, theo thứ tự

Chung cho mọi bước:
- Test mới vào file mới `test/videoOwnPhotos.test.ts`, theo mẫu `test/styledPhotos.test.ts` và `test/styledEnding.test.ts` (job test cần `engine: "styled"` và `styled: { slug, name }`, vì `styledOf` cần `styled.name`). Test chạm store thì theo mẫu `process.chdir(tmp)` + `vi.resetModules()` + `import()` động.
- Sau mỗi bước: `npx tsc -p . --noEmit` sạch và file test liên quan qua.
- Không commit giữa chừng. Xong bước 8 thì báo CEO **[dừng]**.

### Bước 1. Kiểu và hàm thuần

File: `types.ts`, file mới `src/integrations/video/ownPhotos.ts`.

1. Thêm kiểu ở mục 4.1.
2. `ownPhotos.ts` (chỉ `import type` từ `types.ts`, để không tạo vòng import):
   - `OWN_MAX = 8`, `OWN_BYTES = 8 * 1024 * 1024`, `OWN_EXT = { jpg: ".jpg", jpeg: ".jpg", png: ".png", webp: ".webp" }`.
   - `cleanOwnInput(raw: unknown, opts: { use?: boolean }): { id: string; caption: string; credit?: string; use?: string }[]`: kiểm mảng, `id` khớp `/^[0-9a-f]{16}\.(jpg|png|webp)$/`, gộp khoảng trắng, độ dài theo mục 3; sai thì ném `UserError` với câu tiếng Việt nêu ảnh thứ mấy. Bỏ `use` khi `opts.use` không bật.
   - `nextOwnFile(existing: OwnPhoto[], ext: string): string`: số kế tiếp là số lớn nhất đang có cộng 1 (không dùng lại số của ảnh đã có).
   - `ownAsSource(p: OwnPhoto): SourcePhoto`: `{ file, url: "", page: "", site: p.credit ?? "", caption, kind: "own", width, height, credit, use }` (bỏ khoá `undefined`).
   - `mergeOwn(items: SourcePhoto[], own: OwnPhoto[]): SourcePhoto[]`: ảnh own đứng đầu, rồi các mục không phải own của `items`.
   - `ownNote(added: OwnPhoto[], note?: string): string`: câu đưa vào `job.feedback` (mục bước 4).
3. **Test**: từng hàm; `cleanOwnInput` từ chối chú thích 9 ký tự, 9 ảnh, `id` có `../`.
4. **Xong khi**: test qua.

### Bước 2. Tải lên và chỗ tạm

File: `service.ts`, `store.ts`, `dashboard/server.ts`.

1. `service.ts`: `addPhotoUpload(data: Buffer, ext: string): Promise<{ id; width; height }>`.
   - Đuôi theo `OWN_EXT`; `heic`/`heif` ném câu ở mục 3; khác thì "Ảnh phải là JPG, PNG hoặc WebP."
   - Quá `OWN_BYTES` hoặc dưới 200 byte thì `UserError`.
   - Ghi vào `data/video/photos/<sha1 16 ký tự><đuôi>` (bỏ qua khi đã có), đo bằng `imageSize` (`imageFix.ts`); không đo được thì xoá file và ném "File không phải ảnh đọc được."; cạnh ngắn dưới 64 thì ném "Ảnh quá nhỏ."
2. `store.ts`: `pruneOldUploads(dirName: string, maxAgeMs = 7 * 24 * 3600_000)`: xoá file cũ hơn hạn trong `data/video/<dirName>`. Gọi cạnh `pruneOrphanRefs` lúc khởi động, với `"photos"`.
3. `server.ts`: route `POST /api/video/photos` ở mục 7.1, đặt cạnh route `/api/video/voices`.
4. **Test**: PNG nhỏ hợp lệ trả `id` và kích thước; cùng file hai lần cho một `id`; file chữ đổi đuôi `.png` bị từ chối; `heic` ra đúng câu.
5. **Xong khi**: test qua.

### Bước 3. Gắn ảnh vào video lúc tạo

File: `service.ts`, `sourcePhotos.ts`.

1. `createExplainer` (nhánh `engine: "styled"`, quanh dòng 1120): nhận `ownPhotos`, chạy `cleanOwnInput(…, { use: false })`. Có ảnh thì sau `addJob`:
   - chép từng file từ chỗ tạm vào `<jobDir>/own/` với tên `nextOwnFile`; thiếu file tạm thì ném `UserError` "Ảnh đã hết hạn, tải lại." **trước** khi tạo job (kiểm tồn tại trước `addJob`);
   - đặt `job.sourcePhotos = { ...(job.sourcePhotos ?? { on: true, fetched: true }), own }` (bẫy 12) rồi `save()`.
   - `ownPhotos` gửi kèm kiểu dựng khác: bỏ qua, không lỗi.
2. `private async syncOwnPhotos(job)`: không có ảnh own thì trả về ngay. Ngược lại: `mkdir film/sources`; chép file thiếu từ `<jobDir>/own/`; đọc `photos.json` (thiếu thì mảng rỗng), thay toàn bộ mục `kind: "own"` bằng `own.map(ownAsSource)` đặt đầu, ghi bằng `writeFileAtomic`; `job.sourcePhotos.items = mergeOwn(job.sourcePhotos.items ?? [], own)`; `save()`.
3. Gọi `syncOwnPhotos(job)` ngay trước `await this.addHeadlineShots(job)` (dòng ~1711), **ngoài** khối `if` tải ảnh báo.
4. `sourcePhotos.ts`: thêm `|| p.kind === "own"` vào điều kiện `keep` (bẫy 1).
5. Kiểm `commonsPhoto.mjs` (bẫy 14).
6. **Test**:
   - `downloadSourcePhotos` chạy trên thư mục có sẵn mục own trong `photos.json`: mục own còn nguyên;
   - video có ảnh own, không có link nguồn: sau bước nghiên cứu (dùng cách các test `styledPhotos` dựng job, hoặc gọi thẳng hàm nếu được) `film/sources/own-1.png` tồn tại, `items[0].kind === "own"`;
   - video tắt "Dùng ảnh thật" mà có ảnh own: `sourcePhotos.on` bật, `fetched` bật.
7. **Xong khi**: test qua; các test cũ của `styledPhotos.test.ts` qua không sửa.

### Bước 4. Thêm ảnh sau khi tạo

File: `service.ts`, `server.ts`.

1. `addOwnPhotos(id, raw, note?)`:
   - `needJob`; không phải `engine: "styled"` thì `UserError` "Chỉ phim phong cách nhận ảnh đính kèm.";
   - chỉ ở `script_review` hoặc `final_review`, khác thì "Chỉ thêm ảnh được ở bước duyệt kịch bản hoặc duyệt video.";
   - `cleanOwnInput(raw, { use: true })`; rỗng thì "Chưa có ảnh nào."; cộng với ảnh đang có vượt `OWN_MAX` thì "Mỗi video nhận tối đa 8 ảnh đính kèm (đang có N).";
   - chép file vào `<jobDir>/own/`, thêm vào `job.sourcePhotos.own` với `added` là giờ hiện tại (bật `sourcePhotos` theo bẫy 12 nếu đang tắt), gọi `syncOwnPhotos`;
   - làm đúng như nhánh `revise` của `decideFinal`: ở `final_review` thì `cancelBg("ailook:…")`, `cancelBg("aifix:…")`; `autoApprove` đang bật thì tắt; `job.feedback.push(this.withReviewerNotes(job, ownNote(added, note)))`; `setStage(job, "writing", "Thêm N ảnh đính kèm, viết lại kịch bản.")`; `save()`; `enqueue(id)`.
2. `ownNote`: một đoạn tiếng Việt, ví dụ: `Chủ kênh thêm 2 ảnh đính kèm để thay một số cảnh: own-3.jpg (<chú thích>; dùng cho: <use>); own-4.png (<chú thích>). Viết lại các cảnh liên quan để dùng các ảnh này theo luật ảnh chủ kênh đính kèm.` rồi nối ghi chú chung nếu có. Tổng cắt ở 2000 ký tự.
3. Không sửa cách tính `key` ở `styledRun.ts`: `job.feedback` đã nằm trong `key`, nên phim dựng lại.
4. Route `POST /api/video/jobs/:id/photos` và `GET /api/video/jobs/:id/own/:file` (mục 7.1).
5. **Test**: sai bước thì lỗi; đúng bước thì `stage` là `writing`, `feedback` có tên file, `photos.json` có mục mới, số thứ tự nối tiếp (đã có own-1, own-2 thì ảnh mới là own-3); quá 8 ảnh thì lỗi.
6. **Xong khi**: test qua.

### Bước 5. Prompt kịch bản, nghiên cứu, phê bình, duyệt

File: `script.ts`, `collab.ts`. Nội dung ở mục 6.1, 6.2, 6.3.

**Test** (qua các hàm export `scriptPrompt`, `polishPrompt`, `styledCritiquePrompt`, `styledReviewPrompt`, `researchPrompt`):
- job có một ảnh own: cả 4 prompt kịch bản chứa tên file và **đủ** chú thích 300 ký tự; prompt tiếng Việt có "Ảnh chủ kênh đính kèm", tiếng Anh có "the owner attached";
- có `use` thì in "Dùng cho"; có `credit` thì in nguồn;
- job chỉ có ảnh báo: mỗi prompt **giống hệt** trước khi sửa (so chuỗi với bản chụp tạo bằng cùng job trước khi thêm ảnh own vào dữ liệu test, hoặc kiểm không chứa các cụm mới);
- 30 ảnh báo cộng 2 ảnh own: 2 ảnh own vẫn có trong prompt.

### Bước 6. Prompt dựng, xem phim, sửa phim

File: `styledFilm.ts`, `styledRun.ts`. Nội dung ở mục 6.4, 6.5.

Giữ nguyên: khối ghi đè mục 13 (Maps) trong `styledFilmPrompt`, `userSettingsOnly: true` của lượt dựng, không chép chữ của Lemo-Opuscar.

**Test**: `styledFilmPrompt` với ảnh own chứa dòng `CREDITS` mẫu, chú thích đủ, và câu về dòng ghi nguồn; không có ảnh own thì chuỗi không đổi; `photoReview(true, true)` có câu ngoại lệ, `photoReview(true)` như cũ.

### Bước 7. Bản quyền, mô tả, số "đã dùng"

File: `seo.ts`, `service.ts`.

1. `photoCredits` trả thêm `own: string[]`: các dòng khớp `/^photo:\s*sources\/own-/i`, tách ra **trước** khi chia `news`/`open`.
2. `rightsChecks`:
   - điều kiện "không dùng ảnh của người khác" tính cả `own` rỗng;
   - có ảnh own thì thêm `{ ok: true, text: "Ảnh bạn đính kèm: N ảnh. Quyền dùng ảnh do bạn chịu trách nhiệm." }`;
   - phim chỉ có ảnh own (không ảnh báo, không Commons, không tiêu đề): dòng "Hình" ghi "Claude dựng bằng code, có chèn ảnh bạn đính kèm."
3. `photoCreditLines(credits, own?: { file: string; credit?: string }[])`: bỏ các dòng own của `CREDITS`; với mỗi ảnh own **có** `credit` và có mặt trong `CREDITS`, thêm một dòng là chính `credit`. Hai nơi gọi ở `service.ts` (quanh dòng 1487 và 2738) truyền `job.sourcePhotos?.own`.
4. `jobDetail`: `ownUsed` (mục 7.4). Sau khi dựng xong (nơi `st.builtKey = key` ở `styledRun.ts`, hoặc ngay sau lời gọi trong `service.ts`): ghi dòng nhật ký "Ảnh đính kèm: dùng a/b".
5. **Test**: `CREDITS` có một dòng own và một dòng báo: `news` dài 1, `own` dài 1; `rightsChecks` chỉ có own thì mọi dòng về hình `ok: true`; `photoCreditLines` không in ảnh own thiếu `credit`, in đúng `credit` khi có.

### Bước 8. Giao diện

File: `dashboard/public/video.js`, `video.css`. Nội dung ở mục 7.2, 7.3.

**Xong khi**:
- `node --check src/dashboard/public/video.js` sạch;
- chạy dashboard, chụp tối đa 2 ảnh màn hình (hộp thoại tạo có 2 ảnh; khối "Thêm ảnh thay thế" ở màn duyệt), kiểm chữ ≥ 12 px bằng số liệu;
- báo CEO: file đã đổi, số test, 2 ảnh chụp. **[dừng]**

Agent giả không chạy được tab Auto Video, nên phần chạy thật là của CEO (mục 10).

### Khi CEO bảo commit

- Chạy cả bộ `npx vitest run` (5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox); chỉ commit khi qua.
- Sửa cùng commit: `docs/auto-video.md` (mục "Phim phong cách", thêm đoạn ảnh đính kèm), dòng phim phong cách trong bảng "Muốn sửa X thì xem Y" của `AGENTS.md` (thêm `ownPhotos.ts`, `addOwnPhotos`, `syncOwnPhotos`), dòng việc 28 của `PLAN.md`.
- Commit tiếng Anh, nhánh `claude/eager-ramanujan-ek5fpm`.
- Không cần sửa sơ đồ /flows: không thêm bước nào vào luồng (thêm ảnh sau đi lại nhánh "sửa kịch bản" đã có).

## 9. Việc không được làm

- Không đổi kiểu dựng khác (AI phối hợp, LumReels, phim dài tập). Ảnh own chỉ có ở phim phong cách.
- Không cho bước Claude viết, phê bình hay duyệt kịch bản dùng công cụ để nhìn ảnh.
- Không gửi ảnh own cho dịch vụ nào ngoài phiên dựng và phiên xem phim sẵn có (không tải lên Gemini để mô tả ảnh, không tìm ảnh ngược).
- Không chỉnh nội dung ảnh (tô lại, xoá chi tiết, ghép). Cắt khung và vẽ đè nét của phong cách thì được, như ảnh khác.
- Không thêm máy đo làm phim rớt vì thiếu ảnh own (Q1).
- Không tự đặt dòng ghi nguồn mặc định cho ảnh own (Q3).
- Không đụng thư viện Ảnh của máy hay của iPhone: ảnh chỉ vào qua khung tải/dán.
- Không lưu ảnh own vào repo, không ghi vào `docs/`. `data/` không commit.
- Không chép nguyên văn `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md` của Lemo-Opuscar.
- Không chạy video thật, không khởi động lại dashboard của CEO, không đăng gì khi CEO chưa bảo.
- Không thêm bài học, không sửa `~/.claude/CLAUDE.md`.
- Không ghi nhật ký phiên vào tài liệu; kết quả chạy thật chỉ ghi vào mục 10.

## 10. Chạy thật và quan sát (CEO làm, Sonnet điền)

Sau commit, CEO khởi động lại dashboard rồi thử:

1. Tạo một phim phong cách 1–2 phút với 2–3 ảnh đính kèm có chú thích, một ảnh để trống nguồn và một ảnh có nguồn.
2. Ở bước duyệt video, thêm 1 ảnh với ô "Dùng cho" để thay một cảnh vẽ.

| Phim | Ảnh own dùng / đính kèm | Cảnh dùng ảnh own nói đúng chú thích? | Có dòng nguồn sai chỗ? | Lời đọc có trái chú thích? | Ảnh thêm sau thay đúng cảnh? | Lượt dựng | CEO nhận xét |
|---|---|---|---|---|---|---|---|

## 11. Rủi ro

| Rủi ro | Mức | Cách giảm |
|---|---|---|
| Chú thích sai thì phim nói sai, vì người duyệt không được bác | Vừa | Chữ hướng dẫn trong khung nói rõ chú thích là dữ kiện; bản nghiên cứu ghi một dòng khi kiến thức của nó khác chú thích (6.3) |
| Ảnh của người khác được CEO đưa vào mà không ghi nguồn | Vừa | `rightsChecks` có dòng nhắc quyền dùng do CEO chịu trách nhiệm; CEO đã chốt Q3 |
| Thêm ảnh sau làm phim dựng lại từ đầu, 30–90 phút | Đã chấp nhận (Q4) | Hộp xác nhận nói rõ trước khi gửi |
| Ảnh nhỏ bị phóng vỡ | Thấp | Luật `[main]` và `minWidth` sẵn có: ảnh hẹp không mang `[main]` |
| Người xem phim vẫn báo "thiếu ghi nguồn" cho ảnh own | Thấp–vừa | Ngoại lệ ở `photoReview` và prompt sửa (6.5); đo ở mục 10 |
