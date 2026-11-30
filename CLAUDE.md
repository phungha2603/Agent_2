# AI Agent Company — hướng dẫn cho Claude Code

Node 22 + TypeScript (ESM, `tsx`), Express + SSE, giao diện thuần JS. Trả lời và viết chữ giao diện bằng tiếng Việt; mã, tên biến, commit bằng tiếng Anh.

Luồng: Gemini (ý tưởng, thẩm định) → Claude (architecture, chốt cuối) → Muse (viết code, qua MCP) → build/test thật + kiểm tra theo vai trò → CEO duyệt. `done` chỉ đạt ở `resolveCheckpoint`.

Công ty 16 vị trí / 5 khối (`src/org/roles.ts`): AG-01 Sếp; trưởng nhóm AG-05 Kỹ thuật, AG-11 Dữ liệu & AI, AG-08 Chất lượng & Phát hành, AG-12 Sản phẩm & Tăng trưởng; AG-01…10 giữ mã cũ, AG-11…16 mới. Mỗi vị trí có `playbooks/AG-xx.md` được chèn vào prompt của task thuộc vị trí đó.

## Lệnh

- `npx tsc -p . --noEmit` — kiểm tra kiểu (phải sạch)
- `npx vitest run test/<file>.test.ts` — chạy file liên quan; cả bộ (`npx vitest run`, ~310 test) chỉ trước khi commit, và chỉ commit khi nó qua
- `node --check src/dashboard/public/app.js` — cú pháp giao diện
- `MOCK_DELAY_MS=1200 npm run dashboard` — chạy thử bằng agent giả (provider = mock)
- `npm run usage` — token theo bước/engine/task · `npm run muse:accounts` — tình trạng các tài khoản Muse

## Bản đồ mã

| Nơi | Vai trò |
|---|---|
| `orchestrator/pipeline.ts` | Máy trạng thái 1 task, prompt ở `PROMPTS`. Các chốt chặn: spec phải kết thúc bằng `FILES:`; file ngoài danh sách, không có rào code hoặc hỏng → lượt thất bại, không ghi gì |
| `orchestrator/scheduler.ts` (`Company`, ~2.200 dòng) | Hàng đợi, giới hạn engine, khoá `workspace`, bàn giao, thử lại, chỉ thị, cổng duyệt, tự duyệt (`afterWorker`), git (`recordInGit`), thông báo, snapshot UI |
| `orchestrator/planner.ts` | Kế hoạch Goal → Epic → Subtask; `project` riêng mỗi kế hoạch (thư mục — để trống thì tự tạo trong `PROJECTS_ROOT`, git init khi duyệt, tuỳ chọn repo GitHub riêng qua `gh` —, lệnh nền + lệnh riêng từng task, `handoffOn`, `autoApprove`, `skipClaudeReviewWhenGreen`) |
| `orchestrator/` khác | `projectFiles` (đọc sẵn file liên quan cho Claude/Muse) · `quota` (hết hạn mức → chờ giờ reset) · `contextPruning` · `compressForClaude` · `archRevision` · `handoff` · `rebalance` |
| `org/` | `roles.ts` (vị trí, khối, `modelTier`, `checks`, cổng duyệt mặc định) · `playbooks.ts` (đọc `playbooks/*.md`, mỗi bước nhận mục riêng: `STAGE_SECTIONS`) · `lessons.ts` (bài học ở `data/lessons.json`; task ship sau khi bị trả về → đề xuất chờ CEO duyệt) · `runtime.ts` (`RoleSupport` gắn vào `PipelineConfig.roles`) |
| `agents/` | `claude-cli.ts` (chế độ gọn; `tools`/`maxTurns`/`model` theo từng lượt) · `verdict.ts` (chỉ đọc dòng `VERDICT:`) · `muse.ts` (chỉ nhận markdown; bể gom profile theo người dùng Muse) · `gemini.ts` + `retry.ts` (bể key) · `mock.ts` |
| `verify/` | `roleChecks` (secrets/stubs → trượt kiểm tra; tests/ios_destination → cảnh báo đỏ; chỉ xét file vừa ghi) · `workspace` (kiểm tra trong bản sao `data/workspaces/`, ghi vào dự án khi qua) · `fileChecks` (cú pháp, chữ đã render) · `survey` (quét dự án cho planner) · `gitProject` · `failureDigest` · `runner` (có timeout) |
| `dashboard/` | Một tiến trình, ba trang riêng có thanh chuyển trang chung: `/` công ty AI (`index.html` + `public/app.js` ~2.600 dòng: sơ đồ cây theo khối, ngăn playbook, tab "Năng lực vị trí", tab "Hội thoại AI" — mọi lượt gọi AI của một kế hoạch theo task và phân đoạn (`orchestrator/conversation.ts`, đọc `data/calls/`), cập nhật trực tiếp qua sự kiện `call`, tải `.md` cả kế hoạch / task / phân đoạn qua `/api/conversation?download=1`), `/seo` (`seo.html` + `seo.js`), `/video` (`video.html` + `video.js`: dải "Cần bạn xử lý", dòng hạn mức Claude, nút ＋ tạo mới (biểu mẫu gập, nhớ lựa chọn cũ), lọc/tìm video, màn duyệt toàn màn hình (góp ý từng cảnh, ghi chú theo giây, ghi chú Claude xem bản dựng gắn theo cảnh), bảng hiệu quả lượt xem, ngăn ⚙ Cài đặt (kết nối + giọng đọc)); `common.js` dùng chung (tiện ích, theme, thanh chuyển trang có số việc chờ từ `/api/nav-badges`, `liveEvents`). `server.ts` (API + SSE; mỗi trang chỉ nhận sự kiện của mình qua `/api/events?topic=company|seo|video`; `/api/roles/:id`, `/api/lessons/:id/:decision`, `/api/scoreboard`), `notify.ts` (thông báo macOS), `slots.ts` (`SLOTS` sinh từ `ROLES`), `public/style.css` (~1.300 dòng; các lớp sau ghi đè lớp trước, màu đi qua biến CSS) |
| `integrations/contentSeo.ts` | Tab "Auto Content SEO": chạy dự án Python có sẵn (`CONTENTSEO_DIR`) qua `scripts/run_once.py` của nó (một lượt mỗi lúc), bật/tắt bot Telegram, lịch sử ở `data/contentseo/runs.json` |
| `integrations/video/` | Tab "Auto Video", dữ liệu ở `data/video/`. `service.ts`: máy trạng thái (nghiên cứu → kịch bản → **CEO duyệt** → giọng + hình → [duyệt ảnh] → dựng → [Claude xem bản dựng] → SEO → **CEO xem** → đăng), hàng đợi một video mỗi lúc, tạm dừng/tiếp tục, chạy lại từng cảnh hoặc từ bước trước (`retryFrom`); file đặt tên theo hash. Ba kiểu dựng: ảnh + chuyển động · `lumreels.ts` · `collab.ts` (Claude ↔ Gemini nghiên cứu, Gemini ↔ Muse viết (Muse nhận luật hình không chữ/số và ghi chú mới nhất của Claude, không được đòi làm ngược; sửa xong theo Claude thì Claude duyệt lại bản cuối), Muse vẽ (đồ vật/người lặp lại trong `cast`: vẽ cảnh đầu tiên trước, cảnh sau đính kèm ảnh đó làm tham chiếu) → CEO duyệt ảnh → Muse làm clip 10 giây, cảnh dài 2–3 góc máy → Claude chia đoạn quay 2–4 giây → Remotion → Claude mở khung hình bằng Read rồi sửa, nhớ các vòng trước, `VIDEO_EDIT_REVIEW_ROUNDS`; sau khi dựng chuẩn hoá âm lượng về -14 LUFS). Kịch bản: `script.ts` (luật mở đầu/lời nói, `scriptLint`, Claude đọc như người xem lướt `SCRIPT POLISH:`), `brief.ts` (đối tượng, kiểu mở đầu, tài liệu tham khảo + link); số từ theo thời lượng `WORDS` (đo trên VieNeu ~3,4 từ/giây gồm nhịp ngừng và câu đọc chậm), câu cuối khép lại câu hỏi mở đầu (`ENDING_RULE`; lời dặn/an toàn đứng trước); yêu cầu sửa nhắc "Claude" tự kèm ghi chú cuối của Claude. Hình: `realism.ts` (5 lớp ảnh chân thực — đời thường nhưng sạch, không cáu bẩn —, luật chuyển động, `sanitizePrompt`; mỗi ảnh phải có vật đang chuyển động, vật lời đọc nhắc tới phải to rõ), clip đo độ chuyển động (`clipTools.motion`, dưới `STILL_SCORE` thì Muse làm lại một lần), Muse trả lời bằng chữ thay vì file thì tự gửi lại một lần, nguồn `mixed` theo `kind` của cảnh, `textCheck.ts` (Gemini dò chữ/số/logo trong ảnh và 5 khung mỗi clip; đoạn clip dính chữ bị cấm, code tự thay bằng khung cắt ảnh), video kiểu AI phối hợp dựng 24 hình/giây cho khớp clip Muse (30 hình/giây bị lặp khung — rea-video bắt được), `shots.ts` (đoạn quay tối đa 3,5 giây với video dọc/vuông, điểm cắt kéo về chỗ ngắt câu ±0,6 giây, kiểm lại ngay trước khi dựng), `remotion/` (dựng; chữ trong vùng an toàn của Shorts/Reels; chuyển cảnh không phải cắt thẳng thì chồng hình 6 khung; phụ đề từng chữ chia theo cụm; thẻ chữ hiện 2,5 giây và tạm ẩn phụ đề trong lúc đó; cảnh Claude đánh dấu `key` là ý chính của cả video: thẻ to, nền vàng, giữa màn hình, 3,5 giây). Âm thanh: `providers.ts` (VieNeu, mflux, Openverse), `voiceFx.ts` (tốc độ/cao độ qua ffmpeg, biểu cảm = temperature), câu then chốt đọc chậm + nhịp ngừng, `music.ts` (ACE-Step → Openverse CC0 → `data/video/music/` + `.license.txt`), tiếng vút tự tổng hợp. Xuất bản: `seo.ts` (3 tiêu đề có chặn giật tít, 3 ý chính, gợi ý tập tiếp, kiểm tra bản quyền), `publish.ts` (YouTube + Facebook, hẹn giờ công khai `publishAt`; đăng nhập YouTube: `npm run video:youtube-auth`; lượt xem lưu theo ngày `viewsLog`), `stageTimes` (thời gian thật từng bước từ `stageLog`), `eta.ts` (ước tính giờ xong). Token Claude mỗi video (`job.claudeUsage`, theo bước, gồm mọi lần chạy lại; không đếm Gemini/Muse) đếm bằng `AsyncLocalStorage` quanh từng bước, hiện trên thẻ video; % giới hạn tuần lấy từ `rate_limit_event` của Claude CLI (`agents/claudeQuota.ts`, lưu `data/video/claude-quota.json`) = mức tuần tăng từ lượt Claude đầu đến cuối của video (gồm cả việc dùng Claude khác cùng lúc), khung tổng hợp ở đầu trang /video. |
| `store/` | Ghi file nguyên tử vào `data/` (không commit) |

## Repo bên ngoài của tab Auto Video

Tab Auto Video chạy bằng các dự án mã nguồn mở dưới đây, đều cho dùng thương mại và đều chạy trên máy này (trừ dịch vụ web ở cuối). Phiên bản ghi là bản đã kiểm thử ngày 28/11/2026.

| Việc | Repo / model | License | Nằm ở đâu trên máy | Phiên bản | Dashboard dùng thế nào |
|---|---|---|---|---|---|
| Giọng đọc tiếng Việt + nhái giọng | [pnnbao97/VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS), model `pnnbao-ump/VieNeu-TTS-v3-Turbo` | Apache-2.0 (code + model) | Code `~/VieNeu-TTS` (cài bằng `uv sync`); model trong `~/.cache/huggingface/hub` | commit `2e3532f` | `VIENEU_DIR` → tự bật `uv run python -m apps.openai_speech` ở cổng 8765; giọng nhái lưu ở `data/video/voices/` |
| Ảnh AI (phim + minh hoạ) | [mflux-community/mflux](https://github.com/mflux-community/mflux) + model [black-forest-labs/FLUX.2-klein-4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B) | MIT (mflux) · Apache-2.0 (model) | mflux: `uv tool install mflux` (`~/.local/share/uv/tools/mflux`); model ~15 GB trong `~/.cache/huggingface/hub` | mflux 0.24.0 | `VIDEO_IMAGES=mflux` → tiến trình `src/integrations/video/mflux_worker.py`, 8-bit, giữ model trong RAM. **Không** dùng FLUX.2-klein-9B (giấy phép phi thương mại) |
| Motion graphics cho video giải thích | [lumtekvn/lumreels](https://github.com/lumtekvn/lumreels) (bên trong dùng HyperFrames Apache-2.0, GSAP giấy phép riêng miễn phí) | MIT | `~/lumreels` (`npm install`, cần `ffmpeg` từ Homebrew) | commit `3e19833` | `LUMREELS_DIR` → tự bật `node server/server.mjs` cổng 4400 với `LUMREELS_SKIP_UPDATE=1`, Python của VieNeu. **Không cài edge-tts** |
| Nhạc nền sáng tác riêng mỗi video | [ACE-Step/ACE-Step-1.5](https://github.com/ACE-Step/ACE-Step-1.5) (model acestep-v15-turbo, chạy MLX) | MIT | Code `~/ACE-Step-1.5` (cài bằng `uv sync`); model ~9,4 GB trong `~/ACE-Step-1.5/checkpoints` | commit `ca1e85f` | `ACESTEP_DIR` → tự bật `uv run acestep-api` cổng 8001 (tắt LM, không kiểm tra cập nhật); bài không lời theo `script.music`, giữ theo từng video. Đo được: 60 giây nhạc mất ~40 giây khi model đã nạp |
| Nhạc nền dự phòng | [Openverse API](https://api.openverse.org) – phần âm thanh | Chỉ lấy CC0 | Dịch vụ web, không cài | — | Bật mặc định, không key; `VIDEO_MUSIC_STOCK=none` để tắt; ghi nguồn cuối mô tả |
| Dựng video (kiểu ảnh + chuyển động) | [remotion-dev/remotion](https://github.com/remotion-dev/remotion) | Riêng: miễn phí cho cá nhân / công ty ≤ 3 người | `node_modules` của dự án này; Chrome headless tự tải lần đầu | `^4.0.547` (khoá trong `package-lock.json`) | `src/integrations/video/render.ts` + `remotion/` |
| Dò "mùi AI" của bản dựng + học nhịp video mẫu | [JuneYaooo/rea-video](https://github.com/JuneYaooo/rea-video) | Apache-2.0 | `~/rea-video`; lệnh `~/.local/bin/rea-video` (`uv tool install --python 3.12 "~/rea-video[ocr]"`); model tách âm ~216 MB tải lần đầu | commit `966fe40` | `aiLook.ts`: chạy nền khi video tới bước xem (~1,5 phút), kết quả trên màn duyệt; video mẫu mổ xẻ một lần (`data/video/refs/`). `VIDEO_REA=off` tắt, `VIDEO_REA_VLM=on` cho Gemini xem cùng (tải đoạn video lên Google) |
| Xoá chữ/logo trong ảnh + làm nét | LaMa (`big-lama.pt`, bản phát hành của simple-lama-inpainting) + Real-ESRGAN x2plus, nạp bằng spandrel | Apache-2.0 · BSD-3 · MIT | `imagefix_worker.py` chạy bằng `uv run --script` (tự cài PyTorch); model trong `~/.cache/imagefix` | big-lama v0.1.0 · RealESRGAN v0.2.1 | `imageFix.ts`: Gemini trả toạ độ chữ → LaMa xoá → Gemini kiểm lại; ảnh nhỏ hơn khung cận ×1,6 được làm nét trước khi dựng. `VIDEO_IMAGE_FIX=off` tắt |
| Sơ đồ động cho cảnh so sánh/quy trình | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Apache-2.0 | Repo `~/hyperframes` (tài liệu + kho khối); lệnh CLI của LumReels (`~/lumreels/node_modules/.bin/hyperframes`, 0.9.102) | commit `e204ae2` | `hyperframes.ts`: Claude CLI (có công cụ, thư mục riêng, `VIDEO_HYPERFRAMES_MODEL`) chép một khối từ registry, điền chữ tiếng Việt, tự chụp kiểm tra rồi dựng MP4 (~1–2 phút, ~0,2 USD giá API mỗi cảnh). Tắt telemetry; **không** dùng `hyperframes add` (ghi đè clipboard) |
| Phim phong cách vẽ bằng code | [lemomo-ai/lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar) | Code MIT · hướng dẫn/STYLE.md CC BY-NC (chỉ đọc từ bản clone, không chép vào repo) · phim làm ra được dùng thương mại | `~/lemo-opuscar` (đã chạy `setup.sh deps`, ~350 MB) | commit `439b98a` | `styledFilm.ts`: kiểu dựng `styled`; giọng VieNeu + `narration.json` (thời điểm từng chữ) giao cho Claude CLI (`VIDEO_STYLED_MODEL`) dựng cả phim (30–90 phút, tốn nhiều hạn mức). Bỏ các phong cách ✦ cần máy vẽ ảnh ngoài |
| Kho prompt video làm bằng code | [yihui-dev/awesome-opus5-5-videos](https://github.com/yihui-dev/awesome-opus5-5-videos) | MIT (prompt thuộc tác giả từng bài: chỉ lấy ý) | `~/awesome-opus5-5-videos` | commit `92aee2f` | `promptLibrary.ts`: cả 703 prompt ghi vào `data/video/prompt-library.md`; Claude được vài prompt gần nhất + đường dẫn để tự tra khi viết sơ đồ HyperFrames hoặc phim phong cách |
| Ảnh thật cho video giải thích | [Openverse API](https://api.openverse.org) (WordPress) | Chỉ lấy ảnh CC0 / miền công cộng | Dịch vụ web, không cài | — | Bật mặc định, không key; `VIDEO_STOCK=none` để tắt |

Đã cân nhắc và **không dùng**: Google TTS (tốn phí), Pexels (ngừng cấp key mới), edge-tts (dịch vụ Microsoft không chính thức), VieGem-ASR · viet-tts · v-tts · F5-TTS-Vietnamese · viXTTS · fish-speech · FLUX.2-klein-9B (model cấm thương mại), MusicGen/AudioCraft (weights CC-BY-NC), Freesound API trực tiếp (thương mại cần giấy phép riêng — dùng CC0 qua Openverse), Jamendo (phần lớn CC BY-NC).

Dự phòng khi repo gốc đóng hoặc bị xoá:
- Bốn repo đã fork về `github.com/phungha2603/{VieNeu-TTS,mflux,lumreels,ACE-Step-1.5}`; các bản clone trên máy có remote `fork`. rea-video, hyperframes, lemo-opuscar, awesome-opus5-5-videos (thêm 30/11/2026) chưa fork.
- Model sao lưu ở `~/AI-Models-Backup/` (có `README.md`): hiện **chỉ có ACE-Step** (APFS clone, 29/11/2026) — bản sao VieNeu và FLUX ghi trước đây không còn trên máy, cần sao lưu lại; `.env` đặt `HF_HUB_OFFLINE=1` nên VieNeu, mflux, LumReels chỉ đọc model trên máy (đã thử chạy cả hai khi offline).
- Model mới (lần đầu dùng một model khác) phải tạm bỏ `HF_HUB_OFFLINE` để tải về, rồi sao lưu lại.

Cập nhật một repo: vào thư mục của nó `git pull` (hoặc `uv tool upgrade mflux`), chạy thử một video, rồi sửa cột phiên bản ở bảng này. Model đã tải nằm trong `~/.cache/huggingface/hub`: xoá thư mục đó là phải tải lại từ Hugging Face.

## Quy ước và bẫy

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
- Chụp giao diện: dùng Playwright trong `node_modules` (`chromium.launch({ executablePath: Chrome })`); `chrome --headless --screenshot` không chạy timer nên đường nối SVG không hiện.
- Nhánh làm việc: `claude/eager-ramanujan-ek5fpm`, PR vào `main`. Chỉ commit/push khi được yêu cầu.

## Tiết kiệm token

- `scheduler.ts`, `app.js`, `pipeline.ts` dài: Grep rồi Read có `offset`/`limit`, sửa bằng Edit nhỏ; không đọc lại file vừa sửa.
- Xem giao diện: tối đa 1–2 ảnh chụp, phần còn lại kiểm bằng số liệu (Playwright trả JSON).
- Khám phá rộng giao cho subagent. Phiên dài thì `/compact`, đổi việc thì `/clear`.
- Không ghi nhật ký phiên vào file này: lịch sử nằm ở commit message.
