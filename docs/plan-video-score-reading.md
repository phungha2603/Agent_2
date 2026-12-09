# Kế hoạch: giọng đọc đọc tỉ số "1-2" thành "một hai"

> Opus 5.5 viết ngày 2026-12-09, Sonnet triển khai. CEO chốt cùng ngày. Làm đúng thứ tự các bước; mỗi bước xong khi lệnh ở "Xong khi" qua.
> Áp dụng cho video **tiếng Việt** của mọi kiểu dựng đọc giọng qua `voiceScene` (phim phong cách Lemo-Opuscar và AI phối hợp). LumReels tự đọc bằng server riêng: không đụng.
> Đọc trước: `AGENTS.md`. `service.ts`, `script.ts`, `collab.ts` dài: Grep rồi Read có `offset`/`limit`.

## 0. Quyết định đã chốt (đừng hỏi lại)

| # | Quyết định | Lý do |
|---|---|---|
| D1 | Giọng đọc đọc tỉ số `a-b` thành "a b" ("một hai"), không phải "một đến hai". Phụ đề, `onScreenText`, chữ trên hình **giữ nguyên** "1-2" | CEO chốt |
| D2 | Sơ đồ đội hình cũng vậy: `4-3-3` đọc "bốn ba ba", `4-2-3-1` đọc "bốn hai ba một". Nhận diện sơ đồ: 3–5 chữ số, mỗi số 1–6, **cộng lại bằng 10** (10 cầu thủ ngoài thủ môn) | CEO chốt "sửa luôn sơ đồ 4-3-3 hoặc các sơ đồ khác" |
| D3 | Sửa bằng code **trước khi gửi chữ cho VieNeu**; không sửa VieNeu hay thư viện `sea-g2p` của nó | Bộ chuẩn hoá của VieNeu đoán theo ngữ cảnh nên lúc đúng lúc sai (bảng đo ở mục 4) |
| D4 | Khoảng số có đơn vị hoặc `%` theo sau ("2-3 năm", "2-3%", "10-15 người") được đổi thành "2 đến 3 năm" cho giọng đọc | VieNeu đọc "Mất 2-3 năm" thành "ngày hai tháng ba năm", "thắng 2-3 trận" thành "hai ba trận" (đo 2026-12-09) |
| D5 | Ngày tháng (`ngày 12-5`), năm (`2024-2025`, `2025-26`), dãy số không phải sơ đồ (`1-2-3`, số điện thoại) **giữ nguyên** | VieNeu đã đọc đúng các dạng này |
| D6 | Chỉ video tiếng Việt: `langOf(job) === "vi"`. Video tiếng Anh giữ nguyên chữ | Không thuộc yêu cầu |
| D7 | Thêm luật kịch bản: tỉ số và sơ đồ viết bằng gạch nối và chữ số; không viết "2:1" hay "Barcelona 2, Man City 1"; khoảng số viết bằng chữ "đến". Luật có mặt ở đủ 4 prompt (`AGENTS.md`); ở hai prompt duyệt chỉ là gợi ý, **không** là mục bắt buộc sửa | "1:2" bị đọc "một trên hai"; "Barcelona 2, Man City 1" bị đọc tiếng Anh "two… one". Không bắt buộc ở bước duyệt để khỏi tốn thêm một vòng AI, vì code đã xử lý phần lớn |
| D8 | Tên file giọng (`line-<hash>.wav`) tính theo **câu đọc thật**. Câu không có tỉ số thì câu đọc giống câu gốc, nên tên cũ giữ nguyên và file cũ được dùng lại | Không đọc lại cả phim khi chỉ một câu đổi |
| D9 | Không dựng lại các video đã có (ví dụ video Haaland đã duyệt) | CEO chưa yêu cầu |

## 1. Việc không được làm

- Không sửa gì trong thư mục VieNeu-TTS (`VIENEU_DIR`) hay gói `sea-g2p`.
- Không đổi chữ hiển thị: `line.text`, `captions`, `narration.json`, `subtitles_vi.srt`, `onScreenText` vẫn là chữ gốc có "1-2".
- Không xử lý dấu hai chấm (`2:1`): dễ lẫn với giờ (`20:30`). Luật kịch bản D7 cấm viết tỉ số bằng dấu hai chấm.
- Không đụng `englishTts.ts`, `lumreels.ts`, `previewVoice`.
- Không đếm token/chi phí. Không commit/push khi CEO chưa bảo.

## 2. Các bước

### Bước 1. Hàm `spokenScores` (file mới `src/integrations/video/spokenText.ts`)

Chuyển bản mẫu dưới đây sang TypeScript (ES2022, không dùng `findLast`), export `spokenScores(text: string): string`. Bản mẫu đã chạy qua toàn bộ bảng test ở bước 2 và qua bộ chuẩn hoá của VieNeu (mục 4). Giữ nguyên logic; chỉ thêm kiểu, đổi tên biến nếu cần.

```js
const DASH = "[-‐‑–—]";
// Words that, within the last 6 words of the same sentence, mark a-b as a score.
const SCORE_WORDS = [
  "thắng", "thua", "hòa", "hoà", "hạ", "đánh bại", "vượt qua", "cầm hòa", "cầm hoà", "gỡ", "dẫn", "ấn định", "nâng",
  "rút ngắn", "san bằng", "tỉ số", "tỷ số", "chung cuộc", "kết quả", "cách biệt", "thất bại", "chiến thắng", "trận",
  "ngược dòng", "đè bẹp", "vùi dập", "luân lưu",
];
// One of the 2 words before a-b: a range or a time, left as written.
const RANGE_BEFORE = new Set(["từ", "khoảng", "chừng", "tầm", "độ", "phút", "giây", "ngày", "tháng", "năm", "mùa", "đoạn", "kỷ", "kỉ", "lúc", "tuổi", "top", "hạng", "trong", "mất", "cỡ", "gần", "hơn"]);
// The word right after a-b: a range with its unit.
const UNITS = new Set([
  "người", "trận", "bàn", "phút", "giây", "giờ", "ngày", "tuần", "tháng", "năm", "mùa", "lần", "điểm", "tuổi", "cầu", "đội",
  "cm", "mm", "m", "km", "kg", "g", "độ", "triệu", "tỷ", "tỉ", "nghìn", "ngàn", "trăm", "usd", "đô", "euro", "bảng", "đồng",
  "lượt", "cú", "pha", "quả", "vị", "bậc", "cái", "con", "chiếc", "%", "giải", "câu", "vòng",
]);
const words = (s) => s.toLowerCase().split(/[\s,()"“”'‘’]+/u).filter(Boolean);

export function spokenScores(text) {
  // Formations: 3–5 single digits 1–6 that add up to 10 outfield players (4-3-3, 4-2-3-1, 4-1-2-1-2).
  let out = text.replace(new RegExp(`(?<![\\d.,:/]|${DASH})[1-6](?:\\s*${DASH}\\s*[1-6]){2,4}(?![\\d]|${DASH}\\d|[.,:/]\\d)`, "gu"), (m) => {
    const parts = m.split(new RegExp(`\\s*${DASH}\\s*`, "u")).map(Number);
    return parts.reduce((a, b) => a + b, 0) === 10 ? parts.join(" ") : m;
  });
  const pair = new RegExp(`(?<![\\d.,:/]|${DASH}\\s?)(\\d{1,2})\\s*${DASH}\\s*(\\d{1,2})(?![\\d]|\\s*${DASH}\\s*\\d|[.,:/]\\d)`, "gu");
  out = out.replace(pair, (m, a, b, at, whole) => {
    const before = whole.slice(0, at);
    const sentence = before.split(/[.!?…;:\n]/u).pop() ?? "";
    const prev = words(sentence);
    const after = whole.slice(at + m.length);
    // "ngày 12-5" is a date, whatever follows it.
    if (prev[prev.length - 1] === "ngày") return m;
    const next = words(after.split(/[.!?…;:\n]/u)[0] ?? "")[0] ?? "";
    // A range with its unit: said "a đến b" outright (VieNeu reads "mất 2-3 năm" as a date).
    if (/^\s*%/u.test(after) || UNITS.has(next)) return `${a} đến ${b}`;
    if (prev.slice(-2).some((w) => RANGE_BEFORE.has(w))) return m;
    const ctx = ` ${prev.slice(-6).join(" ")} `;
    const scoreWord = SCORE_WORDS.some((w) => ctx.includes(` ${w} `));
    const rawPrev = sentence.trim().split(/\s+/u);
    const prevTok = rawPrev[rawPrev.length - 1] ?? "";
    // A team name right before or after ("Barcelona 2-1 Man City"); the first word of a sentence is capitalised anyway.
    const capPrev = rawPrev.length > 1 && /^\p{Lu}/u.test(prevTok);
    const capNext = /^\s*\p{Lu}/u.test(after);
    return scoreWord || capPrev || capNext ? `${a} ${b}` : m;
  });
  return out;
}
```

Comment trong mã chỉ giữ những dòng giải thích lý do (như trên), tiếng Anh.

**Xong khi:** `npx tsc -p . --noEmit` sạch.

### Bước 2. Test của hàm (file mới `test/spokenText.test.ts`)

Một `it.each` cho hai bảng sau (chép nguyên văn).

Bảng ĐỔI (vào → ra):

| Vào | Ra |
|---|---|
| `Haaland ghi bàn, nhưng Man City vẫn thua Barcelona 1-2.` | `Haaland ghi bàn, nhưng Man City vẫn thua Barcelona 1 2.` |
| `Phút 73, Semenyo chuyền vào, Haaland đánh đầu gỡ hòa 1-1.` | `Phút 73, Semenyo chuyền vào, Haaland đánh đầu gỡ hòa 1 1.` |
| `Theo Znews, anh cứa lòng, ấn định 2-1.` | `Theo Znews, anh cứa lòng, ấn định 2 1.` |
| `Man City dẫn 2-0 rồi thua 2-3.` | `Man City dẫn 2 0 rồi thua 2 3.` |
| `Họ thắng 3-2 sau hiệp phụ, 5-4 ở loạt luân lưu.` | `Họ thắng 3 2 sau hiệp phụ, 5 4 ở loạt luân lưu.` |
| `Barcelona 2-1 Man City là kết quả bất ngờ.` | `Barcelona 2 1 Man City là kết quả bất ngờ.` |
| `Tỉ số 1–2 khiến fan sốc.` (gạch ngang dài) | `Tỉ số 1 2 khiến fan sốc.` |
| `Thua 0-3 ở phút 45-50.` | `Thua 0 3 ở phút 45-50.` |
| `Đội hình 4-3-3 đổi sang 4-2-3-1 rồi 3-5-2.` | `Đội hình 4 3 3 đổi sang 4 2 3 1 rồi 3 5 2.` |
| `Kim cương 4-1-2-1-2 và 4-4-2.` | `Kim cương 4 1 2 1 2 và 4 4 2.` |
| `Arsenal thắng Chelsea 10-0.` | `Arsenal thắng Chelsea 10 0.` |
| `Từ 10-15 người.` | `Từ 10 đến 15 người.` |
| `Giá vàng tăng 2-3% trong tuần.` | `Giá vàng tăng 2 đến 3% trong tuần.` |
| `Mất 2-3 năm để hồi phục.` | `Mất 2 đến 3 năm để hồi phục.` |
| `Man City thắng 2-3 trận liên tiếp.` | `Man City thắng 2 đến 3 trận liên tiếp.` |
| `Khoảng 5-7 ngày.` | `Khoảng 5 đến 7 ngày.` |
| `Trong 3-4 tuần tới.` | `Trong 3 đến 4 tuần tới.` |
| `Họ ghi 1-2 bàn mỗi trận.` | `Họ ghi 1 đến 2 bàn mỗi trận.` |
| `Lãi suất 6-7 điểm phần trăm.` | `Lãi suất 6 đến 7 điểm phần trăm.` |
| `Nhiệt độ 30-35 độ.` | `Nhiệt độ 30 đến 35 độ.` |
| `Hà Nội cách 2-3 giờ bay.` | `Hà Nội cách 2 đến 3 giờ bay.` |

Bảng GIỮ NGUYÊN (ra = vào): `Ngày 12-5.` · `Ngày 12-5 năm nay.` · `Giai đoạn 2024-2025, mùa 2025-26.` · `Ngày 9-12-2026.` · `Dãy 1-2-3.` · `Phút 45-50 là lúc đổi người.` · `Mã 0912-345-678.` · `Không có số nào.`

**Xong khi:** `npx vitest run test/spokenText.test.ts` qua.

### Bước 3. Nối vào `voiceScene` (`src/integrations/video/service.ts`, hàm `voiceScene`, khoảng dòng 1896–1939)

Trong vòng `for (const [k, line] of scene.lines.entries())`:

1. Ngay sau dòng `const base = this.fxFor(voice);` thêm:
   ```ts
   const said = langOf(job) === "vi" ? spokenScores(line.text) : line.text;
   ```
   (`langOf` đã import trong file; import `spokenScores` từ `./spokenText.js`.)
2. Ở dòng tính `name` (`line-${…}.wav`), thay `line.text` bằng `said` ở **cả hai** nhánh `hash(...)`.
3. Ở `await this.deps.tts.synthesize(line.text, …)` thay `line.text` bằng `said`.
4. **Giữ nguyên** `line.text` ở mọi chỗ khác: `lower`/`key` (nhận câu có số để đọc chậm), `prev`, tên `scene-…wav`, và `captionChunksAligned(l.text, …)`.

Test (thêm vào `test/video.test.ts`, gần các test đọc giọng): bọc TTS giả để ghi lại chữ được gửi (cách làm như dòng 375–377: `const base = createMockTts(); const tts = { ...base, synthesize: async (text, voice, out) => (texts.push(text), base.synthesize(text, voice, out)) }`). Gọi `svc.voiceScene(job, scene, 0, dir)` với một job tối giản (`format: "short"`, không `language`) và cảnh có câu `Man City vẫn thua Barcelona 1-2.`. Kiểm:
- TTS nhận `Man City vẫn thua Barcelona 1 2.`
- `captions` nối lại vẫn chứa `1-2.`
- Cùng cảnh, job `language: "en"`: TTS nhận nguyên văn có `1-2`.

Nếu dựng job tối giản quá khó (thiếu trường bắt buộc), dựa vào một test đang chạy hết luồng làm video (tìm `voiceScene` hoặc `produceStyled` trong test) và thêm câu có tỉ số vào kịch bản giả của nó.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/video.test.ts test/spokenText.test.ts` qua.

### Bước 4. Luật kịch bản ở đủ 4 prompt

Trong `src/integrations/video/script.ts`, cạnh các hằng `SPOKEN_RULES`, `BREATH_RULE`, thêm:

```ts
/** How numbers are written so the voice reads them right (the voice gets scores and formations rewritten by spokenScores). */
export const NUMBER_RULE = `- Numbers read aloud: a score or a formation is written with digits and a hyphen ("thua 1-2", "sơ đồ 4-3-3") — never "2:1", never "Barcelona 2, Man City 1"; a range is written with the word "đến" ("từ 10 đến 15 người", "phút 45 đến 50"), never with a hyphen.`;
export const NUMBER_RULE_VI = `Số đọc thành tiếng: tỉ số và sơ đồ viết bằng chữ số và gạch nối ("thua 1-2", "sơ đồ 4-3-3"), không viết "2:1" hay "Barcelona 2, Man City 1"; khoảng số viết bằng chữ "đến" ("từ 10 đến 15 người"), không dùng gạch nối.`;
```

Chèn ở đâu (chỉ khi video tiếng Việt, `langOf(job) === "vi"`):

| Prompt | File, hàm | Chỗ chèn | Mức |
|---|---|---|---|
| Viết kịch bản (`VIDEO SCRIPT:`) | `script.ts`, `scriptPrompt` | Danh sách "Rules:", dòng ngay sau `${BREATH_RULE}` | Luật |
| Biên tập giữ chân (`SCRIPT POLISH:`) | `script.ts`, `polishPrompt` | Danh sách "Rules:", dòng ngay sau `${BREATH_RULE}` | Luật |
| Góp ý kịch bản phim phong cách (`SCRIPT CRITIQUE:`) | `collab.ts`, `styledCritiquePrompt` | Một dòng ngay sau đoạn `"onScreenText" là con số…`: `${NUMBER_RULE_VI} Câu viết sai luật này chỉ ghi ở GỢI Ý, không là mục PHẢI SỬA.` | Gợi ý |
| Duyệt kịch bản phim phong cách (`SCRIPT REVIEW:`) | `collab.ts`, `styledReviewPrompt` | Một dòng ngay sau đoạn `"onScreenText" is the scene's one hero number…`: `${NUMBER_RULE.slice(2)} A number written against this goes under GỢI Ý, never a reason to reject.` | Gợi ý |

Không đổi chữ đầu prompt (`VIDEO SCRIPT:`, `SCRIPT POLISH:`…): agent giả và `verdict.ts` nhận loại lời gọi bằng chữ đầu.

Test: trong file test đang kiểm nội dung prompt (tìm `SCRIPT POLISH:` hoặc `scriptPrompt(` trong `test/`), thêm kiểm: prompt tiếng Việt chứa `never "2:1"` (hoặc `không viết "2:1"` với bản góp ý), prompt tiếng Anh (`language: "en"`) không chứa.

**Xong khi:** `npx tsc -p . --noEmit` sạch; `npx vitest run test/video.test.ts test/videoEnglish.test.ts test/styledUsage.test.ts` qua.

### Bước 5. Kiểm bằng bộ chuẩn hoá thật của VieNeu (ngoài repo)

1. Viết các câu của bảng ĐỔI và GIỮ NGUYÊN (bước 2), mỗi câu một dòng, đã qua `spokenScores`, vào một file trong scratchpad. Ví dụ: `npx tsx -e "import { spokenScores } from './src/integrations/video/spokenText.ts'; …"` chạy từ thư mục repo.
2. Tạo `norm_file.py` trong scratchpad:
   ```python
   import sys
   sys.path.insert(0, "src")
   from vieneu_utils.phonemize_text import Normalizer
   n = Normalizer()
   for line in open(sys.argv[1], encoding="utf-8"):
       line = line.strip()
       if line: print(line, "=>", n.normalize(line))
   ```
3. Chạy trong thư mục VieNeu (`VIENEU_DIR` trong `.env`, hiện là `/Users/phungha/VieNeu-TTS`): `uv run python <scratchpad>/norm_file.py <scratchpad>/<file-câu>`.

**Xong khi:** kết quả khớp mục 4: tỉ số đọc "một hai", sơ đồ đọc "bốn ba ba", khoảng số đọc "đến", ngày tháng đọc "ngày … tháng …".

### Bước 6. Tài liệu

`docs/auto-video.md`, mục "## Âm thanh": thêm một gạch đầu dòng: giọng đọc nhận chữ qua `spokenScores` (`spokenText.ts`): tỉ số và sơ đồ đọc từng số ("1-2" → "một hai", "4-3-3" → "bốn ba ba"), khoảng số có đơn vị đọc "đến"; phụ đề giữ chữ gốc; chỉ video tiếng Việt; luật viết số `NUMBER_RULE` ở 4 prompt.

### Bước 7. Chạy cả bộ và báo CEO

`npx tsc -p . --noEmit` và `npx vitest run` (cả bộ chạy ngoài sandbox; 5 test mở cổng 127.0.0.1). Báo CEO: số test qua, kết quả bước 5. Không commit/push khi CEO chưa bảo.

## 3. Phần chờ CEO

- Khởi động lại dashboard khi không có video đang chạy, làm một video Thể thao mới từ tab Xu hướng, nghe các câu tỉ số trên điện thoại.
- Video đã duyệt (ví dụ Haaland) không dựng lại, trừ khi CEO bảo.

## 4. Số đo gốc (2026-12-09, bộ chuẩn hoá `sea-g2p` 0.9.1 trong VieNeu)

| Chữ gửi VieNeu | VieNeu đọc |
|---|---|
| `thua Barcelona 1-2` | một **đến** hai (sai) |
| `ấn định 2-1`, `dẫn 2-0`, `5-4 luân lưu` | hai **đến** một, hai **đến** không, năm **đến** bốn (sai) |
| `gỡ hòa 1-1`, `tổng tỉ số 4-3` | một một, bốn ba (đúng, nhưng do đoán) |
| `sơ đồ 4-3-3 và 4-2-3-1` | bốn **đến** ba ba, bốn **đến** hai ba **đến** một (sai) |
| `Mất 2-3 năm` | **ngày hai tháng ba năm** (sai) |
| `Barcelona 2, Man City 1` | barcelona **two**, man city **one** (sai) |
| `Tỉ số 1:2` | một **trên** hai (sai) |
| Sau `spokenScores`: `thua Barcelona 1 2`, `4 2 3 1`, `Mất 2 đến 3 năm` | một hai, bốn hai ba một, hai đến ba năm (đúng) |
| `Ngày 12-5`, `2024-2025`, `phút 45-50` (giữ nguyên) | ngày mười hai tháng năm, … đến …, bốn mươi lăm đến năm mươi (đúng) |
