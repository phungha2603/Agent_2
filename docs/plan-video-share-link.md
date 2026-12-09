# Kế hoạch: đường dẫn chia sẻ video đã duyệt (Tailscale Funnel)

> Opus 5.5 viết ngày 2026-12-09, Sonnet triển khai. CEO chốt cùng ngày. Làm đúng thứ tự các bước; mỗi bước xong khi lệnh ở "Xong khi" qua.
> Mục tiêu: trên một video Auto Video đã duyệt, bấm "Tạo đường dẫn" để có link `https://<máy>.<tailnet>.ts.net:8443/v/<mã>`. Người ngoài mở link là xem được ngay trên điện thoại, không cần đăng nhập, không vào được dashboard.
> Đọc trước: `AGENTS.md`, `src/dashboard/auth.ts` (vì sao dashboard phải có đăng nhập), `docs/dashboard-ui.md`. `service.ts`, `server.ts`, `video.js` dài: Grep rồi Read có `offset`/`limit`.

## 0. Quyết định đã chốt (đừng hỏi lại)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Dùng **Tailscale Funnel**. Máy đã có quyền Funnel (cổng 443, 8443, 10000) và chứng chỉ cho `macbook-pro-ca-phng.tail1132ca.ts.net` (kiểm 2026-12-09) | CEO chốt |
| D2 | **Một cổng chia sẻ riêng**: server HTTP thứ hai trong cùng tiến trình dashboard, chỉ nghe `127.0.0.1:<VIDEO_SHARE_PORT>` (đề xuất 4100). Funnel trỏ cổng HTTPS 8443 vào cổng này. Cổng dashboard 4000 **không bao giờ** lên Funnel | Ai vào được dashboard là sai được agent viết và chạy code (`auth.ts`). Cổng 443 để dành cho `tailscale serve` của dashboard trong tailnet |
| D3 | Chỉ chia sẻ video ở chặng `approved` hoặc `published` **và** có file `output`. Kiểm khi tạo link **và** ở mỗi lần mở link (video quay lại chặng khác thì link thôi chạy) | CEO: "video đã duyệt" |
| D4 | Hạn mặc định **7 ngày**. Chọn được 1 ngày / 7 ngày / 30 ngày / Không hạn. Thu hồi được bất cứ lúc nào. Một video có nhiều link (mỗi lần gửi một link, thu hồi link này không ảnh hưởng link khác) | CEO chốt 7 ngày |
| D5 | Mã link: 16 byte ngẫu nhiên (`randomBytes(16).toString("base64url")`, 22 ký tự). Lưu ở `data/video/shares.json` qua `writeFileAtomic`. Không lưu đường dẫn tuyệt đối; file video lấy qua `video.filePath("job", jobId, name)` ở mỗi lần mở | Không đoán được; không lộ cấu trúc ổ đĩa |
| D6 | Cổng chia sẻ chỉ có: `GET /v/:token` (trang xem), `GET /v/:token/video.mp4`, `GET /v/:token/poster`, `GET /robots.txt`. Mọi đường khác trả 404 | Không có API nào ra ngoài |
| D7 | Trang xem: tiêu đề, khung video có ảnh bìa, dòng hạn link. Có thẻ Open Graph để Zalo/Messenger/Telegram hiện ảnh xem trước. Không tải tài nguyên ngoài; `noindex` | Gửi link qua chat là thấy ngay video gì |
| D8 | File phim phát thẳng trên web được, không mã hoá lại (H.264/AAC, `moov` đứng trước `mdat`; đo trên `film-dd155d1055e4.mp4` của video Haaland). `res.sendFile` đã hỗ trợ tua (Range, 206) | Đã kiểm |
| D9 | Cấu hình bằng 2 biến `.env`: `VIDEO_SHARE_PORT`, `VIDEO_SHARE_PUBLIC_URL`. Thiếu một trong hai thì không mở cổng chia sẻ, nút tạo link báo cách bật | Mặc định tắt cho tới khi CEO bật Funnel |
| D10 | Lệnh `tailscale funnel` do **CEO** chạy (mục 3), Sonnet không chạy | Mở cổng ra internet là việc của chủ máy |
| D11 | Không đếm lượt xem, không đặt mật khẩu cho link, không có nút tải về | Chưa được yêu cầu |

Hạn chế đã báo CEO: link chỉ xem được khi máy mở, dashboard chạy và Tailscale online; link lộ tên máy `macbook-pro-ca-phng` (đổi tên máy trong Tailscale thì link cũ chết); Funnel có giới hạn băng thông chưa đo, hợp vài người xem cùng lúc.

## 1. Việc không được làm

- Không gắn vào cổng chia sẻ bất kỳ thứ gì của app dashboard: không `express.static(public)`, không route `/api`, không dùng chung `app`.
- Không cho cổng chia sẻ nghe ở `0.0.0.0` hay IP Tailscale: luôn `127.0.0.1`, viết cứng.
- Không phục vụ file nào ngoài `output` và `thumbnail` của đúng video gắn với mã.
- Không ghi mã link vào log, Telegram hay thông báo.
- Không chạy `tailscale funnel`, `tailscale serve`, không sửa `.env` của CEO.
- Không commit/push khi CEO chưa bảo.

## 2. Các bước

### Bước 1. Kho link và luật (`src/integrations/video/share.ts`, file mới)

```ts
export interface ShareLink { token: string; jobId: string; createdAt: string; expiresAt: string | null; revokedAt?: string }
/** What the share page needs of a job; from VideoService.shareTarget. */
export interface ShareTarget { stage: VideoStage; output?: string; thumbnail?: string; title: string; description: string; format: VideoFormat }
export const SHARE_DAYS = [1, 7, 30, 0] as const; // 0 = never expires
export const SHARE_DEFAULT_DAYS = 7;

export class ShareLinks {
  constructor(file: string, target: (jobId: string) => ShareTarget | undefined, now?: () => number);
  init(): Promise<void>;                       // reads the file if present; drops links expired or revoked more than 30 days ago
  create(jobId: string, days: number): Promise<ShareLink>;
  list(jobId: string): (ShareLink & { state: "active" | "expired" | "revoked" })[]; // newest first
  revoke(token: string): Promise<void>;
  resolve(token: string): { link: ShareLink; target: ShareTarget } | "expired" | undefined;
}
```

Luật:
- `create`: `UserError` khi `days` không thuộc `SHARE_DAYS` ("Hạn link chỉ được 1, 7, 30 ngày hoặc không hạn."), khi không có video ("Không tìm thấy video."), khi chặng không phải `approved`/`published` ("Chỉ chia sẻ được video đã duyệt hoặc đã đăng."), khi không có `output` ("Video chưa có bản dựng."). `expiresAt = now + days × 86 400 000` (ISO), `null` khi `days === 0`.
- `resolve`: `undefined` khi mã sai dạng (`/^[A-Za-z0-9_-]{22}$/`), không có, đã thu hồi, video không còn, video không ở `approved`/`published`, hoặc không có `output`. `"expired"` khi quá hạn. Còn lại trả `{ link, target }`.
- `revoke`: `UserError("Không tìm thấy đường dẫn.")` khi mã không có. Thu hồi = ghi `revokedAt`.
- Ghi file: `writeFileAtomic(file, JSON.stringify({ links }, null, 2))` (`src/store/atomicWrite.ts`). Nối các lần ghi thành một chuỗi promise để hai lần bấm nhanh không ghi đè nhau.

Thêm vào `VideoService` (`service.ts`, ngay sau `filePath`, khoảng dòng 372) một hàm công khai:

```ts
/** What a share link shows of a job; undefined when the job is unknown. */
shareTarget(id: string): ShareTarget | undefined
```

Nội dung: `title = job.seo?.title || job.script?.title || job.topic`, `description = job.seo?.description || job.script?.description || ""`, cùng `stage`, `output`, `thumbnail`, `format`.

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### Bước 2. App của cổng chia sẻ (cũng trong `share.ts`)

```ts
export function sharePage(o: { token: string; publicUrl: string; link: ShareLink; target: ShareTarget }): string;
export function createShareApp(o: { links: ShareLinks; filePath: (jobId: string, name: string) => string | undefined; publicUrl: string }): express.Express;
```

`createShareApp`:
1. `app.disable("x-powered-by")`.
2. Kiểm `Host`: chỉ nhận tên máy của `publicUrl`, `127.0.0.1`, `localhost` (so phần tên, bỏ cổng; cách làm như `hostnameOf`/`hostGuard` trong `auth.ts`, viết lại gọn trong `share.ts` để `integrations/` không import `dashboard/`). Sai thì 403 chữ "Host không được phép.". Lần đầu bị từ chối thì `console.warn` tên host (không kèm đường dẫn) để dễ dò khi Funnel gửi Host khác dự kiến.
3. Header chung: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`.
4. `GET /robots.txt` → `User-agent: *\nDisallow: /\n`.
5. `GET /v/:token`: `resolve` → `undefined`: 404, trang ngắn "Đường dẫn không tồn tại hoặc đã bị thu hồi."; `"expired"`: 410, "Đường dẫn đã hết hạn."; có: 200 `sharePage(...)`. Mọi trang HTML: `Cache-Control: no-store` (thu hồi có hiệu lực ngay) và `Content-Security-Policy: default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
6. `GET /v/:token/video.mp4`: `resolve` phải ra kết quả có `link`, rồi `filePath(jobId, target.output)`; không có thì 404. `res.sendFile(abs, { headers: { "Cache-Control": "private, max-age=600" } })` (Range có sẵn).
7. `GET /v/:token/poster`: tương tự với `target.thumbnail`; không có ảnh bìa thì 404.
8. Mọi đường khác: 404 chữ trơn.

`sharePage`: HTML `lang="vi"`, mọi chữ lấy từ video phải escape (`& < > " '`). Gồm:
- `<title>` và `og:title` = `target.title`; `og:description` = 200 ký tự đầu của `target.description`; `og:type` = `video.other`.
- `og:image` = `${publicUrl}/v/${token}/poster` (chỉ khi có `thumbnail`); `twitter:card` = `summary_large_image`.
- `og:video` = `${publicUrl}/v/${token}/video.mp4`, `og:video:type` = `video/mp4`; `og:video:width`/`height` theo `format`: `short` 1080×1920, `square` 1080×1080, `long` 1920×1080.
- `<meta name="robots" content="noindex,nofollow">`.
- Thân trang: `<video controls playsinline preload="metadata" src="/v/${token}/video.mp4" poster="/v/${token}/poster">` (bỏ `poster` khi không có ảnh bìa). Đường dẫn **tuyệt đối từ gốc** (`/v/...`), vì trang nằm ở `/v/<mã>` không có dấu `/` cuối. Dưới video: tiêu đề và dòng "Đường dẫn hết hạn lúc HH:mm dd/MM/yyyy" (giờ Việt Nam, `Asia/Ho_Chi_Minh`) hoặc "Đường dẫn không có hạn".
- CSS viết trong trang: nền tối trơn, chữ hệ thống, cỡ chữ ≥ 12px, video rộng tối đa 100% và cao tối đa khoảng 80svh, căn giữa. Không emoji, không gradient, không glow (`docs/dashboard-ui.md`).

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### Bước 3. Nối vào dashboard (`src/dashboard/server.ts`)

1. Sau `const video = new VideoService(...)` (khoảng dòng 79):
   ```ts
   const shareLinks = new ShareLinks(path.join(video.dataDir, "shares.json"), (id) => video.shareTarget(id));
   const SHARE_PORT = Number(process.env.VIDEO_SHARE_PORT) || 0;
   const SHARE_URL = shareUrl(process.env.VIDEO_SHARE_PUBLIC_URL); // "" unless a valid https:// URL; strip the trailing "/"
   const shareOn = Boolean(SHARE_PORT && SHARE_URL);
   ```
   Có `VIDEO_SHARE_PUBLIC_URL` mà không phải `https://` thì `console.warn` và coi như tắt.
2. `await shareLinks.init();` cạnh `await video.init();`.
3. Route, trong phần "Auto Video tab" (đã nằm sau `basicAuth` và `csrfGuard`):
   - `GET /api/video/jobs/:id/shares` → `{ configured: shareOn, links: shareLinks.list(id).map((l) => ({ ...l, url: shareOn ? `${SHARE_URL}/v/${l.token}` : undefined })) }`
   - `POST /api/video/jobs/:id/shares` body `{ days }` → chưa bật thì `UserError("Chưa bật chia sẻ: đặt VIDEO_SHARE_PORT và VIDEO_SHARE_PUBLIC_URL trong .env, khởi động lại dashboard, rồi bật Tailscale Funnel (docs/operations.md).")`; có thì `create` và trả `{ link, url }`. `days` thiếu thì dùng `SHARE_DEFAULT_DAYS`.
   - `POST /api/video/shares/:token/revoke` → `revoke`.
4. Sau `app.listen(...)`:
   ```ts
   const shareServer = shareOn
     ? createShareApp({ links: shareLinks, filePath: (id, name) => video.filePath("job", id, name), publicUrl: SHARE_URL }).listen(SHARE_PORT, "127.0.0.1", () => console.log(`Video share server: http://127.0.0.1:${SHARE_PORT} → ${SHARE_URL}`))
     : undefined;
   ```
5. Trong `shutdown`: `shareServer?.close();` cạnh `server.close();`.

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### Bước 4. Giao diện (`src/dashboard/public/video.js`, CSS ở `style.css` cạnh các lớp `.vid-media`)

Trong khối bản dựng cuối (nhánh `job.stage === "final_review" || job.stage === "approved" || …`, khoảng dòng 1104), **chỉ khi** `job.stage` là `approved` hoặc `published` và có `job.output`: thêm một `<details class="small">` "Chia sẻ đường dẫn" ngay dưới phần `vid-media`.

- Mở ra thì gọi `GET /api/video/jobs/:id/shares` (giống cách `lazyBlock`/`fillLazy` tải khi mở, dòng 883–900; nhớ trạng thái mở như `lazyOpen` để khối không tự đóng khi danh sách video vẽ lại qua SSE).
- `configured: false`: chỉ hiện dòng hướng dẫn (cùng nội dung lỗi ở bước 3).
- `configured: true`:
  - Một hàng: `<select>` (1 ngày / **7 ngày**, chọn sẵn / 30 ngày / Không hạn) và nút "Tạo đường dẫn" (`data-action="vid-share-create"`).
  - Danh sách link, mới nhất trên cùng: ô `input readonly` chứa URL, nút "Chép" (`navigator.clipboard.writeText`; lỗi thì chọn sẵn chữ trong ô), chữ trạng thái ("hết hạn 16/12 21:30", "Không hạn", "Đã hết hạn", "Đã thu hồi") và nút "Thu hồi" (`data-action="vid-share-revoke"`, hỏi `confirm` trước) chỉ với link còn hạn.
  - Tạo xong thì tải lại danh sách và tự chép link mới.
- Xử lý `data-action` theo cách các nút khác trong `video.js` đang làm (tìm `"vid-stats-all"` để xem mẫu). Gọi POST bằng `post(url, body)` của `common.js` (tự hiện lỗi bằng `toast`), GET bằng `fetch` như `fillLazy`.
- Không emoji, chữ ≥ 12px, không gradient/glow.

**Xong khi:** `node --check src/dashboard/public/video.js` qua.

### Bước 5. Test (`test/videoShare.test.ts`, file mới)

Không mở cổng (chạy được trong sandbox), dùng file tạm, `target` giả và `now` giả:
1. `create(job, 7)`: mã khớp `/^[A-Za-z0-9_-]{22}$/`; `expiresAt` đúng bằng now + 7 ngày. `create(job, 0)` → `expiresAt === null`. `create(job, 5)` → `UserError`.
2. Video ở `final_review`, video không có `output`, video không có → `UserError`.
3. `resolve`: có kết quả; quá 7 ngày + 1 ms → `"expired"`; sau `revoke` → `undefined`; đổi chặng video sang `final_review` → `undefined`; video biến mất → `undefined`; mã sai dạng → `undefined`.
4. Lưu bền: một `ShareLinks` mới trên cùng file, sau `init`, thấy link cũ; link hết hạn hơn 30 ngày bị bỏ khi `init`.
5. `sharePage`: tiêu đề `<script>alert(1)</script>` bị escape; có `og:image` chỉ khi có ảnh bìa; `og:video` là URL tuyệt đối bắt đầu bằng `publicUrl`; `og:video:width` 1080 cho `short`.

Có mở cổng (giống `auth.test.ts`; chỉ chạy được ngoài sandbox): `createShareApp(...).listen(0, "127.0.0.1")` với một file `.mp4` giả (vài KB byte bất kỳ):
6. `GET /v/<mã>` → 200 `text/html`; `GET /v/<mã>/video.mp4` với `Range: bytes=0-99` → 206 và đúng 100 byte; `GET /api/video` → 404; `Host: evil.example` → 403; mã không có → 404; mã hết hạn → 410.

**Xong khi:** `npx vitest run test/videoShare.test.ts` qua (phần mở cổng chạy ngoài sandbox).

### Bước 6. Cấu hình và tài liệu

- `.env.example`, ngay dưới khối `DASHBOARD_PUBLIC_URL`:
  ```
  # Public share links for approved videos, served through Tailscale Funnel (docs/operations.md).
  # Both unset = no share server. It always listens on 127.0.0.1 only.
  # VIDEO_SHARE_PORT=4100
  # VIDEO_SHARE_PUBLIC_URL=https://<machine>.<tailnet>.ts.net:8443
  ```
- `docs/operations.md`: một gạch đầu dòng "Chia sẻ video ra ngoài (Tailscale Funnel)": các lệnh ở mục 3; không bao giờ funnel cổng 4000; tắt bằng `tailscale funnel --https=8443 off` (kiểm `tailscale funnel --help` trước); link chỉ sống khi máy mở và dashboard chạy; tên máy lộ trong link.
- `docs/auto-video.md`, mục "## Xuất bản và đo lường": một đoạn ngắn về link chia sẻ (ai tạo, hạn, thu hồi, cổng riêng).
- `AGENTS.md`, bảng "Muốn sửa X thì xem Y": thêm dòng "Auto Video: đường dẫn chia sẻ video đã duyệt | `integrations/video/share.ts` (`ShareLinks`, `createShareApp`, `sharePage`), route ở `dashboard/server.ts`, khối "Chia sẻ đường dẫn" ở `video.js`; bật Funnel ở [docs/operations.md](docs/operations.md)".

### Bước 7. Chạy cả bộ và báo CEO

`npx tsc -p . --noEmit`, `for f in src/dashboard/public/company/*.js; do node --check $f; done`, `node --check src/dashboard/public/video.js`, `npx vitest run` (ngoài sandbox). Báo CEO: số test qua, và các việc của CEO ở mục 3. Không commit/push khi CEO chưa bảo.

## 3. Phần CEO làm (sau khi Sonnet xong bước 1–7)

1. Mở app Tailscale; `tailscale status` phải thấy máy online (lúc kiểm 2026-12-09 máy đang Offline).
2. Thêm vào `.env`:
   ```
   VIDEO_SHARE_PORT=4100
   VIDEO_SHARE_PUBLIC_URL=https://macbook-pro-ca-phng.tail1132ca.ts.net:8443
   ```
3. Khởi động lại dashboard khi không có video đang chạy. Log phải có dòng `Video share server: http://127.0.0.1:4100 → https://…:8443`.
4. Chạy `tailscale funnel --bg --https=8443 4100` (cú pháp của Tailscale 1.106.3 đang cài). Kiểm bằng `tailscale funnel status`: có cổng 8443 trỏ `127.0.0.1:4100`, Funnel bật.
5. Nếu vẫn mở dashboard từ điện thoại trong tailnet như trước: `tailscale serve status`; trống thì `tailscale serve --bg 4000` (chỉ trong tailnet, không phải Funnel).
6. Thử: dashboard → video Haaland (đã duyệt) → "Chia sẻ đường dẫn" → "Tạo đường dẫn" (7 ngày) → mở link trên điện thoại **tắt Wi-Fi và tắt Tailscale** (dùng 4G). Phải xem được và tua được. Dán link vào Zalo hoặc Messenger phải thấy ảnh xem trước.
7. Bấm "Thu hồi", mở lại link: phải thấy "Đường dẫn không tồn tại hoặc đã bị thu hồi."
8. Nếu bước 6 ra "Host không được phép.", gửi dòng cảnh báo trong log dashboard cho AI sửa danh sách host.
