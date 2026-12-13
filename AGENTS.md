# AI Agent Company — hướng dẫn cho mọi AI làm việc trong repo này

Node 22 + TypeScript (ESM, chạy bằng `tsx`), Express + SSE, giao diện thuần JS (không framework). Trả lời và viết chữ giao diện bằng **tiếng Việt**; mã, tên biến, commit bằng **tiếng Anh**.

Repo là một dashboard điều khiển bốn thứ: (1) "công ty AI" gồm 16 vị trí chạy một pipeline viết phần mềm, (2) tab Auto Video làm video từ ý tưởng tới đăng bài, (3) tab Xu hướng thu tin nóng thành chủ đề có chấm điểm, (4) tab FbPredict hiện xác suất và giá hợp lý của công cụ dự đoán bóng đá.

## Luồng công ty AI

Gemini (ý tưởng, thẩm định; thẩm định kế hoạch + architecture bằng model mạnh qua Antigravity `agy`) → Claude (architecture, chốt cuối) → Muse (viết code, qua MCP) → build/test thật + kiểm tra theo vai trò → CEO duyệt. `done` chỉ đạt ở `resolveCheckpoint`.

Công ty có 16 vị trí / 5 khối, định nghĩa ở `src/org/roles.ts`: AG-01 Sếp; trưởng nhóm AG-05 Kỹ thuật, AG-11 Dữ liệu & AI, AG-08 Chất lượng & Phát hành, AG-12 Sản phẩm & Tăng trưởng. Mã AG-01…10 giữ nguyên (không đổi), AG-11…16 mới. Mỗi vị trí có `playbooks/AG-xx.md` được chèn vào prompt của task thuộc vị trí đó.

## Cây thư mục

```
src/
  cli.ts, config.ts, types.ts   CLI, cấu hình từ .env, kiểu dùng chung
  orchestrator/   lõi: pipeline.ts (máy trạng thái 1 task), scheduler.ts (class Company: hàng đợi,
                  khoá, bàn giao, duyệt, git), planner.ts (Goal → Epic → Subtask), quota, handoff…
  org/            roles.ts (vị trí), playbooks.ts, lessons.ts (bài học), runtime.ts
  agents/         lớp gọi AI: claude-cli.ts, gemini.ts, antigravity.ts (agy), muse.ts, mock.ts, verdict.ts
  verify/         kiểm tra thật: runner, workspace, roleChecks, fileChecks, survey, gitProject
  apply/          ghi file vào dự án
  store/          ghi JSON nguyên tử vào data/ (taskStore, planStore, callLogStore)
  dashboard/      server.ts (API + SSE), slots.ts, notify.ts, telegram.ts, auth.ts
    public/       giao diện: index.html + company/*.js + company.css (công ty), seo.*, video.*, flows.*, github.*, common.js, style.css
      flow-diagrams/   7 sơ đồ luồng Archify (.archify.json + .html)
  integrations/
    contentSeo.ts      tab Auto Content SEO
    trendRadar.ts      tab Xu hướng (gọi công cụ Trend Radar nằm ngoài repo)
    trendReport.ts     số đo theo ngày của tab Xu hướng (khung "Số đo theo ngày", tin Telegram 21:30, `npm run trends:report`)
    fbPredict.ts       tab FbPredict (gọi công cụ FootPredict Maxwell nằm ngoài repo)
    video/             tab Auto Video (service.ts là máy trạng thái; ~35 file theo chủ đề)
  scripts/        đăng nhập Muse / Gemini web / YouTube, thiết lập Telegram
playbooks/        AG-01.md … AG-16.md, nhúng vào prompt theo vị trí
test/             vitest, ~1100 test (vitest.config.ts loại data/** vì bản sao kiểm tra của Công ty chứa cả test/)
data/             dữ liệu chạy (KHÔNG commit)
deploy/, DEPLOY.md   triển khai
docs/             tài liệu chi tiết (xem bên dưới)
```

## Đọc gì trước

0. `PLAN.md` — việc đang chờ (ngắn). Đọc đầu phiên; chỉ mở file chi tiết nó trỏ tới khi việc liên quan. Khi có việc mới được nhắc tới mà chưa làm, hoặc một việc đổi trạng thái, cập nhật `PLAN.md` (cách làm ghi trong file).
1. `src/types.ts` — kiểu dùng chung.
2. `src/org/roles.ts` — 16 vị trí và cổng duyệt.
3. `src/orchestrator/pipeline.ts` — một task đi qua các bước nào, prompt ở `PROMPTS`.
4. `src/orchestrator/scheduler.ts` — hàng đợi và vòng đời (rất dài: Grep rồi Read có `offset`/`limit`).
5. `src/dashboard/server.ts` — API và SSE.
6. Với Auto Video: `src/integrations/video/service.ts`, rồi [docs/auto-video.md](docs/auto-video.md).

## Muốn sửa X thì xem Y

| Việc | Nơi |
|---|---|
| Đổi prompt/các bước của một task | `orchestrator/pipeline.ts` (`PROMPTS`) |
| Thêm hoặc đổi vị trí | `org/roles.ts` (`ROLES`; chọn `team` trong 5 khối, mã mới là số kế tiếp, không đánh lại mã cũ) + `playbooks/AG-xx.md` với đúng 6 tiêu đề `## Năng lực / Khi thiết kế / Khi viết code / Khi review / Không làm / Bài học`. `test/roles.test.ts` kiểm tra và đang cứng số 16 vị trí — đổi số đó khi thêm; `SLOTS` tự sinh từ `ROLES`; viết cả `summary` (tiếng Anh) lẫn `description` (tiếng Việt) |
| Hàng đợi, thử lại, bàn giao, cổng duyệt, hạn mức lượt gọi mỗi Goal, báo kế hoạch đứng yên | `orchestrator/scheduler.ts` (`countGoalCall`, `setPlanBudget`, `notifyIfPlanStalled`) |
| Kế hoạch Goal → Epic → Subtask | `orchestrator/planner.ts` |
| Kiểm tra theo vai trò (kể cả `floor`: chặn hạ chuẩn), build/test thật | `verify/roleChecks.ts`, `verify/workspace.ts` |
| Gọi một AI (Claude/Gemini/Muse) | `agents/` |
| Chữ trạng thái hiển thị trên giao diện | `dashboard/slots.ts` (`deriveStatus`) |
| Trang công ty AI | `dashboard/public/company/*.js` (state, org, inbox, edges, views, drawer, events, roles, main), `company.css`, `index.html` |
| Auto Video: luồng, kịch bản, hình, âm thanh | `integrations/video/` — xem [docs/auto-video.md](docs/auto-video.md) |
| Auto Video, phim phong cách (Lemo-Opuscar): chọn phong cách, prompt dựng/xem/sửa, vùng an toàn, phụ đề `cues`, máy đo | `integrations/video/styledFilm.ts` (prompt, `styleDebate`, `safeZone`, `filmCues`, `checkIssues`), `filmCheck.mjs` (đo vị trí chữ), `script.ts` (`styledOf`, `FILM_TEXT_RULE`, `BEAT_RULE`), `collab.ts` (`styledCritiquePrompt`, `styledReviewPrompt`), `service.ts` (`chooseStyle`, `decideFinal` với `revise_film`) + `styledRun.ts` (`produceStyled`, `measureStyledFilm`, `reviewStyledFilm`, `watchStyledFilm`) + `mixKit.py` (đường ống mix giao cho người dựng), `filmMetrics.ts` (`npm run video:film-metrics`), `filmTokens.ts` (`npm run video:film-tokens`: token phiên dựng đi đâu; `READ_RULE` ở `styledFilm.ts`), `sourcePhotos.ts` + `commonsPhoto.mjs` (ảnh thật từ nguồn tin và Wikimedia Commons), `stemProblems`/`STEM_RULES` ở `styledFilm.ts` (máy đo tiếng động dưới giọng), `CLOSE_RULE`/`SOURCE_RULE` ở `script.ts` (câu kết, nêu tên nguồn), `OUTRO_SEC`/`endingProblem` ở `styledFilm.ts` (đuôi phim và máy đo), `newsSources.ts` (tên báo, mã nguồn S1–S5, dòng nguồn), `newsShots.ts` (Chrome chạy ngầm: đọc lại link lỗi, chụp tiêu đề), `ownPhotos.ts` (ảnh chủ kênh đính kèm: `cleanOwnInput`, `mergeOwn`; `addOwnPhotos`, `addPhotoUpload`, `syncOwnPhotos` ở `service.ts`, khối ảnh own trong `filmPhotoRule` và `photoSection`, `photoCredits().own` ở `seo.ts`, `ownPickerHtml` ở `video.js`; [docs/plan-video-own-photos.md](docs/plan-video-own-photos.md)), `viewerRules.ts` + `pronounce.ts` (luật cho người xem trên điện thoại chụp vào `styled.viewer`: số tiếng, chữ khoá, ảnh to, cách đọc tên; dùng ở `script.ts`, `collab.ts`, `styledFilm.ts`, `styledRun.ts`, `filmCheck.mjs --photos`) — [docs/auto-video.md](docs/auto-video.md) (mục Phim phong cách), báo cáo gốc ở [PLAN2.md](PLAN2.md) |
| Auto Video: vẽ ảnh bằng iPhone, lỗi thiết bị (`DrawerUnavailable`) | `integrations/video/iphoneGemini.ts`, gọi từ `service.ts`; video dừng ở "Lỗi", bấm Chạy lại thì chỉ vẽ ảnh còn thiếu — [docs/auto-video.md](docs/auto-video.md), [docs/operations.md](docs/operations.md) |
| Auto Video: bài học từ lỗi cũ (đề xuất, duyệt, chèn vào prompt) | `integrations/video/lessons.ts` (`VideoLessons`, `forPrompt`, `lessonProposalPrompt`), `lessonBlock.ts`, `lessonSeeds.ts`, `declinedNotes` ở `styledFilm.ts`, `proposeLessons` ở `service.ts`, tab "Bài học" ở `video.js`, `npm run video:lessons` — [docs/plan-video-lessons.md](docs/plan-video-lessons.md) |
| Auto Video: dọn dữ liệu, tải chi tiết khi mở (`jobDetail`), `approved` | `integrations/video/cleanup.ts`, `service.ts` (`jobDetail`, `decideFinal`), `video.js` (`lazyBlock`) — [docs/auto-video.md](docs/auto-video.md) |
| Auto Video: đường dẫn chia sẻ video đã duyệt | `integrations/video/share.ts` (`ShareLinks`, `createShareApp`, `sharePage`), route ở `dashboard/server.ts`, khối "Chia sẻ đường dẫn" ở `video.js`; bật Funnel ở [docs/operations.md](docs/operations.md) |
| Auto Video: highlight chính chủ trên trang chia sẻ | `integrations/video/highlights.ts` (`pickFixture`, `titleOk`, `findHighlights`, lớp `Highlights`), `highlightClubs.json` (kênh chính chủ), khối "Xem pha bóng" trong `sharePage` (`share.ts`), route `highlights/*` ở `dashboard/server.ts`, phần "Highlight" của `fillShare` ở `video.js`, `npm run video:highlights` — [docs/operations.md](docs/operations.md) |
| Auto Video: cắt bàn thắng từ highlight chính chủ vào phim phong cách (bản có highlight) | `integrations/video/highlightCut.ts` (`HighlightCuts`, `locatePrompt`/`placePrompt`, `parsePlace`, `cutVideoArgs`), `highlightMix.py` (tiếng và nhãn), phần `cut` của `highlights.ts` (`setCut`, `cutFile`, `events`), `buildHighlightCutTools` ở `config.ts`, `cutSource`/`highlightCandidates`/`publishFileOverride` ở `service.ts`, route `highlights/cut/*` ở `dashboard/server.ts`, `cutHtml` ở `video.js` — [docs/plan-video-highlight-in-film.md](docs/plan-video-highlight-in-film.md) |
| Sơ đồ luồng ở trang /flows | [docs/flow-diagrams.md](docs/flow-diagrams.md) |
| Tab Xu hướng (`/trends`): hẹn giờ, gọi công cụ, Gemini phân loại, Telegram | `integrations/trendRadar.ts`, `integrations/trendReport.ts` (số đo theo ngày), `dashboard/public/trends.html`/`trends.js`, `buildTrendRadarDeps` ở `config.ts`; luật về nguồn, chủ đề, điểm thuộc công cụ ở `TRENDRADAR_DIR` (`SPEC.md` của nó) — [docs/plan-trend-radar-workflow.md](docs/plan-trend-radar-workflow.md) |
| Tab FbPredict (`/fbpredict`): hẹn giờ, gọi công cụ, sổ kèo nhập tay | `integrations/fbPredict.ts`, `dashboard/public/fbpredict.html`/`fbpredict.js`/`fbpredict.css`, `buildFbPredictDeps` ở `config.ts`; mọi luật về dữ liệu, mô hình, kết toán, JSON thuộc công cụ ở `FBPREDICT_DIR` (`SPEC.md` của nó; phần API-Football, đội hình, đề xuất ở `SPEC-API.md`) — [docs/plan-fbpredict.md](docs/plan-fbpredict.md), prompt các Goal ở [docs/plan-fbpredict-goals.md](docs/plan-fbpredict-goals.md) (1–5) và [docs/plan-fbpredict-goals-api.md](docs/plan-fbpredict-goals-api.md) (6–8) |
| Trang /github (Nguồn GitHub): repo đang dùng, mục đích, tiến trình | `dashboard/public/github-sources.json` + `github.html`/`github.js`; thêm hoặc bỏ repo thì sửa cả file này lẫn [docs/external-repos.md](docs/external-repos.md) (`test/githubSources.test.ts` kiểm file mã và việc docs có nhắc repo) |

## Lệnh

- `npx tsc -p . --noEmit` — kiểm tra kiểu (phải sạch).
- `npx vitest run test/<file>.test.ts` — chạy file liên quan. Cả bộ (`npx vitest run`, ~1100 test; 5 test mở cổng 127.0.0.1 — `auth.test.ts`, 2 test ACE-Step/VieNeu trong `video.test.ts` — chỉ chạy được ngoài sandbox) chỉ chạy trước khi commit, và chỉ commit khi nó qua.
- `for f in src/dashboard/public/company/*.js; do node --check $f; done` — cú pháp giao diện công ty (tương tự `node --check` cho `video.js`…).
- Test Auto Video: `test/video.test.ts`, `videoEnglish.test.ts`, `videoTools.test.ts`, `videoHardening.test.ts`, `styledUsage.test.ts`. Agent giả không chạy được tab Auto Video, nên luồng thật cần Claude/Gemini/Muse thật.
- `MOCK_DELAY_MS=1200 npm run dashboard` — chạy thử bằng agent giả (provider = mock). Tab Auto Video không còn kiểu dựng chạy được bằng agent giả.
- `npm run muse:accounts` — tình trạng các tài khoản Muse. `npm run gemini-web:login` — đăng nhập gemini.google.com (Chrome thường, thoát bằng ⌘Q).

## Quy ước cốt lõi

- Target ES2022 (không có `findLast`). Lỗi do người dùng ném `UserError` (HTTP 400). Ghi JSON dữ liệu qua `writeFileAtomic`.
- Comment chỉ để giải thích lý do khó thấy. Không thêm tính năng ngoài yêu cầu.
- Playbook/vai trò luôn **nối vào cuối** prompt (`withRole`), trước dòng `VERDICT_INSTRUCTION`: agent giả, `verdict.ts` và test nhận diện loại lời gọi bằng chữ đầu prompt (`REVIEW:`, `PLAN:`, `REBALANCE:`).
- Bước Claude review không có công cụ; architecture chỉ có `Read,Grep,Glob` + `--max-turns`. Đừng bật lại công cụ ở chỗ khác (mỗi file mở là một lượt gửi lại toàn bộ ngữ cảnh).
- Đừng đổi mã vị trí cũ: hàng đợi, task, cổng duyệt lưu theo mã.
- Store lấy `data/` từ `process.cwd()` lúc import: test dùng `process.chdir(tmp)` + `vi.resetModules()` + `import()` động (xem `test/scheduler.test.ts`).
- Không đếm token, chi phí hay đọc hạn mức của Claude/Gemini (đã gỡ 03/12/2026). Ngoại lệ duy nhất: token Claude của phim phong cách (xem [docs/architecture.md](docs/architecture.md)).
- Lemo-Opuscar (CC BY-NC 4.0): không chép nguyên văn `STYLE.md`/`DIRECTOR.md`/`TECHNIQUE.md` vào repo (prompt chỉ trỏ đường dẫn cho Claude tự đọc). Mọi prompt dựng phải giữ khối ghi đè mục 13 (Maps) của `DIRECTOR.md` trong `styledFilmPrompt`, và lượt dựng giữ `userSettingsOnly: true` để `CLAUDE.md` của repo không lọt vào phiên dựng.
- Luật kịch bản mới cho phim phong cách phải có mặt ở đủ 4 chỗ: `scriptPrompt`, `styledCritiquePrompt`, `styledReviewPrompt`, `polishPrompt`.
- Giữ `~/.claude/CLAUDE.md` ngắn: Claude CLI dựng phim chạy `--setting-sources user` nên file này được nạp vào mọi lượt của phiên dựng 55–400 lượt.
- Giao diện: không emoji làm icon, không glow/gradient màu; chữ ≥ 12px; chi tiết ở [docs/dashboard-ui.md](docs/dashboard-ui.md).
- Lấy ý từ repo ngoài (dù không cài): ghi nguồn vào `github-sources.json` (mục "Lấy ý", trường `ideas`) và [docs/external-repos.md](docs/external-repos.md).
- Cài skill/plugin/repo từ ngoài: quét `skillevaluator tier1 <thư-mục> --no-llm` trước và báo kết quả cho người dùng (quy tắc toàn cục ở `~/.claude/CLAUDE.md`, hook `~/.claude/hooks/skill-scan-gate.sh` chặn `npx skills add`/`claude plugin install` tới khi quét xong). Không dùng `-y` để bỏ qua cảnh báo.
- Chỉ commit/push khi được yêu cầu. Nhánh làm việc: `claude/eager-ramanujan-ek5fpm`, PR vào `main`. Commit viết tiếng Anh.

## Tài liệu chi tiết

- [docs/architecture.md](docs/architecture.md) — bản đồ mã từng module và các quy ước của lõi công ty AI.
- [docs/auto-video.md](docs/auto-video.md) — tab Auto Video: luồng, kiểu dựng, kịch bản, hình, âm thanh, xuất bản.
- [docs/auto-video-history.md](docs/auto-video-history.md) — số đo và lý do lịch sử của Auto Video (chỉ đọc khi định đổi một lựa chọn đã đo).
- [docs/external-repos.md](docs/external-repos.md) — repo/model bên ngoài, giấy phép, phiên bản, dự phòng.
- [docs/operations.md](docs/operations.md) — bẫy vận hành: Muse, `agy`, iPhone, proxy, Telegram/Tailscale.
- [docs/dashboard-ui.md](docs/dashboard-ui.md) — quy ước giao diện và cách kiểm tra.
- [docs/flow-diagrams.md](docs/flow-diagrams.md) — cập nhật sơ đồ Archify.
- [README.md](README.md) — cài đặt, cấu hình, hướng dẫn dùng dashboard (dành cho người).

## Làm việc tiết kiệm

- `scheduler.ts`, `company/*.js`, `pipeline.ts` dài: Grep rồi Read có `offset`/`limit`; sửa bằng Edit nhỏ; không đọc lại file vừa sửa.
- Xem giao diện: tối đa 1–2 ảnh chụp, phần còn lại kiểm bằng số liệu.
- Khám phá rộng thì giao cho subagent. Không ghi nhật ký phiên vào các file tài liệu: lịch sử nằm ở commit message.
