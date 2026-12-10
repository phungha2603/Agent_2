# Công ty AI: 4 ý lấy từ obra/superpowers (việc 22)

Chốt 2026-12-09. Không cài plugin superpowers: hook SessionStart của nó chèn `using-superpowers` (bắt gọi Skill tool) vào mọi lượt Claude của công ty, kể cả bước review không có công cụ, dễ sinh lệnh gọi công cụ giả (`FAKE_TOOL_CALL_RE`). Chỉ lấy ý, tự viết lại bằng lời của repo (superpowers là MIT nhưng không chép nguyên văn).

Những gì công ty đã có, không làm lại: `EVIDENCE_RULE` (verification-before-completion), `CODE_DISCIPLINE`/`TRACE_RULE` (YAGNI), bản sao cô lập (git worktrees), `exhaustBudget` (sửa hỏng nhiều lần thì quay về kiến trúc), dòng `FILES:` và "bước → test" (writing-plans).

## Tình trạng (2026-12-10)

Code của cả 4 mục **đã xong**, `tsc` sạch, cả bộ 919 test qua. Đừng viết lại. Phần còn lại:

1. Code đã commit (2026-12-10).
2. Quan sát vài task thật của công ty: Muse có viết dòng `ROOT CAUSE:` khi làm lại không; cảnh báo `tests_not_red` có báo nhầm nhiều không; bản ý tưởng có nêu phương án không; Gemini và Claude có còn nói trùng nhau không. Ghi kết quả vào mục "Quan sát" ở cuối file này, rồi chuyển việc 22 sang "Đã xong gần đây" trong `PLAN.md`.

## Quyết định đã chốt

| # | Ý (skill gốc) | Chốt |
|---|---|---|
| 1 | Gỡ lỗi có kỷ luật (systematic-debugging) | Khi Muse làm lại sau lỗi build/test hoặc bị trả về: viết một dòng `ROOT CAUSE:` trích dòng log/góp ý làm chứng, sửa đúng nguyên nhân, không làm yếu/bỏ test, không chồng cách chữa tạm. Lượt tự phục hồi (`exhaustBudget`) bảo Claude nêu nguyên nhân gốc trước khi sửa bản thiết kế |
| 2 | Test phải đỏ trước (test-driven-development) | Sau khi kiểm tra xanh, chạy lại các lệnh kiểm tra trên code CŨ cộng với chỉ các file test của lượt này. Nếu vẫn xanh: **cảnh báo** (`tests_not_red`), không chặn — task refactor có test qua trên code cũ là đúng |
| 3 | 2–3 phương án (brainstorming) | Bản ý tưởng nêu 2–3 cách kèm đánh đổi, chọn một cách đề xuất. Duyệt ở `checkpoint_idea` = đi theo cách đề xuất; muốn cách khác thì từ chối kèm ghi chú ("chọn cách B"). Không đổi giao diện. Kế hoạch Goal: `summary` nêu cách đã chọn và 1–2 cách đã bỏ (không đổi khuôn JSON) |
| 4 | Review hai tầng (subagent-driven-development) | Gemini: có làm đúng yêu cầu không (tiêu chí nghiệm thu, phạm vi, yêu cầu CEO, ảnh). Claude: chất lượng code (đúng với hướng dẫn, ca biên, đơn giản) và vẫn là người chốt cuối. Bản Claude làm thay (`reviewClaudeFallback`) giữ nguyên, vì nó làm cả hai |

## File và hàm

- Mục 1: `src/orchestrator/pipeline.ts` — `draftImplementation` (luật `RETRY_RULE` nối sau phần góp ý), `exhaustBudget` (câu cuối của ghi chú phục hồi).
- Mục 2: `src/verify/redCheck.ts` mới (`testsRedOnOldCode`), gọi ở `case "verification"` của `pipeline.ts` khi có `config.isolation` và kiểm tra đã xanh; loại cảnh báo `tests_not_red` ở `src/types.ts`. Chạy trong bản sao riêng (`<isolation.root>/red-check/…`) để không đụng bản sao chính. Bỏ qua khi: không có bản sao cô lập, không có lệnh kiểm tra, lượt này không ghi cả file test lẫn file code (task chỉ viết test, ví dụ thí điểm việc 19, thì test phải xanh trên code cũ).
- Mục 3: `PROMPTS.ideation` ở `pipeline.ts`; `buildPlanPrompt` ở `src/orchestrator/planner.ts` (dòng luật về `summary`).
- Mục 4: `PROMPTS.reviewGemini`, `PROMPTS.reviewClaude` ở `pipeline.ts`. Giữ chữ đầu `REVIEW:` (agent giả và `verdict.ts` nhận diện bằng nó).

## Các bước, tiêu chí xong

1. Mục 1, 3, 4 (chỉ prompt): `npx tsc -p . --noEmit` sạch; `npx vitest run test/pipeline.test.ts test/pipelineGuards.test.ts test/planner.test.ts` qua.
2. Mục 2: test mới `test/redCheck.test.ts` (dự án tạm, lệnh `node`): test mới đỏ trên code cũ → không cảnh báo; test vẫn xanh trên code cũ → cảnh báo `tests_not_red`; lượt chỉ ghi test → bỏ qua. `npx vitest run test/isolation.test.ts test/redCheck.test.ts` qua.
3. Cả bộ `npx vitest run` qua trước khi commit (ngoài sandbox).

## Không làm

- Không cài plugin superpowers, không chép nguyên văn skill của nó.
- Không thêm nút chọn phương án trên giao diện (mục 3).
- Mục 2 không chặn, không tốn lượt thử của Muse.

## Đánh đổi đã biết

- Mục 2 chạy thêm một lượt lệnh kiểm tra cho mỗi lượt xanh có cả test lẫn code. Lần đầu bản sao `red-check` phải tự cài thư viện (thư mục `node_modules`, `.venv`… không được chép), các lần sau dùng lại.
- Mục 4: khi bật tuỳ chọn kế hoạch bỏ qua review Claude cho subtask Gemini đã duyệt (`claudeReviewSkippable`), subtask đó không có ai xem chất lượng code.

## Quan sát

(Chưa có task thật nào chạy sau khi sửa.)
