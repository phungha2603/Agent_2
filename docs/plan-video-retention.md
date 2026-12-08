# Kế hoạch: biểu đồ giữ chân người xem → bài học cho kịch bản phim phong cách

Trạng thái: **Chờ chốt** (viết 2026-12-08). Phạm vi: chỉ kiểu dựng phim phong cách (`engine === "styled"`, nhận bằng `styledOf(job)`); AI phối hợp, LumReels, phim dài tập không đổi.

Ý tưởng lấy từ skill `yt-retention` của repo `Jakeschincariol/youtube-agent-skill` (MIT): tách ba vấn đề — mất người xem lúc mở đầu, điểm tụt đột ngột, tụt đều ở giữa — rồi nối điểm tụt với câu đang đọc. Không dùng mã của repo đó (xem mục 3).

## 1. Hiện trạng (kiểm 2026-12-08)

- Chưa có video nào đăng YouTube (0/9 video trong `data/video/jobs.json`), chưa có file token YouTube. Năm phim phong cách đều khổ dọc, 60 giây đến 3–5 phút, chưa đăng.
- Nên **hôm nay chưa có số liệu nào để học**. Việc đầu tiên thuộc về CEO: nối YouTube và đăng phim.
- Mốc thời gian đã có sẵn và chính xác: `styled.spans` (phim dựng từ 08/12/2026), hoặc `job.scenes[].durationSec` + `triggerMs` (phim cũ), và `film/narration.json` (cảnh, dòng, từng chữ).
- Cơ chế bài học có CEO duyệt đã có ở công ty AI (`org/lessons.ts`: đề xuất → duyệt → chèn vào prompt): dùng lại cách làm, không dùng chung dữ liệu.

## 2. Nguồn dữ liệu

YouTube Analytics API, báo cáo "Audience retention" (`GET youtubeanalytics.googleapis.com/v2/reports`, `dimensions=elapsedVideoTimeRatio`, `filters=video==ID`). Theo tài liệu Google (đọc 2026-12-08):

- Mỗi lượt hỏi **một video**, trả **100 điểm** cách đều (phim 2 phút: mỗi điểm 1,2 giây).
- `audienceWatchRatio`: tỷ lệ đang xem tại điểm đó, **vượt 1 được** khi người xem tua lại. `relativeRetentionPerformance` (0–1; 0,5 = trung vị): so với các video YouTube cùng độ dài. Thêm `startedWatching`, `stoppedWatching`, `totalSegmentImpressions`.
- Lọc được `audienceType` (ORGANIC…), `subscribedStatus`.
- Quyền: tài liệu ghi cả `yt-analytics.readonly` lẫn `youtube.readonly` đều đọc được số liệu không liên quan tiền. Token hiện có (`YOUTUBE_SCOPES`) đã có `youtube.readonly` nên **có thể không phải đăng nhập lại** — đây là suy ra từ bảng quyền, phải thử bằng token thật.
- **Tài liệu không nói**: số liệu trễ mấy ngày, cần tối thiểu bao nhiêu lượt xem, có trả cho video dọc/Shorts không. Phải đo ở pha A.
- Dự phòng: file CSV tải tay từ YouTube Studio (Analytics → Engagement → Audience retention).

## 3. Vì sao không dùng nguyên `retention.py`

Viết lại ba phép tính của nó rồi chạy trên một đường giả lập 100 điểm cho phim 115,5 giây (mốc cảnh thật của phim "lốp xe", cài sẵn một điểm tụt 5 điểm ở giây 65–70):

- "Mở đầu" tính cứng 30 giây = 26% một phim 2 phút; phim 60 giây là nửa phim.
- "Điểm tụt" lấy 5 bước dốc nhất: cả 5 rơi vào 5 giây đầu và giây cuối, **bỏ sót điểm tụt đã cài**.
- Không đọc đoạn đường đi lên (người xem tua lại), là tín hiệu tốt duy nhất của biểu đồ.

Cách đọc đề xuất (bản thử tìm đúng điểm tụt đã cài, đúng cảnh 8, đúng câu đang đọc):

- **Mở đầu** = phần mất trong cảnh 1 (mốc cuối cảnh lấy từ `spans`) và tỷ lệ còn lại ở giây 3.
- **Mức tụt đều** = trung vị điểm/giây của chính phim, sau cảnh 1, bỏ 5% cuối.
- **Từng cảnh** = phần mất thật chia cho phần mất nếu chỉ tụt đều (×1 = bình thường, ≥ ×2 = cảnh rò, âm = được xem lại).
- **Điểm tụt** = các bước liền nhau ≥ 3 lần mức tụt đều, gộp lại, kèm: cảnh, giây thứ mấy của cảnh, trước hay sau `triggerWord`, câu đang đọc.
- `relativeRetentionPerformance` trung bình để so phim này với video cùng độ dài.

## 4. Thiết kế ba lớp

1. **Bản đọc từng phim** (code, không AI): `job.retention` = số đo ở mục 3 + số lượt xem lúc đọc. Lấy khi bấm làm mới số liệu, chỉ cho phim phong cách đã đăng YouTube. Hiện ở màn xem video.
2. **Sổ cảnh** (code): mỗi cảnh của mỗi phim một dòng — thứ có lúc viết kịch bản (vị trí, độ dài, số từ/giây, `kind`, có `onScreenText` không, có con số không, `triggerWord` đến sau bao lâu, phong cách, kiểu mở đầu) và kết quả (hệ số mất, có điểm tụt, có xem lại). Đơn vị là cảnh nên mẫu lớn nhanh (10–13 dòng mỗi phim). Gộp theo từng đặc điểm, luôn kèm số cảnh và số phim.
3. **Bài học** (AI đề xuất, CEO duyệt): sau mỗi bản đọc, Claude nhận bản đọc + bảng gộp của sổ cảnh, viết tối đa 2 đề xuất dạng luật chung cho kịch bản, kèm bằng chứng (mấy phim, mấy cảnh, hệ số). Lưu `data/video/styled-lessons.json`, trạng thái chờ → CEO nhận/sửa/bỏ. Bài học đã nhận (tối đa 6, khoảng 600 ký tự) nối thành một khối vào prompt của phim phong cách: `scriptPrompt` (nhánh `film`), `polishPrompt` (bước "retention editor"), mục tay nghề của `styledReviewPrompt`. Viết như bằng chứng của kênh, là mục tiêu chứ không phải danh sách bắt buộc. Ba prompt này đã rẽ nhánh bằng `styledOf(job)` nên kiểu dựng khác không nhận.

## 5. Chặn nhiễu

- Dưới **300 lượt xem** thì không lập bản đọc (ở 300 lượt, một điểm tụt 5 điểm có sai số khoảng 1,3 điểm; tụt 2 điểm thì chưa tin được). Ngưỡng chỉnh sau pha A.
- Phần mất lúc mở đầu phụ thuộc cả tiêu đề, ảnh bìa và nguồn người xem (bảng tin Shorts lướt bỏ rất nhanh): ghi kèm, không so phim dọc với phim ngang.
- Bài học từ một phim ghi rõ "mới 1 phim"; khối trong prompt ghi số phim làm bằng chứng.
- Bỏ 5% cuối phim (ai cũng rời ở màn kết).
- Chỉ YouTube (Facebook không có số liệu này qua API đang dùng). Bài học tách theo ngôn ngữ kênh.

## 6. Các pha

**Pha A — thử ngoài repo (cần CEO làm trước):**
1. CEO: `npm run video:youtube-auth`, bật "YouTube Analytics API" trong dự án Google Cloud của `YOUTUBE_CLIENT_ID`, đăng công khai ít nhất một phim phong cách.
2. Script thử gọi báo cáo bằng token hiện có: `youtube.readonly` có đủ không; video dọc có số liệu không; trễ mấy ngày; ít lượt xem thì trả gì.
3. Chạy cách đọc ở mục 3 trên đường thật, chỉnh ngưỡng (3 lần, 300 lượt).

**Pha B — lớp 1** (sau khi chốt pha A): `retention.ts` (đọc đường + nhập CSV), nối vào làm mới số liệu, khung ở màn xem video, test bằng đường mẫu.

**Pha C — lớp 2 và 3**: sổ cảnh, đề xuất bài học + màn duyệt, khối bài học trong ba prompt, test "kiểu dựng khác không nhận", cập nhật sơ đồ `lemo-opuscar-kich-ban`.

Pha B viết và test được bằng đường mẫu/CSV trước khi có số thật; pha C chỉ có ích khi đã có vài phim đủ lượt xem.

## 7. Chưa biết

- Ba điều tài liệu không nói (mục 2).
- Cần bao nhiêu phim thì một bài học đáng tin: chưa có cơ sở, để CEO quyết từng bài.
- Bài học đã nhận có thật sự cải thiện phim sau không: cần so phim có và không có bài học, chưa thiết kế.
