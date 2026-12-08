# Auto Video (tab `/video`)

Tổng quan ở [AGENTS.md](../AGENTS.md) · repo ngoài: [external-repos.md](external-repos.md) · bẫy vận hành (Muse, `agy`, iPhone, proxy): [operations.md](operations.md).

File này mô tả **trạng thái hiện hành**. Số đo và lý do lịch sử ở [auto-video-history.md](auto-video-history.md). Mọi đường dẫn tính từ `src/integrations/video/`; dữ liệu ở `data/video/`.

## Luồng và khung chung

`service.ts` là máy trạng thái: nghiên cứu → kịch bản → **CEO duyệt** → giọng + hình → [duyệt ảnh] → dựng → [Claude xem bản dựng] → SEO → **CEO xem** → đăng.

- Hàng đợi một video mỗi lúc; tạm dừng/tiếp tục; chạy lại từng cảnh hoặc từ bước trước (`retryFrom`); file đặt tên theo hash.
- **Độ bền (04/12/2026).** Dữ liệu qua `store.ts` (`VideoStore`): chỉ `ENOENT` mới coi là trống; JSON hỏng thì sao lưu `jobs.json.corrupt-<giờ>` rồi báo lỗi thay vì ghi đè; `close()` chờ ghi xong. Khởi động lại: job đang chạy chuyển `failed` qua `setStage` (có ghi `stageLog`, `eta.ts` bỏ qua thời gian tắt máy) rồi lưu. `setStage` ra khỏi `failed` xoá `error`/`sceneErrors` (trừ khi đang chạy lại riêng cảnh: `retryOnly`). `remove()` chờ worker dừng rồi xoá `data/video/jobs/<id>/`. `stop`/`remove`/`decideFinal` huỷ việc nền của video (`bgTasks`: `aiLookCheck`, `analyzeAiLook`, `aiFixRecheck`, `makePortraits`) và kết quả của bản dựng cũ bị bỏ (`aiLookGen`). `publishJob` nhận `AbortSignal`, kiểm tra lại `publishAt` (≥ 11 phút Facebook, ≥ 2 phút YouTube) lúc đăng thật; dừng giữa chừng không bị ghi đè thành `published`. `capabilities.ts` (`videoCapabilities`) là nguồn duy nhất cho "sẵn sàng" (snapshot, cài đặt, `modelMap`); `clipSlots.ts` cắt bảy mảng clip của một cảnh cùng lúc.
- `job.engine` bắt buộc, ba kiểu dựng: `lumreels.ts` · `styledFilm.ts` · `collab.ts` (AI phối hợp, cũng là kiểu của mọi phim dài tập). Các kiểu cũ (ảnh + chuyển động mflux, ảnh thật Openverse, sơ đồ Remotion) đã gỡ 01/12/2026.
- Tệp theo chủ đề: `collab.ts` · `lumreels.ts` · `styledFilm.ts` · `script.ts` `brief.ts` (kịch bản) · `realism.ts` `textCheck.ts` `shots.ts` `aiFix.ts` (hình) · `remotion/` (dựng) · `providers.ts` `voiceFx.ts` `music.ts` `sfx.ts` (âm thanh) · `seo.ts` `publish.ts` `eta.ts` (xuất bản).
- **Thời lượng** (`VideoDuration`): 30 giây, 60 giây, 1–2 phút, 2–3 phút, 3–5 phút; `6-8m` chỉ còn ở video cũ. Số từ theo `WORDS` (VieNeu ~3,4 từ/giây gồm nhịp ngừng); các mốc 1–2 và 2–3 phút suy ra từ con số này, chưa đo trên video thật.
- **Ngôn ngữ** → mục riêng bên dưới.
- **Giọng nhái trùng tên**: không thêm được giọng nhái trùng tên giọng đang có (phải xoá trước; xoá bị từ chối khi phim/video chưa xong còn dùng). File câu đọc và file nghe thử mang dấu của file mẫu (`voiceStamp` = kích thước + giờ sửa) nên xoá rồi thêm lại cùng tên không phát lại bản cũ.

## AI phối hợp (`collab.ts`)

**Nghiên cứu.** Gemini `VIDEO_VISUAL_MODEL` (= `gemini-4-hydrogen-high`, tự tìm web) viết bản tra cứu `FIELD RESEARCH:` bằng hai lượt `agy` chạy cùng lúc, mỗi lượt một nửa ("ĐÃ TRA CỨU" và "NGOÀI ĐỜI TRÔNG RA SAO"; nửa nào về thì dùng nửa đó). Claude viết bản nghiên cứu từ đó, mục 6 "ngoài đời trông ra sao" lấy từ Gemini và Claude xét lại (chỗ sửa ghi "Claude sửa: …"). Sau đó Claude ↔ Gemini (model mạnh, tối đa `VIDEO_COLLAB_ROUNDS` = 5 vòng) bàn cả bản gồm mục 6. Gemini không tra cứu được thì Claude viết từ kiến thức sẵn có; `VIDEO_RESEARCH_WEB=off` tắt tra cứu. Yêu cầu vẽ ảnh của video giải thích cũng do model này viết (lỗi thì Gemini của cuộc trò chuyện viết thay); yêu cầu chuyển động và phim dài tập vẫn do Gemini của cuộc trò chuyện.

**Kịch bản.** Gemini ↔ Muse viết. Muse nhận luật hình không chữ/số và ghi chú mới nhất của Claude (không được đòi làm ngược); sửa theo Claude xong thì Claude duyệt lại bản cuối.

**Tập phim.** Gemini viết dàn ý từ bộ khung + tóm tắt các tập trước (không tranh luận nghiên cứu); lời thoại theo từng nhân vật; Muse/Claude góp ý theo prompt riêng, không qua `SCRIPT POLISH`. Ảnh theo `series.style` (không áp luật ảnh chụp đời thực). Nhân vật là `cast` cố định (`castIdOf`), ảnh chân dung (`makePortraits`) đính kèm làm tham chiếu.

**Schema cảnh của video giải thích** (`job.clipScenes = "motion"`). Mỗi cảnh trong kịch bản có:
- `shotType`: `video_ai` (clip Muse) · `still` (ảnh nét, Claude cắt cận, có chú thích) · `diagram` (sơ đồ HyperFrames; chỉ khi video bật HyperFrames).
- `triggerWord`: cụm 1–4 từ trong lời đọc mà hình phải khớp; có giọng rồi thành `scene.triggerMs` theo mốc từ ước lượng của phụ đề.
- `realityAnchor` (`truth` + `setting`): vật thật trông ra sao, lấy từ mục 6, đưa vào yêu cầu vẽ.
- `callout` (chỉ cảnh `still`): `what` + `kind` ring/arrow/loupe + nhãn.

`parseScript` (so `triggerWord` theo NFC, bỏ dấu câu, đúng ranh giới từ; `extractJson` thử các khối rào từ cuối lên đầu) nhận cả tên kiểu Gemini (`shot_type`, `[VIDEO_AI]`, `ANH_TINH`, `SO_DO`…) và bỏ `triggerWord` không có trong lời đọc. `scriptLint` cảnh báo thiếu trường và cảnh clip có bàn tay thao tác. `wantsClip`/`asGraphic` theo `shotType`; kịch bản cũ không có trường này thì theo `kind` (cảnh 1 + `motion` có clip; `compare`/`process` là sơ đồ). Biểu mẫu: "Mọi cảnh đều có clip Muse" (`clips: "all"`) và tắt sơ đồ (`graphics: "none"`); phim dài tập không đổi.

### Vẽ ảnh

Chọn máy vẽ bằng `VIDEO_COLLAB_IMAGES`; không đặt biến thì Muse vẽ. **Đã đặt biến thì Muse không bao giờ vẽ thay** (`drawPicture`; `DrawerDown` dừng cả bước).

**`iphone`** (đang dùng) → `iphoneGemini.ts` (04/12/2026: luôn xoá phiên WDA, báo lỗi WDA thật, diệt `xcodebuild`/`pymobiledevice3` bằng SIGTERM→SIGKILL, dán prompt bằng `setPasteboard`, nhãn Việt + Anh, chỉ quét thư mục DCIM mới nhất, đổi `.heic` sang png; máy vẽ đơn nên `produceCollab` chỉ gửi một cảnh một lúc): app Gemini trên iPhone XR cắm USB, điều khiển bằng WebDriverAgent (WDA) qua HTTP, cổng 8100 chuyển bằng `pymobiledevice3 usbmux forward`. Module tự bật WDA bằng `xcodebuild test-without-building`; chữ ký Personal Team hết hạn 7 ngày thì tự build ký lại bằng `IPHONE_TEAM_ID`.
- Mỗi ảnh: trò chuyện tạm thời → đọc nhãn chế độ khớp `GEMINI_WEB_MODEL` ("Neon Cao") → Tạo hình ảnh → ảnh tham chiếu ghi vào bộ nhớ tạm của iPhone rồi Dán (chỉ ghi được khi app WDA ở trước) → gửi → Lưu → kéo file mới trong DCIM về bằng `afc`.
- Đừng dùng nút Chia sẻ (tạo link công khai) hoặc nút Sao chép (chỉ ra ảnh 572 px). Ảnh lưu nằm lại trong app Ảnh của iPhone, CEO tự xoá tay; code không đụng thư viện Ảnh. iPhone đặt Tự động khoá = Không bao giờ.
- Lỗi thiết bị (`DrawerUnavailable`: rút cáp, WDA không chạy, chưa tin cậy chứng chỉ, máy khoá, app sai chế độ) → video dừng ở "Lỗi" kèm lý do + thông báo macOS; sửa xong bấm Chạy lại, chỉ vẽ ảnh còn thiếu. Trước ảnh đầu tiên `check()` hỏi WDA một lần.
- Lỗi khác (từ chối, quá `IPHONE_TIMEOUT_SEC` = 300) → ghi nhật ký và vẽ lại (chờ 10, 20… giây); `GEMINI_WEB_ATTEMPTS` = 5 lần liên tiếp thì cảnh đó báo lỗi, các cảnh khác vẽ tiếp, chạy lại riêng cảnh.
- Prompt nhiều dòng được gõ đúng từng ký tự; xuống dòng không gửi sớm. Ảnh ra 1536×2752.

**`gemini-web`** (dự phòng, không dùng vì hay treo/mất đăng nhập) → `geminiWeb.ts`: Playwright + Chrome thật, profile `data/gemini-web/profile`, đăng nhập bằng `npm run gemini-web:login`; trò chuyện tạm thời; chọn và kiểm tra chế độ + tư duy theo `GEMINI_WEB_MODEL` (để trống = `GEMINI_MODEL_STRONG`); `GEMINI_WEB_TIMEOUT_SEC` mặc định 360. Trả lời xong (hiện nút "Sao chép") mà không có ảnh = bị từ chối → lỗi ngay. Chi tiết đăng nhập và bẫy: [operations.md](operations.md).

**Quy tắc chung của ảnh**
- Ảnh có logo Gemini ở góc → dò chữ + LaMa xoá (xem `imageFix.ts` ở [external-repos.md](external-repos.md)); logo ngôi sao của app Gemini còn được xoá theo vị trí ngay sau khi vẽ (`drawerLogoBox` có hộp cho 9:16, 16:9 và 1:1; `imageSize` đọc PNG/JPEG/WebP; `eraseDrawerLogo`). LaMa/Real-ESRGAN chạy trong một worker giữ ấm (`imagefix_worker.py serve`, tắt sau 3 phút), Real-ESRGAN chia ô 512 px.
- Đồ vật/người lặp lại trong `cast`: vẽ cảnh đầu trước, các cảnh sau đính kèm ảnh đó.
- Cảnh nhiều clip: clip thứ hai trở đi thường bắt đầu từ ảnh góc máy riêng (`angles` trong yêu cầu chuyển động). Gemini vẽ lại ảnh đã duyệt từ vị trí máy khác (ảnh đã duyệt đính kèm; dò chữ + LaMa như ảnh chính). Không vẽ được hoặc còn chữ → bỏ clip đó, không dừng video. Chỉ có khi có máy vẽ Gemini; ảnh góc phụ không qua màn duyệt ảnh.

### Clip

Sau duyệt ảnh, Muse làm clip 10 giây. Số clip theo độ dài lời đọc (`clipsNeeded`): ≤ 14 giây 1 clip, ≤ 24 giây 2 clip, dài hơn 3 clip. Mỗi clip có ba nhịp nên cho ba đoạn cắt. Sau đó Claude chia đoạn quay 2,5–4,5 giây → Remotion (24 hình/giây khớp clip Muse) → Claude mở khung hình bằng Read rồi sửa, nhớ các vòng trước (`VIDEO_EDIT_REVIEW_ROUNDS`) → chuẩn hoá âm lượng -14 LUFS.

- **Ảnh tham chiếu thứ hai**: Muse chỉ nhận ảnh thứ hai làm tham chiếu mặt (nhân vật phim dài tập có ảnh chân dung, khi yêu cầu có quay đầu/ngẩng mặt — `turnsFace`). Không dùng ảnh thứ hai làm "khung cuối" và không nhắc "nối tiếp clip trước" mà thiếu ảnh (Muse làm người và xe khác).
- **Đo chuyển động** (`clipTools.motion`): dưới `STILL_SCORE` thì Muse làm lại một lần; clip xin "máy đặt cố định" dùng ngưỡng thấp `STILL_SCORE_LOCKED`. Muse trả lời bằng chữ thay vì file thì tự gửi lại một lần. Mỗi clip chờ tối đa 5 phút (`CLIP_WAIT_SEC`).
- **Dự phòng** (`cleanStretch`, `USABLE_SEC` = 2,5 giây): clip không còn đoạn sạch đủ một đoạn quay (dính chữ hoặc bị bước xem clip bắt) → Muse làm lại một lần → vẫn vậy thì bỏ clip; cảnh hết clip hạ xuống ảnh tĩnh (`collab.scenes[i].degraded` ghi lý do), dùng ảnh đã duyệt và `callout` nếu có. Lỗi Muse (mạng, bị chặn làm video) vẫn dừng video.
- **Muse bị chặn làm video** (`MuseVideoBlocked`, nhận ra trong ~20 giây: "tính năng tạo video không khả dụng ở khu vực của bạn"): do IP của Chrome Muse nằm ngoài vùng cho phép, hoặc riêng một tài khoản. Tài khoản không làm được video ghi trong `MUSE_NO_VIDEO_PROFILES`; bể tài khoản chia việc theo danh sách này (tài khoản trong danh sách giữ phần bàn kịch bản: `SendOptions.talkOnly`, đặt ở `collabCtx`; tài khoản còn lại chỉ làm ảnh và clip; mỗi yêu cầu chỉ mở Chrome của phía mình, `probe` theo nhóm; viết code của tab công ty AI vẫn dùng cả ba). Số cảnh gửi cùng lúc theo `parallel`/`clipParallel` = số tài khoản làm clip. Một tài khoản bị chặn → bể bỏ qua nó cho việc clip 30 phút; mọi tài khoản đều báo → video dừng ở "Lỗi" và báo CEO, Chạy lại thì hỏi lại từ đầu.
- **`clipWatch.ts`**: Gemini xem từng clip Muse dạng video (bản 640 px, 5 hình/giây qua `videoMetadata.fps`) tìm lỗi chỉ thấy khi hình chạy: vật đổi hình, tay méo, chuyển động trái vật lý. Model `VIDEO_CLIP_WATCH_MODEL` = `gemini-4-hydrogen-medium` qua `agy` (mở file clip trong thư mục lượt chạy); quá 180 giây thì bỏ qua và clip vẫn dùng. Đoạn bị bắt thành `clipFlags` như đoạn dính chữ nên code thay bằng khung cắt ảnh. `VIDEO_CLIP_WATCH=off` tắt. Không dùng khoá API free cho model mạnh. Dò chữ và xem clip chạy song song bên cạnh Muse (`limiter(CLIP_CHECKS)` = 2 lượt một lúc trong `animate`): tài khoản Muse làm clip kế tiếp ngay; clip hỏng chỉ được gửi làm lại sau khi mọi clip đã có kết quả kiểm tra.
- **`textCheck.ts`**: Gemini dò chữ/số mà người xem trên điện thoại nhận ra trong ảnh và 5 khung mỗi clip. Vệt mờ ở hậu cảnh không tính; watermark của máy vẽ luôn tính; logo hãng chỉ tính khi vẽ méo hoặc chiếm khung. Cùng lượt đó so ảnh với lời đọc của cảnh và bắt ảnh chia khung/ghép (chia khung → tự vẽ lại một lần; còn lại đánh dấu ở màn duyệt ảnh). Đoạn clip dính chữ bị cấm, code thay bằng khung cắt ảnh.

## Phim phong cách (`styledFilm.ts`, Lemo-Opuscar)

Dùng chung các bước bàn bạc của AI phối hợp. Sơ đồ `lemo-opuscar-*` ở /flows.

**Luồng:** nghiên cứu như AI phối hợp (`researchDebate`) → **chọn phong cách và hướng hình** (`styleDebate`) → kịch bản Gemini ↔ Muse, Claude duyệt (`scriptDebate`) + Claude trau chuốt → **CEO duyệt kịch bản và phong cách** → giọng → Claude dựng phim → Gemini xem khung hình ↔ Claude sửa (tối đa 4 vòng) → SEO → CEO xem.
- `styledReady` cần đủ Claude, Gemini, Muse như `collabReady`. Muse chỉ góp ý kịch bản nên dùng tài khoản không làm được video (`talkOnly`).
- `job.collab` của phim phong cách chỉ giữ trạng thái bàn bạc (`debate`, `researchAgreed`…), không có ảnh/clip.

**Chọn phong cách** (`styleDebate`, chạy đầu bước viết kịch bản khi `job.styled.idea` còn trống). Biểu mẫu mặc định "Để AI chọn" (`style: "auto"` → `styled.slug` rỗng).
- Lượt 1: Claude (`VIDEO_STYLED_MODEL`) và Gemini (`VIDEO_VISUAL_MODEL`, một lượt `agy`) chọn độc lập từ danh mục `style.json`, mỗi bên kèm "hướng hình" (`idea`: thế giới hình, các vật chính trông ra sao, yếu tố lặp lại, cách hiện con số).
- Sau đó trả lời nhau lần lượt (Gemini trước), mỗi bên tối đa `STYLE_TURNS` = 5 lượt kể cả lượt đầu, kèm trích `STYLE.md` của các phong cách đang bàn. Xong khi một bên trả `agree: true` với đúng phong cách + hướng hình của bên kia (đồng ý với phong cách khác không tính).
- Hết lượt mà chưa cùng ý → Gemini quyết (`styleRulingPrompt`: chọn A = đề xuất cuối của Claude hoặc B = của chính nó): `styled.agreed = false` + `ruledBy: "gemini"`, báo đỏ ở bước duyệt kịch bản.
- CEO chọn sẵn phong cách trong biểu mẫu thì hai bên chỉ bàn hướng hình. Ở bước duyệt kịch bản CEO đổi được phong cách (`setFilmStyle`, `POST /api/video/jobs/:id/style`): bàn lại hướng hình rồi viết lại phần `visual`. Ô chọn mặc định trống và nút hỏi xác nhận (tránh bấm nhầm mất hướng hình đã thống nhất).
- Câu trả lời có nhiều khối ```json thì lấy khối hợp lệ cuối cùng (`lastUsable`).

**Tự duyệt** (`styled.autoApprove`, ô tích ở biểu mẫu, mặc định tắt): bỏ cổng `script_review`; kịch bản xong thì `write()` tự sang `producing`, dừng thật ở `final_review`. Nếu Claude chưa duyệt kịch bản hoặc `styled.agreed === false` thì **không** đi tiếp: video vào "Lỗi" (`failedStage = "script_review"`, nhật ký "⚠ LỖI", Telegram báo); Chạy lại đưa về màn duyệt kịch bản của CEO, hoặc "Viết lại kịch bản". Lỗi khác (Muse, `agy` mất đăng nhập, dựng lỗi…) vẫn dừng ở "Lỗi", không tự thử lại.

**Kịch bản không mang luật ảnh chụp** (`styledOf(job)` rẽ nhánh trong `scriptPrompt`, `scriptCritiquePrompt`, `scriptReviewPrompt`, `polishPrompt`): không `shotType`/`realityAnchor`/`callout`, không luật "hình không chữ/số"; `ONE_BEAT_RULE` thay `ONE_SUBJECT_RULE`; `visual` tả thứ code vẽ được trong phong cách đã chốt; mỗi cảnh có `triggerWord`.

**Dựng.** `narration.json` có thêm `scenes` (đầu/cuối từng cảnh + `trigger`: cụm từ và giây nó được đọc); prompt dựng kèm hướng hình và mọi ghi chú của CEO (`job.feedback`). `styled.builtKey` (hash phong cách, hướng hình, kịch bản, độ dài giọng, ghi chú CEO): Chạy lại không dựng lại phim đã xong với cùng đầu vào.

**Người ngoài xem bản dựng** (`reviewStyledFilm`, bật khi `VIDEO_EDIT_REVIEW_ROUNDS` > 0 — chỉ là công tắc, số vòng là hằng số): mỗi cảnh một khung ngay sau `triggerWord` và một khung gần cuối (phim trên 16 cảnh: một khung mỗi cảnh), gửi `VIDEO_AIFIX_REVIEW_MODEL` theo nhóm 6 ảnh qua `agy`; tìm chữ tiếng Việt sai dấu, chữ tràn/che, phụ đề đè hình, hình lệch lời, khung trống. Có lỗi → Claude sửa trong thư mục `film/` (`fixStyledFilm`, được phép bác ghi chú sai) rồi dựng lại → Gemini xem lại (biết ghi chú vòng trước và câu trả lời của Claude, không nêu lại ghi chú đã bị bác có lý), tối đa `FILM_REVIEW_ROUNDS` = 4 vòng; hết 4 vòng thì lần sửa cuối không được xem lại và nhật ký báo rõ. Từng vòng ghi ở `styled.review.rounds` (gắn `builtKey`; vòng đã xong không làm lại khi Chạy lại), hiện trên màn xem video. Gemini lỗi thường → dùng phim như đã dựng; mất đăng nhập `agy` → video dừng ở "Lỗi". rea-video không chạy cho kiểu này.

**Xem cả phim trên Gemini web** (`VIDEO_FILM_REVIEW_VIA=mcp` hoặc `web`, mặc định tắt; thêm 08/12/2026). `mcp` (`geminiWebMcp.ts`): pipeline chạy `chrome-devtools-mcp@1.15.0` như tiến trình con qua SDK MCP (xem [external-repos.md](external-repos.md): ba cờ bắt buộc), mở Chrome trên profile `data/gemini-web/profile`, làm đúng các bước dưới đây bằng `new_page`/`evaluate_script`/`upload_file`/`fill`, đọc trả lời theo từng lát 20 giây (yêu cầu MCP mặc định chỉ chờ 60 giây nên mỗi lệnh gọi đặt `timeout` 15 phút), kiểm tra cuộc trò chuyện đã nhận lệnh gửi (có `user-query`; không thì bấm nút gửi), Chrome đóng sau 2 phút không dùng. MCP lỗi → thử Playwright (đóng Chrome của MCP trước vì hai bên không cùng giữ profile) → rồi mới xem khung hình qua `agy`. Đo 08/12/2026 trên bản sao profile: hai lượt liên tiếp 70–120 giây và 35 giây, đúng đáp án; một lần trong ba lần chạy một lượt hết 300 giây không có chữ nào (nguyên nhân chưa rõ, nên có bước kiểm tra lệnh gửi). `web` = chỉ Playwright, chi tiết ở các câu sau. Thay cho bước xem khung hình: `watchStyledFilm` (`service.ts`) nén `film.mp4` thành bản cạnh ngắn 720 px, có tiếng (`film-review/film-watch.mp4`), `geminiWeb.watch()` (`geminiWeb.ts`) tải lên một cuộc trò chuyện tạm ở gemini.google.com với model `VIDEO_FILM_WATCH_MODEL` (= `gemini-4-hydrogen-high`; picker phải đọc đúng model và mức tư duy, không thì không gửi). Tiêu chí y hệt `filmReviewPrompt` (`filmWatchPrompt`: chữ sai dấu, chữ tràn/che, phụ đề đè hình hoặc thiếu, hình lệch lời và đúng giây `triggerWord`, khung trống/khác phong cách; "phong cách là cố ý"), kèm danh sách cảnh có khoảng giây, lời đọc, hình cần có; Gemini trả `at` (giây) và `parseFilmWatch` xếp vào cảnh đang chiếu. Cùng vòng xem ↔ sửa tối đa 4 lượt, cùng `styled.review`. Trả lời không đọc được thì hỏi lại một lần (tải lại video). Gemini web lỗi (mất đăng nhập, Chrome đang bị giữ, hết giờ) → nhật ký "Gemini web không xem được cả phim", rồi xem khung hình qua `agy` như cũ; không có `agy` thì dùng phim như đã dựng. Thí nghiệm 08/12/2026 (video thử 12 giây, 30 khung/giây, chế độ Hydrogen): thấy cả hai khung chớp dài đúng 1 khung hình, đọc đúng ease-in-out khi hỏi toạ độ bóng ở từng khung; tải lên ~3 giây, trả lời ~28 giây. Chưa đo: giới hạn dung lượng/độ dài, phim thật vài phút, nhiều lượt liên tiếp. Dùng chung profile `data/gemini-web/profile` với `VIDEO_COLLAB_IMAGES=gemini-web`: hai Chrome không mở cùng lúc được (phim phong cách không vẽ ảnh nên không đụng nhau).

**Chuyển động** (mọi phong cách): prompt dựng có mục "Motion craft" (easing theo vai trò, thời lượng theo kích thước/quãng đường, stagger neo vào `triggerWord`, quy tắc một phần ba, ba lớp chuyển động), viết lại từ skill `animation-principles` bỏ phần nhắm UI web. Gemini xem khung **không** chấm chuyển động: `agy` chỉ lấy khoảng 1 khung/giây từ file video (thử 08/12/2026), không thấy easing; xem cả phim trên Gemini web (mục trên) chưa thêm tiêu chí chuyển động — chỉ giữ tiêu chí cũ.

**Đã chỉnh theo OpenMontage (08/12/2026, chỉ đọc ý tưởng, không chép mã: repo AGPLv3):** (1) `DIRECTED_RULE` (`script.ts`) vào prompt viết kịch bản, mục tay nghề của `styledReviewPrompt` và phần GỢI Ý của `styledCritiquePrompt`: chống phim "như trình chiếu ảnh" (hình lặp bố cục, chuyển động không có lý do, chữ lấn hình). `scriptLint` thêm hai dấu hiệu đếm được cho phim phong cách: ba cảnh liền mở `visual` bằng cùng 3 từ, và trên 60% cảnh có chữ trên màn hình (từ 5 cảnh). (2) `SOUND_CRAFT` (`styledFilm.ts`) trong prompt dựng: nhạc thấp hơn giọng 18–20 dB, hiệu ứng 6–12 dB dưới giọng, hiệu ứng sớm hơn hình 10–20 ms, đỉnh thật ≤ −1,5 dBTP. Sau khi dựng và xem, `measureMix` (`music.ts`, ffmpeg `loudnorm`) đo cả phim; lệch quá ±2,5 LUFS quanh −14 hoặc đỉnh trên −1 dBTP thì nhật ký báo "⚠ Âm thanh phim lệch mục tiêu" (chỉ báo, không tự sửa: Gemini xem hình nên không bắt được lỗi âm). Chưa đo hiệu quả trên phim thật.

**Phong cách 3D**: phong cách thuộc danh mục `3D & Miniature` của `style.json` được nối `THREE_NOTES` vào prompt dựng (`styledFilm.ts`): ghi chú three.js r170 của chính thư viện Lemo (seek theo `t`, đơn vị đèn, bóng đổ, môi trường), viết lại từ skill `threejs-animation`/`threejs-lighting` vì skill nhắm r180+ (`Timer`, `HDRLoader`). Chưa đo hiệu quả trên phim thật.

**Token của Claude** (ngoại lệ duy nhất cho việc đếm token): `countingClaude` bọc Claude, mỗi lượt xin `SendOptions.wantUsage` → CLI chạy `--output-format json` (chỉ khi agent không stream) → `job.styled.usage` (tổng + theo bước: `researching`, `writing`, `film`, `fix`…; lượt lỗi/huỷ tính vào `unmeasured`). Chỉ Claude, không tiền, không hạn mức; hiện ở màn duyệt kịch bản và màn xem video. Không mở rộng sang kiểu dựng khác khi chưa được yêu cầu.

Trạng thái kiểm chứng: mới có một phim (Brick Toy) làm trước các bước này; phần chọn phong cách đã chạy với model thật, phần xem bản dựng mới chạy bằng agent giả.

## Bảo mật và an toàn (04/12/2026)

- Tên giọng đi qua `safeVoiceName` (`env.ts`) + kiểm tra đường dẫn nằm trong thư mục giọng ở `providers.ts`/`englishTts.ts`; không còn đọc/xoá file ngoài `voices/`.
- Tiến trình con (`claude`, `lumreels`, `rea-video`, `hyperframes`, `muse`, `uv`…) chạy với `childEnv()` (bỏ token Facebook/YouTube/Telegram/Dashboard/Gemini; giữ `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `MUSE_PROXY*` khi cần). `styledFilm` và `hyperframes` chạy Claude có công cụ trong `sandbox-exec` (`sandbox.ts`; `VIDEO_CLAUDE_SANDBOX=off` để tắt).
- `fetchSources` (`brief.ts`) chặn IP nội bộ/loopback/metadata (kể cả sau chuyển hướng), giới hạn 2 MB, thực thể HTML sai không gây lỗi.
- Server: CSP chặn script cho `ai-look/report.html`, kiểm tra `Origin`/`Referer` với `Host` ở mọi POST, upload video mẫu ghi thẳng ra file (trần 400 MB, `addReferenceFromFile`), cảnh báo/ép mật khẩu (`DASHBOARD_REQUIRE_AUTH=1`) khi có `DASHBOARD_PUBLIC_URL`.
- Telegram: bỏ nút khi địa chỉ không hợp lệ/loopback, gửi lại không nút khi 400, thử lại 429, `flush()` lúc tắt.

## Kịch bản (`script.ts`, `brief.ts`)

**Luật** (viết thành mục tiêu kèm lý do, không ép một khuôn):
- Mở đầu/lời nói; `SPOKEN_RULES` (câu vừa một hơi, ví dụ trước định nghĩa, không để người xem chờ).
- `ONE_SUBJECT_RULE`: một cảnh một vật — lời đổi sang vật khác thì tách cảnh vì một cảnh chỉ có một ảnh; riêng `compare`/`process` được nói về hai vật vì hình chứa cả hai.
- `BREATH_RULE` (dấu câu cho giọng máy): không quá ~12 từ liền; liệt kê ≥ 3 vế thì mỗi vế ngắn + dấu phẩy, không chặt thành chuỗi câu cụt.
- `ENDING_RULE`: câu cuối đọng lại, thường khép câu hỏi mở đầu; lời dặn/an toàn đứng trước.

**Ba người xét, hai tầng.** Muse góp ý ("PHẢI SỬA" / "GỢI Ý", đồng ý khi không còn mục phải sửa); Claude trau chuốt (chỉ sửa chỗ người xem thật sự bỏ đi); Claude duyệt (chỉ REJECT khi sai sự thật, gây hiểu lầm, hình không vẽ được, lệch độ dài). Phần tay nghề luôn là "GỢI Ý".

`visual` trong kịch bản chỉ ghi nội dung hình (20–40 từ); chất ảnh do Gemini viết ở bước yêu cầu vẽ. `scriptLint` (cảnh báo, không chặn; chỉ video giải thích), Claude đọc như người xem lướt `SCRIPT POLISH:`. `brief.ts`: đối tượng, kiểu mở đầu, tài liệu tham khảo + link. Yêu cầu sửa nhắc "Claude" thì tự kèm ghi chú cuối của Claude.

## Hình

**`realism.ts`**
- `LOOK_RULE`: nhân vật chính ưa nhìn ở mức đời thường (nữ mặt cân đối + dáng cân đối, nam thần thái), tả bằng nét cụ thể. `videoLooks(job.id)` chọn sẵn nét mặt/tóc/dáng riêng cho từng video để các video không ra cùng một gương mặt; khoảng một nửa số người có một dấu riêng (lúm đồng tiền, nốt ruồi…), ai cũng có thì thành công thức.
- `AGE_RULE`: nhân vật chính và bàn tay cận cảnh mặc định 25–40 tuổi; người ở hậu cảnh đủ lứa tuổi.
- 6 lớp ảnh chân thực, thứ tự và độ dài tự do. Chi tiết đời thường chọn riêng cho từng cảnh, không lặp một mô-típ (như "người đi ngang phía sau"; ba ảnh mẫu cũng không được chứa mô-típ đó). Góc máy đổi giữa các cảnh, góc cao lấy từ chỗ người đứng được. Đời thường nhưng sạch; ánh sáng theo giờ lời đọc nói tới (ban ngày trung tính, tối thì đèn thật); nắng vàng ngược tối đa một cảnh; vật đúng cấu tạo và vị trí thật; xe chạy có người lái.
- **Mọi câu gửi máy vẽ viết khẳng định, không liệt kê điều cần tránh** (liệt kê làm model vẽ đúng thứ đó). Dòng cố định gửi Muse làm clip cũng vậy; điều cấm chung chỉ nói với Gemini (người viết yêu cầu); riêng câu khoá của từng clip có vế cấm. Đuôi cố định của prompt ảnh (`REALISM_AVOID`) chỉ giữ điều đúng với mọi ảnh — ánh sáng, giờ, độ sạch, hướng nhìn do yêu cầu từng cảnh ghi.
- Luật chuyển động: không động tác đổi hình dạng vật (mở, tháo, cài, vặn) trừ khi đó là điều video dạy (một clip của cảnh được thử, gọn trong 3–4 giây đầu). Mỗi clip Gemini chọn một kiểu máy — đặt cố định, cầm tay, hoặc một động tác ngắn (`MOTION_CAMERA`). Cảnh có người là kiểu "giữ" (cử động nhỏ, máy cố định) hoặc "phản ứng" (một cảm xúc, nhịp chính ≥ 2 giây). Người trên xe đang chạy thì máy cố định hoặc ghi rõ máy ở đâu. Viết theo nghĩa đen, không "như thể/tựa như", không bảo người "bất động" (`MOTION_LITERAL`).
- **Cấu trúc yêu cầu clip** (ý từ wuwangzhang1216/DirectorSKILL và Emily2040/seedance-2.0, đều MIT): máy quay → trạng thái đầu kèm một mốc hậu cảnh → ba nhịp có mốc giây lấp đủ 10 giây ("0–4 giây… 4–7… 7–10…"; giây bỏ trống thì Muse tự bịa và trôi) → nhịp cuối dừng ở trạng thái nghỉ → câu khoá riêng cho ảnh đó, có vế cấm và một mốc hậu cảnh (thứ không được nhắc hoặc khoá thì Muse coi như được đổi). Kế hoạch dựng coi mỗi nhịp là một đoạn cắt sẵn (`planFields`). `motionIssues` dò thiếu mốc giây hoặc lối so sánh → Gemini viết lại một lần.
- `sanitizePrompt`: từ như 4k, hdr, điện ảnh được giữ khi chủ đề hoặc lời đọc của cảnh nói tới. Cảnh `motion` và cảnh ý chính phải có vật đang chuyển động, cảnh khác được là vật tĩnh; vật lời đọc nhắc tới phải to rõ.

**`shots.ts`**: đoạn quay 2,5–4,5 giây với video dọc/vuông; điểm cắt kéo về chỗ ngắt câu ±0,6 giây, kiểm lại ngay trước khi dựng. Claude được đánh dấu `hold` tối đa 2 đoạn clip mỗi video (hành động liền mạch, tới 7 giây, code không chẻ); tốc độ 0,7 chỉ cho đoạn `hold` ở cảnh `key`.

**Chú thích trên ảnh tĩnh** (`remotion/Marks.tsx`, `locate.ts`, `Shot.mark`; chỉ video giải thích). Kịch bản đặt `callout` cho cảnh `still`; code tự gắn vào đoạn ảnh tĩnh đang hiện lúc `triggerWord` được đọc nếu Claude bỏ sót (`addCallout`). Claude cũng có thể tự gọi tên một vật (`what`) trong kế hoạch dựng: kiểu `ring` / `arrow` / `loupe`, nhãn ≤ 3 từ, cụm lời đọc `say`. Claude không nhìn ảnh lúc lên kế hoạch nên Gemini (`VIDEO_LOCATE_MODEL`, mặc định model dò chữ) trả hộp toạ độ của vật; không thấy thì bỏ chú thích và báo Claude ở vòng xem bản dựng (`collab.unfound`). Code đặt tâm khung cắt vào vật (`frameMark`), hiện chú thích đúng lúc từ được đọc (`timeMarks`), không hiện cùng thẻ chữ (chờ thẻ tắt; bỏ nếu đoạn quay hết trước đó); vòng xem bản dựng có một khung hình cho mỗi chú thích. Không đặt trên đoạn clip.

**`remotion/`**: chữ trong vùng an toàn Shorts/Reels; mọi chuyển cảnh là cắt thẳng, không chồng hai hình (`zoom` = ảnh cảnh mới thu 108% → 100% ease-out 0,5 giây); phụ đề theo cụm, chữ chưa đọc mờ 70%, từ nhấn màu hổ phách, không hộp vàng; thẻ chữ một dòng ở dải trên, nền tối, tự thu cỡ, hiện 3 giây và tạm ẩn phụ đề — không bắt buộc, kể cả cảnh 1 (chỉ cho con số/thuật ngữ/ý chính, thường 2–4 thẻ mỗi video ngắn); cảnh Claude đánh dấu `key` giữ thẻ 3,5 giây; sơ đồ HyperFrames có nhãn tiếng Việt ≤ 3 từ.

**Sửa lộ AI** (`aiFix.ts`, màn xem video AI phối hợp). Sau rea-video, nút "Phân tích" → `VIDEO_AIFIX_REVIEW_MODEL` (Hydrogen medium) mở ảnh đầu/cuối từng đoạn quay (`agy` với `files`, nhóm 4 đoạn, các nhóm gửi cùng lúc). `VIDEO_AIFIX_MODEL` (Neon high) đề xuất cách rẻ nhất cho từng lỗi: `cut` (`clipFlags`) · `clip` (Muse làm lại, `clipNote`) · `image_edit` (Gemini web sửa ảnh cũ, `redoEdit`) · `image_redraw` · `edit` (`editNotes` cho Claude). CEO tích chọn → video quay về bước sớm nhất cần làm; dựng xong rea-video chạy lại và Hydrogen kiểm tra lại đúng các cảnh đã sửa một lần (`aiFix.before/after`), không tự áp dụng thêm.

## Âm thanh

- **Căn mốc từ** (`align.ts`, `captionChunksAligned`): phụ đề chia từ theo khoảng lặng thật của sóng giọng (đoạn nói liền, dấu câu ưu tiên chỗ ngắt, trọng số âm tiết); sóng phẳng/giả thì rơi về cách chia cũ. `VIDEO_ALIGNER_CMD` (tuỳ chọn) gọi aligner ngoài.
- **Nhạc**: âm lượng nhạc nền tính theo LUFS của bài so với giọng (`measureLufs` ở `music.ts`, `musicVolume` 0,04–0,25), `MUSIC_VOLUME` chỉ là mức dự phòng. Tiếng nền `sfx.ts` ở 48 kHz, lặp liền mạch (crossfade 1,5 giây), tải về có giới hạn dung lượng và ghi nguyên tử.
- `providers.ts` (VieNeu), `voiceFx.ts` (tốc độ/cao độ qua ffmpeg, biểu cảm = temperature); câu then chốt đọc chậm + nhịp ngừng.
- `englishTts.ts` (bật bằng `VIDEO_TTS_EN=mlx`): giọng tiếng Anh qua `english_tts_worker.py` (`uv run --script`; một tiến trình nhận từng dòng JSON qua stdin, giữ model trong lúc đọc, 5 phút không dùng thì tắt; ~4,2 GB khi đã nạp Chatterbox; câu đọc bằng giọng nhái đi qua khoá `heavy`, câu Kokoro thì không). Kokoro đọc 27 giọng có sẵn (`af_*`/`am_*` Mỹ, `bf_*`/`bm_*` Anh); Chatterbox đọc giọng nhái (`data/video/voices-en/<tên>.wav`; thanh "Biểu cảm" 0,5–1,2 → `exaggeration` 0,2–0,9; đọc lệch quá xa độ dài mà số từ cần thì đọc lại, tối đa 3 lần). `createBilingualTts` gộp với VieNeu: tên giọng quyết định máy nào đọc (`kind` giữ là `vieneu` nên tên file các câu tiếng Việt không đổi), mỗi giọng có `lang`. VieNeu đọc tiếng Anh rất tệ nên không dùng cho tiếng Anh.
- `music.ts`: ACE-Step → Openverse CC0 → `data/video/music/` + `.license.txt`.
- `sfx.ts`: Claude ghi tiếng nền + tối đa 2 tiếng điểm mỗi cảnh (từ khoá tiếng Anh). Tìm trong `data/video/sfx/` (`bed-*.wav`, `spot-*.wav` + `.license.txt`; whoosh/pop/wind/sizzle tự tổng hợp), thiếu thì Openverse CC0 (lọc `source=freesound`). ffmpeg cắt lặng đầu + chuẩn hoá + fade; trộn nền −22 dB, tiếng điểm −12 dB dưới giọng. `VIDEO_SFX=off|local`.

## Ngôn ngữ video

`job.language` / `series.language` = `"en"` (không có = tiếng Việt; `langOf` trong `types.ts`), chọn ở biểu mẫu khi `config.english`.
- Thứ người xem nghe và đọc (lời, thẻ chữ, nhãn, phụ đề, tiêu đề/mô tả) là tiếng Anh; giấy tờ CEO duyệt (nghiên cứu, góp ý, yêu cầu vẽ, ghi chú) vẫn tiếng Việt.
- Prompt giữ nguyên, video tiếng Anh được nối thêm đoạn `LANGUAGE OF THIS VIDEO` ở cuối (`withLanguage` trong `script.ts`; prompt viết tiếng Việt cho Muse thì nối bản tiếng Việt). **Thêm prompt mới có chữ cho người xem thì bọc bằng hàm này.**
- Số từ theo `wordsFor` (tiếng Anh = 0,9 × `WORDS`); `scriptLint` có danh sách sáo rỗng/chào hỏi tiếng Anh. Phụ đề tiếng Anh ít hơn một từ mỗi cụm; mô tả đăng bài ghi "Key points" / "Music". Giọng phải cùng ngôn ngữ với video (`checkVoice`). LumReels tự đọc bằng VieNeu nên từ chối video tiếng Anh.
- Bối cảnh: video giải thích tiếng Anh được nối `SETTING OF THIS VIDEO` (`withSetting`: phần lớn cảnh ở Bắc Mỹ/Anh/châu Âu/Úc; bối cảnh Việt Nam chỉ khi chủ đề nói về nó hoặc vài cảnh cho đa dạng) ở tra cứu, nghiên cứu, kịch bản và yêu cầu vẽ. Phim dài tập giữ thế giới của bộ khung.
- Đăng kênh riêng (`publisherEn`: `npm run video:youtube-auth -- en` → `data/video/youtube-token-en.json`; `FACEBOOK_PAGE_ID_EN`/`FACEBOOK_PAGE_TOKEN_EN`). Chưa nối thì không đăng được, không bao giờ rơi về kênh tiếng Việt. Video tiếng Anh luôn qua bước SEO (`seoWanted`; viết cho cả YouTube và Facebook).
- Chưa chạy video tiếng Anh thật nào; sơ đồ ở /flows chưa ghi bước giọng tiếng Anh.

## Xuất bản và đo lường

Đăng (`publish.ts`): YouTube tải theo mảnh 8 MB (`Content-Range`, thử lại lỗi 5xx), làm mới token khi 401; Facebook trên 16 MB dùng tải 3 pha (`start/transfer/finish`), token đi trong header `Authorization`; `unlisted` → `UNLISTED`. Tiêu đề/mô tả bỏ `<`/`>`, mô tả ≤ 5.000 ký tự, tag ≤ 500 ký tự (`sanitizeYoutubeTags`); `youtubeReady` kiểm file token mỗi lần hỏi. `youtube-auth` ghi mã kênh và từ chối nối trùng kênh VI/EN. Lượt xem: `youtubeViewsBatch` gộp 50 video/lần, lỗi API không ghi điểm giả vào `viewsLog`. `rea-video` (`aiLookCheck`) chạy **sau** bước SEO để không tranh khoá `heavy` với ảnh bìa.

`seo.ts` (3 tiêu đề ≤ 60 ký tự có chặn giật tít, 3 ý chính, gợi ý tập tiếp, kiểm tra bản quyền; từ 08/12/2026 học từ repo `youtube-agent-skill` (MIT, chỉ lấy ý): `seoChecks` báo chữ ảnh bìa lặp tiêu đề và 3 cụm tìm kiếm `queries` mà tiêu đề + 160 ký tự đầu mô tả không chứa, tính lại mỗi lần CEO sửa (`checks[].tag = "seo"`); phim phong cách ngang (`long`, ≥ 60 giây) có chương YouTube: `planChapters` chia 3–8 chương ≥ 10 giây theo mốc cảnh trong `styled.spans`, AI chỉ đặt tên, `buildChapters` loại danh sách nếu sai luật 0:00/≥ 3 chương/≥ 10 giây, `publishText` chèn vào mô tả trước ý chính; chưa chạy trên phim thật) · `publish.ts` (YouTube + Facebook, hẹn giờ `publishAt`; đăng nhập YouTube `npm run video:youtube-auth`; lượt xem theo ngày `viewsLog`) · `stageTimes` (từ `stageLog`) · `eta.ts`.

Số đo và lý do lịch sử của các lựa chọn ở trên: [auto-video-history.md](auto-video-history.md).
