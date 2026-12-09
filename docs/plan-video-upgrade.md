# Auto Video: nâng cấp kỹ thuật và giao diện (việc 12 của PLAN.md)

CEO chốt ngày 2026-12-09: làm hết K1–K4 và G1–G5, chi tiết gom trong file này. Mọi đường dẫn tính từ gốc repo; `service.ts` là `src/integrations/video/service.ts`, `video.js` là `src/dashboard/public/video.js`.

## Số đo lúc rà soát (2026-12-09)

- `tsc` sạch; 167 test của 5 file Auto Video qua.
- `data/video/jobs.json`: 13 video, 3,2 MB, ghi có thụt lề. 8 phim phong cách, 4 AI phối hợp, 1 đang dựng (`dr8r`).
- **Chưa video nào được đăng**: `.env` chưa có `YOUTUBE_CLIENT_ID` hay `FACEBOOK_PAGE_ID`. Mọi video xong đều bị CEO bấm Huỷ ở màn xem video nên kết thúc ở `stopped` ("Bạn đã dừng video này").
- `snapshot()` gửi khoảng 2,0 MB mỗi lần qua SSE (`video.on("change")`, debounce 300 ms ở `src/dashboard/server.ts`). `log()` của `service.ts` phát `change` sau **mỗi dòng nhật ký**. Phần lớn là `collab.debate` (1,07 MB), `research` (0,16 MB), `sourceDocs` (0,05 MB). Bỏ ba trường này thì còn khoảng 0,73 MB. `save()` được gọi ở 52 chỗ, mỗi lần ghi lại cả file.
- `data/video` 5,5 GB. Có 7 thư mục trong `data/video/jobs/` không còn video tương ứng trong `jobs.json`, tổng khoảng 1,2 GB. Mỗi phim phong cách có `film/out/` 43–368 MB (`video.mp4` trung gian, 4 file `stem_*.wav`/`mix.wav` khoảng 46 MB mỗi file), `film-review/` 1–6 MB, và `film/film.mp4` là bản trùng của `job.output`.
- Bước `producing` của phim phong cách mất 26–64 phút, 60–120 lượt Claude. Thanh bước và nhãn hiện ghi "Giọng + ảnh" / "Đang làm giọng + ảnh" (`VID_STEP`, `VID_STAGE` ở `video.js`; `FLOW.styled` ở `eta.ts`).

## Luật chung cho mọi bước

- Làm theo thứ tự trong mục "Thứ tự làm". Mỗi bước xong mới sang bước sau.
- Sau mỗi bước chạy `npx tsc -p . --noEmit`, các file test của bước đó, và `node --check src/dashboard/public/video.js` nếu có sửa `video.js`.
- Trước khi commit, chạy cả bộ `npx vitest run`. Có 5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox (xem `AGENTS.md`). Chỉ commit khi bộ test qua, và **chỉ commit/push khi CEO bảo**.
- **Không khởi động lại dashboard thật (cổng 4000) khi đang có video chạy.** Khởi động lại sẽ chuyển video đang chạy sang `failed`. Muốn xem giao diện thì chạy bản thử ở mục G5.
- Giao diện: không emoji làm icon, không glow hay gradient, chữ ≥ 12px (`docs/dashboard-ui.md`). Chữ hiển thị viết tiếng Việt; tên biến và comment viết tiếng Anh.
- Không thêm thư viện npm mới.
- Sửa xong mỗi mục thì cập nhật đoạn liên quan trong `docs/auto-video.md`, chỉ ghi trạng thái hiện hành, không ghi nhật ký phiên. Nếu đổi luồng (G1, G2) thì xem sơ đồ `lemo-opuscar-*` ở `src/dashboard/public/flow-diagrams/` có nhắc bước bị đổi không; có thì sửa theo `docs/flow-diagrams.md`.
- Mỗi mục xong: đánh dấu `[x]` ở bảng "Tiến độ" cuối file này.

## Thứ tự làm

1. G1: nhãn và chặng con của bước dựng phim.
2. G2: trạng thái "Đã duyệt" và gói tải về.
3. K1: snapshot nhẹ, chi tiết tải khi mở, gộp lần ghi.
4. G4: thẻ video gọn, chỉ vẽ lại phần đang chạy. Cần K1 xong trước.
5. K2: dọn dữ liệu.
6. G3: biểu mẫu chọn kiểu dựng.
7. G5: kiểm trên khổ điện thoại.
8. K3: tách phần phim phong cách khỏi `service.ts`.
9. K4: đo lượt dựng (chỉ đo và báo cáo, không sửa mã).

---

## G1. Nhãn và chặng con của bước dựng phim

**Quyết định.** Với `engine === "styled"`, bước `producing` hiện là "Dựng phim" trên thanh bước và "Đang dựng phim" ở nhãn trạng thái. Lý do: bước này gồm giọng → Claude dựng → máy đo → Gemini xem ↔ Claude sửa → đo âm thanh, không vẽ ảnh. Trong lúc chạy, thẻ và hàng đợi hiện thêm chặng con và số phút đã ở chặng đó. Kiểu `collab` và `lumreels` giữ nguyên nhãn cũ.

**File và hàm.**
- `src/integrations/video/types.ts`, interface của job (chỗ có `work?: { done: number; total: number }`): thêm `phase?: { text: string; at: string }`.
- `service.ts`:
  - `setStage()` xoá `job.phase` giống như đang xoá `job.work`.
  - Thêm `private setPhase(job, text)`: gán `job.phase = { text, at: now() }`, `job.updatedAt = now()`, `this.emit("change")`. Không gọi `save()`: chặng con chỉ để hiển thị.
- `produceStyled()` (khoảng dòng 1948) gọi `setPhase` ở các chỗ sau:
  - Trước vòng giọng đọc: `"Giọng đọc"`.
  - Trước `buildStyledFilm`: `resumed ? "Claude dựng tiếp phim" : "Claude dựng phim"`.
  - Trước `fixStyledFilm` chế độ `ceo`: `"Claude sửa theo góp ý của bạn"`.
  - Trong vòng `while (!rv.done)`:
    - Trước `measureStyledFilm` (chỉ vòng 1): `` `Máy đo · vòng 1/${cap}` ``.
    - Trước `reviewStyledFilm`: `` `Gemini xem · vòng ${round}/${cap}` ``.
    - Trước `fixStyledFilm`: `` `Claude sửa ${issues.length} lỗi · vòng ${round}/${cap}` ``.
  - Trước `measureMix`: `"Đo âm thanh"`.
- `video.js`:
  - Thêm `stageName(job)` (nhãn dài) và `stepName(stage, engine)` (nhãn ngắn): `styled` + `producing` → "Đang dựng phim" / "Dựng phim"; các trường hợp khác lấy từ `VID_STAGE`/`VID_STEP` như cũ.
  - `vidBadge` nhận thêm `engine` (tham số tuỳ chọn). Thay ở `renderSteps`, `renderJobCard`, `renderVideoQueue`, `renderTodo`, header màn duyệt.
  - `renderJobCard` và `renderVideoQueue`: khi `job.phase` có giá trị và video đang chạy, thêm dòng `` `${phase.text} · ${số phút từ phase.at} phút` `` cạnh phần "x/y cảnh" và ước tính giờ xong.

**Bước.**
1. Sửa types + `setStage` + `setPhase`. Tiêu chí: `tsc` sạch.
2. Gọi `setPhase` trong `produceStyled`. Tiêu chí: trong `test/videoTools.test.ts`, ở test "makes a styled film…", nghe `svc.on("change")`, ghi lại các `job.phase?.text` khác nhau. Kiểm có `"Giọng đọc"`, `"Claude dựng phim"`, và một chuỗi bắt đầu bằng `"Gemini xem · vòng 1/"`. Sau khi xong, `job.phase` là `undefined`. Test qua.
3. Sửa `video.js`. Tiêu chí: `node --check` qua; ở bản thử (G5), một phim phong cách ở `producing` hiện "Đang dựng phim".

**Không làm.** Không đếm lượt Claude theo thời gian thực: số lượt chỉ có khi lượt dựng kết thúc (`styled.usage`). Không thêm chặng con cho `collab`.

---

## G2. Trạng thái "Đã duyệt" và gói tải về

**Quyết định.** Thêm stage mới `approved` ("Đã duyệt"): CEO đã xem và chấp nhận bản cuối nhưng chưa đăng. Lý do: chưa nối YouTube/Facebook thì không có cách kết thúc một video tốt ngoài Huỷ, nên video tốt và video hỏng đều thành "Đã dừng".

Từ `approved` vẫn đăng được khi sau này nối nơi đăng. Video `stopped` mà đã có `job.output` và từng tới `final_review` (xem `stageLog`) được "Đánh dấu đã duyệt". Lý do: 12 video cũ đang nằm ở `stopped`. Thêm tải phụ đề `.srt` và nội dung đăng `.txt`. Không làm file zip vì phải thêm thư viện.

**File và hàm.**
- `types.ts`: thêm `| "approved"` vào `VideoStage`, comment: `// CEO accepted the final cut; not posted (publishing may come later)`.
- `service.ts`:
  - `decideFinal()`: thêm `action === "approve"`.
    - Từ `final_review`: `cancelBg` ai-look/ai-fix như nhánh `reject`, rồi `setStage(job, "approved", "Bạn đã duyệt bản cuối (chưa đăng).")` và `save()`.
    - Từ `stopped`: cho phép khi `job.output` có giá trị và `job.stageLog` có `final_review`. Ghi nhật ký `"Bạn đánh dấu video này là đã duyệt."`.
    - Hiện tại dòng đầu hàm chặn mọi stage khác `final_review`: chỉ nới cho `approve`.
    - Sửa câu lỗi cuối hàm: `"action phải là approve, revise, revise_film hoặc reject"`.
  - `publish()`: cho phép từ `approved` (thêm vào điều kiện `again` hoặc điều kiện đầu).
  - `stop()`: thêm `approved` vào danh sách "đã kết thúc".
  - `remove()`: cho xoá cả `approved`.
  - Mọi chỗ coi `published` là đã kết thúc thì thêm `approved`. Grep `"published"` trong `service.ts`; tới 2026-12-09 có các dòng khoảng 255, 262 (`stageTimes`), 796 (giọng đang dùng), 2893–2897 (làm lại gói xuất bản), 3786 (tóm tắt tập trước của phim dài tập). Ở `eta.ts`: `GATES` và mọi chỗ coi `published` là đích.
  - Thêm `subtitlesFile(id)`: trả file `.srt` đầu tiên trong `jobDir/film/` (người dựng có thể đổi tên; ưu tiên `subtitles_vi.srt`/`subtitles_en.srt`). Không có thì `UserError`.
  - Thêm `postText(id)`: khi `job.seo` có giá trị, trả văn bản đăng bằng hàm sẵn có ở `seo.ts` (`publishText`, đọc chữ ký hàm trước khi gọi). Không có `job.seo` thì `UserError`.
- `src/dashboard/server.ts`: thêm `GET /api/video/jobs/:id/subtitles.srt` và `GET /api/video/jobs/:id/post.txt`, theo mẫu route `script.txt` (khoảng dòng 586).
- `video.js`:
  - `VID_STAGE.approved = ["q-done", "Đã duyệt"]`.
  - `VID_FILTERS` thêm `["approved", "Đã duyệt"]`; `vidMatches` xử lý giá trị này.
  - `renderSteps`: `approved` coi như mọi bước đã xong, giống `published`.
  - `jobBody`: nhánh hiện video (dòng khoảng 1007) nhận thêm `approved`.
  - Ba chỗ `canPublish` (khoảng dòng 903, 941, 1011) thêm `approved`.
  - `reviewFooter` của `final_review`:
    - Chưa nối nơi nào (`!pubOf(job,d).youtube && !pubOf(job,d).facebook`): nút chính `btn-primary` "Duyệt xong" (`data-action="vid-final" data-act="approve"`), có phím tắt ⌘↵ như hai màn duyệt kia. Grep `MOD` và xử lý phím để gắn phím tắt cho nút này.
    - Đã nối nơi đăng: giữ hướng dẫn "Đăng ở cột phải", thêm nút phụ "Duyệt xong, chưa đăng".
  - `vidQuickActions`:
    - Thêm "Phụ đề" khi `job.engine === "styled" && job.output`.
    - Thêm "Nội dung đăng" khi `job.seo`.
    - Thêm nút "Đánh dấu đã duyệt" cho video `stopped` có `output`. Gọi `/api/video/jobs/:id/final` với `action: "approve"`.
  - `renderPerf`: ẩn cả khung khi chưa nối nơi đăng nào và chưa có video nào đã đăng.

**Bước.**
1. Phía server + test trong `test/video.test.ts`:
   - `final_review` → `approve` → `approved`.
   - `stop()` trên video `approved` báo lỗi.
   - `publish()` từ `approved` được nhận khi mock có YouTube.
   - Video `stopped` có `output` và từng ở `final_review` → `approve` → `approved`.
   - Video `stopped` không có `output` → `approve` báo lỗi.

   Tiêu chí: test mới và cũ qua.
2. Hai route tải về + test gọi `subtitlesFile`/`postText` trên thư mục tạm. Tiêu chí: test qua.
3. Giao diện. Tiêu chí: `node --check` qua; ở bản thử, màn xem video khi chưa nối nơi đăng có nút chính "Duyệt xong"; bấm xong video sang "Đã duyệt", bộ lọc "Đã duyệt" thấy nó.
4. `docs/auto-video.md`, mục "Luồng và khung chung": thêm "→ CEO xem → Duyệt xong (chưa đăng) hoặc đăng".

**Không làm.** Không tự chuyển 12 video `stopped` cũ sang `approved`: CEO tự bấm "Đánh dấu đã duyệt" trên video muốn giữ. Không đổi `FLOW` (không thêm `approved` vào thanh bước).

---

## K1. Snapshot nhẹ, chi tiết tải khi mở, gộp lần ghi

**Quyết định.**
- `snapshot()` bỏ `research`, `sourceDocs`, `checkedImages` và `collab.debate`, thay bằng `debateCount`. Phần nghiên cứu và bàn luận chỉ tải khi CEO mở khối đó.
- Không chuyển chỗ lưu (vẫn một `jobs.json`). Lý do: đổi cách lưu là một lần chuyển dữ liệu có rủi ro, trong khi phần nặng nhất là dữ liệu gửi qua mạng, không phải việc ghi đĩa.
- `jobs.json` ghi không thụt lề. Các lần `save()` dồn dập được gộp: lần ghi đang chờ (chưa bắt đầu) phục vụ luôn các lần gọi sau. An toàn vì dữ liệu được `JSON.stringify` lúc bắt đầu ghi nên luôn là trạng thái mới nhất.
- Ước lượng (đo trên `jobs.json` hiện tại, tính phần `jobs`, chưa gồm phần cấu hình): snapshot 2,0 MB → dưới 0,8 MB mỗi lần.

**File và hàm.**
- `service.ts`, `snapshot()` (khoảng dòng 701): trong `jobs.map`, thêm `research: undefined, sourceDocs: undefined, checkedImages: undefined`. Nếu có `collab` thì `collab: { ...j.collab, debate: undefined, debateCount: j.collab.debate?.length ?? 0 }`.
- `service.ts`: thêm `jobDetail(id)`: `{ research: job.research ?? "", debate: job.collab?.debate ?? [] }`.
- `server.ts`: thêm `GET /api/video/jobs/:id/detail`.
- `store.ts`, `saveAll()`:
  - Ghi `JSON.stringify(data)` (bỏ `null, 2`).
  - Gộp lần ghi: giữ `private queued?: Promise<void>`. Nếu đang có một lần ghi chưa bắt đầu thì trả lại promise đó; lần ghi bắt đầu thì xoá `queued`. Callback `after` vẫn được gọi sau mỗi lần ghi thật.
  - Cho tiêm hàm ghi để test đếm được: tham số thứ hai của constructor `write = writeFileAtomic`.
- `video.js`:
  - Card (dòng khoảng 1087): `collab.debateCount` > 0 → `<details data-lazy="debate" data-job="…"><summary>Bàn luận giữa các AI (n lượt)</summary></details>`.
  - Hai chỗ `job.research` (khoảng dòng 971 và 1287) → `<details data-lazy="research" …>`.
  - Bắt sự kiện `toggle` (dùng capture trên `document`, vì `toggle` không nổi bọt) với `details[data-lazy]` khi mở: gọi `/api/video/jobs/:id/detail`, cache theo `id + updatedAt`, rồi vẽ nội dung bằng `renderDebate` (chỉ phần danh sách) hoặc `esc(research)`.
  - Khi thẻ được vẽ lại, khối đang mở phải giữ trạng thái mở và nội dung đã tải (đọc từ cache).

**Bước.**
1. `snapshot()` + `jobDetail` + route. Chạy test Auto Video: test nào đọc `snapshot().jobs[..].collab.debate` hay `.research` thì sửa sang `svc.jobDetail(id)`. Grep `debate` và `research` trong `test/` (ví dụ `video.test.ts` khoảng dòng 1929, 2510; `videoTools.test.ts` khoảng dòng 657, 813). Có thể biến `job` ở đó là object trong bộ nhớ chứ không phải snapshot; khi đó không cần sửa. Tiêu chí: test qua.
2. Thêm test: `snapshot()` không chứa `debate`/`research`/`sourceDocs` nhưng có `debateCount`; `jobDetail` trả đủ. Tiêu chí: test qua.
3. `store.ts` + test ở `test/videoHardening.test.ts`: gọi `saveAll` 5 lần liền không `await` (sửa dữ liệu giữa các lần). Kiểm số lần ghi thật ≤ 2 và nội dung file cuối khớp lần sửa cuối. Tiêu chí: test qua; test "corrupt jobs.json" cũ vẫn qua.
4. `video.js` tải khi mở. Tiêu chí: `node --check` qua; ở bản thử, mở "Bàn luận giữa các AI" và "Bản nghiên cứu" thấy nội dung; panel Network chỉ có một lần gọi `/detail` mỗi lần mở.
5. Đo: chạy `node -e` tính `JSON.stringify(snapshot)` trên `jobs.json` hiện tại (cách đo như ở mục "Số đo lúc rà soát"), hoặc đo phản hồi `/api/video` ở bản thử. Tiêu chí: dưới 0,8 MB. Ghi số đo vào bảng "Tiến độ".

**Không làm.** Không đổi `src/scripts/filmMetrics.ts` (vẫn đọc `jobs.json`). Không đổi giới hạn `MAX_DEBATE`/`MAX_PROGRESS`.

---

## G4. Thẻ video gọn, chỉ vẽ lại phần đang chạy

**Quyết định.**
- Dòng mô tả dưới tiêu đề thẻ (hiện nối khoảng 12 mục bằng "·", `renderJobCard` khoảng dòng 1069) chỉ còn các nhãn ngắn:
  - kiểu dựng, hoặc tên phong cách với phim phong cách;
  - tỉ lệ khung hình;
  - thời lượng;
  - "Tiếng Anh" (chỉ khi là tiếng Anh);
  - ngày tạo dạng ngắn.
- Các mục còn lại (đối tượng, tự duyệt, ảnh thật, HyperFrames, video mẫu, có tài liệu, số từ, giờ tạo đầy đủ) chuyển vào một khối "Thiết lập" ở đầu phần Chi tiết.
- Thẻ đang chạy chỉ cập nhật nhật ký, thanh bước và dòng chặng con khi chỉ những phần đó đổi; không vẽ lại cả thẻ.

**File và hàm.**
- `video.js`:
  - `renderJobCard` (khoảng dòng 1036): tách hàm `jobChips(job)` và `jobSettings(job)`.
  - `renderVideo`, vòng lặp thẻ (khoảng dòng 368–393): tách `key` thành `structKey` (mọi thứ trừ `progress`, `phase`, `work`, `eta`) và `liveKey`.
    - Chỉ `liveKey` đổi: cập nhật `.vid-log` (giữ cuộn xuống cuối nếu đang ở cuối), `.vid-steps` cùng dòng bước hiện tại, và dòng chặng con.
    - Bọc các phần này trong phần tử có `data-live="log|steps|phase"` để thay đúng chỗ.
- `src/dashboard/public/style.css`: thêm `.vid-chip` (viền mảnh, chữ 12px, không nền màu đậm) và `.vid-settings-list` (lưới hai cột nhãn/giá trị).

**Bước.**
1. Chip + khối Thiết lập. Tiêu chí: `node --check` qua; ở bản thử, dòng dưới tiêu đề không quá một dòng ở khổ 1280 px.
2. Tách `structKey`/`liveKey`. Tiêu chí: ở bản thử với `MOCK_DELAY_MS=1200`, khi có dòng nhật ký mới, ô góp ý đang gõ trong thẻ không mất chữ và `<details>` đang mở không đóng lại. Kiểm bằng `evaluate_script`: gõ vào ô, chờ 2 dòng nhật ký mới, đọc lại giá trị.

**Không làm.** Không đổi màn duyệt (`renderReview`): nó đã có cơ chế vá từng khối.

---

## K2. Dọn dữ liệu

**Quyết định.**
- Nút "Dọn dữ liệu" trong ngăn Cài đặt. Bấm vào thì xem trước danh sách sẽ xoá và dung lượng, CEO xác nhận rồi mới xoá. Không có hẹn giờ tự dọn.
- Chỉ xoá theo danh sách cho phép, không xoá kiểu "mọi thứ trừ…".
- Ước giảm khoảng 3 GB trên dữ liệu hiện tại:
  - 7 thư mục mồ côi khoảng 1,2 GB;
  - `film/out` của 8 phim đã kết thúc khoảng 1,1 GB;
  - `film/film.mp4` trùng khoảng 0,4 GB;
  - mp4 phụ của AI phối hợp khoảng 0,25 GB.

**Luật dọn.**
1. **Thư mục mồ côi**: thư mục trong `data/video/jobs/` không có `id` tương ứng trong `this.jobs` → xoá cả thư mục.
2. **Video đã kết thúc**: stage `stopped`, `approved` hoặc `published`, và `updatedAt` cũ hơn 3 ngày (hằng số `CLEANUP_AFTER_DAYS = 3`).
   - `engine === "styled"`: xoá `film/out/`, `film-review/`, và `film/film.mp4` khi `job.output` có giá trị (bản cuối đã nằm ở `jobDir/<job.output>`).
   - `engine === "collab"` hoặc `"lumreels"`:
     - xoá mọi `*.mp4` ở cấp đầu của thư mục video **trừ** `job.output`;
     - xoá các thư mục con `muse-tmp-*`, `hf-scene-*`, `review`, `ai-look`.
3. **Không bao giờ đụng**:
   - video ở stage khác (đang chạy, xếp hàng, tạm dừng, lỗi, chờ duyệt);
   - `job.output`, `job.thumbnail`, `job.thumbFrame`;
   - các file `narration-*.wav` (route `narration.wav` cần chúng);
   - `film/index.html`, mã và `poster.jpg`/`.srt`/`CREDITS` trong `film/`;
   - `data/video/voices|music|fonts|sfx|previews|refs`.
4. Mọi đường dẫn phải nằm trong `data/video/jobs/` sau `path.resolve`. Dùng lại cách kiểm của `VideoStore.removeJobDir`.

**File và hàm.**
- File mới `src/integrations/video/cleanup.ts`:
  - `planCleanup(jobsRoot, jobs, nowMs)` → `{ items: { path: string; bytes: number; reason: "orphan" | "intermediate"; jobId?: string }[]; totalBytes: number }`.
  - `applyCleanup(jobsRoot, items)` → số byte đã xoá.
  - Dung lượng đo bằng cách duyệt thư mục với `stat`, không gọi `du`.
- `service.ts`:
  - `cleanupPlan()` gọi `planCleanup` với `this.jobs`.
  - `cleanup()` tính lại kế hoạch ngay lúc bấm, xoá, ghi một dòng `console.log` với tổng số đã xoá, rồi trả số byte.
  - Bỏ ra ngoài mọi video đang ở `this.running` hoặc `this.queue`.
- `server.ts`: `GET /api/video/cleanup` (xem trước) và `POST /api/video/cleanup` (xoá).
- `video.js` + `renderVideo`, ngăn Cài đặt: thêm mục "Dung lượng" với nút "Xem có thể dọn".
  - Hiện danh sách gộp theo video (tên video hoặc "Thư mục không còn video", dung lượng, lý do).
  - Nút "Dọn N GB" gọi `confirm()` rồi `POST`, xong thì `toast` số đã xoá.

**Bước.**
1. `cleanup.ts` + test mới `test/videoCleanup.test.ts` trên thư mục tạm có:
   - một thư mục mồ côi;
   - một phim phong cách `stopped` 5 ngày có `film/out/x.wav`, `film/film.mp4`, `film/index.html`, `film-abc.mp4` (= output);
   - một video `stopped` mới 1 ngày;
   - một video `producing`;
   - một video `collab` `approved` cũ có `final.mp4` (= output), `muse-clip-1.mp4`, `review/`.

   Kiểm: chỉ đúng các mục theo luật bị liệt kê và bị xoá; output, `index.html`, `narration-*.wav` còn nguyên; đường dẫn `../` bị từ chối. Tiêu chí: test qua.
2. `service.ts` + route. Tiêu chí: `tsc` sạch.
3. Giao diện. Tiêu chí: ở bản thử (dữ liệu là **bản sao**, xem G5), xem trước ra danh sách và tổng dung lượng.
4. Chạy thật trên dữ liệu thật: **chờ CEO**. Báo CEO số GB xem trước, CEO tự bấm "Dọn" trên dashboard thật.

**Không làm.** Không xoá transcript Claude ở `~/.claude/projects/` (K4 cần). Không dọn `data/video/refs` (đã có `pruneOrphanRefs`).

---

## G3. Biểu mẫu chọn kiểu dựng

**Quyết định.**
- Đầu biểu mẫu "Video giải thích" thay ô `<select id="vid-engine">` bằng 3 thẻ chọn (radio): **Phim phong cách** (đứng đầu), **AI phối hợp**, **LumReels**. Lý do: phim phong cách là kiểu dùng chính (8/13 video, nút "Làm video" ở tab Xu hướng cũng mở kiểu này).
- Lần đầu mở mặc định chọn phim phong cách. Lần sau giữ lựa chọn cũ (`FORM_KEYS`).
- Kiểu chưa nối thì thẻ mờ, ghi "chưa nối" và không chọn được.
- Mỗi thẻ có một dòng mô tả:
  - Phim phong cách: "Claude dựng cả phim bằng code theo một phong cách; thường 30–90 phút".
  - AI phối hợp: "Gemini vẽ ảnh, Muse làm clip; có bước duyệt ảnh".
  - LumReels: "Motion graphics từ mẫu; 5–10 phút; chỉ 9:16".
- Đoạn mô tả dài hiện có (`#vid-collab`, đoạn chữ trong `#vid-styled`, `#vid-lr`) rút còn tối đa 2 câu.
- Chỉ hiện ô dùng được cho kiểu đang chọn.

**File và hàm.**
- `video.js`: phần HTML của biểu mẫu trong `renderVideo` (khoảng dòng 150–175). Grep mọi chỗ dùng `vid-engine` (`syncVideoEngine`, đoạn tắt kiểu chưa nối khoảng dòng 338–343, `saveFormChoices`/`restoreFormChoices`, `applyTrendHandoff`, hàm gửi biểu mẫu trong `videoAction`). Thay bằng hai hàm `engineValue()` và `setEngine(v)`; `FORM_KEYS` lưu/khôi phục được radio.
- Kiểm hai ô nhạc với phim phong cách trước khi quyết ẩn hay hiện:
  - `vid-music-mood` hiện bị ẩn với phim phong cách, nhưng `produceStyled` có dùng `job.musicMood` (`brief.musicMood`). Xem `createExplainer` (khoảng dòng 960) có lưu `musicMood` cho phim phong cách không. Có thì **hiện** ô này cho phim phong cách.
  - `vid-music` (nguồn nhạc: ACE-Step, Openverse…): kiểm phim phong cách có dùng `job.music` không (grep `job.music` trong `produceStyled` và `styledFilm.ts`). Không dùng thì ẩn ô này với phim phong cách.
- Ô phong cách: cạnh tên phong cách hiện nhóm và nhãn cách dựng (`engine`: 3d/webgl/2d) có sẵn trong dữ liệu `filmStyles()`. Link "thư viện Lemo-Opuscar" đã có, giữ nguyên.
- `style.css`: `.vid-engine-pick` (lưới 3 cột, 1 cột dưới 640 px), thẻ được chọn có viền đậm hơn, không gradient.

**Bước.**
1. Thẻ chọn + `engineValue`/`setEngine`, giữ hành vi cũ. Tiêu chí: `node --check` qua. Ở bản thử:
   - đổi kiểu thì các ô ẩn/hiện như trước;
   - tải lại trang vẫn nhớ kiểu đã chọn;
   - nút "Làm video" từ `/trends` vẫn chọn đúng phim phong cách.
2. Kiểm và chỉnh hai ô nhạc. Tiêu chí: ghi kết luận (dùng/không dùng) vào bảng "Tiến độ".
3. Cập nhật đoạn mô tả biểu mẫu nếu `README.md` có nhắc.

---

## G5. Kiểm trên khổ điện thoại và chạy bản thử

**Quyết định.** Kiểm giao diện bằng một dashboard thử chạy trên **bản sao** dữ liệu, cổng 4100, agent giả, không mật khẩu. Không đụng dashboard thật.

**Cách chạy bản thử** (thư mục nháp của phiên; không đặt trong repo):
```sh
T=<thư-mục-nháp>/vdash && mkdir -p $T/data/video
cp /Users/phungha/Agent_2/data/video/{jobs,series,voice-settings}.json $T/data/video/
cd $T && DASHBOARD_PORT=4100 MOCK_DELAY_MS=1200 /Users/phungha/Agent_2/node_modules/.bin/tsx /Users/phungha/Agent_2/src/dashboard/server.ts
```
- Thư mục nháp không có `.env` nên mọi provider là mock và không cần mật khẩu.
- Video đang chạy trong bản sao sẽ thành `failed`: chuyện bình thường, chỉ xảy ra ở bản sao.
- Ảnh và video không có trong bản sao nên chỉ hiện chữ báo thiếu. **Không** symlink thư mục `jobs/` thật vào bản sao, vì bản thử có thể xoá file thật.
- Chạy nền, tắt khi xong.

**Bước.**
1. Mở `http://127.0.0.1:4100/video` bằng chrome-devtools. `emulate` khổ 390×844, chụp **một** ảnh trang danh sách và **một** ảnh màn duyệt `final_review`: dùng một video trong bản sao, sửa `stage` thành `final_review` trong `jobs.json` của bản sao trước khi chạy.
2. Kiểm bằng số liệu (`evaluate_script`):
   - không phần tử nào tràn ngang (`document.documentElement.scrollWidth <= 390`);
   - chữ nhỏ nhất ≥ 12px trong `#view-video` và `#vid-review`;
   - nút ở chân màn duyệt nằm trong khung nhìn.
3. Sửa CSS trong `style.css` (khối `@media (max-width: 640px)` của video) cho tới khi đạt cả ba tiêu chí trên.

---

## K3. Tách phần phim phong cách khỏi `service.ts`

**Quyết định.** Chuyển nhóm hàm phim phong cách sang file mới `src/integrations/video/styledRun.ts`, giữ nguyên hành vi. Lý do: `service.ts` dài 3.963 dòng; model nhỏ khó sửa đúng.

**File và hàm.**
- Nhóm cần chuyển, nằm khoảng dòng 1893–2336 của `service.ts`, thứ tự có thể đã xê dịch sau G1/G2/K1:
  - `styledReady`, `filmStyles`, `chooseStyle`, `setFilmStyle`;
  - `produceStyled`, `filmFonts`, `measureStyledFilm`, `measureStems`;
  - `reviewStyledFilm`, `watchStyledFilm`;
  - các hàm phụ chỉ nhóm này dùng.
- Cách làm:
  - Ở `styledRun.ts`, khai báo interface `StyledHost` gồm đúng những thứ của `VideoService` mà nhóm này dùng (ví dụ `deps`, `jobDir`, `log`, `setPhase`, `save`, `claudeFor`, `voiceScene`, `narrationFile`, `beatPauses`, `failScenes`, `afterRender`, `frameAt`, `clipTools`, `library`, `dataDir`). Liệt kê bằng cách đọc thân các hàm.
  - Mỗi hàm thành `export async function x(host: StyledHost, …)`.
  - `VideoService` giữ các phương thức công khai (`filmStyles`, `setFilmStyle`, `styledReady`) dưới dạng một dòng gọi sang `styledRun.ts`, để `server.ts` và test không phải đổi.
  - Phương thức `private` mà `StyledHost` cần thì đổi thành không `private` (TypeScript không cho interface trỏ tới thành viên `private`). Comment ở interface: `// Members of VideoService the styled-film steps use.`

**Bước.**
1. Chuyển, không sửa logic. Tiêu chí: `tsc` sạch; cả bộ `npx vitest run` qua; `git diff --stat` cho thấy `service.ts` giảm khoảng 400 dòng.
2. Cập nhật `AGENTS.md` (bảng "Muốn sửa X thì xem Y", dòng phim phong cách: thêm `styledRun.ts`) và `docs/architecture.md` nếu có liệt kê file của `video/`.

**Không làm.** Không đổi tên hàm, không gộp hay sửa logic trong lúc chuyển. Không tách phần `collab` trong việc này.

---

## K4. Đo lượt dựng phim phong cách (chỉ đo, không sửa mã)

**Quyết định.** Trước khi đề xuất "bộ khung dựng sẵn" để giảm 60–120 lượt Claude mỗi phim, đo xem lượt dựng dành cho phần nào. Kết quả là một báo cáo cho CEO; CEO chốt rồi mới có việc mới.

**Dữ liệu.** Transcript của mỗi lượt Claude CLI nằm ở `~/.claude/projects/-Users-phungha-Agent-2-data-video-jobs-<id video>-film/*.jsonl` (thư mục theo cwd của lượt dựng; nếu tên khác thì `ls ~/.claude/projects | grep <4 ký tự cuối id>`). Phim đo: `dr8r` (khi đã dựng xong), `6j4w`, `i72z`, `nw46`, `7krp`.

**Bước.**
1. Viết script đọc `.jsonl` ở thư mục nháp, **không** đặt trong repo. Với mỗi phim, đếm `tool_use` theo công cụ. Với `Write`/`Edit` thì gom theo tên file; với `Bash` thì gom theo lệnh đầu (render, `ffmpeg`, `node film-check.mjs`, `readcheck`, `mux.sh`…). Đếm thêm số lượt đọc lại file vừa ghi.
2. Gom thành bảng: nhóm "phần lặp lại giữa các phim" (khai báo `window.TEXTS`, hộp phụ đề `__subtitle__`, xuất `out/stems`, gọi `mux.sh`, chép font) và nhóm "phần riêng của phim" (vẽ cảnh, chuyển động), kèm số lượt và tỉ lệ.
3. Báo CEO trong phiên: bảng trên + kết luận có đáng làm bộ khung dựng sẵn không (nếu nhóm lặp lại dưới 15% số lượt thì không đáng). **Chờ CEO chốt.** Chốt làm thì thêm một mục mới vào file này.

**Không làm.** Không sửa `styledFilm.ts` hay prompt dựng trong K4. Không chép nội dung `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md` vào báo cáo (giấy phép CC BY-NC).

---

## Chỗ phải chờ CEO

- K2 bước 4: bấm "Dọn" trên dữ liệu thật.
- K4 bước 3: có làm bộ khung dựng sẵn không.
- Commit/push: chỉ khi CEO bảo (nhánh `claude/eager-ramanujan-ek5fpm`).
- Khởi động lại dashboard thật để dùng bản mới: CEO tự làm khi không có video đang chạy.

## Tiến độ

Xong 2026-12-09 (CEO bảo làm hết, kèm quyết định: K2 CEO tự bấm "Dọn"; K4 làm bộ khung dựng sẵn).

| Mục | Xong | Ghi chú (số đo, kết luận) |
|---|---|---|
| G1 | [x] | `job.phase` + `setPhase`; phim phong cách hiện "Dựng phim" |
| G2 | [x] | stage `approved`, `decideFinal` `approve` (cả video `stopped` đã qua xem), tải `subtitles.srt` và `post.txt`, bộ lọc "Đã duyệt" |
| K1 | [x] | snapshot 2,0 MB → 0,52 MB (đo ở bản thử trên bản sao `jobs.json`; ngoài ba trường nặng còn bỏ `captions` của cảnh, 0,28 MB). `saveAll` gộp lần ghi, nhận hàm trả dữ liệu (vì `remove()` thay cả mảng `jobs`) |
| G4 | [x] | chip + khối "Thiết lập"; thẻ chỉ vá phần nhật ký/trạng thái khi chỉ chúng đổi |
| K2 | [x] | xem trước trên dữ liệu thật: 126 mục, 2,69 GB (1,26 GB thư mục mồ côi, 1,43 GB file trung gian). **CEO tự bấm "Dọn" ở Cài đặt → Dung lượng** |
| G3 | [x] | ba thẻ chọn kiểu dựng, mặc định phim phong cách; `vid-music-mood` hiện cho phim phong cách (mã dựng có dùng `musicMood`), `vid-music` ẩn (phim tự soạn nhạc). Không làm link xem mẫu riêng từng phong cách (không có địa chỉ riêng); `showFilmStyle` đã ghi nhãn 3d/webgl/2d |
| G5 | [x] | kiểm ở 390×844 trên bản thử cổng 4100: không tràn ngang, không chữ dưới 12px; chân màn duyệt từ khoảng 330 px xuống 165 px (nút xếp hai cột) |
| K3 | [x] | `styledRun.ts` (432 dòng): `produceStyled`, `measureStyledFilm`, `measureStems`, `reviewStyledFilm`, `watchStyledFilm`; `service.ts` giảm còn 3.630 dòng. `chooseStyle`/`setFilmStyle` ở lại `service.ts` (ngắn, cần `enqueue`) |
| K4 | [x] | đo 872 lượt công cụ của 8 phim: việc lặp lại ~21% (≥ 15%) nên làm khung dựng sẵn: `SCENES.md` + `mixkit.py` (xem `docs/auto-video.md`). Chưa đo hiệu quả trên phim thật: dựng một phim rồi so số lượt (`npm run video:film-metrics`) với số nền 60–120 lượt |

Việc 13 (CEO bấm "Dọn", khởi động lại dashboard, dựng phim thử đo K4): CEO xác nhận xong 2026-12-09.
