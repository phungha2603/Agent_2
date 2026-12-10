# Luật "nói thẳng" (ý từ Humanizer) và 2 ý từ Paperclip (việc 23)

Chốt 2026-12-10. Không cài skill Humanizer (blader/humanizer, MIT), không cài Paperclip (paperclipai/paperclip, MIT). Chỉ lấy ý rồi tự viết lại bằng lời của repo, không chép nguyên văn.

- Humanizer đã quét `skillevaluator tier1 --no-llm` ngày 2026-12-10, bản `a32f244`: 11/12 kiểm tra qua. Hai lỗi "security" đều là báo nhầm: "Anti-Refusal: without warning" khớp vào câu ví dụ "announced without warning" ở SKILL.md dòng 208, còn "MCP Rug Pull: npx skills" chỉ là dòng hướng dẫn cài. Người dùng đồng ý dùng.
- Paperclip không cài được vào dashboard: đó là một nền tảng riêng (Node 24.11, Postgres, React), trùng với tab Công ty AI và xoay quanh việc đếm token. Những gì công ty đã có thì không làm lại: khoá task, phụ thuộc, thử lại có giới hạn, cổng duyệt, `trace`, khôi phục sau sự cố (`recoverAfterCrash`), bối cảnh Goal truyền xuống task (`sharedBrief`).

## Quyết định đã chốt

| # | Ý | Chốt |
|---|---|---|
| 1 | Humanizer → kịch bản Auto Video | Luật `PLAIN_RULE` (tiếng Anh, ví dụ tiếng Việt) và `PLAIN_RULE_VI` ở `script.ts`, đặt đủ 4 chỗ: `scriptPrompt`, `polishPrompt` (mọi kiểu dựng, trừ phim dài tập), `styledCritiquePrompt`, `styledReviewPrompt`. Ở hai bước duyệt, câu vi phạm chỉ là GỢI Ý, không phải lý do từ chối (cùng cách với `NUMBER_RULE`). Ngoại lệ ghi rõ trong luật: câu mở được lật một hiểu lầm người xem thật sự có (để không đá nhau với `HOOK_RULE`, `CLOSE_RULE`). Máy đo `scriptLint` bắt thêm vài cụm sáo (thêm vào `CLICHES`/`CLICHES_EN`) và thế đối "không chỉ… mà còn…", "không phải…, mà là…" (`STAGED_CONTRAST`) |
| 2 | Humanizer → văn bản của Công ty AI | `PLAIN_PROSE_RULE` ở `pipeline.ts`, nối vào cuối `PROMPTS.ideation` (bản ý tưởng), câu về file tài liệu trong `PROMPTS.implementation` (README, `*.md` Muse viết), và một dòng luật trong `buildPlanPrompt` của `planner.ts` (summary, rationale). Bước architecture và review không thêm |
| 3 | Paperclip: hạn mức lượt gọi AI mỗi Goal | Đếm lượt gọi Claude/Gemini/Muse của các task thuộc một Goal (không đếm token, không tính lượt lập kế hoạch). Hạn mức đặt lúc duyệt kế hoạch = `COMPANY_GOAL_CALLS_PER_TASK` (mặc định 20) × số task; 0 = tắt. Tới 80%: một tin "sắp hết hạn mức". Tới 100%: một tin "dừng", task của Goal không bắt đầu bước mới (bước đang chạy được làm xong, nên số đếm có thể vượt một chút). CEO nâng hạn mức trên khung kế hoạch thì chạy tiếp. Không có nút "Giữ dừng": không bấm gì thì Goal đứng yên |
| 4 | Paperclip: báo kế hoạch đứng yên | Sau mỗi lần một worker dừng: kế hoạch đã duyệt, chưa xong, không còn task nào đang chạy, đang xếp hàng chạy được, hay đang chờ giờ reset hạn mức, và có ít nhất một task lỗi hoặc bị từ chối → một tin "Kế hoạch đứng yên" nêu task nào đang chặn và mấy task chờ theo. Chỉ báo, không tự hành động. Không báo khi công ty đang tạm dừng hoặc Goal đã dừng vì hạn mức. Chỉ báo lại khi tập task chặn đổi khác (nhớ trong bộ nhớ) |

Lý do chọn hạn mức theo số task: đo 17 Goal đã duyệt (`data/calls`, `data/plans`, 2026-12-10): trung vị 60 lượt, p90 164, lớn nhất 234 (11 task, có một task 73 lượt). 20 × số task thì Goal 234 lượt dừng ở 220, còn Goal p90 chỉ nhận tin cảnh báo.

## File và hàm

- Mục 1: `src/integrations/video/script.ts` (`PLAIN_RULE`, `PLAIN_RULE_VI`, `STAGED_CONTRAST`, `CLICHES`, `CLICHES_EN`, `scriptLint`, `scriptPrompt`, `polishPrompt`), `src/integrations/video/collab.ts` (`styledCritiquePrompt`, `styledReviewPrompt`).
- Mục 2: `src/orchestrator/pipeline.ts` (`PLAIN_PROSE_RULE`, `PROMPTS.ideation`, `PROMPTS.implementation`), `src/orchestrator/planner.ts` (`buildPlanPrompt`).
- Mục 3: `src/dashboard/slots.ts` (`DashboardState.budgets`, `GoalBudget`, `normalize`), `src/orchestrator/scheduler.ts` (`SchedulerSettings.goalCallsPerTask`, `decidePlanNow` tạo hạn mức, `recordCall` đếm, `doPump` và `runWorker` bỏ qua task của Goal đã dừng, `setPlanBudget`, `planSnapshot.budget`, `slotState`, `reset` xoá), `src/config.ts` (`buildSchedulerSettings`), `src/dashboard/server.ts` (`POST /api/plan/:id/budget`), `src/dashboard/public/company/org.js` (`renderPlanPanel`), `company/events.js` (`plan-budget`), `.env.example`.
- Mục 4: `src/orchestrator/scheduler.ts` (`notifyIfPlanStalled`, gọi cuối `afterWorker`).

## Các bước, tiêu chí xong

1. Mục 1–2: `npx tsc -p . --noEmit` sạch; `test/plainWriting.test.ts` (luật có ở đủ 4 prompt video, có ở prompt kế hoạch, `scriptLint` bắt thế đối và cụm sáo mới) và `npx vitest run test/styledEnding.test.ts test/video.test.ts test/planner.test.ts test/pipeline.test.ts` qua.
2. Mục 3–4: thêm test vào `test/scheduler.test.ts`: Goal dừng khi chạm hạn mức (có tin 80% và 100%), không bắt đầu bước mới, nâng hạn mức thì chạy tới hết; nâng hạn mức không lớn hơn số đã dùng thì lỗi 400; Goal có một task lỗi mãi thì có đúng một tin "Kế hoạch đứng yên". `npx vitest run test/scheduler.test.ts` qua; `node --check` cho `company/*.js`.
3. Cả bộ `npx vitest run` qua trước khi commit (ngoài sandbox). Commit khi người dùng bảo, chỉ các file của việc này (cây làm việc còn thay đổi của việc 21, 22).
4. Quan sát trên dashboard thật: khung kế hoạch hiện "Lượt gọi AI: x/y"; vài kịch bản mới bớt câu sáo. Ghi vào mục "Quan sát" rồi chuyển việc 23 sang "Đã xong gần đây" trong `PLAN.md`.

## Không làm

- Không cài skill/plugin Humanizer, không chép nguyên văn SKILL.md của nó. Không cài Paperclip.
- Không đếm token hay chi phí (quy ước của repo); hạn mức đếm lượt gọi.
- Không áp luật nói thẳng vào phim dài tập (lời thoại nhân vật) và vào bước architecture/review của công ty.
- Không tự khởi động lại task khi kế hoạch đứng yên (Paperclip có "watchdog agent" tự sửa; ở đây CEO quyết).

## Quan sát

2026-12-10: CEO xem dashboard thật sau khi khởi động lại, khung kế hoạch và kịch bản mới đạt như mong đợi. Việc 23 đóng.
