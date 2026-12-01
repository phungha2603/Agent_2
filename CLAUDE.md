# AI Agent Company — hướng dẫn cho Claude Code

Node 22 + TypeScript (ESM, `tsx`), Express + SSE, giao diện thuần JS. Trả lời và viết chữ giao diện bằng tiếng Việt; mã, tên biến, commit bằng tiếng Anh.

Luồng: Gemini (ý tưởng, thẩm định; thẩm định kế hoạch + architecture bằng model mạnh qua Antigravity) → Claude (architecture, chốt cuối) → Muse (viết code, qua MCP) → build/test thật + kiểm tra theo vai trò → CEO duyệt. `done` chỉ đạt ở `resolveCheckpoint`.

Công ty 16 vị trí / 5 khối (`src/org/roles.ts`): AG-01 Sếp; trưởng nhóm AG-05 Kỹ thuật, AG-11 Dữ liệu & AI, AG-08 Chất lượng & Phát hành, AG-12 Sản phẩm & Tăng trưởng; AG-01…10 giữ mã cũ, AG-11…16 mới. Mỗi vị trí có `playbooks/AG-xx.md` được chèn vào prompt của task thuộc vị trí đó.

## Lệnh

- `npx tsc -p . --noEmit` — kiểm tra kiểu (phải sạch)
- `npx vitest run test/<file>.test.ts` — chạy file liên quan; cả bộ (`npx vitest run`, ~350 test) chỉ trước khi commit, và chỉ commit khi nó qua
- `node --check src/dashboard/public/app.js` — cú pháp giao diện
- Sơ đồ luồng nghiệp vụ (trang /flows): nguồn `src/dashboard/public/flow-diagrams/*.archify.json`, vẽ bằng skill Archify (cài toàn máy ở `~/.claude/skills/archify`): `node ~/.claude/skills/archify/bin/archify.mjs finalize workflow <file>.archify.json <file>.html --repo-root . --quality showcase` rồi chép HTML vào `flow-diagrams/`; đổi luồng (thêm bước, đổi model) thì sửa JSON, cập nhật `meta.repository.revision` và số dòng trong `sources` theo commit mới. Thư mục làm việc `.archify/` không commit
- `MOCK_DELAY_MS=1200 npm run dashboard` — chạy thử bằng agent giả (provider = mock); tab Auto Video không còn kiểu dựng chạy được bằng agent giả (cả ba cần Claude/Gemini thật, AI phối hợp cần thêm Muse)
- `npm run usage` — token theo bước/engine/task · `npm run muse:accounts` — tình trạng các tài khoản Muse · `npm run gemini-web:login` — đăng nhập gemini.google.com cho profile vẽ ảnh (Chrome thường, thoát bằng ⌘Q; script báo đã đăng nhập hay chưa)

## Bản đồ mã

| Nơi | Vai trò |
|---|---|
| `orchestrator/pipeline.ts` | Máy trạng thái 1 task, prompt ở `PROMPTS`. Các chốt chặn: spec phải kết thúc bằng `FILES:`; file ngoài danh sách, không có rào code hoặc hỏng → lượt thất bại, không ghi gì |
| `orchestrator/scheduler.ts` (`Company`, ~2.200 dòng) | Hàng đợi, giới hạn engine, khoá `workspace`, bàn giao, thử lại, chỉ thị, cổng duyệt, tự duyệt (`afterWorker`), git (`recordInGit`), thông báo, snapshot UI |
| `orchestrator/planner.ts` | Kế hoạch Goal → Epic → Subtask; `project` riêng mỗi kế hoạch (thư mục — để trống thì tự tạo trong `PROJECTS_ROOT`, git init khi duyệt, tuỳ chọn repo GitHub riêng qua `gh` —, lệnh nền + lệnh riêng từng task, `handoffOn`, `autoApprove`, `skipClaudeReviewWhenGreen`) |
| `orchestrator/` khác | `projectFiles` (đọc sẵn file liên quan cho Claude/Muse) · `quota` (hết hạn mức → chờ giờ reset) · `contextPruning` · `compressForClaude` · `archRevision` · `handoff` · `rebalance` |
| `org/` | `roles.ts` (vị trí, khối, `modelTier`, `checks`, cổng duyệt mặc định) · `playbooks.ts` (đọc `playbooks/*.md`, mỗi bước nhận mục riêng: `STAGE_SECTIONS`) · `lessons.ts` (bài học ở `data/lessons.json`; task ship sau khi bị trả về → đề xuất chờ CEO duyệt) · `runtime.ts` (`RoleSupport` gắn vào `PipelineConfig.roles`) |
| `agents/` | `claude-cli.ts` (chế độ gọn; `tools`/`maxTurns`/`model` theo từng lượt) · `verdict.ts` (chỉ đọc dòng `VERDICT:`) · `muse.ts` (chỉ nhận markdown; bể gom profile theo người dùng Muse) · `gemini.ts` + `retry.ts` (bể key free `GEMINI_API_KEYS`/`GEMINI_MODEL`; lượt có `tier: "strong"` hoặc xin đúng `GEMINI_MODEL_STRONG` chạy qua `antigravity.ts` = `agy -p` (gói Google AI Pro), mỗi lượt một hội thoại trong `data/antigravity/` rồi xoá — riêng Gemini trong AI phối hợp giữ một hội thoại mỗi video (`session: video-<id>`, `sessions.json`; `/compact` khi ngữ cảnh > `ANTIGRAVITY_COMPACT_TOKENS`; xoá khi đăng/xoá video hoặc sau 48 giờ không dùng); log của agy phải xác nhận đúng model; lỗi thì lượt đó chạy bằng model nhẹ. Mạnh: thẩm định kế hoạch + architecture, nghiên cứu video, Gemini trong AI phối hợp; chi tiết `agy` ở mục Quy ước) · `mock.ts` |
| `verify/` | `roleChecks` (secrets/stubs → trượt kiểm tra; tests/ios_destination → cảnh báo đỏ; chỉ xét file vừa ghi) · `workspace` (kiểm tra trong bản sao `data/workspaces/`, ghi vào dự án khi qua) · `fileChecks` (cú pháp, chữ đã render) · `survey` (quét dự án cho planner) · `gitProject` · `failureDigest` · `runner` (có timeout) |
| `dashboard/` | Một tiến trình, bốn trang có thanh chuyển trang chung (thêm `/flows` — `flows.html` + `flows.js`: 4 sơ đồ Archify trong iframe, chọn bằng tab; thư mục sơ đồ không được trùng tên trang vì `express.static` chuyển hướng `/flows` → `/flows/`): `/` công ty AI (`index.html` + `public/app.js` ~2.600 dòng: sơ đồ cây theo khối, ngăn playbook, tab "Năng lực vị trí", tab "Hội thoại AI" — mọi lượt gọi AI của một kế hoạch theo task và phân đoạn (`orchestrator/conversation.ts`, đọc `data/calls/`), cập nhật trực tiếp qua sự kiện `call`, tải `.md` cả kế hoạch / task / phân đoạn qua `/api/conversation?download=1`), `/seo` (`seo.html` + `seo.js`), `/video` (`video.html` + `video.js`: dải "Cần bạn xử lý", dải hạn mức Claude + Gemini (Antigravity) chia đôi một hàng (ô Gemini luôn hiện), nút ＋ tạo mới (biểu mẫu gập, nhớ lựa chọn cũ), lọc/tìm video, màn duyệt toàn màn hình (góp ý từng cảnh, ghi chú theo giây, ghi chú Claude xem bản dựng gắn theo cảnh), bảng hiệu quả lượt xem, ngăn ⚙ Cài đặt (kết nối + giọng đọc), khung gập "Model đang dùng" — model từng bước Auto Video theo cấu hình lúc chạy, sinh ở `integrations/video/modelMap.ts` từ các giá trị `buildVideoDeps` đã chọn: thêm/đổi model một bước thì sửa cả bảng này); `common.js` dùng chung (tiện ích, theme, thanh chuyển trang có số việc chờ từ `/api/nav-badges`, `liveEvents`). `server.ts` (API + SSE; mỗi trang chỉ nhận sự kiện của mình qua `/api/events?topic=company|seo|video`; `/api/roles/:id`, `/api/lessons/:id/:decision`, `/api/scoreboard`), `notify.ts` (thông báo macOS), `slots.ts` (`SLOTS` sinh từ `ROLES`), `public/style.css` (~1.300 dòng; các lớp sau ghi đè lớp trước, màu đi qua biến CSS) |
| `integrations/contentSeo.ts` | Tab "Auto Content SEO": chạy dự án Python có sẵn (`CONTENTSEO_DIR`) qua `scripts/run_once.py` của nó (một lượt mỗi lúc), bật/tắt bot Telegram, lịch sử ở `data/contentseo/runs.json` |
| `integrations/video/` | Tab "Auto Video", dữ liệu ở `data/video/`; chi tiết ở mục "Auto Video" bên dưới. `service.ts` là máy trạng thái, các file còn lại theo chủ đề: `collab.ts` · `lumreels.ts` · `styledFilm.ts` (kiểu dựng) · `script.ts` `brief.ts` (kịch bản) · `realism.ts` `textCheck.ts` `shots.ts` `aiFix.ts` (hình) · `remotion/` (dựng) · `providers.ts` `voiceFx.ts` `music.ts` `sfx.ts` (âm thanh) · `seo.ts` `publish.ts` `eta.ts` (xuất bản) |
| `store/` | Ghi file nguyên tử vào `data/` (không commit) |

## Auto Video

**Luồng** (`service.ts`): nghiên cứu → kịch bản → **CEO duyệt** → giọng + hình → [duyệt ảnh] → dựng → [Claude xem bản dựng] → SEO → **CEO xem** → đăng. Hàng đợi một video mỗi lúc, tạm dừng/tiếp tục, chạy lại từng cảnh hoặc từ bước trước (`retryFrom`); file đặt tên theo hash.

**Ba kiểu dựng** (`job.engine`, bắt buộc; kiểu "ảnh + chuyển động" mflux/FLUX, ảnh thật Openverse, sơ đồ Remotion đã gỡ 01/12/2026): `lumreels.ts` · `styledFilm.ts` · `collab.ts` (AI phối hợp, cũng là kiểu của mọi phim dài tập).

**AI phối hợp (`collab.ts`)**
- Nghiên cứu: Claude ↔ Gemini (model mạnh). Kịch bản: Gemini ↔ Muse viết; Muse nhận luật hình không chữ/số và ghi chú mới nhất của Claude (không được đòi làm ngược), sửa theo Claude xong thì Claude duyệt lại bản cuối.
- Tập phim: Gemini viết dàn ý từ bộ khung + tóm tắt các tập trước (không tranh luận nghiên cứu); lời thoại từng nhân vật; Muse/Claude góp ý theo prompt riêng, không qua `SCRIPT POLISH`; ảnh theo `series.style` (không luật ảnh chụp đời thực); nhân vật là `cast` cố định (`castIdOf`), ảnh chân dung (`makePortraits`) đính kèm làm tham chiếu.
- Vẽ ảnh: `VIDEO_COLLAB_IMAGES=gemini-web` → `geminiWeb.ts` (Playwright + Chrome thật, profile `data/gemini-web/profile`, đăng nhập `npm run gemini-web:login`; trò chuyện tạm thời; chọn và kiểm tra chế độ + tư duy theo `GEMINI_WEB_MODEL`, để trống = `GEMINI_MODEL_STRONG`; đang đặt `gemini-4-neon-high`: ảnh thật hơn medium nhưng 50–240 giây/ảnh, đôi khi từ chối nên `GEMINI_WEB_TIMEOUT_SEC` mặc định 360). Trả lời xong (hiện nút "Sao chép") mà không có ảnh = bị từ chối → lỗi ngay. Lỗi thì ghi nhật ký và vẽ lại (chờ 10, 20… giây); `GEMINI_WEB_ATTEMPTS`=5 lần liên tiếp → Muse vẽ cảnh đó và bỏ qua Gemini web 30 phút (các cảnh đang thử song song cũng thôi). Ảnh có logo Gemini ở góc → dò chữ + LaMa xoá. Không đặt biến thì Muse vẽ. Đồ vật/người lặp lại trong `cast`: vẽ cảnh đầu trước, các cảnh sau đính kèm ảnh đó.
- Sau duyệt ảnh: Muse làm clip 10 giây (cảnh dài 2–3 góc máy) → Claude chia đoạn quay 2–4 giây → Remotion (24 hình/giây khớp clip Muse; 30 bị lặp khung, rea-video bắt được) → Claude mở khung hình bằng Read rồi sửa, nhớ các vòng trước (`VIDEO_EDIT_REVIEW_ROUNDS`) → chuẩn hoá âm lượng -14 LUFS.

**Kịch bản** (`script.ts`, `brief.ts`)
- Luật: mở đầu/lời nói; `ONE_SUBJECT_RULE` (một cảnh một vật — lời đổi sang vật khác thì tách cảnh, vì một cảnh chỉ có một ảnh); `BREATH_RULE` (dấu câu cho giọng máy: không quá ~12 từ liền, không liệt kê ≥3 vế trong một câu); `ENDING_RULE` (câu cuối khép câu hỏi mở đầu, lời dặn/an toàn đứng trước).
- `scriptLint` (cảnh báo, không chặn; chỉ video giải thích), Claude đọc như người xem lướt `SCRIPT POLISH:`. `brief.ts`: đối tượng, kiểu mở đầu, tài liệu tham khảo + link. Số từ theo `WORDS` (VieNeu ~3,4 từ/giây gồm nhịp ngừng). Yêu cầu sửa nhắc "Claude" tự kèm ghi chú cuối của Claude.

**Hình**
- `realism.ts`: `AGE_RULE` (người/tay mặc định 25–40 tuổi — chữ "da có kết cấu, đồ cũ" từng kéo ra tay người già); 6 lớp ảnh chân thực (đời thường nhưng sạch, ánh sáng ban ngày trung tính, nắng vàng ngược tối đa một cảnh, vật đúng cấu tạo và vị trí thật, xe chạy có người lái); mọi câu gửi máy vẽ viết khẳng định, không liệt kê điều cần tránh; luật chuyển động (không động tác đổi hình dạng vật: mở, tháo, cài, vặn); `sanitizePrompt`; mỗi ảnh phải có vật đang chuyển động, vật lời đọc nhắc tới phải to rõ.
- Clip: đo độ chuyển động (`clipTools.motion`, dưới `STILL_SCORE` thì Muse làm lại một lần); Muse trả lời bằng chữ thay vì file thì tự gửi lại một lần.
- `textCheck.ts`: Gemini dò chữ/số/logo trong ảnh và 5 khung mỗi clip; cùng lượt đó so ảnh với lời đọc của cảnh và bắt ảnh chia khung/ghép (chia khung → tự vẽ lại một lần; còn lại đánh dấu ở màn duyệt ảnh). Đoạn clip dính chữ bị cấm, code thay bằng khung cắt ảnh.
- `shots.ts`: đoạn quay tối đa 3,5 giây với video dọc/vuông, điểm cắt kéo về chỗ ngắt câu ±0,6 giây, kiểm lại ngay trước khi dựng.
- `remotion/`: chữ trong vùng an toàn Shorts/Reels; mọi chuyển cảnh là cắt thẳng, không chồng hai hình (`zoom` = ảnh cảnh mới thu 108% → 100% ease-out 0,5 giây); phụ đề theo cụm, chữ chưa đọc mờ 70%, từ nhấn màu hổ phách, không hộp vàng; thẻ chữ một dòng ở dải trên, nền tối, tự thu cỡ, hiện 2,5 giây và tạm ẩn phụ đề; cảnh Claude đánh dấu `key` (ý chính cả video) giữ thẻ 3,5 giây; sơ đồ HyperFrames có nhãn tiếng Việt ≤ 3 từ.
- Sửa lộ AI (`aiFix.ts`, màn xem video AI phối hợp): sau rea-video, nút "Phân tích" → `VIDEO_AIFIX_REVIEW_MODEL` (Hydrogen medium) mở ảnh đầu/cuối từng đoạn quay (`agy` với `files`, nhóm 4 đoạn); `VIDEO_AIFIX_MODEL` (Neon high) đề xuất cách rẻ nhất cho từng lỗi: `cut` (`clipFlags`) · `clip` (Muse làm lại, `clipNote`) · `image_edit` (Gemini web sửa ảnh cũ, `redoEdit`) · `image_redraw` · `edit` (`editNotes` cho Claude). CEO tích chọn → video quay về bước sớm nhất cần làm; dựng xong rea-video chạy lại và Hydrogen kiểm tra lại đúng các cảnh đã sửa một lần (`aiFix.before/after`), không tự áp dụng thêm.

**Âm thanh**
- `providers.ts` (VieNeu), `voiceFx.ts` (tốc độ/cao độ qua ffmpeg, biểu cảm = temperature), câu then chốt đọc chậm + nhịp ngừng.
- `music.ts`: ACE-Step → Openverse CC0 → `data/video/music/` + `.license.txt`.
- `sfx.ts`: Claude ghi tiếng nền + tối đa 2 tiếng điểm mỗi cảnh (từ khoá tiếng Anh). Tìm trong `data/video/sfx/` (`bed-*.wav`, `spot-*.wav` + `.license.txt`; whoosh/pop/wind/sizzle tự tổng hợp), thiếu thì Openverse CC0 (lọc `source=freesound` vì `category=sound_effect` trả 0 kết quả). ffmpeg cắt lặng đầu + chuẩn hoá + fade; trộn nền −22 dB, tiếng điểm −12 dB dưới giọng. `VIDEO_SFX=off|local`.

**Xuất bản và đo lường**
- `seo.ts` (3 tiêu đề có chặn giật tít, 3 ý chính, gợi ý tập tiếp, kiểm tra bản quyền); `publish.ts` (YouTube + Facebook, hẹn giờ `publishAt`; đăng nhập YouTube `npm run video:youtube-auth`; lượt xem theo ngày `viewsLog`); `stageTimes` (từ `stageLog`); `eta.ts`.
- Token mỗi video, đếm bằng `AsyncLocalStorage` quanh từng bước, hiện trên thẻ video: Claude (`job.claudeUsage`, gồm mọi lần chạy lại; % giới hạn tuần lấy từ `rate_limit_event` của Claude CLI, `agents/claudeQuota.ts`, lưu `data/video/claude-quota.json`, gồm cả việc dùng Claude khác cùng lúc) · Antigravity (`job.agyUsage`, token chính xác) · Gemini web (`job.webUsage`, ước lượng: prompt ÷ 4 + 258/ảnh tham chiếu vào, `GEMINI_WEB_IMAGE_TOKENS`=1290/ảnh ra). Dòng "Tổng token video" chưa gồm flash-lite và Muse (Muse không báo token).

## Repo bên ngoài của tab Auto Video

Tab Auto Video chạy bằng các dự án mã nguồn mở dưới đây, đều cho dùng thương mại và đều chạy trên máy này (trừ dịch vụ web ở cuối). Phiên bản ghi là bản đã kiểm thử ngày 28/11/2026.

| Việc | Repo / model | License | Nằm ở đâu trên máy | Phiên bản | Dashboard dùng thế nào |
|---|---|---|---|---|---|
| Giọng đọc tiếng Việt + nhái giọng | [pnnbao97/VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS), model `pnnbao-ump/VieNeu-TTS-v3-Turbo` | Apache-2.0 (code + model) | Code `~/VieNeu-TTS` (cài bằng `uv sync`); model trong `~/.cache/huggingface/hub` | commit `2e3532f` | `VIENEU_DIR` → tự bật `uv run python -m apps.openai_speech` ở cổng 8765; giọng nhái lưu ở `data/video/voices/` |
| Motion graphics cho video giải thích | [lumtekvn/lumreels](https://github.com/lumtekvn/lumreels) (bên trong dùng HyperFrames Apache-2.0, GSAP giấy phép riêng miễn phí) | MIT | `~/lumreels` (`npm install`, cần `ffmpeg` từ Homebrew) | commit `3e19833` | `LUMREELS_DIR` → tự bật `node server/server.mjs` cổng 4400 với `LUMREELS_SKIP_UPDATE=1`, Python của VieNeu. **Không cài edge-tts** |
| Nhạc nền sáng tác riêng mỗi video | [ACE-Step/ACE-Step-1.5](https://github.com/ACE-Step/ACE-Step-1.5) (model acestep-v15-turbo, chạy MLX) | MIT | Code `~/ACE-Step-1.5` (cài bằng `uv sync`); model ~9,4 GB trong `~/ACE-Step-1.5/checkpoints` | commit `ca1e85f` | `ACESTEP_DIR` → tự bật `uv run acestep-api` cổng 8001 (tắt LM, không kiểm tra cập nhật); bài không lời theo `script.music`, giữ theo từng video. Đo được: 60 giây nhạc mất ~40 giây khi model đã nạp |
| Nhạc nền dự phòng | [Openverse API](https://api.openverse.org) – phần âm thanh | Chỉ lấy CC0 | Dịch vụ web, không cài | — | Bật mặc định, không key; `VIDEO_MUSIC_STOCK=none` để tắt; ghi nguồn cuối mô tả |
| Dựng video (AI phối hợp, phim dài tập) | [remotion-dev/remotion](https://github.com/remotion-dev/remotion) | Riêng: miễn phí cho cá nhân / công ty ≤ 3 người | `node_modules` của dự án này; Chrome headless tự tải lần đầu | `^4.0.547` (khoá trong `package-lock.json`) | `src/integrations/video/render.ts` + `remotion/` |
| Dò "mùi AI" của bản dựng + học nhịp video mẫu | [JuneYaooo/rea-video](https://github.com/JuneYaooo/rea-video) | Apache-2.0 | `~/rea-video`; lệnh `~/.local/bin/rea-video` (`uv tool install --python 3.12 "~/rea-video[ocr]"`); model tách âm ~216 MB tải lần đầu | commit `966fe40` | `aiLook.ts`: chạy nền khi video tới bước xem (~1,5 phút), kết quả trên màn duyệt; video mẫu mổ xẻ một lần (`data/video/refs/`). `VIDEO_REA=off` tắt, `VIDEO_REA_VLM=on` cho Gemini xem cùng (tải đoạn video lên Google) |
| Xoá chữ/logo trong ảnh + làm nét | LaMa (`big-lama.pt`, bản phát hành của simple-lama-inpainting) + Real-ESRGAN x2plus, nạp bằng spandrel | Apache-2.0 · BSD-3 · MIT | `imagefix_worker.py` chạy bằng `uv run --script` (tự cài PyTorch); model trong `~/.cache/imagefix` | big-lama v0.1.0 · RealESRGAN v0.2.1 | `imageFix.ts`: Gemini trả toạ độ chữ → LaMa xoá → Gemini kiểm lại; ảnh nhỏ hơn khung cận ×1,6 được làm nét trước khi dựng. `VIDEO_IMAGE_FIX=off` tắt |
| Sơ đồ động cho cảnh so sánh/quy trình | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Apache-2.0 | Repo `~/hyperframes` (tài liệu + kho khối); lệnh CLI của LumReels (`~/lumreels/node_modules/.bin/hyperframes`, 0.9.102) | commit `e204ae2` | `hyperframes.ts`: Claude CLI (có công cụ, thư mục riêng, `VIDEO_HYPERFRAMES_MODEL`) chép một khối từ registry, điền chữ tiếng Việt, tự chụp kiểm tra rồi dựng MP4 (~1–2 phút, ~0,2 USD giá API mỗi cảnh). Tắt telemetry; **không** dùng `hyperframes add` (ghi đè clipboard) |
| Phim phong cách vẽ bằng code | [lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) | Code MIT · hướng dẫn/STYLE.md CC BY-NC (chỉ đọc từ bản clone, không chép vào repo) · phim làm ra được dùng thương mại | `~/lemo-opuscar` (đã chạy `setup.sh deps`, ~350 MB) | commit `439b98a` | `styledFilm.ts`: kiểu dựng `styled`; giọng VieNeu + `narration.json` (thời điểm từng chữ) giao cho Claude CLI (`VIDEO_STYLED_MODEL`) dựng cả phim (30–90 phút, tốn nhiều hạn mức). Bỏ các phong cách ✦ cần máy vẽ ảnh ngoài |
| Kho prompt video làm bằng code | [yihui-dev/awesome-opus5-5-videos](https://github.com/yihui-dev/awesome-opus5-5-videos) | MIT (prompt thuộc tác giả từng bài: chỉ lấy ý) | `~/awesome-opus5-5-videos` | commit `92aee2f` | `promptLibrary.ts`: cả 703 prompt ghi vào `data/video/prompt-library.md`; Claude được vài prompt gần nhất + đường dẫn để tự tra khi viết sơ đồ HyperFrames hoặc phim phong cách |

Đã cân nhắc và **không dùng**: Google TTS (tốn phí), Pexels (ngừng cấp key mới), edge-tts (dịch vụ Microsoft không chính thức), VieGem-ASR · viet-tts · v-tts · F5-TTS-Vietnamese · viXTTS · fish-speech · FLUX.2-klein-9B (model cấm thương mại), mflux + FLUX.2-klein-4B và ảnh thật Openverse (dùng đến 01/12/2026 cho kiểu ảnh + chuyển động, đã gỡ; model ~15 GB có thể vẫn nằm trong `~/.cache/huggingface/hub`), MusicGen/AudioCraft (weights CC-BY-NC), Freesound API trực tiếp (thương mại cần giấy phép riêng — dùng CC0 qua Openverse), Jamendo (phần lớn CC BY-NC).

Dự phòng khi repo gốc đóng hoặc bị xoá:
- Ba repo đang dùng đã fork về `github.com/phungha2603/{VieNeu-TTS,lumreels,ACE-Step-1.5}` (fork mflux vẫn còn nhưng không dùng nữa); các bản clone trên máy có remote `fork`. rea-video, hyperframes, lemo-opuscar, awesome-opus5-5-videos (thêm 30/11/2026) chưa fork.
- Model sao lưu ở `~/AI-Models-Backup/` (có `README.md`): hiện **chỉ có ACE-Step** (APFS clone, 29/11/2026) — bản sao VieNeu ghi trước đây không còn trên máy, cần sao lưu lại; `.env` đặt `HF_HUB_OFFLINE=1` nên VieNeu, LumReels chỉ đọc model trên máy (đã thử chạy cả hai khi offline).
- Model mới (lần đầu dùng một model khác) phải tạm bỏ `HF_HUB_OFFLINE` để tải về, rồi sao lưu lại.

Cập nhật một repo: vào thư mục của nó `git pull`, chạy thử một video, rồi sửa cột phiên bản ở bảng này. Model đã tải nằm trong `~/.cache/huggingface/hub`: xoá thư mục đó là phải tải lại từ Hugging Face.

## Quy ước và bẫy

- Chạy công ty AI và Auto Video cùng tiến trình: Muse, `agy` (concurrency 1) và hạn mức Claude dùng chung nên bên đến sau chỉ phải chờ, không lỗi. Điểm cần nhớ: `muse_chat` mặc định nối vào luồng hiện tại của tài khoản (`new_thread` false), còn ảnh/clip của video luôn mở luồng mới — lượt viết code kế tiếp của công ty có thể nối vào luồng ảnh (chưa xử lý). Agent Claude của video không qua semaphore của công ty.
- Prompt gửi máy vẽ ảnh chỉ viết điều có trong ảnh (khẳng định): liệt kê điều cần tránh ("không vết xước, không chia đôi") làm model vẽ đúng thứ đó. Lỗi chia khung/ghép do bước Gemini xem ảnh bắt (`TextVerdict.split`), không do prompt.
- Chuyển cảnh không bao giờ chồng hai hình (ghosting); chỉ `cut`/`zoom`. Thẻ chữ một dòng ở dải trên.
- Openverse audio: `category=sound_effect` trả 0 kết quả (file Freesound không gắn loại) — lọc bằng `source=freesound` + thời lượng + từ khoá trong tên. Kho `data/video/sfx/` tự đầy dần; nghe và xoá file tệ.
- Đã thử, chưa đổi: font phụ đề vẫn là font hệ thống (Be Vietnam Pro cần cài gói font vì máy offline).

- Store lấy `data/` từ `process.cwd()` lúc import: test dùng `process.chdir(tmp)` + `vi.resetModules()` + `import()` động (xem `test/scheduler.test.ts`).
- Target ES2022 (không có `findLast`). Lỗi người dùng ném `UserError` (400). Ghi JSON dữ liệu qua `writeFileAtomic`.
- Comment chỉ để giải thích lý do khó thấy. Không thêm tính năng ngoài yêu cầu.
- Bước Claude review không có công cụ; architecture có `Read,Grep,Glob` + `--max-turns`. Đừng bật lại công cụ ở chỗ khác (mỗi file mở là một lượt gửi lại toàn bộ ngữ cảnh).
- Khoá `workspace` bao phần ghi + kiểm tra, không bao lượt chat Muse. Profile Muse cùng người dùng không bao giờ chạy song song.
- Playbook/vai trò luôn **nối vào cuối** prompt (`withRole`), trước dòng `VERDICT_INSTRUCTION`: agent giả, `verdict.ts` và test nhận diện loại lời gọi bằng chữ đầu prompt (`REVIEW:`, `PLAN:`, `REBALANCE:`). Task không có `slotId` hợp lệ chạy y như trước.
- Thêm/đổi vị trí: sửa `ROLES` + tạo `playbooks/AG-xx.md` với đúng các tiêu đề `## Năng lực / Khi thiết kế / Khi viết code / Khi review / Không làm / Bài học` (`test/roles.test.ts` kiểm tra). Không đổi mã vị trí cũ: hàng đợi, task, cổng duyệt lưu theo mã.
- Model theo vai trò: `CLAUDE_MODEL_STRONG` (thiết kế + review), `CLAUDE_MODEL_LIGHT` (chỉ thiết kế); `ROLE_PLAYBOOKS=0` tắt toàn bộ phần vai trò.
- Kiểm tra theo vai trò không được ép điều Muse không làm được (file ngoài dòng `FILES:`) → loại đó chỉ là cảnh báo, không làm trượt.
- `index()` chỉ gồm task đang nằm trong hàng đợi; báo cáo toàn bộ lịch sử dùng `listAllTasks()`.
- Giao diện dashboard theo hướng "bàn dựng phim" (unslop + Impeccable, 30/11/2026):
  - nền xám than, một màu nhấn hổ phách `--accent`; chữ mang màu nhấn dùng `--accent-ink` (đủ tương phản cả sáng/tối);
  - font Be Vietnam Pro, số và timecode dùng JetBrains Mono (`--mono`);
  - icon chỉ qua `ico(name)` trong `common.js` (bộ Lucide; HTML tĩnh dùng `<span data-ico="…">`);
  - không emoji/ký tự làm icon, không glow, gradient màu, viền một bên, chữ in hoa giãn; chữ ≥ 12px;
  - lớp CSS mới nằm cuối `style.css` ("Unslop pass", "Impeccable pass"), lớp sau đè lớp trước.
- Kiểm tra giao diện: `npx impeccable detect --json src/dashboard/public/`. Với trang đã render, chụp DOM bằng Playwright rồi `detect` thư mục đó, vì kết nối SSE làm `detect <url>` treo. Các phát hiện còn lại là báo nhầm đã biết: sọc Gantt, ảnh bìa phủ kín khung, `<img>` LumReels đang ẩn.
- Màn duyệt video là hộp thoại (`role=dialog`, giữ focus, trả focus khi đóng):
  - thanh quyết định dính đáy; phím ⌘↵ duyệt, Space phát/dừng, J/K nhảy cảnh;
  - duyệt xong tự mở việc tiếp theo;
  - thẻ video mặc định thu gọn, duyệt chỉ làm trong màn duyệt.
- unslop (`claude plugin install unslop@heydamir --scope local`) và Impeccable (`npx impeccable install --providers=claude --project`) cài cục bộ, không commit: `.claude/skills/impeccable`, `.claude/agents`, `.claude/settings.local.json`, `.impeccable/` nằm trong `.gitignore`. Impeccable thêm hook dò lỗi thiết kế sau mỗi lần sửa file giao diện.
- Gemini có hai đường: API key (`GEMINI_API_KEYS`, chỉ `GEMINI_MODEL` nhẹ, bản free) và model mạnh `GEMINI_MODEL_STRONG` qua tài khoản gói Google AI Pro — chữ qua `agy` (Antigravity CLI), ảnh qua gemini.google.com. Không có API key cho model mạnh. Gemini CLI không dùng được (Google chặn đăng nhập tài khoản cá nhân, bảo chuyển sang Antigravity).
- `agy -p`: không dùng `--mode plan` (chỉ chèn `/plan`, chậm gấp 5); luôn `--disable-slash-commands` trừ lượt `/compact` và `/usage`; token trong JSON là cộng dồn cả hội thoại, `input_tokens` chỉ là phần mới (phần cache ở `cache_read_tokens`), `output_tokens` gồm `thinking_tokens`; prompt hệ thống của agy ~10k token mỗi lượt (thường lấy từ cache khi các lượt gần nhau); `agy -p /usage --output-format json` báo % còn lại của hạn mức tuần/5 giờ (không tốn token) nhưng trả lời từ nhiều bản sao lệch nhau tới ~0,7% → lấy giá trị thấp nhất của 5 lần đọc song song, % mỗi video (`job.agyUsage`, khung Antigravity trên /video) chỉ là ước lượng, token mới chính xác; `--model` đã gồm mức suy nghĩ nên `--effort` bị từ chối; `agy` không báo lỗi khi không có model nên phải đọc log `--log-file`. Không gọi `agentapi`/API nội bộ của app Antigravity bằng token trong `~/.gemini/antigravity/daemon/`.
- Playwright với profile Chrome đăng nhập thật: bỏ `--use-mock-keychain` và `--password-store=basic` khỏi cờ mặc định, không thì Chrome không giải mã được cookie và trang coi như chưa đăng nhập. Mỗi mục menu của gemini.google.com có một bản `button` ẩn và một `gem-menu-item` hiện — chỉ bấm bản hiện. `data/gemini-web/` (cookie Google) và `data/antigravity/` không commit; hook Impeccable bỏ qua `data/gemini-web/profile/**` và `data/video/jobs/**` (sơ đồ HyperFrames sinh theo từng video).
- Gemini web mất đăng nhập (01/12/2026: chạy tốt 12:40–13:05, 17:48 mở lại thì cookie `SID`/`__Secure-1PSID` của `.google.com` đã mất, `exit_type: Crashed`): Chrome bị giết khi tắt dashboard nên không kịp ghi cookie Google vừa xoay vòng. Vì vậy `video.close()` phải được `await` trước `process.exit`, Chrome tự đóng sau 2 phút không vẽ, và lỗi `GeminiWebSignedOut` không thử lại (Muse vẽ, nhật ký nhắc `npm run gemini-web:login`). Nguyên nhân là suy luận từ dấu vết, chưa tái hiện được.
- Chụp giao diện: dùng Playwright trong `node_modules` (`chromium.launch({ executablePath: Chrome })`); `chrome --headless --screenshot` không chạy timer nên đường nối SVG không hiện.
- Nhánh làm việc: `claude/eager-ramanujan-ek5fpm`, PR vào `main`. Chỉ commit/push khi được yêu cầu.

## Tiết kiệm token

- `scheduler.ts`, `app.js`, `pipeline.ts` dài: Grep rồi Read có `offset`/`limit`, sửa bằng Edit nhỏ; không đọc lại file vừa sửa.
- Xem giao diện: tối đa 1–2 ảnh chụp, phần còn lại kiểm bằng số liệu (Playwright trả JSON).
- Khám phá rộng giao cho subagent. Phiên dài thì `/compact`, đổi việc thì `/clear`.
- Không ghi nhật ký phiên vào file này: lịch sử nằm ở commit message.
