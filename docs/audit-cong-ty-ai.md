# Báo cáo Kiểm toán & Đề xuất Chỉnh sửa / Nâng cấp — Tab "Công ty AI"

- **Ngày kiểm toán:** 2026-12-04
- **Phạm vi:** Toàn bộ phân hệ tab **"Công ty AI"** (`/`), gồm:
  - Lõi điều phối & tổ chức: `src/orchestrator/*` (14 file), `src/org/*` (4 file), `playbooks/AG-01.md`..`AG-16.md`, `src/types.ts`, `src/config.ts`, `src/cli.ts`.
  - Tầng AI, kiểm tra thực tế, ghi file & lưu trữ: `src/agents/*`, `src/verify/*`, `src/apply/applyFiles.ts`, `src/store/*`.
  - Backend & Frontend Dashboard: `src/dashboard/server.ts`, `slots.ts`, `notify.ts`, `telegram.ts`, `auth.ts`, `public/index.html`, `public/app.js`, `public/common.js`, `public/style.css`, và tài liệu cấu hình `.env.example`, `flow-diagrams/cong-ty-ai.archify.json`.
- **Hiện trạng nền (Baseline lúc kiểm toán):**
  - `npx tsc -p . --noEmit`: sạch (0 lỗi).
  - `node --check src/dashboard/public/app.js` và `common.js`: hợp lệ.
  - Bộ test Công ty AI (33 file test trong `test/`): **266/266 đạt**.

---

## 0. Hướng dẫn cho AI tiếp nhận xử lý báo cáo này

File này được thiết kế để một AI khác đọc và thực thi trực tiếp theo từng đợt. Trước khi sửa bất kỳ dòng mã nào, AI thực thi cần tuân thủ:

1. **Đọc `AGENTS.md` và `docs/architecture.md` / `docs/dashboard-ui.md`** để giữ nguyên mọi quy ước cốt lõi:
   - Ngôn ngữ: trả lời và mọi chữ hiển thị trên UI (kể cả thông báo sinh ở server) bằng **tiếng Việt**; mã, tên biến, tên test, commit bằng **tiếng Anh**.
   - Target **ES2022** (không dùng `Array.prototype.findLast`).
   - Lỗi do đầu vào người dùng ném `UserError` (HTTP 400). Ghi JSON qua `writeFileAtomic`.
   - Playbook/vai trò luôn **nối vào cuối** prompt (`withRole`), trước `VERDICT_INSTRUCTION` (không đổi chữ mở đầu `REVIEW:`, `PLAN:`, `REBALANCE:`).
   - Không bật công cụ cho Claude ở bước `review_claude` / fallback review; không thêm đếm token, chi phí hay đọc hạn mức cho tab Công ty AI.
   - Không đổi mã vị trí cũ (`AG-01`..`AG-16`). Nếu sửa `ROLES`/`playbooks/`, đảm bảo `test/roles.test.ts` qua.
   - Giao diện tuân thủ `docs/dashboard-ui.md`: không emoji làm icon (dùng `ico()`), không glow/gradient màu/viền một bên, chữ `>= 12px`, dùng biến CSS tương phản đủ cho cả sáng/tối.
   - Chỉ commit/push khi người dùng yêu cầu.
2. **Phân tách rõ sửa lỗi (`P0`, `P1`, `P2`) và nâng cấp (`U1`..`U10`)**:
   - Các hạng mục **`P0` (Nghiêm trọng)** và **`P1` (Trung bình)** là lỗi thật, lỗ hổng bảo mật hoặc race condition đã xác minh trực tiếp trên mã nguồn — có thể thực thi tuần tự theo **Lộ trình 6 Đợt** ở Mục 5.
   - Các hạng mục **`U5`..`U10`** thay đổi trải nghiệm hoặc mở rộng tính năng — **nên xác nhận với người dùng trước khi làm** để không vi phạm quy tắc "không thêm tính năng ngoài yêu cầu".
3. **Kiểm chứng sau mỗi đợt**: chạy `npx tsc -p . --noEmit`, `node --check src/dashboard/public/app.js src/dashboard/public/common.js`, và các file `npx vitest run test/<liên-quan>.test.ts` kèm test mới cho mỗi lỗi đã sửa.

---

## 1. Nhận xét tổng quan

### Điểm mạnh hiện có
- **Kiến trúc rõ ràng, dễ kiểm thử:** Tách bạch tốt giữa máy trạng thái một task (`pipeline.ts`), điều phối đa task (`scheduler.ts`), lập kế hoạch (`planner.ts`), vai trò/playbook (`org/`), lớp gọi AI (`agents/`) và kiểm tra thực tế (`verify/`). Bộ test 266 test chạy nhanh (~6s) và bao phủ tốt các kịch bản chính.
- **Tư duy an toàn cơ bản tốt:** Đã có cô lập kiểm tra trong `data/workspaces/`, ghi file nguyên tử `writeFileAtomic`, kiểm tra cú pháp & vai trò (`fileChecks`, `roleChecks`), cổng duyệt CEO bắt buộc cho `done`, thoát HTML (`esc()`) gần như đầy đủ trên giao diện (không có `onclick` inline), và cơ chế `AgyQuotaGate` xử lý hết hạn mức `agy`.
- **Quản trị vận hành giàu tính năng:** Sơ đồ 5 khối / 16 vị trí, ngăn Playbook + Bài học đề xuất tự động, Hộp duyệt CEO, Timeline + Critical path, tab "Hội thoại AI" theo từng phân đoạn, tự tạo repo GitHub riêng từng dự án.

### Các điểm yếu trọng tâm cần xử lý
1. **Bảo mật & an toàn vận hành (5 lỗ hổng nghiêm trọng):** `runVerification` truyền toàn bộ `process.env` (chứa mọi API key/token) vào code AI chưa tin cậy và không diệt process group; Path Traversal ở `taskStore`/`planStore` lộ ra API; Symlink Traversal ở `applyFiles`/`projectFiles`/`workspace`; AppleScript injection + crash NUL byte ở `notify.ts`; DNS Rebinding vượt qua CSRF guard trên `127.0.0.1`; lệnh `verifyCommands` cấp subtask/epic do AI sinh ra không thể sửa trước khi chạy.
2. **Race condition & lỗ hổng máy trạng thái:** Thiếu khóa tuần tự theo `taskId`/`planId` gây lost-update và ghi đè giữa `decide`/`afterWorker`, `updatePlanProject`/`generatePlan`, `steer`/`runStage`, `proposeRebalance`/`applyRebalance`; `autoApprove` vượt mặt cổng duyệt (`isGated`); `applyArchitectureRevision` ghi đè toàn bộ spec bằng diff hỏng làm mất `FILES:`; `review_gemini` và `draftAndReviewPlan` nuốt `AbortError`; `AgyQuotaGate` giữ `carryChoice` vĩnh viễn; `createMusePoolAgent` có deadlock khi đồng thời bị `MuseVideoBlocked`; `createKeyPool.drop()` xóa nhầm API key hợp lệ khi chạy song song.
3. **Bền bỉ tiến trình con & tài nguyên đĩa:** `Semaphore.acquire`, `withRetry`, `runVerification` chưa nhận `AbortSignal` nên nút Dừng không ngắt được ngay; `claude.ts`/`gemini.ts`/`gitProject.ts`/`workspace.ts` thiếu timeout; `data/calls/*.jsonl` và `data/workspaces/` phình đĩa vô hạn và lưu nguyên secret vào log; `failureDigest` và `condenseVerificationLog` cắt mất kết quả `Syntax check` / `Role checks` ở cuối log.
4. **Lỗi UX/UI & quy ước giao diện:** Tab "Hội thoại AI" mất vị trí cuộn mỗi lần SSE bắn; `loadStatus()` lỗi lúc mở trang làm chết hẳn SSE; nhiều ô nhập bị mất nội dung/hỏng gõ tiếng Việt IME khi SSE re-render; đọc nhầm ô feedback khi mở Drawer/Inbox; Light Mode hỏng độ tương phản ở 3 nút duyệt/từ chối/sửa; còn sót chữ `< 12px`, `drop-shadow` glow, viền một bên ở tab Dòng chảy; thiếu focus trap/ARIA ở dialog/drawer và thiếu Mobile Pass cho tab Công ty AI.

---

## 2. Danh mục chỉnh sửa — Mức Nghiêm trọng (`P0`)

### P0-01. Rò rỉ toàn bộ `process.env` vào lệnh verify & không diệt process group khi timeout/abort
- **Vị trí:** `src/verify/runner.ts:21-49`, `src/orchestrator/pipeline.ts:730`, `src/orchestrator/scheduler.ts:1778-1790`.
- **Hiện trạng & cơ chế:**
  1. `runVerification` gọi `execAsync(command, { cwd, maxBuffer, timeout, killSignal: "SIGKILL" })` mà **không lọc `env`**. Mọi lệnh build/test (kể cả code Muse vừa viết và lệnh do AI đề xuất) đều kế thừa toàn bộ `ANTHROPIC_API_KEY`, `GEMINI_API_KEYS`, `TELEGRAM_BOT_TOKEN`, `DASHBOARD_PASSWORD`, `MUSE_PROXY_PASS`, `FACEBOOK_PAGE_TOKEN`… Nếu test in env hoặc crash log, secret chảy thẳng vào `verificationLog` → `data/tasks/*.json` và `data/calls/*.jsonl`.
  2. `exec()` chạy `/bin/sh -c` không `detached: true`; khi timeout `SIGKILL` chỉ giết shell, để lại toàn bộ tiến trình con (`xcodebuild`, `vitest`, `pytest`, dev server) chạy nền vô hạn và tiếp tục ghi vào thư mục shadow dùng chung.
  3. `runVerification` không nhận `AbortSignal` → bấm Dừng/Reset không dừng được lệnh build đang treo (giữ khóa `workspace` tới 30 phút).
- **Cách sửa đề xuất:**
  - Dùng `spawn("/bin/sh", ["-c", command], { cwd: config.cwd, env: filteredVerifyEnv(), detached: true })` (dùng chung logic `childEnv` như `src/integrations/video/env.ts`, loại toàn bộ biến secret của dashboard/AI/social/proxy; giữ lại biến hệ thống `PATH`, `HOME`, `TMPDIR`, `LANG`, `LC_*`, `DEVELOPER_DIR`, `SDKROOT`, `CI=1`…).
  - Nhận `signal?: AbortSignal` từ `pipeline.ts:730` (`opts.signal`). Khi timeout hoặc `signal` abort: `process.kill(-child.pid, "SIGTERM")`, chờ 3–5s rồi `process.kill(-child.pid, "SIGKILL")` (bọc `try/catch` cho `ESRCH`).
  - Giới hạn bộ đệm `stdout`/`stderr` (giữ đầu + đuôi nếu vượt `maxBuffer`) thay vì để phình vô hạn.
- **Kiểm chứng:** Thêm unit test vào `test/isolation.test.ts` (hoặc tạo `test/runner.test.ts`): (a) lệnh `env` trong `runVerification` không thấy `ANTHROPIC_API_KEY`/`GEMINI_API_KEY`/`DASHBOARD_PASSWORD`, (b) lệnh sinh child process nền bị diệt sạch cả process group khi timeout hoặc khi `AbortController.abort()`.

### P0-02. Path Traversal ở `taskStore.ts` và `planStore.ts` (lộ qua API HTTP)
- **Vị trí:** `src/store/taskStore.ts:22-35`, `src/store/planStore.ts:11-22`, `src/dashboard/server.ts:109, 125, 134, 139, 268-280, 354-358`.
- **Hiện trạng & cơ chế:** `saveTask`, `loadTask`, `taskExists`, `savePlan`, `loadPlan` ghép thẳng `path.join(DATA_DIR, \`${id}.json\`)` không kiểm tra `id`. Express tự decode `%2F`, nên `GET /api/tasks/..%2F..%2Fpackage/detail`, `GET /api/conversation?plan=../../...`, `GET /api/artifacts/content?taskId=../...` đọc được file `.json` bên ngoài `data/tasks/` và `data/plans/`.
- **Cách sửa đề xuất:**
  - Tạo helper dùng chung `safeJsonPath(dir: string, id: string): string`: kiểm tra `typeof id === "string" && /^[a-zA-Z0-9._-]+$/.test(id) && id !== "." && id !== ".." && !id.includes("..")` và kiểm tra `path.resolve(dir, \`${id}.json\`).startsWith(dir + path.sep)`. Nếu không hợp lệ: ném `UserError` (HTTP 400) cho `load`/`save` hoặc trả `false`/`undefined` cho `taskExists`.
  - Áp dụng cho cả `taskStore.ts` và `planStore.ts` (và tương tự validate `slotId` trong `src/org/playbooks.ts:64`).
- **Kiểm chứng:** Thêm test kiểm tra `id = "../company"`, `id = "../../package"`, `id = "a/b"` đều bị từ chối và không đọc được file ngoài thư mục dữ liệu.

### P0-03. Symlink Traversal ở `writeFiles`, `collectProjectFiles` và `rsync` trong `workspace.ts`
- **Vị trí:** `src/apply/applyFiles.ts:77-92`, `src/orchestrator/projectFiles.ts:55-60`, `src/verify/workspace.ts:50`.
- **Hiện trạng & cơ chế:**
  1. `applyFiles.ts:81-82` chỉ kiểm tra chuỗi `path.resolve(root, file.path)` (và dùng `target !== root` nên cho phép `file.path = "."` gây `EISDIR` giữa chừng sau khi ghi dở các file trước). Không kiểm tra `realpath`/`lstat` nên nếu có symlink trong dự án (mà `workspace.ts:50` copy nguyên trạng bằng `rsync -a`), `writeFiles` ghi đè ra ngoài thư mục cô lập/dự án.
  2. `projectFiles.ts:55-59` cũng chỉ kiểm tra tiền tố đường dẫn, không kiểm tra `realpath` → symlink trỏ ra `~/.ssh/id_rsa` hoặc `~/.env` bị đọc và gửi lên AI.
- **Cách sửa đề xuất:**
  - Trong `applyFiles.ts`: chuẩn hóa mọi đường dẫn tương đối (`path.posix.normalize`, bỏ `./`, cấm `""`, `"."`, `".."`, đường dẫn tuyệt đối); **validate toàn bộ danh sách file trước khi ghi bất kỳ file nào**; dùng `realpath` trên `root` và thư mục cha gần nhất đã tồn tại + `lstat(target)` từ chối ghi nếu `target` hoặc bất kỳ segment cha nào là symlink trỏ ra ngoài `realRoot`.
  - Trong `projectFiles.ts`: kiểm tra `realpath(abs)` phải nằm trong `realpath(root) + path.sep` trước khi `readFile`; đồng thời kiểm tra `info.size` (ví dụ `> 1_000_000` bytes) hoặc đọc tối đa `PER_FILE_CHARS * 4` bytes thay vì đọc nguyên file trăm MB vào RAM.
  - Trong `workspace.ts:50`: cân nhắc thêm `--safe-links` (bỏ qua symlink trỏ ra ngoài cây nguồn) và thêm `timeout` cho `rsync`.
- **Kiểm chứng:** Thêm test tạo symlink trỏ ra `/tmp/outside.txt` vào `test/applyFiles.test.ts` và `test/isolation.test.ts`: cả `writeFiles` lẫn `collectProjectFiles` phải từ chối/bỏ qua symlink ngoài root.

### P0-04. Lỗ hổng AppleScript Injection & crash server bởi NUL byte trong `notify.ts`
- **Vị trí:** `src/dashboard/notify.ts:8-10, 24-29, 32-38`.
- **Hiện trạng & cơ chế:**
  1. `escapeAppleScript` gọi `.slice(0, 240)` **sau** khi escape `\` và `"`. Nếu chuỗi bị cắt đúng giữa `\"` hoặc `\\`, một dấu `\` lẻ nằm cuối `body` sẽ escape dấu `"` đóng chuỗi, đẩy `title` ra ngoài thành mã AppleScript thực thi trực tiếp.
  2. Ký tự `\0` không bị lọc → `execFile("osascript", ...)` ném đồng bộ `ERR_INVALID_ARG_VALUE` trong callback `setTimeout(flush)` không có `try/catch`, làm sập toàn bộ dashboard server.
- **Cách sửa đề xuất:**
  - Không nội suy chuỗi vào mã AppleScript. Truyền qua `argv`:
    ```ts
    execFile(
      "osascript",
      [
        "-e",
        "on run argv",
        "-e",
        'display notification (item 1 of argv) with title (item 2 of argv) sound name "Glass"',
        "-e",
        "end run",
        "--",
        clean(body),
        clean(title),
      ],
      () => {},
    );
    ```
  - Hàm `clean(s)` loại bỏ ký tự điều khiển `[\u0000-\u001f\u007f]`, gộp khoảng trắng và `.slice(0, 240)`.
  - Bọc `try/catch` trong `flush()` để không bao giờ gây uncaught exception.
- **Kiểm chứng:** Cập nhật `test/notify.test.ts`: test với chuỗi dài 239 ký tự + `"` ở cuối, và chuỗi chứa `\0` không throw và truyền an toàn qua `argv`.

### P0-05. Lỗ hổng DNS Rebinding vượt qua CSRF guard ở chế độ mặc định `127.0.0.1`
- **Vị trí:** `src/dashboard/server.ts:78-90`.
- **Hiện trạng & cơ chế:** Khi chạy mặc định trên `127.0.0.1` không bật `basicAuth`, CSRF guard chỉ kiểm tra `new URL(source).host === req.headers.host`. Một trang độc hại dùng DNS Rebinding (`http://evil.com:4000` trỏ về `127.0.0.1`) có `Origin` khớp `Host` → vượt guard và gọi `POST /api/plan/...` thực thi lệnh shell.
- **Cách sửa đề xuất:**
  - Thêm middleware kiểm tra `Host` header khi `!AUTH_ENABLED`: chỉ chấp nhận hostname thuộc `127.0.0.1`, `localhost`, `[::1]` (hoặc hostname cấu hình trong `DASHBOARD_PUBLIC_URL` / `DASHBOARD_ALLOWED_HOSTS` nếu chạy sau reverse proxy).
  - Đồng thời ở CSRF guard (giải quyết luôn `P1-18`), cho phép `Origin` khớp với `DASHBOARD_PUBLIC_URL` (khi có đặt) để reverse proxy Tailscale/Nginx không bị chặn nhầm 403.
- **Kiểm chứng:** Thêm test trong `test/auth.test.ts`: request có `Host: evil.com:4000` + `Origin: http://evil.com:4000` bị từ chối 403 khi không bật auth.

### P0-06. `discardTaskFiles` xóa nhầm file đã commit khi đường dẫn có `./` & `ensureProjectRepo` commit nhầm vào repo Git cha
- **Vị trí:** `src/verify/gitProject.ts:16-22, 53-73, 99-128`.
- **Hiện trạng & cơ chế:**
  1. `discardTaskFiles` gọi `git cat-file -e HEAD:${f}`. Nếu đường dẫn còn tiền tố `./` (vd `./src/index.ts`), `cat-file` lỗi → gán `tracked = false` → gọi `rm(path.join(dir, f))` **xóa vĩnh viễn file đã được Git track** thay vì `git checkout HEAD`. Ngoài ra `path.join(dir, f)` chưa chặn path traversal.
  2. `isGitRepo(dir)` dùng `rev-parse --is-inside-work-tree`, vốn trả `"true"` khi `dir` nằm bên trong một repo Git cha → `ensureProjectRepo` bỏ qua `git init` và mọi commit/discard sau đó chạy thẳng vào repo Git cha.
- **Cách sửa đề xuất:**
  - Chuẩn hóa mọi đường dẫn file trong `gitProject.ts` (`path.posix.normalize(f.replace(/\\/g, "/")).replace(/^\.\//, "")`, từ chối đường dẫn chứa `..` hoặc bắt đầu bằng `/`) và xác minh `path.resolve(dir, clean)` nằm trong `path.resolve(dir) + path.sep`.
  - Trong `isGitRepo(dir)` (hoặc tách `isProjectRepoRoot(dir)` dùng cho `ensureProjectRepo`), so sánh `realpath(git -C dir rev-parse --show-toplevel) === realpath(dir)` (nếu khác nghĩa là chỉ đang nằm trong repo cha → vẫn cần `git init` riêng trong `dir`).
- **Kiểm chứng:** Thêm test vào `test/gitProject.test.ts`: (a) `discardTaskFiles(dir, ["./tracked.txt"])` khôi phục file về HEAD chứ không xóa; (b) `ensureProjectRepo(subDirInsideParentGitRepo)` tạo repo `.git` riêng trong `subDir` thay vì dùng repo cha.

### P0-07. Lệnh `verifyCommands` cấp subtask/epic do AI sinh ra không sửa được & `dir` dự án không chặn thư mục nguy hiểm
- **Vị trí:** `src/orchestrator/planner.ts:524`, `src/orchestrator/scheduler.ts:802, 867-905`, `src/dashboard/public/app.js:821-842`.
- **Hiện trạng & cơ chế:**
  1. `updatePlanProject` chỉ cho CEO sửa `project.verifyCommands` (baseline), không thể sửa/tắt `epic.verifyCommands` và `subtask.verifyCommands` do Claude tự sinh — khi duyệt, `materializePlan` vẫn gộp và chạy toàn bộ chúng trực tiếp qua `/bin/sh -c`.
  2. `startPlan` và `updatePlanProject` chỉ kiểm tra `path.isAbsolute(dir)`. Nếu nhập `/`, `$HOME`, hoặc trùng/chứa thư mục repo dashboard (`process.cwd()`), `ensureProjectRepo` sẽ `git init && git add -A`, `prepareShadow` sẽ `rsync --delete` toàn bộ thư mục đó.
- **Cách sửa đề xuất:**
  - Tạo hàm `validateProjectDir(dir: string)`: từ chối `/`, `os.homedir()`, các thư mục hệ thống (`/System`, `/Library`, `/usr`, `/etc`, `/var`, `/Applications`), và bất kỳ đường dẫn nào trùng hoặc là thư mục cha/con của `process.cwd()` (ngoại trừ trong môi trường test nếu cần đặt flag cấu hình rõ ràng).
  - Cho phép `updatePlanProject` nhận thêm `subtaskCommands?: Record<string, string[]>` hoặc `ignoreSubtaskCommands?: boolean` (và hiển thị rõ mọi lệnh cấp epic/subtask trên hộp duyệt kế hoạch để CEO xem, sửa hoặc bỏ trước khi duyệt).
- **Kiểm chứng:** Thêm test vào `test/planner.test.ts` / `test/scheduler.test.ts`: từ chối `dir = "/"` và `dir = os.homedir()` bằng `UserError`; xác nhận CEO có thể xóa/sửa lệnh cấp subtask trước khi `decidePlan(..., "approve")`.

### P0-08. `checkSecrets` bị vượt qua chỉ bởi 1 dòng placeholder đứng trước & bỏ sót `.md`/`.env.example`
- **Vị trí:** `src/verify/roleChecks.ts:46-55, 74-92`, `src/org/roles.ts:70-83`.
- **Hiện trạng & cơ chế:**
  1. `SECRET_PATTERNS` không có cờ `/g`; dòng 81 gọi `re.exec(content)` đúng 1 lần mỗi pattern. Nếu dòng đầu file có 1 giá trị placeholder khớp `PLACEHOLDER`, lệnh `continue` (dòng 84) bỏ qua toàn bộ phần còn lại của file, để lọt mật khẩu/token thật nằm bên dưới.
  2. Dòng 77 bỏ qua toàn bộ `.md` và `.env.example` (chỉ trừ `-----BEGIN`), để lọt AWS key, GitHub token, OpenAI/Anthropic/Google key trong tài liệu. Ngoài ra file có `-----BEGIN` bị `readFile` 2 lần liên tiếp.
  3. Các vai trò viết code quan trọng (`AG-04`, `AG-05`, `AG-06`, `AG-11`, `AG-14`) chưa bật check `"secrets"` trong `src/org/roles.ts`.
- **Cách sửa đề xuất:**
  - Duyệt toàn bộ khớp trong file bằng `content.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))`, chỉ bỏ qua từng khớp riêng lẻ nếu khớp `PLACEHOLDER`.
  - Đọc file 1 lần duy nhất; với `.env.example` và `.md`, chỉ bỏ qua rule `mật khẩu/secret gán cứng` (mục cuối), vẫn kiểm tra tất cả các token định dạng chuẩn (`AKIA`, `ghp_`, `sk-`, `AIza`, `xox`, private key).
  - Bật `"secrets"` trong `checks` của `AG-04`, `AG-05`, `AG-06`, `AG-11`, `AG-14` ở `src/org/roles.ts`.
- **Kiểm chứng:** Thêm test vào `test/roles.test.ts`: file có placeholder ở dòng 1 và secret thật ở dòng 10 phải bị bắt; file `.env.example` chứa `AKIA...` phải bị bắt.

### P0-09. `applyArchitectureRevision`: diff lỗi hoặc bọc fence ghi đè toàn bộ `architectureSpec` và tắt allowlist `FILES:`
- **Vị trí:** `src/orchestrator/archRevision.ts:18-30`, `src/orchestrator/pipeline.ts:298-310, 680-688`.
- **Hiện trạng & cơ chế:**
  1. Claude bọc diff trong ```` ```diff ... ``` ```` khiến `looksLikeDiff` thành `false`, hoặc `applyPatch` thất bại trả `false`/throw → cả hai đều trả về `{ spec: claudeReply, patched: false }`, ghi đè **mảnh diff hỏng** lên toàn bộ `task.context.architectureSpec`.
  2. Vì `pipeline.ts:680` truyền `requireLength: false`, `specProblem` bỏ qua kiểm tra `MIN_SPEC_CHARS` và dòng `FILES:` → spec mất `FILES:`, `allowedFilesFrom` trả `undefined`, tắt luôn giới hạn file cho phép của Muse.
- **Cách sửa đề xuất:**
  - Trong `archRevision.ts`: bóc code fence ```` ```(?:diff|patch)?\n...\n``` ```` (nếu toàn bộ reply là 1 khối diff) trước khi kiểm tra `looksLikeDiff`.
  - Phân biệt rõ 3 kết quả: `{ status: "patched", spec }`, `{ status: "full", spec }` (không phải diff, là bản spec đầy đủ), `{ status: "patch_failed", reason }` (là diff nhưng `applyPatch` thất bại — **tuyệt đối không ghi đè `current`**).
  - Trong `pipeline.ts:680-688`: khi `status === "patch_failed"`, yêu cầu Claude sửa lại hoặc xuất bản đầy đủ (dùng vòng retry `SPEC_RETRIES` sẵn có); và luôn chạy `specProblem(nextSpec, { requireLength: true })` trên bản `nextSpec` **sau khi áp dụng revision** để đảm bảo không bao giờ mất `FILES:` hay bị cắt cụt.
- **Kiểm chứng:** Cập nhật `test/archRevision.test.ts` và `test/pipelineGuards.test.ts`: (a) diff bọc trong ```` ```diff ```` áp dụng thành công; (b) diff lỗi không ghi đè `architectureSpec` và buộc thử lại/hồi phục đầy đủ kèm `FILES:`.

### P0-10. `allowedFilesFrom` cắt hỏng glob đuôi `*` và `fileAllowed` bị bypass bởi `..`
- **Vị trí:** `src/orchestrator/pipeline.ts:313-333`.
- **Hiện trạng & cơ chế:**
  1. Dòng 318 `.replace(/[`*_]+$/g, "")` cắt mất dấu `*` ở cuối `scripts/*` hoặc `src/**` (biến thành `scripts/`, `src/` không khớp file nào) và cắt nhầm tên file kết thúc bằng `_`.
  2. Dòng 325 `norm` chỉ bỏ `./` đầu chuỗi, không chuẩn hóa `..` → `FILE: src/../package.json` vượt qua pattern `src/**` và vẫn qua biên `root` của `writeFiles`.
- **Cách sửa đề xuất:**
  - Ở `allowedFilesFrom`: chỉ bóc markdown emphasis bao quanh toàn bộ dòng hoặc từng mục khớp cặp (`**...**`, `` `...` ``), **không** strip ký tự `*`/`_` đứng một mình ở cuối đường dẫn.
  - Ở `fileAllowed`: chuẩn hóa bằng `path.posix.normalize(p.replace(/\\/g, "/"))`, trả về `false` ngay nếu đường dẫn bắt đầu bằng `/`, bằng `..`, hoặc chứa `../`.
- **Kiểm chứng:** Thêm test vào `test/pipelineGuards.test.ts`: `FILES: src/**, scripts/*` khớp `src/a/b.ts` và `scripts/build.sh`; từ chối `src/../package.json` và `/etc/passwd`.

### P0-11. Nuốt `AbortError` khi bấm Dừng ở `review_gemini` và `draftAndReviewPlan`
- **Vị trí:** `src/orchestrator/pipeline.ts:848-868`, `src/orchestrator/planner.ts:479-485`, `src/orchestrator/compressForClaude.ts:43`.
- **Hiện trạng & cơ chế:** Khi CEO bấm Dừng/Reset, `AbortError` bị bắt trong `catch (err)`:
  - Tại `pipeline.ts:848`: hiểu nhầm là Gemini sập, gắn cảnh báo đỏ `gemini_down` rồi gọi tiếp fallback sang `agents.claude`.
  - Tại `planner.ts:483`: trả về kế hoạch với `unresolvedReview` như thể lập kế hoạch thành công → chuyển sang `awaiting_approval` và gửi thông báo `"Kế hoạch chờ duyệt"`.
- **Cách sửa đề xuất:** Thêm helper `isAbortError(err, signal)` kiểm tra `signal?.aborted || (err as Error)?.name === "AbortError"` và **rethrow ngay** ở đầu khối `catch` trong `pipeline.ts:848`, `planner.ts:483`, và `compressForClaude.ts:43`.
- **Kiểm chứng:** Thêm test vào `test/pipeline.test.ts` và `test/planner.test.ts`: abort trong lúc `review_gemini` và lúc Gemini review kế hoạch phải ném `AbortError`, không gọi Claude fallback và không đặt `awaiting_approval`.

### P0-12. Race condition ở `decide()`, `updatePlanProject()`/`generatePlan()`, `startPlan()`, `retryPlan()` & `autoApprove` vượt mặt cổng duyệt (`isGated`)
- **Vị trí:** `src/orchestrator/scheduler.ts:495-556, 790-821, 867-905, 987-995, 1808-1818, 2002-2048`.
- **Hiện trạng & cơ chế:**
  1. `decide()` không có lock theo `taskId` (chạy `recordInGit` bất đồng bộ trước `saveTask`), nên gọi đồng thời (CEO bấm duyệt + `afterWorker` hoặc double-click / `approveAllWaiting`) gây chạy đúp git commit/discard, ghi đè task và đề xuất bài học trùng.
  2. `afterWorker` (`scheduler.ts:1812`) quên kiểm tra `!this.isGated(task)` → bật `autoApprove` sẽ tự ship luôn các vị trí có cổng duyệt (`AG-08`, `AG-10`, `AG-15`, hoặc slot CEO tự khóa).
  3. `generatePlan` (`scheduler.ts:2023-2044`) ghi đè bản `plan` cũ trong RAM lên đĩa, xóa sạch mọi chỉnh sửa `updatePlanProject` mà CEO vừa lưu trong lúc đang `drafting`.
  4. `startPlan` không có mutex (2 request song song tạo trùng `newProjectDir` và đè `this.planController`); `retryPlan` không kiểm tra plan active / đang `drafting` và quên truyền `previous`.
- **Cách sửa đề xuất:**
  - Thêm bộ tuần tự hóa `inTaskQueue(taskId, fn)` và `inPlanQueue(planId, fn)` (hoặc `decidingTasks` + `startingPlan` guard) trong `Company`, áp dụng cho `decide`, `retryTask`, `moveTask`, `steer`, `sendArtifact`, `afterWorker`, `updatePlanProject`, `decidePlan`, `retryPlan`.
  - Tại `scheduler.ts:1812`: bổ sung `&& !this.isGated(task)`.
  - Tại `generatePlan` (trước khi lưu kết quả vào `plan`): nạp lại bản `latest = await loadPlan(plan.id)` và giữ nguyên `latest.project` (cùng `commandsByCeo` và các tùy chọn CEO vừa sửa) trước khi merge phần kết quả lập kế hoạch.
  - Tại `retryPlan`: kiểm tra `plan.id === this.state.activePlanId`, đảm bảo không có plan đang `drafting`, và truyền `previous` vào `generatePlan`.
- **Kiểm chứng:** Thêm test vào `test/scheduler.test.ts` và `test/control.test.ts`: (a) task thuộc slot có gate (`AG-08` hoặc `setGate(slot, true)`) không tự duyệt khi `autoApprove: true`; (b) hai lời gọi `decide` song song chỉ chạy `recordInGit` 1 lần và lời gọi thứ 2 nhận `UserError`; (c) gọi `updatePlanProject` lúc `drafting` không bị mất sau khi `generatePlan` xong.

### P0-13. `AgyQuotaGate`: `carryChoice` không bao giờ bị xóa sau phục hồi & vòng lặp vô hạn khi `resetInMs < 0`
- **Vị trí:** `src/orchestrator/agyQuota.ts:95-108, 127-173`.
- **Hiện trạng & cơ chế:**
  1. Khi hết `recheckMs` (30 phút) của một lần hết quota không có `resetAt`, `active()` lưu `this.carryChoice = s.choice`. Nếu lượt `gemini.send()` sau đó ở dòng 102 **thành công**, `this.carryChoice` **không được xóa** → nhiều ngày sau gặp đợt hết quota mới, hệ thống lặng lẽ dùng lại lựa chọn cũ và **không bao giờ hỏi CEO** (không phát `"exhausted"`).
  2. Nếu `err.resetInMs < 0`, dòng 132 tạo `resetAt` trong quá khứ → vòng lặp `for (;;)` xoay liên tục không nghỉ.
  3. Nếu thời gian chờ vượt `MAX_TIMER_MS`, `armExpiry` cắt delay nhưng callback không đặt lại timer mới → caller chọn `"wait"` treo vĩnh viễn.
- **Cách sửa đề xuất:**
  - Tại dòng 102: `const res = await gemini.send(...); this.carryChoice = undefined; return res;`.
  - Tại dòng 132: đổi thành `err.resetInMs && err.resetInMs > 0 ? ... : undefined`.
  - Tại dòng 171: trong callback `setTimeout`, gọi `if (this.active()) this.armExpiry();`.
- **Kiểm chứng:** Thêm test vào `test/agyQuota.test.ts` cho cả 3 kịch bản: phục hồi sau `recheckMs` rồi hết quota lại sau đó phải phát `"exhausted"` lần nữa; `resetInMs: -1000` không lặp vô hạn.

### P0-14. Race condition ở `createKeyPool.drop()` (xóa nhầm Gemini API key hợp lệ) & Deadlock / bỏ-loại-trừ tài khoản ở `createMusePoolAgent`
- **Vị trí:** `src/agents/retry.ts:76-129`, `src/agents/muse.ts:373, 415, 432, 483, 537-600`.
- **Hiện trạng & cơ chế:**
  1. `retry.ts:92`: `pool.drop()` xóa `keys.splice(i, 1)` theo chỉ số `i` dùng chung toàn cục. Khi 2 request Gemini chạy song song và request B gọi `rotate()`, request A nhận `401/403` sẽ **xóa nhầm key hợp lệ của B** và giữ lại key hỏng.
  2. `muse.ts:571-595`: Khi ≥ 2 yêu cầu video chạy song song và các tài khoản lần lượt báo `MuseVideoBlocked`, `onAccount` gọi `release(index)` đánh thức `waiters` **trước khi** `media()` kịp chạy `noVideo.clear()`. Waiter thức dậy thấy mọi tài khoản đều trong `noVideo` nên ngủ tiếp; ngay sau đó `noVideo.clear()` chạy nhưng không đánh thức `waiters` → **deadlock vĩnh viễn**.
  3. `muse.ts:483`: `probe(subset)` xóa toàn bộ `excluded` khi tập con `ids` toàn tài khoản bị loại, vô tình mở lại tài khoản chưa đăng nhập cho mọi cuộc gọi.
  4. `muse.ts:373, 415, 432`: Hủy `AbortSignal` làm `collectMedia` trả về `[]` → ném lỗi thường → `onAccount` phạt nhầm cooldown 10 phút lên tài khoản khỏe mạnh.
- **Cách sửa đề xuất:**
  - `retry.ts`: đổi `drop(badKey: string)` tìm `const idx = keys.indexOf(badKey)` rồi mới xóa; trong `withKeyRotation`, theo dõi `tried = new Set<string>()` cục bộ theo từng cuộc gọi thay vì dựa vào con trỏ toàn cục sau `await`.
  - `muse.ts`: sau `noVideo.clear()` (dòng 595) gọi hàm `wakeWaiters()` để đánh thức các waiter đang chờ; trong `probe(ids)` không xóa `excluded` ở phạm vi toàn cục; trong `collectMedia` kiểm tra `if (signal?.aborted) throw abortError()` trước khi trả `[]`.
- **Kiểm chứng:** Thêm test concurrency vào `test/retry.test.ts` (2 call song song, call 1 gặp 401 sau khi call 2 đã rotate → đúng key hỏng bị drop) và `test/muse.test.ts` (2 video call đồng thời gặp `MuseVideoBlocked` không deadlock; abort không kích hoạt cooldown).

### P0-15. Lỗi UX nghiêm trọng trên Frontend: mất vị trí cuộn ở "Hội thoại AI" & chết hẳn kết nối nếu `loadStatus()` lỗi lúc mở trang
- **Vị trí:** `src/dashboard/public/app.js:1676-1688` (`renderTalk`), `src/dashboard/public/app.js:2523-2537, 2638` (`loadStatus`, `connect`).
- **Hiện trạng & cơ chế:**
  1. `renderTalk()` đọc `scroller?.scrollTop` **sau khi** gán `el.innerHTML = ...` (lúc `scroller` đã detach khỏi DOM nên luôn trả `0`). Bất cứ khi nào CEO cuộn lên đọc lại hội thoại, ngay khi có SSE `slot`/`call` mới, khung hội thoại **giật thẳng về đầu trang (`0`)**.
  2. `loadStatus()` không kiểm tra `res.ok` và không có `try/catch`; nếu lỗi lúc mở trang (server đang khởi động lại / 502), `.then(connect)` ở dòng 2638 **không bao giờ chạy** → trang chết vĩnh viễn không tự kết nối lại. Ngoài ra lúc bình thường `loadStatus().then(connect)` + sự kiện `open` của `EventSource` chạy `loadStatus()` **2 lần liên tiếp**, phá và dựng lại toàn bộ DOM `#org` 2 lần.
- **Cách sửa đề xuất:**
  - Trong `renderTalk()`: lưu `const prevBodyScroll = scroller?.scrollTop ?? 0;` và `const prevListScroll = $(".talk-list", el)?.scrollTop ?? 0;` **trước** `el.innerHTML = ...`, rồi khôi phục lại cả 2 sau render.
  - Ở `loadStatus()`: kiểm tra `if (!res.ok) throw ...`, bọc `try/catch` có hiển thị trạng thái lỗi. Ở khởi động dòng 2638: luôn gọi `connect()`, và dùng cờ `let initialLoaded = false` để bỏ qua `loadStatus()` thừa ở lần `open` đầu tiên nếu lần tải khởi đầu vừa xong (chỉ gọi lại `loadStatus()` trên các lần reconnect sau đó).
- **Kiểm chứng:** Kiểm tra thủ công hoặc Playwright với `MOCK_DELAY_MS=1200 npm run dashboard`: (a) mở tab Hội thoại AI, cuộn lên giữa, nhận SSE `call` mới mà `scrollTop` không bị nhảy về 0; (b) chặn `/api/status` lần đầu → `EventSource` vẫn mở và tự phục hồi khi server lên lại.

---

## 3. Danh mục chỉnh sửa — Mức Trung bình (`P1`)

### Nhóm A: Lõi Orchestrator & Org (`src/orchestrator/`, `src/org/`, `playbooks/`)

#### P1-01. `reviewFeedback` và `architectureSpec` tồn đọng làm `architecture` nhảy nhầm vào chế độ diff
- **Vị trí:** `src/orchestrator/pipeline.ts:627-637, 791-807, 896-930`.
- **Cơ chế:** Khi CEO từ chối ở `checkpoint_final`, `resolveCheckpoint` đặt `stage = "ideation"` nhưng không xóa `architectureSpec`; `ideation` xong không xóa `reviewFeedback` → sau `checkpoint_idea`, bước `architecture` thấy `revising = true` và yêu cầu Claude viết unified diff trên bản thiết kế cũ đã lỗi thời. Tương tự, khi `verification` pass không xóa `reviewFeedback` cũ.
- **Cách sửa:** Xóa `task.context.architectureSpec = undefined` khi `checkpoint_final` bị reject; xóa `task.context.reviewFeedback = []` sau khi `ideation` hoàn tất (hoặc khi `checkpoint_idea` được duyệt) và khi `verification` pass.

#### P1-02. Cooperative Cancellation trong `Semaphore`, `withEngine` và `executeStage`
- **Vị trí:** `src/orchestrator/semaphore.ts:33-47`, `src/agents/limited.ts:40-50`, `src/orchestrator/scheduler.ts:1720-1725, 1773-1800, 2103-2116`.
- **Cơ chế:** `Semaphore.acquire()` không nhận `AbortSignal` nên task đang chờ hàng đợi không rời hàng khi CEO bấm Dừng; `executeStage` không kiểm tra `signal.aborted` ngay sau khi lấy khóa `workspace` trước khi gọi `applyImplementation`; `runStage` không kiểm tra `w.cancelled` trước `afterStage`; `withEngine` không ghi `"workspace"` vào `run.engines` và dồn `waitMs` vào sai stage.
- **Cách sửa:** Thêm `signal?: AbortSignal` vào `Semaphore.acquire(key, signal)` (gỡ waiter khỏi hàng đợi và reject `AbortError` tức thì khi abort), truyền `signal` từ `limited.ts` và `withEngine`; kiểm tra `signal.aborted` ngay đầu callback `withEngine` trước `applyImplementation` và kiểm tra `w.cancelled` trước `afterStage`.

#### P1-03. `upstream` handoff không cập nhật khi task đầu nguồn làm lại & `redo()` để hở `StageRun` human / không hoàn tác git
- **Vị trí:** `src/orchestrator/scheduler.ts:1642-1646` (`doPump`), `src/orchestrator/scheduler.ts:1879-1894` (`redo`).
- **Cơ chế:** `doPump` chỉ chép `deps.handoffs` khi `!task.context.upstream?.length` → khi task đầu nguồn redo và bàn giao bản v2, task phụ thuộc vẫn dùng v1 cũ. Hàm `redo()` khi gọi ở `checkpoint_final` không đóng `StageRun` human đang mở (làm hỏng thanh timeline và ngăn mở run chờ duyệt lần sau), không reset `autoRecoveries`/`alerts`, và không gọi `recordInGit(task, false)`.
- **Cách sửa:** Trong `doPump`, luôn cập nhật `task.context.upstream` nếu `deps.handoffs` có `taskId`/`at` mới hơn. Trong `redo()`, đóng `StageRun` human đang mở (`decision: "revise"`), reset `autoRecoveries = 0`, `alerts = []`, và gọi `recordInGit(task, false)` nếu đang ở `checkpoint_final`.

#### P1-04. `quotaResumeAt` nhận nhầm thời gian tương đối thành giờ trong ngày & rò rỉ `quotaTimers`
- **Vị trí:** `src/orchestrator/quota.ts:8-22`, `src/orchestrator/scheduler.ts:424-430, 481-489, 643-677, 1113-1134`.
- **Cơ chế:** Regex `quota.ts:10` khớp `"limit ... resets 5 seconds"` thành 05:00 sáng hôm sau (treo tới 24h) và bỏ qua múi giờ `(UTC)`. `quotaTimers` không bị `clearTimeout` trong `close()`, `reset()`, `retryTask()`, `runSlot()`, và `close()` quên hủy `rebalanceController` & `liveTimer`.
- **Cách sửa:** Siết regex bắt buộc có `:` hoặc `am|pm` (không khớp `sec|min|hour|day`), hỗ trợ múi giờ `(UTC)`/`(GMT±H)`; tạo helper `clearQuotaTimer(taskId)` / `clearAllQuotaTimers()` và gọi trong `retryTask`, `runSlot`, `reset`, `close`; kẹp delay bởi `MAX_TIMER_MS`; abort `rebalanceController` và clear `liveTimer` trong `close()`.

#### P1-05. `AgyQuotaGate` chuyển `review_gemini` sang Claude không gắn cảnh báo `gemini_down` + `compressForClaude` thiếu `taskId`
- **Vị trí:** `src/orchestrator/pipeline.ts:827-847, 640, 875`, `src/orchestrator/compressForClaude.ts:24, 42`.
- **Cơ chế:**
  1. Khi `agy` hết hạn mức và CEO chọn `"claude"`, `agents.gemini.send` trả về `res.role === "claude"`, nhưng `pipeline.ts:832` vẫn ghi log `"gemini"`, không gắn `gemini_down` (gây hiển thị sai `"Gemini: approve"` và cho phép `skipClaudeReviewWhenGreen` bỏ qua bước chốt cuối dù không có ý kiến độc lập).
  2. `compressForClaude` không truyền `taskId` → log rơi vào `data/calls/unknown.jsonl`, không hiện trong Hội thoại của task và mất thống kê engine.
- **Cách sửa:** Trong `review_gemini`, nếu `res.role === "claude"`, gắn cảnh báo `gemini_down`, không cho `claudeReviewSkippable`, hoặc gộp luôn với kết quả review để tránh gọi Claude 2 lần liên tiếp. Truyền `taskId` vào `compressForClaude(agents.gemini, ctx, opts.signal, opts.taskId)`.

#### P1-06. Lỗi logic ở `condenseVerificationLog`, `proposeRebalance`/`applyRebalance`, `timeline`, `runGuide`, `lessons`, `playbooks/AG-01.md` và `isolation` generator files
- **Vị trí:**
  - `src/orchestrator/contextPruning.ts:137, 153-179`
  - `src/orchestrator/scheduler.ts:1002-1059, 1338-1343, 1993-2000`
  - `src/orchestrator/runGuide.ts:36, 77`
  - `src/org/lessons.ts:62-108`
  - `playbooks/AG-01.md`, `src/orchestrator/planner.ts:480`
  - `src/orchestrator/pipeline.ts:475, 639, 726-790`
- **Cơ chế & cách sửa:**
  1. **`contextPruning.ts`:** Tách section mới cả khi gặp `^== ` và thêm `/^== .*FAILED ==$/m` vào `FAILURE` để không cắt mất lỗi `Syntax check` và `Role checks`.
  2. **`proposeRebalance`/`applyRebalance`:** Đặt guard trạng thái `drafting`/`applying` **trước** mọi `await` và khử trùng `indexes` (`[...new Set(indexes)]`).
  3. **`timeline()`:** Thêm `const visited = new Set<string>()` trong vòng `while (cur)` (dòng 1338) để không treo vô hạn nếu `dependsOn` bị chu trình.
  4. **`runGuide.ts`:** Bọc `try/catch` quanh `readFileSync(readme)` ở dòng 36; chuẩn hóa `githubUrl` trước khi nối `.git` (nếu đã kết thúc bằng `.git` thì không nối thêm, và `cd` bỏ hậu tố `.git`).
  5. **`lessons.ts`:** Đưa check trùng của `proposeLessonFrom` vào trong `locked()`; giới hạn độ dài từng bài học (vd 500 ký tự) và tổng ngân sách ký tự đưa vào prompt (vd 3000 ký tự); định kỳ dọn bớt bài học `dismissed` cũ.
  6. **`playbooks/AG-01.md` & `planner.ts:480`:** Thêm tiêu đề `## Khi viết code` (dù ghi ngắn "Sếp không trực tiếp viết code") cho đồng nhất đủ 6 mục như quy ước `AGENTS.md`, và chèn mục `## Khi review` + bài học của `AG-01` vào `PLAN_REVIEW_PROMPT` lúc Gemini thẩm định kế hoạch.
  7. **`pipeline.ts:475`:** Đổi `task.projectConfig?.verifyCwd` thành `resolveVerify(task, config).cwd` (giống dòng 639) và không lưu `task.context.projectFiles` vào `data/tasks/*.json` (chỉ gắn trên bản sao context truyền cho AI).
  8. **`isolation` (`pipeline.ts:785-788`):** Ghi nhận và cân nhắc đồng bộ (hoặc cảnh báo rõ) khi bước `verification` trong shadow có lệnh generator tạo/cập nhật file project (như `xcodegen` cập nhật `.xcodeproj`).

---

### Nhóm B: Tầng Agents, Verify, Apply & Store (`src/agents/`, `src/verify/`, `src/apply/`, `src/store/`)

#### P1-07. `withRetry` không hỗ trợ `AbortSignal`, thiếu retry HTTP `500/502/504`
- **Vị trí:** `src/agents/retry.ts:11, 25-52`, `src/agents/claude.ts:24`, `src/agents/gemini.ts:104`.
- **Cơ chế:** Khi đang ngủ backoff (tối đa vài phút), bấm Dừng không hủy được timer; HTTP `500/502/504` bị thất bại ngay dù là lỗi tạm thời của upstream.
- **Cách sửa:** Thêm `signal?: AbortSignal` vào `withRetry` (hủy `setTimeout` và reject `AbortError` ngay khi abort), bổ sung status `500, 502, 504` vào `isTransientApiError`.

#### P1-08. `claude.ts`, `gemini.ts`, `streamParsers.ts`: Thiếu HTTP timeout, mất `VERDICT:` cuối stream, lỗi tách `\r\n` và lỗi stream Claude không retry
- **Vị trí:** `src/agents/claude.ts:26, 48-60`, `src/agents/gemini.ts:56, 63, 75-78`, `src/agents/streamParsers.ts:14, 56-71`.
- **Cách sửa:**
  - `claude.ts`: gọi `utf8.decode()` và `decoder.flush()` sau vòng lặp stream; thêm timeout kết hợp `AbortSignal.any([opts.signal, AbortSignal.timeout(timeoutMs)])` cho `fetch()` ở cả `claude.ts` và `gemini.ts`.
  - `streamParsers.ts:14`: giữ lại ký tự `\r` đơn lẻ ở cuối chunk (chờ byte đầu chunk kế tiếp) thay vì `replace(/\r\n?/g, "\n")` mù quáng gây tách đôi sự kiện SSE.
  - `streamParsers.ts:68` (`anthropicChunkText`): ném `HttpStatusError` (529 cho `overloaded_error`, 429 cho `rate_limit_error`) để `withRetry` tự thử lại; ở `geminiChunkText:61` bổ sung trích xuất `parseGoogleRetryDelayMs(payload)`.
  - `gemini.ts:63`: khi `candidates` rỗng hoặc `finishReason === "SAFETY"`/`"RECITATION"` mà text rỗng, ném lỗi rõ ràng thay vì trả chuỗi rỗng âm thầm.

#### P1-09. `antigravity.ts`: Prompt qua `argv` (`E2BIG`), lộ `ANTHROPIC_API_KEY`, poll 5–10 phút, race `pruneIdle`, rò rỉ `chains` và rác khi crash
- **Vị trí:** `src/agents/antigravity.ts:50, 63-64, 171-176, 246, 300, 318-322, 357, 393-432, 479-481`.
- **Cách sửa:**
  - Truyền `env` sạch (không chứa `ANTHROPIC_API_KEY`/`CLAUDE_CODE_OAUTH_TOKEN`) vào `runCli` ở `spawnAgy`.
  - Kiểm tra nếu `agy -p` đọc được stdin (hoặc ghi prompt lớn > 32 KB ra file tạm trong `cwd` và bảo đọc) để tránh `E2BIG` và lộ prompt qua `ps aux`.
  - Giảm `RENEW_MARGIN_MS` xuống sát thực tế (~6 phút) hoặc dừng vòng poll `logFile` khi log đã xác nhận không gia hạn.
  - Gọi `forget(k)` trong `pruneIdle` đi qua `serial(k, ...)`, và xóa key khỏi `chains` khi `end`/`forget` xong để hết rò rỉ bộ nhớ.
  - Gọi `save()` ngay sau khi `/compact` thành công (trước khi chạy `call(prompt)`).
  - Siết regex kiểm tra `servedModel` (khớp ranh giới từ/dòng thay vì `.includes`) và siết `agyQuotaFailure` (không khớp trần `\b429\b` trong nội dung bất kỳ).
  - Dọn file `agy-*.log` và thư mục `files-*` mồ côi lúc khởi tạo runner.

#### P1-10. `claude-cli.ts`: Không diệt process group, tích lũy `stdout` vô hạn khi streaming, và tắt nhầm `useSettingSources`
- **Vị trí:** `src/agents/claude-cli.ts:54-88, 206-213, 297-299`.
- **Cách sửa:** Dùng `detached: true` và kill `-child.pid` khi timeout/abort; thêm tùy chọn không lưu `stdout` vào buffer (hoặc cap ring-buffer) trong `runStreaming` vì đã xử lý từng dòng qua `onStdoutLine`; ở dòng 298–299 chỉ tắt `useSettingSources` khi stderr thực sự phàn nàn về `--setting-sources`, không tắt oan khi chỉ lỗi `--tools`.

#### P1-11. `muse.ts`: Client không reset khi timeout/`identity` lỗi, bypass `replyFormat`, `scheduleClose` không timeout & tốn RAM ở `collectMedia`
- **Vị trí:** `src/agents/muse.ts:48, 86-92, 196-204, 400`.
- **Cách sửa:** Reset/đóng client khi `museReplyOrThrow` báo `timedOut: true` hoặc `identity()` lỗi (có kiểm tra `res.isError` + `try/catch` JSON); nếu `rawText` không phải JSON có `reply` thì ném lỗi thay vì trả thô (tránh bypass kiểm tra `replyFormat`); thêm timeout (vd 10s) cho `old.close()` trong `scheduleClose`; ở dòng 400 dùng `fs.open` + `fh.read(Buffer.alloc(16), 0, 16, 0)` thay vì `readFile` cả file video vào RAM.

#### P1-12. `applyFiles.ts`: Đóng fence sớm với backtick thụt lề & trùng khối `FILE:` gây cảnh báo đỏ giả
- **Vị trí:** `src/apply/applyFiles.ts:11-12, 24-74`, `src/orchestrator/pipeline.ts:583-586`, `src/orchestrator/scheduler.ts:1464`.
- **Cách sửa:**
  - Ở `parseFileBlocks`: dòng đóng fence phải khớp CommonMark (`^ {0,3}(`{3,}|~{3,})[ \t]*$`, dùng đúng ký tự mở `` ` ``/`~` và độ dài `>=` fence mở) để backtick thụt lề trong code không cắt cụt file.
  - Hỗ trợ `#{1,6}\s+FILE:` và bỏ chú thích ngoặc đơn sau đường dẫn (vd `FILE: src/a.ts (updated)`).
  - Chuẩn hóa đường dẫn và gộp các khối trùng cùng một file theo quy tắc **khối cuối thắng (last-block-wins)** → triệt tiêu cảnh báo đỏ giả `files_overwritten` ở `pipeline.ts:583` và lỗi hiển thị bản cũ ở `scheduler.ts:1464`.

#### P1-13. `atomicWrite.ts`, `callLogStore.ts`, `taskStore.ts`: Lost-update, rò rỉ `.tmp-*`, phình đĩa vô hạn & lưu secret vào log
- **Vị trí:** `src/store/atomicWrite.ts:12-22`, `src/store/callLogStore.ts:13-31`, `src/store/taskStore.ts:38-50`, `src/agents/limited.ts:50, 63-73`.
- **Cách sửa:**
  - `atomicWrite.ts`: đưa `await writeFile(tmpPath, ...)` vào **trong** khối `try` để luôn dọn `tmpPath` khi lỗi; tuần tự hóa các lần ghi vào cùng `filePath` bằng `Map<string, Promise<void>>` để chống lost-update.
  - `callLogStore.ts`: tuần tự hóa `appendCall` theo `filePath` để không trộn byte dòng JSONL khi ghi song song; chạy hàm ẩn bí mật (`redactSecrets`, dùng chung pattern với `roleChecks.ts`) trước khi lưu `prompt`/`output`/`error` xuống đĩa; đặt giới hạn độ dài hoặc cắt gọn các khối `projectFiles` lặp lại quá lớn.
  - `limited.ts`: tránh gọi `formatContext(context)` lặp 2 lần (và ở `gemini.ts:44, 84` không đọc/base64 ảnh khi gọi nhánh `strong` chỉ gửi text).

#### P1-14. `failureDigest.ts`: Cắt mất phần đuôi và kết quả `Syntax check` / `Role checks`
- **Vị trí:** `src/verify/failureDigest.ts:1, 18-32`.
- **Cơ chế:** Vòng lặp duyệt từ đầu tới cuối và `break` ở 6000 ký tự, trong khi `SIGNAL` khớp cả `"0 errors"`, `"0 failed"`, `ErrorHandler.swift` → phần đuôi chứa lỗi thật, `== Syntax check ==` và `== Role checks ==` bị cắt bỏ hoàn toàn.
- **Cách sửa:** Loại trừ `"0 errors"` / `"0 failed"` khỏi `SIGNAL`; dành riêng một phần ngân sách cố định (ví dụ 35% cuối `maxChars`) **bắt buộc giữ** mọi khối `== Syntax check ==` / `== Role checks ==` và 15 dòng cuối log.

#### P1-15. `fileChecks.ts` & `survey.ts`: Chậm (tuần tự + copy thừa sang `/tmp`), lỗi YAML $O(N^2)$, crash khi symlink gãy & lỗi shebang 1 dòng
- **Vị trí:** `src/verify/fileChecks.ts:29-67, 101-114, 139-176`, `src/verify/survey.ts:57-65`.
- **Cách sửa:**
  - Trong `checkWrittenFiles` và `surveyProject`, chạy kiểm tra cú pháp trực tiếp trên đường dẫn file trên đĩa (không copy sang `/tmp`, giúp `node --check` nhận đúng `package.json` ESM của dự án và giảm I/O), chạy song song giới hạn concurrency 4–6.
  - Bọc `try/catch` quanh `stat`/`readFile` trong `survey.ts:59-60`.
  - Sửa YAML checker dùng biến `prevSignificant` (giảm từ $O(N^2)$ về $O(N)$), hỗ trợ block scalar `|2-` và bỏ qua báo nhầm với flow collections `[...]`/`{...}`.
  - Sửa `fileChecks.ts:107`: chỉ cắt đến `nl` khi `nl >= 0` (`const nl = content.indexOf("\n"); const first = nl === -1 ? content : content.slice(0, nl);`).

#### P1-16. `gitProject.ts` & `workspace.ts`: Thiếu timeout cho `git push`/`rsync`, không `GIT_TERMINAL_PROMPT=0`, kẹt staging area khi commit lỗi
- **Vị trí:** `src/verify/gitProject.ts:11-14, 41-46, 171-178, 194-196`, `src/verify/workspace.ts:46, 50`.
- **Cách sửa:**
  - `gitProject.ts`: thêm `timeout: 120_000` và `env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }` cho `git()`; giới hạn vòng lặp `createRepo` tối đa vd 50 lần; trong `commitTaskFiles`, nếu `git commit` lỗi thì chạy `git reset -- ...files` để không để kẹt staging area, và bỏ qua file nằm trong `.gitignore` (hoặc kiểm tra `git check-ignore`).
  - `workspace.ts`: không tự `mkdir(src)` nếu `src` chưa tồn tại khi chạy verify (báo lỗi cấu hình rõ ràng), thêm `timeout` cho `rsync` và loại `.git/` khỏi bản copy shadow (trừ khi verify cần git — hoặc giữ flag cấu hình).

---

### Nhóm C: Backend Dashboard (`src/dashboard/`)

#### P1-17. HTTP 500 khi tải artifact có tên file tiếng Việt (`Content-Disposition`)
- **Vị trí:** `src/dashboard/server.ts:135, 141`.
- **Cơ chế:** Gán thẳng `filename="${art.filename}"` vào header HTTP gây `ERR_INVALID_CHAR` (500) khi tên file chứa dấu tiếng Việt hoặc ký tự non-ASCII. Thiếu `X-Content-Type-Options: nosniff`.
- **Cách sửa:** Dùng `res.attachment(filename)` (Express tự sinh `filename*=UTF-8''...`) và đặt `res.setHeader("X-Content-Type-Options", "nosniff")` cho cả `/api/conversation?download=1` và `/api/artifacts/content?download=1`.

#### P1-18. Validation & Type Coercion lỏng ở `/api/*` + Error Handler trả sai HTTP status (500 thay vì 400/413)
- **Vị trí:** `src/dashboard/server.ts:134, 139, 278, 284, 291, 299, 310, 316, 496-500`.
- **Cách sửa:**
  - Dùng `str(...)` thay vì `String(... ?? "")` tại `/api/steer`, `/api/tasks/:id/move`, `/api/artifacts/send`, `/api/artifacts/content`, `/api/tasks/:id/promote`, `/api/agy-quota/decision` (tránh biến `{}` thành `"[object Object]"` hoặc `undefined` thành `"undefined"`).
  - Kiểm tra `Number.isInteger` cho `req.query.round`; khử trùng `indexes` tại `/api/rebalance/:id/apply`.
  - Ở error handler dòng 496–500: nhận diện lỗi từ `express.json` (`err.status === 400` / `err.type === "entity.parse.failed"` → 400; `err.status === 413` / `entity.too.large` → 413) và với lỗi 500 nội bộ chỉ log chi tiết ra `console.error`, trả thông báo gọn an toàn cho client.

#### P1-19. SSE backpressure, `live` không throttle, race out-of-order trong `debounced()`, lãng phí CPU/I/O khi không có client `company` & shutdown không an toàn
- **Vị trí:** `src/dashboard/server.ts:152-212, 237-260, 524`.
- **Cách sửa:**
  - Giới hạn số kết nối SSE (vd 50) và theo dõi `res.writableLength`: nếu vượt ngưỡng (vd 2 MB, client treo mạng) thì chủ động đóng kết nối và `clearInterval(ping)`.
  - Nghe cả `res.on("close", cleanup)` và gọi `cleanup()` ngay khi `broadcast` phát hiện stream chết (không để timer `ping` sống thêm 25s).
  - Chặn chạy chồng trong `debounced()` (cờ `inFlight` + `dirty` để chạy thêm 1 lượt mới nhất sau khi xong, không bao giờ broadcast out-of-order).
  - Kiểm tra có ít nhất 1 client đăng ký `topic === "company"` trước khi tính `slotSnapshot`/`telemetry`/`insights`.
  - Throttle/gom chunk sự kiện `live` (vd mỗi 80–120ms theo `taskId`).
  - Tại dòng 524 dùng `await Promise.allSettled([video.close(), company.close()])` kèm timeout 10s trước khi thoát tiến trình.

#### P1-20. `GET /api/conversation` nạp toàn bộ `.jsonl` của mọi task vào RAM mỗi lần gọi
- **Vị trí:** `src/dashboard/server.ts:122-133`, `src/orchestrator/scheduler.ts:1487-1498`, `src/store/callLogStore.ts:22-31`.
- **Cách sửa:** Truyền `openTaskId?: string` xuống `company.conversation(planId, openTaskId)`. Với các thread khác `openTaskId`, chỉ đọc/cache tóm tắt nhẹ (hoặc cắt bỏ nội dung `prompt`/`output` ngay lúc đọc từng dòng thay vì giữ đồng thời toàn bộ nội dung của hàng chục task trong RAM cùng lúc).

#### P1-21. Củng cố `auth.ts` (timing leak + rate limit) & `telegram.ts` (giới hạn độ dài + kích thước hàng đợi)
- **Vị trí:** `src/dashboard/auth.ts:4-8, 17-31`, `src/dashboard/telegram.ts:88, 135-141`.
- **Cách sửa:**
  - `auth.ts`: so sánh SHA-256 HMAC/digest của `a` và `b` bằng `timingSafeEqual` (độ dài cố định 32 byte, không lộ độ dài mật khẩu), tính cả `userOk` và `passOk` trước rồi mới kết hợp bằng `&` (không short-circuit); thêm bộ đếm giới hạn số lần đăng nhập sai theo IP (vd 10 lần/5 phút → trả 429).
  - `telegram.ts`: cắt tổng thông điệp đảm bảo `<= 4000` ký tự (kể cả `title`), giới hạn độ dài hàng đợi `pending` (tránh phình vô hạn khi mất mạng Telegram).

---

### Nhóm D: Frontend UI/UX Tab "Công ty AI" (`index.html`, `app.js`, `common.js`, `style.css`)

#### P1-22. Race condition ở `previewArtifact()` và `loadTalk()`
- **Vị trí:** `src/dashboard/public/app.js:1609-1634`.
- **Cách sửa:** Dùng bộ đếm `seq` (tương tự `previewGuide`) cho cả `previewArtifact` và `loadTalk`; kiểm tra `res.ok`, bọc `try/catch`, và kiểm tra `state.artifacts.selected?.id === item.id` trước khi gán `.content` (tránh `TypeError` khi đổi dự án giữa chừng).

#### P1-23. Mất nội dung đang gõ & hỏng gõ tiếng Việt (IME) khi SSE re-render
- **Vị trí:** `src/dashboard/public/app.js:821-842` (Plan Panel), `1546-1585, 2245-2250` (Artifacts Search), `2385-2427, 2608` (Role Drawer), `2512` (Org cards).
- **Cách sửa:**
  - **Artifacts Search:** Tách cố định ô `<input id="art-search">` ra ngoài vùng được thay bằng `innerHTML` (chỉ cập nhật danh sách `.art-list` bên dưới) → không mất IME Telex/VNI và không mất vị trí con trỏ/cuộn.
  - **Role Drawer:** Khi có SSE `lessons`, nếu người dùng đang focus vào `[data-lesson-text]` hoặc `#lesson-new`, hoãn re-render toàn drawer (hoặc lưu nháp các input đang sửa và chỉ cập nhật phần danh sách chưa chạm tới), đồng thời lưu/khôi phục `scrollTop`.
  - **Plan Panel:** Lưu/khôi phục `scrollTop`, không ghi đè các ô `projectDir`/`verifyCommands` đang có `dirty` flag (đã sửa nhưng chưa bấm Lưu), và khôi phục `activeElement` + `selectionStart/End` nếu không bị đổi trạng thái plan.
  - **Org Cards (trên reconnect):** Lưu các giá trị `[data-feedback-for]` đang gõ trước khi gọi `renderOrg()` và phục hồi lại sau render.

#### P1-24. Double-submit ở các nút điều khiển chính & chọn nhầm ô feedback (DOM order shadowing)
- **Vị trí:** `src/dashboard/public/app.js:2052-2058, 2081, 2099, 2139, 2264-2312`.
- **Cách sửa:**
  - Vô hiệu hóa nút (`btn.disabled = true`) trong khối `try/finally` cho `case "agy-choice"` và toàn bộ listener trực tiếp (`#run-all-btn`, `#pause-btn`, `#stop-btn`, `#reset-btn`, `#approve-all-btn`, `#company-steer-btn` + Enter trong `#company-steer`).
  - Khi đọc feedback cho task hoặc plan (dòng 2081, 2099, 2139): ưu tiên tìm ô nhập **trong cùng container với nút vừa bấm** (`btn.closest(".rv-item, .drawer-section, .card, [data-part='plan-actions']")?.querySelector(...)`) trước, rồi mới fallback ra toàn document.

#### P1-25. Đồng bộ trạng thái sau SSE reconnect, lệch số đếm "Chờ bạn duyệt" & lỗi bộ lọc thẻ Sếp `AG-01`
- **Vị trí:** `src/dashboard/public/app.js:226, 599-610, 676, 1054, 2530-2537`, `src/dashboard/public/common.js:146-160`.
- **Cách sửa:**
  - Khi SSE reconnect thành công: gọi lại loader của view đang mở (`timeline`/`artifacts`/`roles`/`talk`), reload `#drawer`/`#role-drawer` nếu đang mở, và kích hoạt `loadNavBadges()` ngay (hoặc tái sử dụng `liveEvents` từ `common.js`) để badge trên thanh chuyển trang không bị trễ 20s.
  - Thống nhất công thức số "Chờ bạn duyệt" giữa topbar, KPI telemetry và nút CEO (hiển thị rõ nếu có mục đang "Bỏ qua / Để sau", ví dụ `3 chờ duyệt (+1 để sau)`).
  - Trong `matchesFilter` (`app.js:599-610`): với `slot.id === "AG-01"`, dùng `bossState(state.plan)` khi xét bộ lọc `"attention"` / `"running"` để thẻ Sếp không bị làm mờ khi đang lập kế hoạch / chờ duyệt kế hoạch / báo lỗi.

#### P1-26. Lỗi đường nối SVG sơ đồ 5 khối (`z-index`, breakpoint `<= 1100px`, `<details>` và tràn ngang)
- **Vị trí:** `src/dashboard/public/app.js:1194-1302`, `src/dashboard/public/style.css:1146, 1158, 1311-1318`.
- **Cách sửa:**
  - Tách làm 2 thẻ `<svg>` riêng (hoặc đặt `.edges-tree { z-index: 0 }` nằm dưới `.org-level { z-index: 1 }` cho đường phân cấp, còn `.edges-handoff { z-index: 3 }` chỉ vẽ đường bàn giao khi hover/active).
  - Ở breakpoint `<= 1100px` (khi nhóm xuống 2 hàng / 1 cột): ẩn hoặc vẽ đường nối gọn không cắt ngang thẻ hàng trên.
  - Dùng `svg.setAttribute("width", Math.max(box.width, el.scrollWidth))` và lắng nghe sự kiện `toggle` (capture phase) trên `#org` để gọi `scheduleEdges()` mỗi khi đóng/mở `<details>` bên trong bất kỳ cột nào.

#### P1-27. Sửa vi phạm `docs/dashboard-ui.md` & lỗi tương phản Light Mode hỏng WCAG AA
- **Vị trí:** `src/dashboard/public/style.css:74-78, 218-220, 481-485, 570, 889, 1020, 1079, 1163-1164, 1263, 1330, 1632, 1793`.
- **Cách sửa:**
  - **Tương phản Light Mode:** Định nghĩa biến `--on-green`, `--on-red`, `--on-orange` (Dark mode giữ chữ tối, Light mode dùng `#ffffff` để đạt tỷ lệ tương phản `>= 4.5:1` trên nền `#15803d`, `#dc2626`, `#b4561c`) và áp cho `.btn-approve`, `.btn-reject`, `.btn-revise`.
  - **Cỡ chữ `>= 12px`:** Nâng `.lesson-dot` (`9.5px` → `12px`) và `kbd` (`11px` → `12px`).
  - **Gỡ glow & gradient màu còn sót:** Bỏ `filter: drop-shadow(...)` ở `.edge.edge-active` và `.edge-dot`; bỏ `box-shadow` glow ở `@keyframes pulse-dot`, `.proj-dot`, `.flow-list.vtl li:first-child::before`; thay `.ring.full` `conic-gradient` đa màu thành màu đơn `var(--green)`.
  - **Gỡ viền một bên bị specificity leak:** Tăng độ ưu tiên ở cuối `style.css` (Unslop pass) cho `.flow-card.ph-analysis, .flow-card.ph-design, .flow-card.ph-build, .flow-card.ph-verify, .flow-card.ph-ship { border-left: 1px solid var(--card-border); }` và gỡ `border-left: 2px solid` ở `.history li`.

#### P1-28. Accessibility (Focus trap, Dialog ARIA, Keyboard nav) & Mobile Pass cho tab Công ty AI
- **Vị trí:** `src/dashboard/public/index.html`, `src/dashboard/public/app.js`, `src/dashboard/public/style.css:555, 813, 1898-1930`.
- **Cách sửa:**
  - Bổ sung `role="dialog" aria-modal="true"` cho `#drawer`, `#role-drawer`, `#inbox`, `#modal` (kèm `aria-labelledby`), cài đặt helper `trapFocus(el, returnTo)` (giống màn duyệt Auto Video) để chuyển focus vào khi mở và trả focus về nút kích hoạt khi đóng bằng `Esc`/nút đóng.
  - Khi `.composer.collapsed`, đặt thuộc tính `inert` để không tab nhầm vào 6 control đang ẩn.
  - Thêm `role="tablist"` / `role="tab"` / `aria-selected` cho các nhóm tab; thêm `aria-label` cho mọi nút icon-only; thêm `role="status" aria-live="polite"` cho `#toast`; hỗ trợ `tabindex="0"` + `Enter`/`Space` cho thẻ task/flow/timeline chính.
  - Bổ sung `@media (max-width: 720px)` cho tab Công ty AI: font input `16px` chống auto-zoom iOS Safari, nút thao tác tối thiểu `40×40px`, bỏ `position: sticky` của `.topbar` trên màn hình nhỏ.

---

## 4. Danh mục chỉnh sửa — Mức Nhẹ (`P2`)

### P2-01. Phòng thủ XSS bổ sung & làm sạch Frontend (`app.js`, `common.js`, `style.css`)
- **Kiểm tra URL scheme** (`^https?://`) cho mọi `href="${esc(p.githubUrl)}"` (`app.js:144, 158, 360, 1527`) để chặn `javascript:`.
- Bọc `esc()` nhất quán cho các trường enum/ID tại `app.js:425, 943, 1465, 1597, 1602, 1614, 1794, 1819, 1847`; dùng `CSS.escape(k)` ở `app.js:1763`.
- Bọc `try/catch` quanh mọi `JSON.parse(e.data)` trong SSE listener (`app.js:2543-2616`, `common.js:156`).
- **Tối ưu nhỏ Frontend:**
  - `showTip(e)` (`app.js:1474`): chỉ dựng lại `tip.innerHTML` khi đổi target bar, không dựng lại trên từng pixel `mousemove`; ẩn `#g-tip` khi cuộn/mouseleave.
  - `mouseover` (`app.js:2191`): dùng `scheduleEdges()` thay vì `drawEdges()` đồng bộ.
  - Không chạy `setInterval` re-render Timeline/polling khi `document.hidden === true` (`app.js:2625-2632`, `common.js:143`); dùng chung 1 instance `debounce(loadNavBadges, 1500)` trong `common.js:158`.
  - Tránh gọi `renderTelemetry()` 2 lần liên tiếp khi nhận cặp `telemetry` + `control` (`app.js:2576, 2601`); khi có SSE `lessons`, chỉ gọi `updateCard()` cho slot bị đổi thay vì toàn bộ 16 thẻ (`app.js:2607`).
  - Dọn `state.live`, `state.liveStage`, `state.liveTotal`, `state.open`, `state.selected` khi `/api/reset`.
- **Bug UI nhỏ:**
  - `app.js:1819-1821`: chỉ mở mặc định `<details>` "Phản hồi gần nhất" lần đầu, lưu trạng thái đóng/mở để không tự bật lại sau mỗi `renderDrawer()`.
  - `app.js:2396`: sửa chuỗi `"_Chưa có playbook._"` (vì `miniMarkdown` không hỗ trợ `_italic_`, đồng thời không áp `**bold**` bên trong `<code>`).
  - `app.js:2224`: bỏ qua `drop` khi kéo task thả lên chính thẻ hiện tại.
  - `app.js:1993`: kiểm tra `if (!el) continue` trước `applyFilter`.
  - `app.js:217-219`: xóa dead code `runClock`.
  - `style.css:500`: sửa `.now-line` dùng `height: 100%` (theo container bảng Timeline) thay vì cố định `420px`.
  - `style.css:555`: sửa `.kpis` trong Drawer thành `repeat(2, 1fr)` (khớp 2 KPI còn lại).
  - Xóa CSS chết của layout cũ (`row-boss`, `row-leads`, `tier-grid`, `tier-heading`, `tm-bar`, `tm-fill`, `tm-counts`).

### P2-02. Đồng bộ hóa tiếng Việt trên giao diện & dọn sót tiếng Anh
- **Vị trí:** `src/dashboard/public/index.html:75`, `src/dashboard/public/app.js:359, 381, 428, 437, 472, 839, 994, 1129, 1324, 1441-1466, 1644, 1726-1755, 1822-1849`, `src/dashboard/slots.ts:160-163`, `src/orchestrator/scheduler.ts:668, 708, 748-751, 783, 1164, 1175`, `src/dashboard/notify.ts:36-37`.
- **Cách sửa:**
  - Tạo bảng dịch `STAGE_VI` và `VERDICT_VI` trên frontend (và dùng tiếng Việt cho các nhãn `"Timeline"` → `"Tiến độ"`, `"Critical path"` → `"Đường găng"`, `"Output"` → `"Kết quả"`, `"Artifact"` → `"Tài liệu"`, `"Idea brief"` → `"Bản ý tưởng"`, `"Architecture guide (Claude)"` → `"Thiết kế kỹ thuật (Claude)"`, `"Verification log"` → `"Nhật ký kiểm tra"`, `"Feedback nếu từ chối..."` → `"Góp ý nếu từ chối..."`, `"approve"`/`"reject"` → `"Duyệt"`/`"Trả về"`).
  - Trong `slots.ts:160-163`: tách rõ nhãn `"Kiểm tra (Build/Test)"` cho `verification` và `"Review code"` cho `review_gemini`/`review_claude` thay vì gộp chung `"Kiểm thử"`.
  - Chuyển các chuỗi lỗi/trace hướng tới UI trong `scheduler.ts` (`unknown slot ...`, trace của hệ thống) và tiền tố `"AI Company"` ở `notify.ts` sang tiếng Việt `"Công ty AI"`.
  - Bỏ emoji `slot.icon` khỏi tooltip `title` tại `app.js:381` (tuân thủ `docs/dashboard-ui.md`).

### P2-03. Hoàn thiện nhỏ ở tầng Core / Verify / Store / Tài liệu
- `src/orchestrator/conversation.ts:83`: thay `Math.max(0, ...matches)` bằng vòng `for` tránh tràn call stack khi text lớn.
- `src/orchestrator/planner.ts:189-199`: `newProjectDir` dùng `lstat` và chỉ coi là trống khi `err.code === "ENOENT"`; cải thiện `extractJson` (ưu tiên khối JSON cuối cùng hợp lệ / fallback tìm cân bằng `{...}` thay vì fence đầu tiên).
- `src/orchestrator/scheduler.ts:1647`: kiểm tra lại `if (this.state.paused) return` ngay trước `startWorker`; kiểm tra `if (!plan) return` ở `notifyIfPlanFinished` (`scheduler.ts:1833`); tính `dependentsIndex(idx)` 1 lần trong `slotSnapshot` thay vì gọi lại `O(T^2)` trong `taskSnapshot`; gán `slotId: BOSS_ID` cho `emitLive("rebalance", ...)`.
- `src/orchestrator/pipeline.ts:1000-1014`: gọi `recordFeedback(task, "ceo", "ceo", change)` trong `amendShippedTask`.
- `src/verify/roleChecks.ts:42, 53, 55, 140`: siết `isTestFile` (bỏ nhận nhầm `test_data.json`, thêm cờ `/i`); giảm false positive của `SECRET_PATTERNS[6]` trong file test; cải thiện `checkIosDestination` hỗ trợ `OS=` và `id=<UDID>`.
- `src/verify/screenshot.ts:16-31, 96`: gọi `server.closeAllConnections()` và bổ sung MIME `.webp`, `.ico`, `.ttf`, `.otf`, `.avif`, `.mp4`, `.txt`.
- `src/verify/survey.ts:63-64`: nhận diện thêm `@Test` (Swift Testing), `*_test.py`, `*.test.ts`, `*.spec.js`, `*_test.go`.
- `src/agents/verdict.ts:9, 20, 49`: hỗ trợ `- VERDICT: APPROVE` / dấu `!`, tránh khớp nhầm dòng trích dẫn `> VERDICT:`, giữ lại `followUp.usage`.
- `src/agents/muse.ts:84, 605`: dùng `path.basename` thay vì `.split("/").pop()`.
- `src/agents/imageParts.ts:19-20`: kiểm tra giới hạn dung lượng ảnh (vd `<= 20 MB`) trước khi đọc & base64.
- `src/agents/context.ts:39`: tính độ dài fence động (lớn hơn chuỗi backtick dài nhất trong nội dung file) thay vì cứng 4 dấu ```` ```` ````.
- `src/store/taskStore.ts:18`, `planStore.ts:17-22`, `callLogStore.ts:10`: dùng `randomBytes(3).toString("hex")` cho `newTaskId`; bỏ `existsSync` đồng bộ (dùng `readFile` + phân biệt `ENOENT` vs JSON hỏng để log cảnh báo); tách prefix rõ cho `plan:` trong `callLogStore.fileFor` tránh va chạm tên file `plan:x` vs `plan_x`.
- **Tài liệu & Sơ đồ lệch thực tế:**
  - `.env.example:71-73` mâu thuẫn với dòng 78 (sửa lại: chỉ bước `architecture` dùng `Read,Grep,Glob`, bước `final-review` không dùng công cụ).
  - `.env.example:191` ghi `"Muse is always 1 (one browser)"` — cập nhật cho khớp với `MUSE_PROFILE_DIRS` / `MUSE_CONCURRENCY` ở dòng 128.
  - `src/dashboard/public/flow-diagrams/cong-ty-ai.html` cũ hơn `cong-ty-ai.archify.json` (09:40 vs 11:47 ngày 04/12/2026) — xuất lại HTML bằng quy trình Archify ở `docs/flow-diagrams.md` sau khi hoàn tất các thay đổi code & commit.

---

## 5. Đề xuất nâng cấp (`U1`..`U10`)

### Gói 1 — Nâng cấp hạ tầng & độ tin cậy (Nên làm ngay sau P0/P1)

- **U1. Chính sách dọn rác & nén lưu trữ cho `data/`:**
  - Tự động dọn thư mục shadow trong `data/workspaces/` quá N ngày không đụng tới (vd 14 ngày) và thêm API/nút dọn thủ công.
  - Nén hoặc giới hạn lưu trữ cho `data/calls/*.jsonl` của các task đã `done` quá N ngày; duy trì bộ nhớ đệm chỉ mục nhẹ (`TaskMeta`) trong `taskStore.ts` để `listAllTasks()` / `projects()` / `scoreboard()` không phải `JSON.parse` hàng trăm file mỗi lần mở tab.
- **U2. Tự phục hồi sau crash lúc khởi động (`Company.init()`):**
  - Khi server khởi động lại, phát hiện các kế hoạch có `status: "approved"` nhưng chưa ghi task vào `state.slots` (crash giữa `savePlan` và `mutateState` ở `scheduler.ts:970`), phát hiện task có `redoRequested` còn treo ở trạng thái không chạy, và dọn các file `*.tmp-*` mồ côi trong `data/`.
- **U3. Chạy `runVerification` trong hộp cát macOS (`sandbox-exec`) tùy chọn:**
  - Tương tự `VIDEO_CLAUDE_SANDBOX=1` đã có ở Auto Video (`src/integrations/video/sandbox.ts`), bổ sung tùy chọn `VERIFY_SANDBOX=1` giới hạn quyền ghi của lệnh build/test chỉ trong `runCwd` và `/tmp`, chặn đọc `~/.ssh`, `~/.aws`, `~/.env` của máy chủ.
- **U4. Thay 3 hộp `window.confirm()` bằng hộp thoại `#modal` đồng nhất:**
  - Thay `confirm()` ở các nút Dừng, Đặt lại, Duyệt tất cả (`app.js:2291-2300`) bằng `#modal` in-page có hiện rõ số task đang chạy / số cảnh báo đỏ và giữ focus trap.

### Gói 2 — Nâng cấp trải nghiệm CEO & tính năng (Hỏi CEO chốt trước khi triển khai)

- **U5. Nối thông báo Telegram cho các mốc chính của Công ty AI + Deep-link:**
  - Hiện Telegram (`src/dashboard/telegram.ts`) chỉ bắn sự kiện cho Auto Video và `agyQuotaExhausted`. Đề xuất nối thêm (có batching 4s giống `notify.ts`) cho 4 mốc của Công ty AI: kế hoạch xong chờ duyệt, task tới `checkpoint_final`, task gặp lỗi dừng, và toàn kế hoạch hoàn tất — kèm nút mở thẳng `/?task=<id>` hoặc `/?inbox=waiting` để duyệt nhanh trên điện thoại qua Tailscale.
- **U6. Nâng cấp Hộp duyệt CEO (`#inbox`) theo chuẩn "bàn dựng" giống Auto Video:**
  - Hiện tóm tắt diff file + kết quả kiểm tra ngay trong mục chờ duyệt (không phải bật qua lại giữa `#inbox` và `#drawer`).
  - Hỗ trợ phím tắt `⌘↵` duyệt, `J`/`K` chuyển mục tiếp theo, tự động chuyển sang mục chờ duyệt kế tiếp sau khi xử lý.
  - Lưu `state.snoozed` ("Để sau") vào `localStorage` và gửi `excludeIds` lên `POST /api/approve-all` để không duyệt nhầm mục CEO đã gác lại.
- **U7. Nâng cấp tab "Hội thoại AI":**
  - Chuyển sang append/patch DOM từng tin nhắn mới thay vì thay toàn bộ `#view-talk.innerHTML` (giữ được vùng bôi đen chữ để copy).
  - Thêm lọc nhanh theo AI (`Tất cả` / `Claude` / `Gemini` / `Muse`), tìm kiếm từ khóa trong hội thoại, và nút "Sao chép" trên mỗi khối prompt/reply.
- **U8. Sơ đồ tổ chức: thu gọn theo 5 khối & tìm kiếm nhanh:**
  - Cho phép thu gọn/mở rộng từng khối trong 5 khối trên sơ đồ và thêm ô lọc/tìm nhanh tên task hoặc nhân sự ngay trên thanh viewbar.
- **U9. Hỗ trợ chỉ thị `DELETE: <path>` trong `applyFiles.ts`:**
  - Hiện Muse chỉ có thể tạo hoặc ghi đè file (`FILE:`), không thể xóa file cũ khi refactor (nằm trong danh sách `FILES:`). Có thể bổ sung cú pháp `DELETE: path` đi kèm kiểm tra `allowedFilesFrom` và hỗ trợ hoàn tác ở `gitProject.ts`.
- **U10. Bảng hiển thị "Model đang dùng" ở tab Công ty AI (tương tự Auto Video):**
  - Thêm khung gập nhỏ (hoặc trong cài đặt/topbar) hiển thị rõ cấu hình model lúc chạy cho từng bước: Lập kế hoạch (`CLAUDE_MODEL_PLAN`), Thẩm định kế hoạch (`GEMINI_MODEL_PLAN_REVIEW`), Ý tưởng/Thẩm định architecture/Review (`GEMINI_MODEL_STRONG` qua `agy`), Thiết kế/Review theo tier (`CLAUDE_MODEL_STRONG`/`LIGHT`/`REVIEW`), và số tài khoản Muse đang hoạt động.

---

## 6. Lộ trình thực thi đề xuất (cho AI xử lý)

AI thực thi nên làm tuần tự theo 6 đợt nhỏ để kiểm soát rủi ro và giữ bộ test luôn xanh sau mỗi đợt:

| Đợt | Nội dung | Mục bao gồm | Lệnh kiểm chứng |
|---|---|---|---|
| **Đợt 1** | Bảo mật & Chặn mất dữ liệu | `P0-01` → `P0-08` | `npx tsc -p . --noEmit` + `npx vitest run test/auth.test.ts test/notify.test.ts test/applyFiles.test.ts test/gitProject.test.ts test/isolation.test.ts test/roles.test.ts test/planner.test.ts` |
| **Đợt 2** | Lõi State Machine, Lock & Cancellation | `P0-09` → `P0-13`, `P1-01` → `P1-06` | `npx tsc -p . --noEmit` + `npx vitest run test/pipeline.test.ts test/pipelineGuards.test.ts test/archRevision.test.ts test/scheduler.test.ts test/control.test.ts test/agyQuota.test.ts test/quota.test.ts test/rebalance.test.ts test/contextPruning.test.ts test/runGuide.test.ts` |
| **Đợt 3** | Tầng Agents, Verify, Apply & Store | `P0-14`, `P1-07` → `P1-16` | `npx tsc -p . --noEmit` + `npx vitest run test/retry.test.ts test/gemini.test.ts test/claudeCliLean.test.ts test/antigravity.test.ts test/muse.test.ts test/streamParsers.test.ts test/fileChecks.test.ts test/atomicWrite.test.ts test/verdict.test.ts` |
| **Đợt 4** | Dashboard Backend, SSE & API | `P1-17` → `P1-21` | `npx tsc -p . --noEmit` + `npx vitest run test/auth.test.ts test/telegram.test.ts test/conversation.test.ts test/slots.test.ts` |
| **Đợt 5** | Frontend UI/UX, Scroll/IME, SVG, Light Mode, A11y & Mobile | `P0-15`, `P1-22` → `P1-28`, `U4` | `node --check src/dashboard/public/app.js && node --check src/dashboard/public/common.js` + chạy thử `MOCK_DELAY_MS=1200 npm run dashboard` kiểm tra cả Dark/Light mode & viewport `390×844` |
| **Đợt 6** | Dọn P2, Đồng bộ tiếng Việt/Tài liệu & Nâng cấp được duyệt | `P2-01` → `P2-03`, `U1` → `U3` (và `U5`..`U10` nếu CEO chốt) | Toàn bộ bộ test `npx vitest run` + `npx tsc -p . --noEmit` + xuất lại `cong-ty-ai.html` nếu sửa luồng |
