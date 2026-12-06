# PLAN1 — Báo cáo Hậu kiểm Dự án Trend-Radar & Lộ trình Nâng cấp Lõi "Công ty AI"

> **Mục đích tài liệu**: Hậu kiểm toàn diện dữ liệu vận hành thực tế của 4 Goal xây dựng công cụ **Trend-Radar** (`data/plans/`, `data/tasks/`, `data/calls/`, `data/lessons.json`), đối chiếu trực tiếp với mã nguồn lõi của hệ thống **Công ty AI**, từ đó lập đặc tả nâng cấp chi tiết nhằm chuẩn bị cho **dự án tiếp theo có độ phức tạp lớn hơn và đòi hỏi tính chính xác cao hơn**.
> **Ngày lập**: 2026-12-06
> **Phạm vi**: **CHỈ** lõi điều phối, kiểm chứng, áp dụng mã và học tập của hệ thống **Công ty AI** (`src/orchestrator/*`, `src/verify/*`, `src/apply/*`, `src/agents/*`, `src/org/*`, `src/store/callLogStore.ts`, `playbooks/*`, phần hiển thị kế hoạch ở `src/dashboard/public/company/*` và `test/*`). **KHÔNG** đụng đến Auto Video, Auto Content SEO, tab Xu hướng (`/trends`), Luồng nghiệp vụ hay Nguồn GitHub.

---

## 1. Phạm vi & Ràng buộc cứng (Bắt buộc tuân thủ khi triển khai)

1. **Cô lập phạm vi tuyệt đối**:
   - **Được sửa / tạo mới**:
     - Điều phối & Kế hoạch: `src/orchestrator/planner.ts`, `src/orchestrator/pipeline.ts`, `src/orchestrator/scheduler.ts`, `src/orchestrator/contextPruning.ts`, `src/orchestrator/archRevision.ts`, `src/orchestrator/projectFiles.ts`, `src/orchestrator/handoff.ts`, và module mới (ví dụ `src/orchestrator/projectMemory.ts`).
     - Áp dụng file & Kiểm chứng: `src/apply/applyFiles.ts` (và `src/apply/applyPatches.ts` nếu tách riêng), `src/verify/survey.ts`, `src/verify/runner.ts`, `src/verify/fileChecks.ts`, `src/verify/roleChecks.ts`, `src/verify/gitProject.ts`, `src/verify/workspace.ts`.
     - Lớp gọi AI, Tổ chức & Lưu trữ log: `src/agents/claude-cli.ts`, `src/agents/muse.ts`, `src/agents/limited.ts`, `src/store/callLogStore.ts`, `src/org/roles.ts`, `src/org/lessons.ts`, `playbooks/AG-*.md`, `src/types.ts`, `src/config.ts` (chỉ phần cấu hình Công ty AI).
     - Giao diện Công ty AI (tối thiểu, chỉ khi cần hiển thị cảnh báo đầu vào thiếu / dọn cây thư mục bẩn trước khi duyệt kế hoạch): `src/dashboard/server.ts` (chỉ route `/api/plan*`, `/api/tasks*`), `src/dashboard/public/company/*.js`, `src/dashboard/public/company.css`.
   - **Không đụng**: `src/integrations/*`, `src/dashboard/public/trends.*`, `video.*`, `seo.*`, `flows.*`, `github.*`.
2. **Bảo toàn các nguyên tắc kiến trúc cốt lõi của repo** (`AGENTS.md`):
   - **KHÔNG bật lại công cụ `Read,Grep,Glob` ở bước Claude review (`review_claude`)**: mỗi file mở là một lượt gửi lại toàn bộ ngữ cảnh (từng làm 1 lượt review phình 814k token). Mọi bằng chứng review cần phải do **orchestrator thu thập sẵn trên đĩa** và đưa vào `verificationLog` / `TaskContext`.
   - **KHÔNG đổi mã vị trí `AG-01…AG-16`**; giữ nguyên quy tắc nối playbook vào **cuối** prompt (`withRole`) trước `VERDICT_INSTRUCTION`, và giữ nguyên từ khoá mở đầu prompt (`PLAN:`, `REVIEW:`, `REBALANCE:`, `LESSON:`) để `mock.ts`, `verdict.ts` và bộ test nhận diện đúng.
   - **`done` chỉ đạt ở `resolveCheckpoint`**; không đếm hay hiển thị token/chi phí/hạn mức của Claude/Gemini.
   - TypeScript target ES2022 (không dùng `Array.prototype.findLast`), lỗi do người dùng ném `UserError` (HTTP 400), ghi file JSON qua `writeFileAtomic`.
   - Chữ giao diện và thông báo cho người dùng bằng **tiếng Việt**; mã nguồn, tên biến, tên hàm, commit bằng **tiếng Anh**.

---

## 2. Tổng hợp Số liệu Thực chiến từ 4 Goal của Dự án Trend-Radar

Để hoàn thành **4 phần (4 Goal)** của công cụ dòng lệnh Python `trend-radar` (~20 module, chỉ dùng thư viện chuẩn, không giao diện, không dịch vụ ngoài), hệ thống Công ty AI đã phải chạy qua **7 bản kế hoạch**, sinh **55 task** và thực hiện **510 lời gọi AI** trong 3 ngày (`2026-12-04` → `2026-12-06`):

| Chỉ số đo từ `data/` | Số liệu thực tế | Ý nghĩa đối với dự án lớn / độ chính xác cao |
|---|---|---|
| Số kế hoạch lập cho 4 Goal | **7 kế hoạch** (`g6s9`, `n0vf`, `i4bn`, `wgbm`, `wshe`, `ap11`, `qfsm`) | **3/7 kế hoạch thất bại hoặc phải huỷ giữa chừng** (`i4bn`, `wgbm`, `ap11`); `n0vf` chạy sai thư mục phải gộp tay |
| Tỉ lệ hoàn thành task | **36 `done` / 55 task** (`65,5%`) | **19 task** rơi vào `rejected` (11) hoặc kẹt/bỏ dở ở `architecture` (7) và `implementation` (2) |
| Tổng lượt gọi AI & thời gian máy | **510 lượt gọi · 20,24 giờ tính toán** | `Muse`: 101 lượt (**9,17h**, TB prompt 99 KB) · `Claude`: 224 lượt (**8,54h**, 21 lỗi) · `Gemini`: 185 lượt (**2,58h**) |
| Tổng dung lượng ngữ cảnh đẩy đi | **30,75 triệu ký tự prompt** / 6,79 triệu ký tự trả lời | Khi bước sang dự án lớn hơn (50–100 file), dung lượng này sẽ chạm trần timeout và context window liên tục |
| Lượt gọi kéo dài `> 5 phút` | **68 lượt** (trong đó 2 lượt Muse cháy trần **3.000s**, 5 lượt Claude cháy trần **900s**) | Riêng 2 task `045947` và `acafa9` của `ap11` đã đốt **> 4 giờ máy** mà không ra được 1 task `done` |
| Lỗi `MaxTurnsReached` (hết 8 lượt đọc file) | **11 lần** (`6fa7c3`, `d3980c` ×5, `8d4c33` ×2, `045947`, `acafa9` ×6) | Toàn bộ nội dung file Claude vừa đọc trong 8 lượt bị vứt bỏ khi fallback sang lời gọi không công cụ |
| Từ chối oan dù code đúng (`cf5b88`) | **7 vòng từ chối + 1 `autoRecovery`** (37 stage runs, log 3,22 MB) | Ngay ở `qfsm` (bản chạy tốt nhất ngày 06/12), task tích hợp của `AG-08` vẫn kẹt cứng vì thiếu bằng chứng trong log cho tới khi con người sửa tay `verifyCommands` |
| Task pass `verification` nhưng có test `skipped` | **28 / 55 task** có `skipped=N` trong log kiểm chứng cuối | Lệnh test thoát `0` khi thiếu fixture/cấu hình, đánh lừa `verification` rồi bị Reviewer bác bỏ ở bước sau |

> [!IMPORTANT]
> **Kết luận cốt lõi rút ra từ `qfsm` (Goal 4 chạy lại)**: Sở dĩ `qfsm` hoàn thành 7/7 task là vì trước khi chạy, con người và Claude Code bên ngoài đã phải **làm thay phần việc khó nhất của Công ty AI**: tự dọn 11 file bẩn trên đĩa, tự đối chiếu test cũ với yêu cầu mới, tự rà bảo mật và thử sẵn cách vá, tự chia sẵn 5 việc A–E độc lập, viết sẵn từng dòng `Đọc:` / `Ghi:` để mớm cho `projectFiles.ts`, và cuối cùng vẫn phải can thiệp tay vào `verifyCommands` của `cf5b88`. Với một **dự án mới khó hơn và đòi hỏi tính chính xác cao hơn**, hệ thống phải tự xử lý được các cơ chế này bằng mã thay vì phụ thuộc vào việc "mớm sẵn từng hàm trong prompt Goal".

---

## 3. Phân tích 14 Hạn chế Cốt lõi (Kèm Bằng chứng Log & Mã nguồn)

### 3.1. Tầng Lập kế hoạch & Cổng kiểm tra trước khi chạy (`planner.ts`, `survey.ts`, `scheduler.ts`)

#### H1. Bug nghiêm trọng biến toàn bộ Playbook & Bài học review của AG-01 thành chuỗi `"NaN"`
- **Mã nguồn**: `src/orchestrator/planner.ts:313-314`:
  ```ts
  "Approve if it's sound. Otherwise reject and list exactly what to change (which epic/subtask, what to add/remove/reword). " + +
    (guidance ?? "") +
    VERDICT_INSTRUCTION
  ```
  Dấu `+` thứ hai biến thành toán tử số học một ngôi `+(guidance ?? "")` → ép chuỗi playbook tiếng Việt thành `NaN` (hoặc `0` khi rỗng).
- **Bằng chứng log**: Trong `data/calls/plan~plan-1796538155285-qfsm.jsonl` (lượt gọi #2) và toàn bộ các file `plan~plan-*.jsonl`, đầu prompt gửi cho Gemini ghi nguyên văn:
  `...what to add/remove/reword). NaNEnd your reply with exactly one final line...`
- **Tác động**: 100% tiêu chuẩn `## Khi review` và bài học đã duyệt của Sếp (`AG-01`) **chưa bao giờ** tới được Gemini khi thẩm định kế hoạch.

#### H2. Planner "mù" hợp đồng dữ liệu và các chốt khoá trong bộ test hiện có
- **Mã nguồn**: `src/verify/survey.ts:49-95` và `src/orchestrator/planner.ts:286, 290-296` chỉ liệt kê tên file (`Files (N): ...`), file hỏng cú pháp và file test rỗng. Planner không thấy nội dung `SPEC.md`, cấu hình dự án (`package.json`, `pyproject.toml`, `tsconfig.json`), chữ ký hàm/CLI hiện có, hay các ràng buộc bất biến đang bị bộ test cũ khoá cứng.
- **Bằng chứng log**:
  - Ở `ap11` (`045947`), Planner giao yêu cầu *"phục hồi file hỏng thoát 0"* đồng thời dặn *"giữ nguyên test bảo mật cũ"*, không hề biết `tests/test_cluster_security.py` đang khoá cứng `exit 2` cho chính trường hợp đó → kỹ sư sửa kiểu gì cũng vi phạm một trong hai vế, bị từ chối liên tiếp tới `rejected`.
  - Ở `ap11` (`acafa9`), Planner chia subtask kiểu mở *"Rà và sửa lỗi bảo mật (a)-(e) trong mã nguồn"* mà không neo vào danh sách file cụ thể, khiến bước `architecture` phải mở toàn bộ 20 file (~170 KB) và cháy sạch ngân sách lượt đọc.

#### H3. Chưa chặn cứng đầu vào bắt buộc (`requiredInputs`) và cho phép chạy đè lên thư mục đang bẩn (`dirty git tree`)
- **Mã nguồn**:
  - `playbooks/AG-01.md:14` và `PLAN.md` mục 2 mới chỉ nhắc bằng lời, chưa có trường cấu trúc trong `WorkPlan` và chưa có kiểm tra trên đĩa trước khi duyệt kế hoạch / trước khi chạy task.
  - `src/orchestrator/scheduler.ts:1112-1145` (`decidePlanNow`) cho phép duyệt kế hoạch mới ngay cả khi thư mục dự án đã là git repo nhưng đang có hàng chục file sửa dở (`git status --porcelain` khác rỗng) từ kế hoạch cũ bị huỷ.
  - `src/verify/gitProject.ts:209` chỉ thay ký tự lạ bằng `-` khi đặt tên repo GitHub, từng sinh ra repo tên `4-` (`n0vf`) và `4--2` (`i4bn`).
- **Bằng chứng log**: `g6s9` (`cddba7` bị từ chối 5 lần, `0f99b9` skip sạch test E2E) và `i4bn` (`d7c5bb`, `c70564` lặp nhiều vòng với spec giữ chỗ) đều do chạy khi thư mục thiếu `SPEC.md`, `config/sources.json`, `fixtures/`. Trước khi chạy `qfsm`, con người phải tự commit/dọn tay 11 file chưa commit do `ap11` để lại.

#### H4. Không kiểm tra xung đột ghi chung file giữa các subtask chạy song song
- **Mã nguồn**: `parsePlan()` (`src/orchestrator/planner.ts:400-483`) kiểm tra chu trình `dependsOn` nhưng không yêu cầu mỗi subtask khai báo `targetFiles` dự kiến, nên không phát hiện được 2 subtask có `dependsOn: []` cùng dự định sửa một file dùng chung (`__main__.py`, `config.py`, `types.ts`...). Khi chạy thật, hai lời gọi `draftImplementation` chạy song song ngoài `workspace` lock (`scheduler.ts:1989`) cùng đọc bản cũ của file đó trên đĩa, dẫn tới người về sau ghi đè mất code của người về trước (`files_overwritten`).

---

### 3.2. Tầng Kiến trúc (`architecture` & `architecture_review` — `pipeline.ts`, `claude-cli.ts`, `archRevision.ts`)

#### H5. Vứt bỏ toàn bộ kết quả đọc file khi chạm `MaxTurnsReached` + Lặp vô ích các ca timeout 900s
- **Mã nguồn**:
  - Trong `src/orchestrator/pipeline.ts:666-678` và `src/agents/claude-cli.ts:202-238`: khi Claude mở file bằng `Read/Grep/Glob` và chạm trần `ARCH_MAX_TURNS = 8` (`error_max_turns`), `claude-cli.ts` ném `MaxTurnsReached` mà **không giữ lại nội dung các file/kết quả tool Claude vừa đọc**, rồi `pipeline.ts:672` gọi lại Claude với `tools: ""` trên **`archContext` ban đầu** — tức là 8 lượt đọc vừa chạy trở nên hoàn toàn vô nghĩa, Claude buộc phải đoán mò phần code chưa có trong `archContext`!
  - Khi lời gọi thứ hai (hoặc vòng sửa diff với prompt > 100 KB) bị `claude CLI timed out after 900s`, `scheduler.ts:1960` tự động retry nguyên xi cả stage `architecture` thêm 2 lần nữa (lại nén bằng Gemini, lại chạy 8 turns đọc rồi vứt đi, lại treo 900s).
- **Bằng chứng log**: Trong `data/calls/1796471948170-acafa9-e1-s2-r-v-s-a-l-i-b-o-m-t-a-e-trong-m-ng.jsonl`, chuỗi `#4 → #18` lặp lại đúng kịch bản trên **5 lần liên tiếp** (`62s + 1293s`, `111s + 901s`, `99s + 901s`, `77s + 901s`, `45s + 901s`), tiêu tốn hơn **90 phút** không thu được một chữ đặc tả nào!

#### H6. `applyArchitectureRevision` gãy chỉ vì Claude đếm lệch số dòng trong hunk header unified diff
- **Mã nguồn**: `src/orchestrator/archRevision.ts:31` truyền thẳng chuỗi diff của Claude vào `applyPatch(current, trimmed, { fuzzFactor: 4 })`. Thư viện `diff` kiểm tra cứng con số `count` trong `@@ -oldStart,oldCount +newStart,newCount @@`; chỉ cần LLM đếm nhầm 1 dòng là `applyPatch` ném `Added line count did not match for hunk at line X`, buộc `pipeline.ts:713` phải gọi lại Claude viết lại **toàn bộ** bản thiết kế dài hàng chục KB từ đầu.
- **Bằng chứng log**: Xảy ra trực tiếp ở `cf5b88` (`07:20:35`: `Added line count did not match for hunk at line 3`) và `95e5d3` (`14:52:04`: `Added line count did not match for hunk at line 10`).

#### H7. `specProblem` cho lọt đặc tả "bị chặn / giữ chỗ" sang vòng lặp phản biện vô tận
- **Mã nguồn**: `src/orchestrator/pipeline.ts:309-324` chỉ chặn đặc tả `< 200` ký tự hoặc thiếu dòng `FILES:`. Khi thiếu đầu vào thật, Claude viết đặc tả dài nhưng để `FILES:` rỗng/giả hoặc ghi rõ `"Muse: do not start yet"`, `"BLOCKED"`, còn ô giữ chỗ `[SPEC]` / `[S1]…[S4]`. `specProblem` vẫn cho qua, đẩy sang `architecture_review` để Gemini từ chối hết vòng này tới vòng khác (trần mặc định `maxArchitectureRounds = 20`!).
- **Bằng chứng log**: `95e5d3` bị cuốn vào vòng xoáy **67 dòng lịch sử** (CEO bấm thử lại thiết kế 3 đợt vẫn lặp y hệt lý do); `c70564` lặp 4 vòng và `d7c5bb` lặp 2 vòng vì `Muse: do not start yet` và `FILES:` trống.

---

### 3.3. Tầng Viết code (`implementation` — `applyFiles.ts`, `projectFiles.ts`, `muse.ts`)

#### H8. Hỏng đường dẫn `__main__.py` → `**main**.py` và vỡ code fence lồng nhau trong file `.md`
- **Mã nguồn**:
  - `PROMPTS.implementation` (`src/orchestrator/pipeline.ts:225`) hướng dẫn viết `FILE: relative/path/to/file.ext` **không bọc backtick**. Trên giao diện web của Muse, dòng này nằm ngoài code block nên trình dựng/sao chép Markdown biến cặp dấu gạch dưới kép `__init__`, `__main__` thành in đậm `**init**`, `**main**`. `fileAllowed` (`pipeline.ts:544`) từ chối toàn bộ lượt viết code!
  - Với file `.md` có chứa ví dụ ```` ```bash ```` bên trong (như `README.md`), Muse thường mở khối ngoài bằng 3 backtick (hoặc quên mở khối ngoài), làm `parseFileBlocks` (`src/apply/applyFiles.ts:47-86`) đóng khối ngay tại ví dụ đầu tiên hoặc đánh dấu `fenced: false`.
  - Khi Muse dùng công cụ nội bộ trên web và dừng ở tin nhắn trung gian (`"The write tool needs a prior read..."` ở `acafa9` sau 1.474 giây), hệ thống mất đứt 1/3 ngân sách `implementationAttempts`.
- **Bằng chứng log**:
  - Lỗi `**init**.py` / `**main**.py` lặp lại ở **3 task**: `cddba7`, `5da2ed`, `89c9ce`.
  - Ở `926e46` (`Viết README.md tiếng Việt`), lượt #1 bị từ chối vì `README.md` có 10 khối ```` ```bash/json ```` bên trong; sang lượt #2, để lọt qua bộ lọc, Muse đã **xoá sạch toàn bộ định dạng code fence bên trong `README.md`**!

#### H9. Bắt buộc ghi lại nguyên file (`full-file rewrite`) kết hợp cắt cụt file (`truncated`) không thể mở rộng cho dự án lớn
- **Mã nguồn**: `src/orchestrator/projectFiles.ts:14-16, 68-71` cắt các file vượt `PER_FILE_CHARS` (60.000 ký tự) hoặc khi tổng vượt `TOTAL_CHARS` (200.000 ký tự) và gắn cờ `truncated: true`. Thế nhưng `PROMPTS.implementation` (`pipeline.ts:226`) lại **cấm dùng diff, bắt buộc Muse trả về toàn bộ nội dung file từ đầu đến cuối**!
- **Bằng chứng log & Hệ quả**:
  - Ở `045947` (`ap11`), file test cũ bị cắt ở giới hạn ký tự → Muse tự dựng lại phần đuôi theo trí nhớ → mất các test khoá bảo mật → bị Claude bác bỏ (`"The protected test files were reconstructed, not edited"`), đồng thời prompt phình lên **189 KB** làm Muse **timeout 3.000s (50 phút) hai lần liên tiếp**!
  - Với dự án lớn (file 800–2.000 dòng, chỉ cần sửa 15 dòng ở 1 hàm), bắt Muse chép lại nguyên văn hàng nghìn dòng qua trình duyệt vừa tốn 15–40 phút mỗi lượt, vừa tăng xác suất rơi rớt logic cũ, vừa làm nghẽn `implementationDiff` (trần 60 KB ở `contextPruning.ts:6`).

---

### 3.4. Tầng Kiểm chứng, Quản lý Git & Thẩm định (`verification`, `contextPruning.ts`, `gitProject.ts`)

#### H10. "Mù bằng chứng" ở bước Review (nhất là Task Tích hợp Epic) do `condenseVerificationLog` và `pruneContext`
- **Mã nguồn**:
  1. `src/orchestrator/contextPruning.ts:147-180`: `condenseVerificationLog(log, ctx.implementationFiles ?? [])` chỉ giữ các dòng có tên **file do chính lượt này ghi** (`ctx.implementationFiles`). Với **Task Nghiệm thu & Tích hợp của Trưởng nhóm** (`AG-05`, `AG-11`, `AG-08`, `AG-12`), task chỉ ghi 1 file test tích hợp mới, trong khi tiêu chí nghiệm thu của Epic yêu cầu chứng minh toàn bộ module và file test của các subtask con đều chạy xanh và không vi phạm phạm vi file. Toàn bộ các dòng chứng minh đó bị `condenseVerificationLog` xoá thành `… (475 line(s) omitted)`!
  2. Khi một test trong `unittest -v` in cảnh báo ra stderr giữa tên test và kết quả `... ok`, dòng tên test chứa tên module nên được giữ, còn dòng `... ok` ở dưới bị cắt mất!
  3. `pruneContext("review_claude")` (`contextPruning.ts:110-120`) **cắt bỏ hoàn toàn `upstream`, `ideaBrief` và `sharedBrief`**, khiến Claude ở bước chốt cuối không biết các subtask con trước đó đã bàn giao những file nào.
  4. Bước `verification` (`pipeline.ts:754-818`) không tự động ghi nhận bảng tóm tắt bằng chứng khách quan của orchestrator (trạng thái `git status`, danh sách file thay đổi trong epic, thống kê số test chạy/skip theo từng file test mục tiêu).
- **Bằng chứng log**: Task `cf5b88` (`AG-08`, Goal 4 ngày 06/12) có code đúng ngay từ lượt 2, nhưng bị Claude từ chối **6 vòng liên tiếp + 1 vòng `autoRecovery`** (*"The code is fine; the evidence is missing"*), tiêu tốn 37 runs và 3,22 MB log, cho tới khi con người phải nối tay 4 lệnh `echo EVIDENCE...` vào `verifyCommands` mới được duyệt ngay lập tức! Cùng lỗi này từng làm 2 task tích hợp của dự án FootPredict (`ybma`, `m8ym`) bị từ chối **12 lần mỗi task**.

#### H11. Dương tính giả khi Test bị `skipped` (`OK (skipped=N)`) và Cảnh báo giả `verify_coverage` cho file tài liệu
- **Mã nguồn**:
  - `src/verify/runner.ts:131-136` chỉ xét `r.code !== 0`. Khi test viết `@unittest.skipIf(not os.path.exists(...))` (hoặc `test.skip`), lệnh trả mã `0` dù **0 test thực chất của tiêu chí nghiệm thu được chạy**.
  - Ngược lại, `coversWrittenFiles()` (`src/orchestrator/pipeline.ts:627-636, 807-814`) đòi log của `verifyCommands` phải xuất hiện tên file vừa ghi ngay cả khi task **chỉ ghi file tài liệu `.md`** (`README.md`), sinh cảnh báo đỏ giả `verify_coverage` chặn `autoApprove`.
- **Bằng chứng log**: **28/55 task** có `skipped=N`; `0f99b9` và `cddba7` lọt qua `verification` dù test chính bị `skipped`, rồi bị Claude bác bỏ ở bước review. `926e46` (`README.md`) bị gắn cảnh báo đỏ `verify_coverage` dù hoàn toàn hợp lệ.

#### H12. Rò rỉ file chưa duyệt vào thư mục dự án thật (`Dirty Working Tree Leak`) & Lỗi `reset()` bỏ sót tiến trình đang chạy
- **Mã nguồn**:
  - `src/orchestrator/pipeline.ts:819-821` chép đè file từ shadow workspace vào **thư mục dự án thật (`verify.cwd`) ngay khi `verification` pass** — tức là **trước khi** `review_gemini`, `review_claude` và `checkpoint_final` duyệt!
  - Trong khi đó, `recordInGit(task, false)` (`discardTaskFiles`) **chỉ** được gọi khi CEO bấm Reject/Revise ở `checkpoint_final` (`scheduler.ts:607, 2101`). Nếu task bị Reviewer từ chối tới hết ngân sách (`stage = "rejected"` hoặc quay về `architecture` qua `autoRecovery`), hoặc khi CEO bấm `reset()`, **các file chưa được duyệt nằm chết luôn trong thư mục dự án thật**! Hơn nữa, mọi task chạy song song ngay thời điểm đó khi gọi `prepareShadow()` sẽ `rsync` luôn cả code chưa được duyệt của task kia vào không gian kiểm thử của mình!
  - `reset()` (`src/orchestrator/scheduler.ts:1310-1330`) chỉ gán `w.cancelled = true` mà **quên gọi `for (const c of this.controllers.values()) c.abort()`** (khác với `stop()` ở dòng 527 và `close()` ở dòng 499), khiến các cuộc gọi Claude/Muse đang chạy dở vẫn tiếp tục đốt tài nguyên hàng chục phút sau khi đã Đặt lại!
- **Bằng chứng log**: Sau khi huỷ `ap11`, task `045947` (`stage: rejected`) để lại nguyên **8 file sửa + 3 file mới** chưa commit trong `/Users/phungha/AI-agent/trend-radar`, và 8 task khác của `ap11` nằm treo ở `stage: architecture`/`implementation` trong `data/tasks/`.

---

### 3.5. Trí nhớ Dự án nhiều Pha, Vai trò/Bài học & Quan sát Hệ thống

#### H13. Đứt gãy ngữ cảnh giữa nhiều Goal nối tiếp ("Project Memory") & Phân tầng model của `AG-08`
- **Mã nguồn & Thực tế**:
  - Giới hạn `PLAN_MAX_EPICS = 3, PLAN_MAX_SUBTASKS = 8` buộc mọi dự án vừa và lớn phải chia thành nhiều Goal nối tiếp (như Trend-Radar chia 4 Goal). Tuy nhiên giữa các Goal không có **Sổ cái Kiến trúc Dự án (`PROJECT_LEDGER` tự động)** ghi lại: cây module hiện tại, chữ ký hàm/CLI công khai, hợp đồng dữ liệu và các bất biến mà bộ test hiện hữu đang khoá (ví dụ cấm mạng, cấm `sleep >= 1s`, whitelist import, bảo toàn byte của `fixtures/`). Ở Goal 4, chủ repo phải tự khảo sát bằng tay rồi chép 30 dòng "LUẬT CHUNG" vào prompt!
  - Trong `src/org/roles.ts:72`, `AG-08` (AI QA Lead — trưởng khối Chất lượng, người nắm "Definition of Done" và làm các task nghiệm thu tích hợp khó nhất như `cf5b88`) đang đặt `modelTier: "standard"`, trong khi `AG-05`, `AG-11`, `AG-15` đều là `"strong"`.

#### H14. Gán sai địa chỉ Bài học (`lessons.ts`) & Thiếu siêu dữ liệu trong `callLogStore`
- **Mã nguồn**:
  - `src/org/lessons.ts:149-177` gán mọi bài học vào `task.slotId`, kể cả khi lỗi đến từ giới hạn của orchestrator (ví dụ bài học `e37b9c4b` ở `lessons.json:312` dạy `AG-08` *"hãy đính kèm log nguyên văn không bị cắt"*, điều mà nhân sự AI không thể làm vì `condenseVerificationLog` nằm trong code TypeScript của orchestrator!).
  - `data/calls/*.jsonl` (`src/store/callLogStore.ts` & `src/agents/limited.ts`) chỉ lưu `{ taskId, engine, startedAt, endedAt, waitMs, prompt, output }`, thiếu hẳn `stage`, `slotId`, `model`, `ok` và trường `error` tách riêng khi call ném ngoại lệ (`MaxTurnsReached`, `timed out`), gây khó khăn khi đo điểm nghẽn theo từng bước.

---

## 4. Lộ trình Đề xuất Nâng cấp Hệ thống "Công ty AI" (Ưu tiên P0 → P3)

Lộ trình được chia thành **4 giai đoạn độc lập**, sắp xếp theo mức độ tác động trực tiếp đến **độ chính xác** và **độ tin cậy vận hành** trước khi bước vào dự án mới khó hơn.

```mermaid
flowchart LR
  P0["P0: Vá lỗi nghiêm trọng, Cô lập Git sạch & Bằng chứng Review"] --> P1["P1: Khảo sát sâu cho Planner, Cổng Input & Chống xung đột file"]
  P1 --> P2["P2: Sửa file theo khối SEARCH/REPLACE, Vá Diff & Chống treo AI"]
  P2 --> P3["P3: Sổ cái Kiến trúc liên Goal, Kiểm chứng chặt & Quan sát Log"]
```

---

### Giai đoạn P0 — Vá các Lỗi Nghiêm trọng, Chống Ô nhiễm Dự án thật & Giải quyết triệt để "Mù Bằng chứng Review"

**Mục tiêu**: Chấm dứt ngay 4 nguyên nhân gây thất thoát lớn nhất trong Trend-Radar: (1) lỗi `NaN` mất playbook AG-01, (2) từ chối oan 6–12 vòng ở các task tích hợp vì thiếu bằng chứng log, (3) rò rỉ file chưa duyệt vào thư mục dự án thật và `reset()` sót tiến trình, (4) lỗi `**main**.py` / vỡ fence `README.md`.

#### P0.1. Sửa lỗi `+ +` (`NaN`) trong `planReviewPrompt` (`src/orchestrator/planner.ts`)
- Tại `src/orchestrator/planner.ts:313-315`, sửa biểu thức nối chuỗi (hoặc dùng lại hàm `withRole(basePrompt, guidance)` của `pipeline.ts`) để chèn đúng `guidance` (kèm xuống dòng tách bạch) ngay trước `VERDICT_INSTRUCTION`, không bao giờ sinh `NaN` hoặc `0`.
- Bổ sung unit test trong `test/planner.test.ts`: gọi `draftAndReviewPlan` với `reviewGuidance` mẫu và khẳng định prompt gửi tới Gemini chứa nguyên văn `reviewGuidance`, không chứa `"NaN"`, vẫn bắt đầu bằng `"REVIEW:"` và kết thúc bằng `VERDICT_INSTRUCTION`.

#### P0.2. Khắc phục triệt để "Mù Bằng chứng" ở bước Review (`pipeline.ts`, `contextPruning.ts`)
- **Tự động thu thập Khối Bằng chứng Hệ thống (`== Orchestrator evidence summary ==`) ở cuối `verification` (`src/orchestrator/pipeline.ts`)**:
  - Ngay trong `runCwd` (shadow workspace sau khi chạy xong `verify.commands`), orchestrator tự động tổng hợp và nối vào cuối `result.log` một mục ngắn gọn `< 1.500` ký tự (không thể bị `condenseVerificationLog` cắt bỏ vì bắt đầu bằng `== `):
    1. Danh sách file thực tế khác với HEAD của repo dự án (`git status --short` hoặc đối chiếu danh sách file thay đổi + danh sách file từ `task.context.upstream`).
    2. Bảng tóm tắt số lượng test chạy / pass / skip / expectedFailure trích từ output thực tế, **tách riêng theo từng file test** nằm trong `implementationFiles` **và** các file test trong `upstream` handoffs (đối với task tích hợp Epic).
- **Sửa `condenseVerificationLog` & `pruneContext` (`src/orchestrator/contextPruning.ts`)**:
  - Truyền vào `condenseVerificationLog` cả `ctx.implementationFiles` **lẫn** danh sách file của `ctx.upstream` (`upstreamFiles = (ctx.upstream ?? []).flatMap(u => u.files)`), để khi review **Task Tích hợp Epic**, các dòng kết quả test của những module/test do subtask con tạo ra luôn được giữ lại!
  - Khi một dòng khớp `isKey(line)` trong output `unittest -v` / `pytest` nhưng chưa kết thúc bằng `ok` / `FAIL` / `SKIP` (do có cảnh báo chen giữa), tự động giữ luôn **1–2 dòng kế tiếp** cho tới dòng trạng thái kết thúc của test đó (chặn lỗi cắt ngang dòng `BombOverHttpPath` ở `cf5b88`).
  - Trong `pruneContext("review_gemini")` và `pruneContext("review_claude")`: **giữ lại `upstream` (dạng gọn: `slotId`, `title`, `files`, `acceptanceCriteria`) và `ideaBrief`** để Claude đối chiếu chính xác phạm vi của Epic và các subtask con mà không cần mở công cụ đọc đĩa.

#### P0.3. Cô lập tuyệt đối thư mục dự án thật cho tới khi được Duyệt & Sửa `reset()` (`pipeline.ts`, `scheduler.ts`)
- **Chấm dứt rò rỉ file chưa duyệt (`Dirty Working Tree Leak`)**:
  - **Phương án chuẩn, sạch nhất**: Không ghi các file của lượt thử chưa được CEO/autoApprove chốt vào `verify.cwd` khi chưa cần, **HOẶC** nếu giữ cơ chế promote sau `verification` để phục vụ chụp ảnh/kiểm tra trên đĩa thì **bắt buộc thu hồi (`recordInGit(task, false)` / `discardTaskFiles`) ngay lập tức** tại mọi đường thoát không đi tới `done`:
    1. Khi `applyReviewVerdict` từ chối và gửi task quay lại `implementation` hoặc gọi `exhaustBudget` (`rejected` / quay về `architecture`).
    2. Khi một task chuyển sang `stage = "rejected"` ở bất kỳ bước nào.
    3. Khi CEO gọi `reset()` hoặc huỷ kế hoạch: thu hồi toàn bộ file chưa commit của các task chưa `done` thuộc kế hoạch đó và đánh dấu các task đang dở (`architecture`, `implementation`, …) thành `cancelled`/`rejected` rõ ràng thay vì bỏ mồ côi trong `data/tasks/`.
- **Sửa `reset()` trong `src/orchestrator/scheduler.ts:1310-1330`**:
  - Gọi `for (const c of this.controllers.values()) c.abort();` ngay đầu `reset()` để giết tức thì mọi tiến trình `claude` CLI / `muse` / `verification` đang chạy.
  - Nếu kế hoạch đang `approved` có các task chưa `done`, đóng sạch các `StageRun` đang mở (`outcome: "cancelled"`).

#### P0.4. Khử lỗi Markdown trên đường dẫn `__init__.py`/`__main__.py` và bảo vệ code fence trong file `.md` (`applyFiles.ts`, `pipeline.ts`)
- Trong `PROMPTS.implementation` (`src/orchestrator/pipeline.ts:225`):
  - Đổi mẫu khai báo file sang bọc backtick: `` FILE: `relative/path/to/file.ext` `` (CommonMark không bao giờ biến `__main__` bên trong backtick thành `**main**`), và nhắc rõ: với file `.md` có chứa khối ```` ``` ````, bắt buộc mở/đóng khối ngoài bằng ```` ````` ```` (5 dấu backtick) hoặc `~~~~`.
- Trong `parseFileBlocks()` (`src/apply/applyFiles.ts`):
  - Chuẩn hoá đường dẫn trên dòng `FILE:` / `DELETE:`: nếu đường dẫn chứa mảnh `**name**` (ví dụ `trendradar/**main**.py`, `pkg/**init**.py`), tự động khôi phục về `__name__` (`trendradar/__main__.py`, `pkg/__init__.py`) trước khi kiểm tra `fileAllowed` (vì ký tự `*` không bao giờ là tên file thực lệ trong source code).
  - Xử lý thông minh khối lồng nhau cho file `.md` / `.markdown`: khi `current.path` kết thúc bằng `.md`/`.mdx` và mở bằng fence 3 backtick ```` ``` ````, chỉ đóng khối ngoài tại dòng ```` ``` ```` đứng ngay trước `FILE:` / `DELETE:` tiếp theo hoặc dòng ` ``` ` cuối cùng của khối nếu bên trong có fence mở kèm ngôn ngữ (```` ```bash ````), tránh cắt cụt hoặc ép Muse phải xoá code sample trong `README.md`.

**Tiêu chí nghiệm thu P0**:
- `planReviewPrompt` không còn `"NaN"`, chèn đầy đủ playbook `AG-01`.
- Giả lập task tích hợp Epic (như `cf5b88`) chỉ ghi 1 file test tích hợp trong khi 4 file test của `upstream` chạy cùng `unittest discover`: `reviewLog` gửi cho `review_claude` có đầy đủ số test từng module của cả 5 file + trạng thái git, không bị cắt mất dòng `... ok` sau stderr.
- Task vượt qua `verification` nhưng bị `review_claude` reject tới `rejected` → thư mục dự án thật `git status --porcelain` sạch hoàn toàn, không còn sót file rác.
- `reset()` abort ngay lập tức `AbortSignal` của mọi worker đang chạy.
- `parseFileBlocks` đọc đúng `FILE: trendradar/**main**.py` thành `trendradar/__main__.py` và đọc trọn vẹn `README.md` có chứa nhiều khối ```` ```bash ```` bên trong.

---

### Giai đoạn P1 — Nâng cấp Trí thông minh Lập kế hoạch (`Planner`), Cổng Đầu vào Bắt buộc & Chống Xung đột File

**Mục tiêu**: Giúp AG-01 lập kế hoạch chính xác ngay từ đầu cho dự án lớn/đang có sẵn code, chặn từ cửa mọi kế hoạch thiếu đầu vào hoặc đè lên cây thư mục bẩn, và loại bỏ xung đột ghi đè giữa các subtask song song.

#### P1.1. Mở rộng `surveyProject` thành "Khảo sát Hợp đồng & Bất biến Dự án" (`src/verify/survey.ts`)
- Khi thư mục dự án đã có file, bên cạnh danh sách đường dẫn và kiểm tra cú pháp hiện tại, `surveyProject()` trích xuất thêm bản tóm tắt cấu trúc gọn (`<= 12.000` ký tự tổng cộng) đính kèm cho `buildPlanPrompt`:
  1. **Hợp đồng gốc**: Đọc tiêu đề các mục và đoạn đầu/schema chính của `SPEC.md`, `ARCHITECTURE.md`, hoặc `README.md` nếu có trong gốc dự án (tối đa `5.000` ký tự), cộng với thông tin runtime/dependencies từ `package.json` / `pyproject.toml` / `Cargo.toml` / `Package.swift`.
  2. **Bề mặt API / CLI hiện có**: Liệt kê nhanh các entrypoints / CLI subcommands / exported symbols chính của các module mã nguồn (bằng quét regex/AST nhẹ, ví dụ tên hàm `def ...` / `class ...` / `export function ...` cấp cao nhất).
  3. **Chốt chặn của bộ test hiện có (`Test Invariants`)**: Liệt kê danh sách file test và phát hiện các chốt kiểm tra toàn cục (ví dụ test quét AST/import, cấm mạng/sleep, khoá mã thoát hoặc bảo toàn checksum thư mục `fixtures/`/`config/`) để Planner **không bao giờ sinh subtask mâu thuẫn với test khoá sẵn** (như sự cố `045947` ở `ap11`).
  4. **Trạng thái Git hiện tại**: Nếu `git status --porcelain` có file sửa dở chưa commit, báo rõ danh sách file bẩn ngay trong `projectDirWarnings(dir)`.

#### P1.2. Khai báo & Chặn cứng Đầu vào Bắt buộc (`requiredInputs`) + Chặn Duyệt trên Git Bẩn (`planner.ts`, `scheduler.ts`)
- Hiện thực hoá trọn vẹn mục #2 đang chờ trong `PLAN.md`:
  - Mở rộng JSON schema của `WorkPlan` (`planner.ts`): thêm trường tuỳ chọn `requiredInputs?: { path: string; reason: string; kind: "file" | "dir" | "env" }[]` ở cấp Plan (và/hoặc Subtask) cho những tài nguyên **do con người cung cấp** mà nhân sự AI không được tự bịa (`SPEC.md`, `fixtures/`, cấu hình thật, biến môi trường bắt buộc).
  - Trong `projectDirWarnings` và `decidePlanNow` (`scheduler.ts:1112`):
    - Kiểm tra thật trên đĩa mọi mục `kind: "file" | "dir"` trong `requiredInputs`: nếu thiếu (hoặc thư mục `fixtures/` trống), **chặn cứng `decidePlan(planId, true)` bằng `UserError` tiếng Việt rõ ràng** liệt kê từng file/thư mục CEO cần bổ sung trước khi duyệt (có tuỳ chọn `allowMissingInputs?: boolean` chỉ khi CEO chủ động xác nhận bỏ qua).
    - Nếu thư mục dự án là git repo và đang có thay đổi chưa commit (`dirty files`), hiển thị cảnh báo đỏ rõ ràng trên hộp duyệt kế hoạch (kèm nút "Khôi phục về commit cuối (`git checkout` / dọn file lẻ)" hoặc "Commit làm mốc baseline mới" trước khi chạy kế hoạch mới).
- Cứng hoá tên repo trong `createRepo` (`src/verify/gitProject.ts:209`): đảm bảo tên sinh ra có ít nhất 3 ký tự chữ/số có nghĩa, không bắt đầu/kết thúc bằng dấu gạch ngang (không bao giờ tạo repo kiểu `4-`).

#### P1.3. Khai báo `targetFiles` và Tự động Tuần tự hoá / Cảnh báo Xung đột Ghi chung File (`planner.ts`)
- Mở rộng `PlanSubtask` thêm trường `readFiles?: string[]` và `writeFiles?: string[]` (bắt buộc trong prompt của `AG-01` khi dự án đã có sẵn code, khuyến khích cho dự án mới):
  1. **Tự động nạp đúng file cho bước sau**: `createPlannedTask` lưu `readFiles` / `writeFiles` vào mô tả/metadata của task → `collectProjectFiles` (`projectFiles.ts`) luôn đính kèm chính xác các file này mà không đòi người dùng phải tự chép tay dòng `"Đọc: ... / Ghi: ..."` vào prompt Goal như ở `qfsm`!
  2. **Kiểm tra giới hạn độ phức tạp mỗi subtask**: Nếu một subtask khai báo `readFiles.length > 10` hoặc `writeFiles.length > 6`, `parsePlan` trả lỗi về cho Claude yêu cầu chia nhỏ subtask đó ngay ở bước lập kế hoạch (chặn từ trứng nước các "siêu task" làm nổ 8 turns và timeout 3.000s như `045947` và `acafa9`).
  3. **Chống ghi đè song song**: Trong `parsePlan()`, nếu hai subtask `A` và `B` không có quan hệ phụ thuộc bắc cầu trong `dependsOn` nhưng có giao nhau trên tập `writeFiles` (ví dụ cùng sửa `trendradar/__main__.py`), tự động thêm phụ thuộc nối tiếp (`B` chờ `A`) và ghi chú rõ vào `plan.notes` (hoặc yêu cầu Claude tách phần nối dây chung về task tích hợp của Trưởng nhóm).

**Tiêu chí nghiệm thu P1**:
- Giao Goal sửa dự án có sẵn `SPEC.md` và `tests/`: prompt lập kế hoạch nhận được tóm tắt `SPEC.md`, danh sách module và cảnh báo test khoá sẵn.
- Kế hoạch khai báo `requiredInputs: [{ path: "fixtures", kind: "dir", ... }]` khi thư mục `fixtures` chưa có → bấm Duyệt trả HTTP 400 báo rõ file thiếu.
- Hai subtask song song cùng khai báo `writeFiles: ["trendradar/__main__.py"]` được tự động xếp nối tiếp (không chạy chồng lên nhau).

---

### Giai đoạn P2 — Nâng cấp Cơ chế Sửa Mã chính xác (`SEARCH/REPLACE`), Vá Diff Kiến trúc & Chống Treo AI

**Mục tiêu**: Đảm bảo khi chạy trên dự án lớn (file hàng nghìn dòng, nhiều vòng phản biện sâu), AI sửa đúng từng dòng cần sửa mà không làm rơi code cũ, không cháy timeout vô ích và không lặp vòng vô tận.

#### P2.1. Hỗ trợ chế độ sửa file theo khối `PATCH:` (`SEARCH/REPLACE`) bên cạnh `FILE:` & Bảo vệ file bị `truncated` (`applyFiles.ts`, `pipeline.ts`, `projectFiles.ts`)
- **Vấn đề giải quyết**: Thay thế nguyên file (`FILE:`) rất tốt cho file mới hoặc file nhỏ (`< 250` dòng), nhưng cực kỳ nguy hiểm và chậm chạp với file lớn đã tồn tại hoặc file bị cắt `truncated`.
- **Thiết kế**:
  1. Bổ sung cú pháp `PATCH: \`relative/path/to/existing.ext\`` trong `applyFiles.ts` (hoặc `applyPatches.ts`), bên trong code fence chứa một hoặc nhiều cặp khối:
     ```text
     <<<<<<< SEARCH
     exact existing lines
     =======
     replacement lines
     >>>>>>> REPLACE
     ```
  2. Quy tắc áp dụng an toàn tuyệt đối:
     - Đọc nội dung hiện tại của file trên đĩa (hoặc bản trong shadow workspace), đối khớp chính xác từng khối `SEARCH` (hỗ trợ chuẩn hoá `\r\n` ↔ `\n`; nếu `SEARCH` xuất hiện `0` lần hoặc `> 1` lần mơ hồ thì báo lỗi rõ dòng/khối nào không khớp trong `failAttempt` kèm trích đoạn thật quanh vùng đó để Muse sửa ngay ở lượt sau).
     - Sau khi áp dụng tất cả khối `PATCH`, kết quả vẫn đi qua toàn bộ chuỗi kiểm tra `checkFiles` (cú pháp AST/JSON/YAML/Swift/JS) và kiểm tra trong shadow workspace như `FILE:` bình thường!
  3. **Chốt bảo vệ cứng đối với file `truncated`**: Nếu một file trên đĩa vượt giới hạn đính kèm (`truncated: true`), **cấm hoàn toàn việc ghi đè bằng `FILE:` nguyên khối** (`applyImplementation` từ chối ngay với thông báo yêu cầu dùng `PATCH:` trên phần cần sửa, đồng thời `collectProjectFiles` cho phép trích theo cửa sổ quanh hàm/lớp được nhắc trong `architectureSpec`). Nhờ vậy, lỗi *"Muse dựng lại phần đuôi file test theo trí nhớ"* (`045947`) bị loại bỏ 100%!

#### P2.2. Tự động sửa số dòng Hunk Header trước khi vá Diff Kiến trúc (`src/orchestrator/archRevision.ts`)
- Trong `applyArchitectureRevision(current, claudeReply)`:
  - Trước khi gọi `applyPatch(current, normalizedDiff, { fuzzFactor: 4 })`, viết hàm `normalizeUnifiedDiffHunks(diffText)` duyệt qua từng hunk `@@ -oldStart,oldCount +newStart,newCount @@`: đếm lại chính xác số dòng thực tế thuộc cũ (`' '` + `'-'`) và thuộc mới (`' '` + `'+'`) trong thân hunk đó rồi ghi lại header chuẩn xác.
  - Khắc phục dứt điểm lỗi `Added line count did not match for hunk at line X`, tiết kiệm hàng loạt lượt gọi lại toàn bộ đặc tả.

#### P2.3. Giữ lại Nội dung File đã đọc khi chạm `MaxTurnsReached` & Cắt vòng lặp Timeout vô ích (`claude-cli.ts`, `pipeline.ts`, `scheduler.ts`)
- **Thu hoạch ngữ cảnh từ các turn đã chạy khi `MaxTurnsReached` (`src/agents/claude-cli.ts` & `streamParsers.ts`)**:
  - Trong luồng `--output-format stream-json --verbose`, `claude` CLI phát đầy đủ các event `tool_use` (`Read`, `Grep`, `Glob`) và `tool_result` trước khi kết thúc bằng `subtype: "error_max_turns"`.
  - Khi ném `MaxTurnsReached`, đính kèm thuộc tính `openedFiles: { tool: string; summary: string }[]` (tối đa `40.000` ký tự kết quả `Read`/`Grep` chưa có trong `archContext`) vào đối tượng lỗi `MaxTurnsReached`.
  - Ở `sendArch` (`src/orchestrator/pipeline.ts:669-676`), nối phần `openedFiles` vừa thu được vào ngữ cảnh của lời gọi fallback không công cụ! Claude sẽ viết xong đặc tả ngay lập tức từ chính các file nó vừa mở thay vì mù thông tin.
- **Chống đốt tài nguyên khi Timeout lặp lại (`src/orchestrator/scheduler.ts:1960`)**:
  - Phân biệt lỗi mạng tạm thời (`ECONNRESET`, `502/503`, crash tiến trình nhanh `< 30s`) với lỗi **quá tải thời gian thực thi** (`timed out after 900s` hoặc `MUSE_TIMEOUT_SEC`). Khi một stage đã chạy hết toàn bộ ngưỡng timeout lớn (`>= 900s`), chỉ retry tối đa **1 lần** (thay vì `stageErrorRetries = 2` tức 3 lần × 15–50 phút = mất hàng giờ vô ích cho một prompt quá nặng như ở `acafa9` và `045947`), sau đó tạm dừng báo CEO kèm chẩn đoán rõ kích thước prompt (`promptKB`) để chia nhỏ hoặc điều chỉnh.
- **Chặn ngay Đặc tả "Bị chặn / Giữ chỗ" trong `specProblem` (`src/orchestrator/pipeline.ts:309-324`)**:
  - Phát hiện sớm các dấu hiệu spec bị chặn đầu vào: `FILES:` là `(none)` / `none` / `N/A` / trống, hoặc chứa cờ tường minh `STATUS: BLOCKED` / `Muse: do not start yet`. Khi gặp trạng thái này (do thiếu đầu vào thật trên đĩa), chuyển task sang trạng thái tạm dừng cần CEO can thiệp (`lastError` với thông điệp tiếng Việt nêu rõ blocker) thay vì đẩy qua lại 20 vòng giữa Claude và Gemini (`95e5d3`).
  - Hạ trần mặc định `MAX_ARCHITECTURE_ROUNDS` từ `20` xuống `6` (trong thực tế mọi task tốt ở Trend-Radar đều chốt thiết kế trong 1–3 vòng; quá 6 vòng chắc chắn đang có mâu thuẫn đề bài hoặc thiếu đầu vào).

#### P2.4. Xử lý thông minh phản hồi rỗng / trung gian của Muse (`muse.ts`, `pipeline.ts`)
- Nếu phản hồi của Muse rất ngắn (`< 400` ký tự), không có `FILE:` / `PATCH:` / `DELETE:` nhưng có mẫu câu dẫn công cụ nội bộ (ví dụ `"Let me read..."`, `"The write tool needs..."`), thực hiện 1 lời nhắc nối tiếp ngắn trong cùng phiên hoặc retry tầng agent để lấy câu trả lời cuối có code block, không trừ oan 1 lượt vào `implementationAttempts` (vốn chỉ có 3 lượt).

**Tiêu chí nghiệm thu P2**:
- Unit test `applyPatches`: sửa chính xác 1 hàm giữa file 1.000 dòng; báo lỗi rõ khi khối `SEARCH` không khớp hoặc khớp 2 chỗ; từ chối `FILE:` nguyên khối trên file `truncated: true`.
- Unit test `normalizeUnifiedDiffHunks`: vá thành công các bản diff của `cf5b88` và `95e5d3` vốn từng lỗi `Added line count did not match`.
- Unit test `MaxTurnsReached`: lời gọi fallback nhận được nội dung `tool_result` đã đọc ở lượt trước.
- Spec có `Muse: do not start yet` hoặc `FILES: none` bị chặn ngay, không chạy lặp 20 vòng `architecture_review`.

---

### Giai đoạn P3 — Sổ cái Kiến trúc liên Goal (`Project Ledger`), Kiểm chứng Chặt cho Dự án Độ chính xác cao & Quan sát Log

**Mục tiêu**: Nâng tầm Công ty AI để chạy mượt các dự án lớn kéo dài nhiều Goal nối tiếp với độ chính xác nghiêm ngặt (không lọt test `skipped`, đúng tầng model cho QA Lead, bài học đúng vai trò, đo lường đầy đủ từng bước).

#### P3.1. Sổ cái Kiến trúc Dự án tự động giữa các Goal (`src/orchestrator/projectMemory.ts`)
- Khi một kế hoạch (`WorkPlanRecord`) hoàn tất toàn bộ task (`done`) hoặc mỗi khi một Epic hoàn tất và commit vào git:
  - Hệ thống tự động cập nhật một file trạng thái gọn tại `data/project-ledgers/<hash-thư-mục>.json` (không làm bẩn thư mục mã nguồn của người dùng), lưu:
    1. Lịch sử các Goal đã hoàn thành trên thư mục này + danh sách file đã tạo/sửa của từng Epic.
    2. Các quy ước/bất biến kỹ thuật phát hiện được từ dự án (phiên bản ngôn ngữ, lệnh kiểm tra chuẩn, các chốt kiểm tra bảo mật/kiến trúc đang áp dụng).
  - Khi tạo Goal tiếp theo trên cùng `project.dir` (ví dụ Goal 2, 3, 4), `projectSurvey()` tự động đính kèm bản tóm tắt Sổ cái này cho cả **Planner (`AG-01`)** lẫn bước **`architecture`** của các task mới → loại bỏ tình trạng các Goal sau quên kiến trúc hoặc phá vỡ quy ước của Goal trước.

#### P3.2. Kiểm chứng Nghiêm ngặt: Chặn Test `skipped` trá hình & Chuẩn hoá `verify_coverage` (`pipeline.ts`, `runner.ts`)
- **Phát hiện Test `skipped` che giấu tiêu chí nghiệm thu**:
  - Trong bước `verification` (`pipeline.ts`), phân tích kết quả chạy test (`OK (skipped=N)`, `N skipped`, …):
    - Nếu một file test **mới do chính task này viết** có **tất cả** test trong file đó bị `skipped` (0 test thực sự pass), đánh **FAIL `verification`** ngay tại chỗ (chặn sớm trường hợp `0f99b9` và `cddba7` trước khi tốn tiền gọi Gemini + Claude review!).
    - Nếu có một phần test bị `skipped`, ghi rõ tên các test bị `skipped` vào `== Orchestrator evidence summary ==` để Reviewer xét xem việc skip đó có hợp lệ hay đang né tiêu chí nghiệm thu.
- **Sửa cảnh báo giả `verify_coverage` cho task thuần tài liệu (`pipeline.ts:627-636`)**:
  - Trong `coversWrittenFiles(log, commands, files)`: chỉ xét độ phủ tên file trong log kiểm tra đối với các file thực thi / cấu hình / mã nguồn (`!files.every(isDocOnlyFile)` với `.md`, `.txt`, `LICENSE`, `.gitignore`). Với các file `.md`, thêm kiểm tra nhẹ trong `fileChecks.ts` / `roleChecks.ts` (không rỗng, tiêu đề hợp lệ, các khối code fence đóng mở cân bằng, đường dẫn file nội bộ được nhắc trong tài liệu thực sự tồn tại trong dự án!).

#### P3.3. Nâng `AG-08` lên `modelTier: "strong"` & Phân loại đúng đích Bài học (`roles.ts`, `lessons.ts`)
- Trong `src/org/roles.ts:72`: đổi `modelTier` của `AG-08` (AI QA Lead) từ `"standard"` lên **`"strong"`** — ngang hàng với `AG-05` (Tech Lead), `AG-11` (Data Lead) và `AG-15` (Security Engineer), vì `AG-08` giữ cổng nghiệm thu tích hợp cuối cùng cho chất lượng toàn dự án.
- Trong `src/org/lessons.ts`:
  - Mở rộng `Lesson` thêm trường `stage?: "architecture" | "implementation" | "review"` dựa trên nguồn gốc các mục trong `task.feedbackLog`.
  - Trong `buildLessonPrompt()`, dặn Claude phân biệt rõ: nếu toàn bộ phản hồi từ chối đến từ thiếu bằng chứng của môi trường/orchestrator hoặc thiếu file đầu vào từ con người (không phải lỗi thiết kế hay lỗi code của vị trí), trả về chuỗi đặc biệt `SKIP_LESSON` để `proposeLessonFrom()` bỏ qua, không sinh bài học nhiễu làm bẩn prompt các dự án sau.

#### P3.4. Làm giàu Siêu dữ liệu `callLogStore` để Hậu kiểm Tự động (`limited.ts`, `callLogStore.ts`)
- Mở rộng `SendOptions` và `CallRecord` thêm các trường nhẹ (tương thích ngược hoàn toàn với các file `.jsonl` cũ):
  - `stage?: Stage` (`plan_draft`, `plan_review`, `architecture`, `architecture_review`, `implementation`, `review_gemini`, `review_claude`, `compress`, `lesson`, `rebalance`)
  - `slotId?: string`
  - `model?: string`
  - `ok: boolean` và đảm bảo khi `agent.send()` ném lỗi (`MaxTurnsReached`, `timed out`, `AbortError`, `Muse error`), `limited.ts` vẫn ghi 1 dòng vào `callLogStore` với `ok: false` và `error: err.message` rõ ràng.

**Tiêu chí nghiệm thu P3**:
- Goal 2 chạy trên cùng thư mục với Goal 1 tự động nhận được tóm tắt Sổ cái Kiến trúc từ Goal 1.
- Task viết file test mới mà 100% test bên trong bị `@unittest.skip` bị đánh trượt ngay ở `verification`.
- Task chỉ viết `README.md` có kiểm tra tính hợp lệ liên kết/đường dẫn file trong dự án và không còn bị cảnh báo giả `verify_coverage`.
- `AG-08` định tuyến sang `CLAUDE_MODEL_STRONG` (cập nhật `test/roles.test.ts` nếu có kiểm `modelTier`).
- Mọi bản ghi mới trong `data/calls/*.jsonl` có đủ `stage`, `slotId`, `ok`, `error`.

---

## 5. Bảng Ánh xạ Sự cố Trend-Radar → Hạng mục Giải quyết trong Lộ trình

| Sự cố thực tế đã xảy ra ở dự án Trend-Radar | Tần suất / Thiệt hại đo được | Giải quyết dứt điểm tại |
|---|---|---|
| Playbook review của `AG-01` biến thành chữ `"NaN"` trong mọi lượt review kế hoạch | 100% kế hoạch (`7/7` plans) | **P0.1** |
| Task tích hợp `cf5b88` (`AG-08`) code đúng nhưng bị từ chối 7 lần vì thiếu bằng chứng trong log | 37 runs, log 3,22 MB, phải sửa tay `verifyCommands` | **P0.2** |
| Task `045947` (`rejected`) để lại 11 file chưa commit làm bẩn thư mục dự án thật; `reset()` không giết tiến trình đang chạy | Phải dọn/commit tay trước khi chạy `qfsm` | **P0.3** |
| Đường dẫn `__init__.py` / `__main__.py` biến thành `**init**.py` / `**main**.py`; `README.md` vỡ code fence | 4 task (`cddba7`, `5da2ed`, `89c9ce`, `926e46`) | **P0.4** |
| Yêu cầu mới mâu thuẫn với test khoá sẵn (`exit 0` vs `exit 2` ở `045947`); chia subtask mở quá lớn (`acafa9`) | Huỷ cả kế hoạch `ap11` sau > 5 giờ chạy | **P1.1, P1.3** |
| Chạy kế hoạch khi thiếu `SPEC.md`, `config/sources.json`, `fixtures/`; tạo nhầm repo `4-`, `4--2` | `cddba7` (5 vòng), `0f99b9`, `i4bn` (huỷ cả plan) | **P1.2** |
| File test 26 KB bị cắt `truncated` → Muse tự dựng lại phần đuôi làm mất test cũ; Muse timeout 3.000s × 2 | > 100 phút cháy trắng ở `045947` | **P2.1** |
| Claude trả diff lệch số dòng trong hunk header `@@ ... @@` → phải gọi viết lại cả spec | `cf5b88`, `95e5d3` | **P2.2** |
| Chạm trần 8 turns đọc file rồi vứt sạch nội dung vừa đọc; lặp timeout 900s × 5 lần liên tiếp | 11 lỗi `MaxTurnsReached`, > 90 phút cháy ở `acafa9` | **P2.3** |
| Spec giữ chỗ `"Muse: do not start yet"` lặp qua lại không dừng giữa Claude và Gemini | `95e5d3` (67 dòng lịch sử), `c70564`, `d7c5bb` | **P2.3** |
| Test bị `skipped` vẫn báo `Verification passed`; `README.md` dính cảnh báo đỏ giả `verify_coverage` | 28/55 task có `skipped`; `0f99b9`, `926e46` | **P3.2** |
| Mất ngữ cảnh kiến trúc & luật bất biến khi chia dự án thành 4 Goal nối tiếp | Phải viết tay 30 dòng "LUẬT CHUNG" ở Goal 4 | **P3.1** |

---

## 6. Quy trình Kiểm thử & Nghiệm thu Bắt buộc cho AI Thực thi

Sau mỗi giai đoạn (`P0`, `P1`, `P2`, `P3`), AI thực thi **bắt buộc** chạy đầy đủ và vượt qua các bước kiểm tra sau:

1. **Kiểm tra kiểu tĩnh & cú pháp giao diện**:
   - `npx tsc -p . --noEmit` (phải sạch 0 lỗi).
   - Nếu có chạm tới JS giao diện công ty: `for f in src/dashboard/public/company/*.js; do node --check $f; done`.
2. **Unit test & Integration test theo từng giai đoạn**:
   - **P0**: `npx vitest run test/planner.test.ts test/pipeline.test.ts test/scheduler.test.ts test/applyFiles.test.ts test/contextPruning.test.ts` (bổ sung test hồi quy cho bug `NaN`, `condenseVerificationLog` với `upstream` + dòng stderr chen ngang, rollback git khi `rejected`/`reset`, khôi phục `**main**.py` và `README.md` lồng fence).
   - **P1**: `npx vitest run test/survey.test.ts test/planner.test.ts test/scheduler.test.ts test/gitProject.test.ts` (test khảo sát `SPEC.md`/invariants, chặn `requiredInputs` thiếu, cảnh báo git bẩn, tuần tự hoá `writeFiles` trùng nhau).
   - **P2**: `npx vitest run test/applyFiles.test.ts test/archRevision.test.ts test/claudeCli.test.ts test/pipeline.test.ts` (test `PATCH:` `SEARCH/REPLACE`, chặn `FILE:` trên file `truncated`, chuẩn hoá hunk count unified diff, giữ `openedFiles` khi `MaxTurnsReached`, chặn sớm spec `BLOCKED`).
   - **P3**: `npx vitest run test/roles.test.ts test/lessons.test.ts test/callLogStore.test.ts test/pipeline.test.ts` (test Sổ cái liên Goal, chặn file test mới bị `skipped` 100%, bỏ cảnh báo giả `verify_coverage` trên `.md`, `AG-08` `strong`, log đủ metadata).
3. **Trước khi commit**:
   - Chạy toàn bộ bộ test `npx vitest run` (lưu ý 5 test mở cổng `127.0.0.1` chạy ngoài sandbox theo hướng dẫn ở `AGENTS.md`).
   - Cập nhật ngắn gọn `docs/architecture.md` (ghi nhận `PATCH:`, `requiredInputs`, `Project Ledger`, cô lập git khi reject/reset) và cập nhật trạng thái trong `PLAN.md`.
