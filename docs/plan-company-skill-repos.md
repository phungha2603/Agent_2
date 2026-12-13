# Sáu ý lấy từ ba repo skill (việc 29)

Chốt 2026-12-13. Ba repo đã xem: [mattpocock/skills](https://github.com/mattpocock/skills) (MIT, commit `8497ce4`), [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman) (Apache-2.0, commit `c5fea1e`), [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT, commit `57d90c8`). Không cài repo nào, không chép nguyên văn skill: chỉ lấy ý, viết lại bằng mã của repo này.

Lý do không cài:

- Skill cài vào `~/.claude` sẽ được nạp vào phiên dựng phim phong cách (55–400 lượt, chạy `--setting-sources user`).
- Proxy của caveman đứng giữa Claude CLI và Anthropic; theo `SECURITY.md` của nó, CLI gửi số liệu sử dụng về Caveman mặc định (phải tự tắt), và chế độ Auto cần tài khoản.
- `skillevaluator tier1 --no-llm` trên 94 thư mục skill: 43 qua, 51 trượt. Phần lớn lỗi về hình thức; 18 skill bị báo bảo mật mức cao, đa số do chữ trong tài liệu khớp mẫu (chưa mở từng chỗ để xác nhận). Mã thật đáng chú ý: `caveman-compress/scripts/compress.py` gửi nội dung file tới API model.

Ba tab Xu hướng, FbPredict, Content SEO không lấy được gì: cả ba repo là quy trình viết code.

## Tình trạng (2026-12-13)

Code của cả 6 mục **đã xong**, `tsc` sạch, cả bộ 1191 test qua, chưa commit. Đừng viết lại. Phần còn lại là quan sát (mục cuối file).

## Quyết định đã chốt

| # | Ý (nguồn) | Chốt |
|---|---|---|
| 1 | Chặn hạ chuẩn (addyosmani `constraint-driven-development`, bước "Guard the bar itself") | Kiểm tra theo vai trò `floor`, so file vừa ghi với dự án trước lượt làm. **Trượt** khi lượt này thêm: chú thích tắt kiểm tra (`@ts-ignore`, `@ts-nocheck`, `eslint-disable`, `# noqa`, `# type: ignore`, `pylint: disable`, `istanbul ignore`, `c8 ignore`, `nosemgrep`, `gitleaks:allow`, `swiftlint:disable`, `//nolint`), test bị tắt hoặc chạy riêng (`.skip`, `.only`, `xit`, `@pytest.mark.skip`, `XCTSkip`, `@Disabled`…), khối `catch {}`/`except: pass` rỗng (có một dòng chú thích bên trong thì không tính). **Cảnh báo** khi file test có sẵn mất bớt test hoặc câu kiểm, hoặc bị xoá. Cái có sẵn từ trước không tính. `@ts-expect-error` không tính (nó tự đỏ khi lỗi hết) |
| 2 | Lát dọc (mattpocock `to-tickets`, addyosmani `planning-and-task-breakdown`) | Hai dòng luật trong prompt kế hoạch: subtask là một hành vi hẹp chạy từ đầu tới cuối kèm test của nó, subtask đầu là đường mỏng nhất từ đầu vào tới đầu ra; dọn code là subtask riêng làm trước; đổi diện rộng đi ba bước (thêm dạng mới, chuyển nơi gọi theo lô, bỏ dạng cũ). Không đổi khuôn JSON |
| 3 | Giả thuyết xếp hạng (mattpocock `diagnosing-bugs`, caveman `investigate-first`) | Lượt tự phục hồi (`exhaustBudget`): Claude xếp hạng 2–3 nguyên nhân, mỗi cái kèm dòng log làm chứng và điều log kiểm tra kế tiếp sẽ cho thấy nếu đúng; sửa bản hướng dẫn theo nguyên nhân đứng đầu, ghi kèm một lệnh kiểm tra cho biết đúng hay sai |
| 4 | Luật test tốt (mattpocock `tdd`) | `TEST_RULE` cho Muse (test qua giao diện công khai, giá trị mong đợi lấy từ spec hoặc số viết sẵn, mock chỉ trả thứ thư viện thật trả). `TEST_REVIEW_RULE` cho Gemini: test tự tính lại kết quả, chỉ kiểm câu trả lời của chính mock, hoặc thọc vào bên trong thì không chứng minh được tiêu chí, nêu tên và từ chối |
| 5 | Đo token phiên dựng (caveman `learn`) | `npm run video:film-tokens`: đọc bản ghi phiên dựng ở `~/.claude/projects`, xếp hạng kết quả công cụ theo số ký tự × số lượt nó nằm trong ngữ cảnh (tới lần nén kế tiếp). Chỉ đọc |
| 6 | Đọc ít (caveman "Read less") | `READ_RULE` trong `styledFilmPrompt`, ngay sau dòng "Read first". **Bỏ nửa "nói ít"**: số đo cho thấy chữ hiển thị của một phiên dựng chỉ khoảng 5 nghìn ký tự, không có gì để cắt |

## File và hàm

- Mục 1: `src/verify/roleChecks.ts` (`checkFloor`; `RoleCheckInput.baseDir`), `src/org/roles.ts` (`RoleCheck` thêm `"floor"`, gắn cho 11 vị trí đang có `stubs`), `src/orchestrator/pipeline.ts` (truyền `baseDir: verify.cwd` khi có `config.isolation`), `src/dashboard/public/company/roles.js` (nhãn "Cấm hạ chuẩn"). Không có bản sao cô lập thì không so được với "trước đó": kiểm tra tự bỏ qua.
- Mục 2: `buildPlanPrompt` ở `src/orchestrator/planner.ts`.
- Mục 3: `exhaustBudget` ở `pipeline.ts`.
- Mục 4: `TEST_RULE`, `TEST_REVIEW_RULE` ở `pipeline.ts` (`PROMPTS.implementation`, `PROMPTS.reviewGemini`).
- Mục 5: `src/integrations/video/filmTokens.ts` (`sessionSinks`, `formatSessionSinks`), `src/scripts/filmTokens.ts`.
- Mục 6: `READ_RULE` ở `src/integrations/video/styledFilm.ts`. Chỉ có ở prompt dựng, chưa có ở prompt sửa (`filmFixPrompt`).
- Test: `test/roles.test.ts` (2 test `floor`), `test/filmTokens.test.ts`.

## Số đo trước khi có `READ_RULE` (phiên dựng lớn nhất của mỗi phim)

| Phim | Lượt | Đỉnh ngữ cảnh | Nén | Token ra (phần suy nghĩ) | Cache đọc |
|---|---|---|---|---|---|
| `jvek` | 123 | 364,2K | 2 | 380,2K (69%) | 24,65M |
| `z4o9` | 60 | 320,2K | 0 | 159,8K (45%) | 12,96M |
| `15jl` | 58 | 302,4K | 0 | 165,7K (62%) | 12,37M |
| `hajn` | 88 | 361,4K | 1 | 233,0K (62%) | 10,70M |
| `ooae` | 83 | 321,6K | 1 | 337,1K (68%) | 14,88M |

Kết quả công cụ tốn nhất, lặp lại ở cả năm phim:

- Năm file hướng dẫn của thư viện (`AGENTS.md`, `DIRECTOR.md`, `TECHNIQUE.md`, `core/README.md`, `STYLE.md`): khoảng 66 nghìn ký tự, đọc ở lượt đầu và nằm lại cả phiên. Bắt buộc phải đọc, không cắt.
- Engine và trang demo của phong cách đọc cả file (19–41 nghìn ký tự mỗi file), có phim đọc hai lần.
- Mã nguồn của công cụ mình giao (`mixkit.py`, `film-check.mjs`, `commons-photo.mjs`) và `readcheck.mjs`: 5–15 nghìn ký tự mỗi lần `cat`.
- File phiên vừa tự viết (`film.js`, engine đã chép) rồi đọc lại cả file.
- Thư mục memory của Claude Code cho repo này (13–23 nghìn ký tự, 3/5 phim): phiên dựng chạy trong `data/video/jobs/…` nên thấy `MEMORY.md` của repo và tự mở các file bài học về dựng phim. Chưa đụng tới: đó là nơi phiên dựng tự ghi kinh nghiệm.

## Không làm

- Không cài caveman (CLI, proxy, skill), không cài hai bộ skill kia.
- Không thêm luật "nói ít" vào prompt dựng.
- Không giảm mức suy nghĩ (`effort`) của phiên dựng dù nó chiếm 45–69% token ra: đổi nó là đổi chất lượng phim, phải đo riêng.
- Mục 1 không chặn `@ts-expect-error`, không xét file không phải mã.

## Đánh đổi đã biết

- Mục 1: một vị trí viết công cụ lint (file chứa chính các chuỗi như `eslint-disable` trong mã) sẽ bị báo nhầm. Câu kiểm và test được đếm bằng mẫu chữ, nên gộp ba test thành một `it.each` cũng thành cảnh báo (chỉ cảnh báo, không chặn).
- Mục 4: Gemini có thêm một lý do để từ chối, có thể tăng số vòng review.
- Mục 6: phiên dựng đọc theo đoạn có thể tốn thêm lượt; phải nhìn cả số lượt lẫn cache đọc.

## Quan sát

(Chưa có phim hay task thật nào chạy sau khi sửa.)

Cần ghi sau 2–3 phim phong cách mới: chạy `npm run video:film-tokens` và `npm run video:film-metrics`, so số lượt, đỉnh ngữ cảnh, số lần nén, cache đọc với bảng trên; xem danh sách "kết quả đơn lẻ tốn nhất" còn file đọc cả không. Với Công ty AI: xem vài task thật có báo `floor` nhầm không, kế hoạch có lát dọc không, Gemini có từ chối vì test không.
