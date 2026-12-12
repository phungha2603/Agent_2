# Phim phong cách: sửa theo góp ý của người xem (việc 25)

> Viết lại 2026-12-10, sau đợt soát EGM và 5 quyết định của CEO cùng ngày. "CEO" là chủ kênh (người dùng). Người làm: Sonnet.
> Phạm vi: chỉ **phim phong cách tiếng Việt** (`job.engine === "styled"`, Lemo-Opuscar). AI phối hợp, LumReels, phim dài tập và phim tiếng Anh giữ nguyên.
> Highlight dài hơn (G7) đã chuyển sang [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md) mục 7.
> Đọc trước: mục 0 của file này; [auto-video.md](auto-video.md) mục "Phim phong cách"; `AGENTS.md` mục "Quy ước cốt lõi".

**Điểm bắt đầu.** Khi CEO bảo "làm giai đoạn 0 việc 25": làm mục 9, theo thứ tự ghi ở mục 8, và dừng ở từng chỗ ghi **[dừng]**. Không làm gì ở mục 10–12 khi CEO chưa bảo đúng phần đó.

## 0. Đọc nhanh

### 0.1. Một phim phong cách đi qua những bước nào

1. **Tạo video** (`service.ts`, chỗ có `engine: "styled"`, khoảng dòng 1130): `job.styled` có `ending: 1`. Sau việc 25 nó có thêm `viewer` (mục 2, K12).
2. **Kịch bản.** Bốn prompt kịch bản: viết (`scriptPrompt`), Gemini phê bình (`styledCritiquePrompt`, tiếng Việt), Claude duyệt (`styledReviewPrompt`), biên tập giữ chân người xem (`polishPrompt`). Luật kịch bản phải có ở đủ 4 prompt: thiếu ở prompt phê bình thì Gemini đòi sửa ngược. `scriptLint` cảnh báo bằng code. Bài học chặng "Kịch bản" được chèn vào cả 4 prompt và chụp vào `styled.lessons.script` lúc vào bước.
3. **Chọn phong cách** (`styleDebate`). CEO duyệt kịch bản, có thể đổi phong cách (`setFilmStyle`, hàm này dựng lại `job.styled`).
4. **Đọc giọng**: `voiceScene` đọc từng dòng lời đọc bằng VieNeu, ghép với quãng nghỉ thành giọng của cảnh.
5. **Dựng** (`produceStyled` → `buildStyledFilm`): Claude CLI chạy 55–400 lượt, viết trang HTML/JS theo `styledFilmPrompt` rồi render `film.mp4`. `builtKey` là dấu vân tay của mọi đầu vào, gồm cả độ dài giọng: giọng đổi thì `builtKey` đổi và phim phải dựng lại (30–90 phút Claude).
6. **Đo và xem.** `measureStyledFilm` là máy đo bằng code: `filmCheck.mjs` đọc các hộp chữ trang tự báo (`window.TEXTS`), còn ffmpeg đo khung đứng yên và âm lượng; ghi chú của nó có `source: "check"`. `reviewStyledFilm`/`watchStyledFilm` là Gemini xem khung hình hoặc xem cả phim. Mọi ghi chú gộp thành `FilmIssue[]` cho `fixStyledFilm` (một vòng sửa). "Vòng 1" là lần xem đầu tiên của một bản dựng.
7. **Duyệt cuối** (`decideFinal`), rồi đăng. Sau "Duyệt xong", Claude đề xuất bài học.
8. `npm run video:film-metrics` in 7 chỉ số của từng phim đã dựng.

### 0.2. Quy ước chữ

- **Phim gắn cờ**: job có `styled.viewer` (K12). **Phim cũ**: không có trường này; mọi thứ của phim cũ giữ nguyên tuyệt đối.
- **Lượt chạy thật**: cho dashboard làm một video thật (tốn Claude). **Video kho**: video quay sẵn lấy từ Pixabay hoặc Commons. Không dùng cụm "video thật".
- **Dòng lời đọc**: một phần tử `scene.lines[]`. **Câu**: đoạn chữ kết thúc bằng `. ! ? …`; một dòng có thể có nhiều câu.
- **Tiếng**: một chữ tách theo khoảng trắng trong lời đọc (tiếng Việt: một âm tiết). Số như "2027" tính là một tiếng dù đọc dài hơn.
- **Tốc độ nói** = tiếng / (giây giọng − giây lặng). **Tốc độ cả phim** = tiếng / giây giọng, tính cả quãng nghỉ.
- **Ảnh báo**: ảnh lấy từ bài báo nguồn (`kind` là `og`, `figure` hoặc `img` trong `photos.json`). **Ảnh chụp tiêu đề**: `kind: "headline"`.
- **Ảnh chính**: ảnh là hình chính của cảnh. **Ảnh lớn được**: ảnh gốc đủ rộng để làm ảnh chính mà không vỡ (mục 11, 1D).
- Chữ trong khối mã, hoặc sau chữ "nguyên văn:", thì chép đúng từng chữ. Chữ khác là ý, người làm tự viết. Luật đưa vào prompt tiếng Anh viết bằng tiếng Anh; vào `styledCritiquePrompt` thì viết tiếng Việt.
- Số thập phân trong văn dùng dấu phẩy, trong mã dùng dấu chấm.

## 1. Góp ý và nơi xử lý

Góp ý của CEO và người xem sau các phim ngày 08–09/12/2026.

| # | Góp ý | Thử ở | Sửa ở |
|---|---|---|---|
| G1 | Ưu tiên chèn ảnh hoặc video thực tế hơn là vẽ bằng code | T6, T3 | 1D (ảnh), C2 (video kho) |
| G2 | Ảnh thực tế ghép vào phim phải to hơn các bản trước | T6 | 1D |
| G3 | Kịch bản nói về một thay đổi thì nên có ảnh thật trước và sau | Bài học L3, T4 | 1D (nếu L3 chưa đủ), C3 |
| G4 | Nói quá nhiều, nói nhanh: cần cô đọng hơn, nói chậm hơn | T1, bài học L1–L2 | 1B |
| G5 | Chỉ hiểu khi nghe; nhìn hình không nắm được thông tin | — (K11) | 1C |
| G6 | Từ tiếng Anh (Znews, Barca…) đọc không lưu loát, nghe như bị Việt hoá | T2 | C1 |
| G7 | Phim bóng đá: đoạn bàn thắng dài hơn, thêm tình huống nguy hiểm | T5 | Plan highlight, mục 7 |

## 2. Quyết định đã chốt

| # | Quyết định | Chốt bởi, ngày | Lý do |
|---|---|---|---|
| K1 | Chỉ phim phong cách | CEO, 2026-12-10 | |
| K2 | Phim 1–2 phút còn khoảng **230–300 từ**, mục tiêu mềm: `scriptLint` cảnh báo ngoài 207–330 từ (0,9×230 đến 1,1×300); người duyệt chỉ bác khi ngoài 207–330 từ. Các mốc độ dài khác suy ra từ tốc độ đo ở T1 (mục 11, 1B) | CEO, 2026-12-10 | Phim gần đây đều 1–2 phút, 351–428 từ |
| K3 | Ảnh và video thật đi trước. Phần vẽ bằng code dành cho thứ máy ảnh không chụp được (con số, cơ chế bên trong, so sánh, mốc thời gian) và các nét vẽ đè lên ảnh | CEO, 2026-12-10 | G1 |
| K4 | Video kho lấy từ **Pixabay** (CEO tự thêm `PIXABAY_API_KEY=` vào `.env`) và **Wikimedia Commons**. Không dùng Pexels | CEO, 2026-12-10 | Pexels không còn cấp khoá |
| K5 | Tốc độ đọc (T1) và cách đọc tên nước ngoài (T2) chốt sau khi CEO nghe bản thử | CEO, 2026-12-10 | |
| K6 | Thử trước, sửa code sau. Giai đoạn 0 không sửa `src/`. Mỗi giai đoạn, mỗi phần chỉ bắt đầu khi CEO bảo | CEO | Cách làm việc của CEO |
| K7 | **Ảnh báo được làm ảnh chính cỡ lớn**, nếu ảnh gốc đủ nét. Ảnh chụp tiêu đề giữ luật cũ. Thay D11 của [plan-video-sound-photos.md](plan-video-sound-photos.md) cho phim gắn cờ | CEO, 2026-12-10 | G1, G2. Rủi ro bản quyền ở mục 6 |
| K8 | **Chờ đủ 5 phim đo việc 24 rồi mới sửa `src/`** (Mốc A, mục 10) | CEO, 2026-12-10 | Giữ sạch phép đo chỉ số 7 của việc 24 |
| K9 | **G7 chuyển sang plan highlight. G6 chỉ áp cho phim phong cách** | CEO, 2026-12-10 | |
| K10 | **Thử luật "cô đọng" và "trước/sau" bằng bài học chặng Kịch bản** trước khi viết code (giai đoạn L, mục 10) | CEO, 2026-12-10 | Thử được trên phim làm hằng ngày, không tốn code |
| K11 | **Không làm bài thử xem tắt tiếng.** G5 chỉ sửa luật, đo bằng số cảnh có chữ khoá | CEO, 2026-12-10 | |
| K12 | Một cờ **`styled.viewer`** chứa **giá trị** (số từ, tốc độ, quãng nghỉ, mốc ảnh, bảng đọc tên), chụp lúc tạo video. Phim cũ không đổi; phim tiếng Anh không gắn cờ. Mỗi phần giai đoạn 1 thêm trường của nó vào cờ, nên phim nào mang luật nào thì đọc được từ job | Người viết kế hoạch, theo EGM | Đổi số về sau không làm phim đã dựng phải dựng lại. Phim tiếng Anh chưa có góp ý, và T1/T2 đo trên giọng Việt |
| K13 | Giai đoạn 1 chia theo góp ý (1A–1D). Mỗi phần một lần commit, đo riêng trên 2–3 phim | Người viết kế hoạch, theo EGM | Biết thay đổi nào làm phim tốt lên hay tệ đi |
| K14 | **Bỏ phần tốc độ đọc, quãng nghỉ, tách câu của 1B; giữ phần giảm số từ.** C2 và C3 để sau, chưa làm | CEO, 2026-12-10 | Nghe T1 thấy không cần; T1 cho thấy dòng lời đọc gần như luôn một câu. Các chỗ nhắc `pace`, `FILM_PACE`, `filmRate`, T1b ở file này không còn hiệu lực. CEO thử thêm tốc độ 0,84 / 0,80 / 0,76 rồi chốt không giảm tốc độ nữa |

## 3. Phương án đã cân nhắc

| Việc | Chọn | Phương án khác | Vì sao không chọn |
|---|---|---|---|
| G4 tốc độ | Cờ của phim + T1 | Chỉnh tốc độ giọng ngay ở Cài đặt → Giọng đọc | Áp cho mọi kiểu video và mọi giọng (trái K1); làm lệch phép đo việc 24 |
| G4 độ dài | Giảm số từ (K2) | Giữ số từ, chấp nhận phim dài hơn | CEO chốt giảm số từ |
| G3, G4 luật | Thử bằng bài học trước (K10) | Viết luật vào 4 prompt ngay | Bài học không cần code; chỉ đưa vào code khi bài học chưa đủ |
| G5 | Luật chữ khoá + đếm cảnh có chữ khoá | Gemini xem bản tắt tiếng mỗi phim, Claude chấm điểm | CEO không cần (K11); hệ thống lớn, tốn lượt Gemini, chỉ đo bản trước khi sửa |
| G1, G2 | Ảnh to theo luật + máy đo cỡ ảnh | Tự chọn phong cách tư liệu (`caption-news`…) khi đủ ảnh | Không góp ý nào đòi đổi phong cách; ngưỡng 8 ảnh phim nào cũng đạt; trái luật "Không đổi `autoStyles`" của plan ảnh cũ |
| Bản quyền ảnh | Mọi ảnh báo đủ nét được làm ảnh chính (K7) | Chỉ ảnh Commons và ảnh giấy phép mở | CEO chốt 2026-12-10 |
| Cờ | Một cờ `viewer` chứa giá trị (K12) | Cờ `pace = 1` trỏ tới hằng số | Hằng số đổi về sau thì phim đã dựng phải dựng lại; nhiều cờ dễ sót ở `setFilmStyle` |
| G6 cách làm | Bảng tĩnh trong code, chụp vào cờ | Kho từ điển có giao diện, Claude đề xuất cách đọc | Tên báo là tập đóng (`OUTLETS`); bảng nhỏ đủ dùng. Giao diện làm sau nếu bảng không đủ |
| G6 tầng | Thay chữ trước khi gửi VieNeu | Từ điển âm vị `phoneme_dict` của VieNeu | Máy chủ VieNeu mà repo gọi (kiểu OpenAI) không nhận từ điển; phải sửa `~/VieNeu-TTS`, nằm ngoài repo |
| G3 ảnh "trước" | Một đường dữ liệu trong bước nghiên cứu | Gọi Gemini lần hai sau nghiên cứu | Hỏi trùng; gọi `downloadSourcePhotos` lần hai xoá ảnh đã tải |

## 4. Quyết định cũ bị thay

| Luật cũ | Ở đâu | Luật mới | Áp cho | Xác nhận |
|---|---|---|---|---|
| D11: ảnh "không phủ kín khung", lý do "trích dẫn hợp lý" | [plan-video-sound-photos.md](plan-video-sound-photos.md); `photoSection`, `PHOTO_REVIEW`, `filmFixPrompt` | Ảnh báo lớn được là ảnh chính, rộng ≥ 85% bề ngang vùng an toàn | Phim có `viewer.photos` | CEO 2026-12-10 (K7) |
| Tối đa 1 ảnh mỗi cảnh, 6 ảnh mỗi phim | `filmPhotoRule` (`script.ts`), `photoSection` | Tối đa `viewer.photos.max` ảnh (CEO chốt ở T6, đề xuất 12); 2 ảnh một cảnh chỉ cho cặp trước/sau | Phim có `viewer.photos` | Chờ T6 |
| `onScreenText` để trống ở phần lớn cảnh; cảnh báo khi trên 60% cảnh có chữ | `FILM_TEXT_RULE`, `scriptLint` | Mọi cảnh có chữ khoá, trừ tối đa 2; chữ khoá là nhãn gắn vào vật trong hình | Phim có `viewer.sight` | CEO 2026-12-10 (G5, K11) |
| `WORDS["1-2m"]` = 220–390 | `script.ts` | 230–300 | Phim có `viewer.words` | CEO (K2) |
| H4, H7 | [plan-video-highlight-in-film.md](plan-video-highlight-in-film.md) | Xét ở mục 7 của file đó | | Chờ T5 |

Giữ nguyên, không bị thay:
- `DIRECTED_RULE` ("the picture shows the idea and the on-screen words only label it"): chữ khoá là nhãn gắn vào hình nên vẫn hợp luật này.
- "Không đổi `FOOTAGE_CATEGORY` / `autoStyles`" của plan ảnh cũ.

## 5. Mục tiêu đo được

Mốc đo 2026-12-10 trên 9 phim 1–2 phút, đều dựng **trước khi có bài học** của việc 24: `mwvo` Tottenham–Arsenal, `b3z5` Microsoft, `9utg` Nhà thờ hồng, `xqhg` Xe buýt 2027, `naqz` Barca–Man City, `dr8r` Haaland, `6j4w` MU, `i72z` Cược Ngoại hạng Anh, `nw46` Vàng (mã là 4 ký tự cuối của `vid-…`). Mốc đo tay; T0 đo lại bằng script và thay số ở cột "Mốc" nếu lệch.

| G | Chỉ số | Đo bằng | Mốc | Mục tiêu | Ai chốt mục tiêu |
|---|---|---|---|---|---|
| G4 | Tiếng mỗi phim 1–2 phút | T0, rồi 1A | 351–428 | 230–300 (cảnh báo ngoài 207–330) | CEO |
| G4 | Tốc độ nói | T0 (ffmpeg) | 4,1–5,0 tiếng/giây | Theo biến thể CEO chọn ở T1 | CEO |
| G4 | Cảnh quá 2 câu, mỗi phim | T0, rồi 1A | T0 đo | ≤ 2 | Đề xuất, CEO chốt ở L |
| G4 | Câu có từ 2 con số, mỗi phim | T0, rồi 1A | T0 đo | ≤ 1 | Đề xuất, CEO chốt ở L |
| G5 | Cảnh có chữ khoá | T0, rồi 1A | 4–7 trên 11–14 cảnh | ≥ số cảnh − 2 | Đề xuất |
| G1 | Ảnh dùng trong phim (dòng `photo:` trong `CREDITS`, không tính ảnh tiêu đề) | T0, rồi 1A | 2–5 trên 12–14 cảnh | ≥ 40% số cảnh | Đề xuất, CEO chốt ở T6 |
| G2 | Độ rộng trung vị của ảnh chính, theo % bề ngang vùng an toàn | Máy đo 1D | Khoảng 33–44% (320–430 px trên vùng an toàn 968 px của khung dọc) | ≥ 85% | Đề xuất, CEO chốt ở T6 |
| G3 | Cảnh kể thay đổi có đủ trước và sau | CEO đọc kịch bản | Chưa đo | Mọi cảnh như vậy | CEO |
| G6 | Tên trong bảng bị đọc sai, mỗi phim | CEO nghe | Chưa đo | 0 | CEO |
| Việc 24 | Chỉ số 7: lỗi thật ở vòng 1 | `npm run video:film-metrics` | 4,4 mỗi phim | Theo dõi | CEO |

## 6. Rủi ro và giới hạn

| Rủi ro | Mức | Cách giảm | Ai chốt |
|---|---|---|---|
| Ảnh báo làm ảnh chính cỡ lớn: lý do "trích dẫn hợp lý" (Điều 25 Luật SHTT) yếu đi; YouTube/Facebook có thể nhận khiếu nại | Vừa | Giữ dòng ghi nguồn trên hình và dòng trong `CREDITS`; `rightsChecks` vẫn cảnh báo ảnh báo; ảnh chỉ hiện ở cảnh nói đúng về nó; không chỉnh nội dung ảnh | CEO đã chấp nhận (K7) |
| Ảnh nhỏ bị phóng thì vỡ | Vừa | Chỉ "ảnh lớn được" mới làm ảnh chính: phóng tối đa 1,25 lần | Sonnet làm ở 1D |
| Bài học thua luật có sẵn và chỉ là gợi ý cho người phê bình, nên tác dụng có thể yếu | — | Đó chính là điều giai đoạn L đo | CEO ở L |
| Ít từ + đọc chậm: phim 1–2 phút có thể chỉ còn khoảng 80–100 giây | Thấp | Vẫn trong 1–2 phút; T1 báo độ dài dự kiến | CEO ở T1 |
| Ảnh to, chữ khoá mọi cảnh làm lượt dựng tăng, đi ngược chỉ số 5 | Thấp–vừa | Đo chỉ số 5 sau mỗi phần | CEO |
| Video kho bị hiểu là cảnh thật của sự kiện | Vừa | Nhãn "Minh hoạ" trên hình; luật không trình bày như sự kiện | C2 |
| Video Commons CC BY-SA bị cắt, vẽ đè là tác phẩm phái sinh | Thấp | Ghi tác giả và giấy phép trên hình và trong `CREDITS` | C2 |
| Điều khoản Pixabay chưa đọc (lưu tạm, cấm nhúng link trực tiếp…) | Chưa rõ | T3 đọc trước, C2 làm theo | CEO ở T3 |
| Khoá Pixabay nằm trong query string, có thể lộ qua nhật ký lỗi | Vừa | Không ghi URL có khoá ra nhật ký, lỗi chỉ ghi mã HTTP | T3, C2 |
| Dung lượng đĩa (video kho, khung tách) | Thấp | Dọn như `film/out` | C2 |

## 7. Việc không được làm (mọi giai đoạn)

- Không đổi AI phối hợp, LumReels, phim dài tập, phim tiếng Anh (K1, K12). Mọi nhánh mới đọc cờ bằng `viewerOf(job)` (1B), không tự kiểm `engine` hay `styledOf`.
- Không chép nguyên văn `STYLE.md`, `DIRECTOR.md`, `TECHNIQUE.md` của Lemo-Opuscar vào repo (CC BY-NC); prompt chỉ trỏ đường dẫn. Giữ khối ghi đè mục 13 (Maps) trong `styledFilmPrompt` và `userSettingsOnly: true` của lượt dựng.
- Không thêm ảnh hay video do AI tạo (Muse, Gemini) vào phim phong cách.
- Không đưa `PIXABAY_API_KEY` vào phiên dựng của Claude: code tải video trước khi dựng. Không in khoá ra nhật ký, test hay file. Không đọc `.env` bằng `cat` hay công cụ đọc file.
- Không lấy video từ trang báo hay kênh YouTube nào ngoài highlight chính chủ đã có (`highlightClubs.json`, hoặc link CEO dán tay đã xác nhận).
- Không bật công cụ cho bước Claude chấm điểm hay duyệt.
- Khi làm thử: không dựng lại phim cũ, không sửa gì trong `data/video/jobs/<id>/`; chép ra `~/film-feedback-trial/`.
- Không chạy lượt chạy thật, không khởi động lại dashboard, không đăng gì lên YouTube/Facebook khi CEO chưa cho.
- Không thêm bài học, không chấp nhận hay bỏ bài học thay CEO.
- Giao diện: không emoji làm icon, chữ ≥ 12 px, không glow/gradient ([dashboard-ui.md](dashboard-ui.md)).
- Chỉ commit khi CEO bảo; nhánh `claude/eager-ramanujan-ek5fpm`; commit viết tiếng Anh; cả bộ `npx vitest run` phải qua trước khi commit.
- Không ghi nhật ký phiên làm việc vào tài liệu. Kết quả thử chỉ ghi vào mục 13 và 14 của file này.

## 8. Thứ tự và chỗ dừng

```
Giai đoạn 0 (làm ngay, không sửa src/)
  T0 máy đo thử → T1 tốc độ → T2 đọc tên → T4 ảnh "trước" → T6 số đo ảnh → báo CEO [dừng]
  T3 video kho: khi CEO đã thêm PIXABAY_API_KEY → báo CEO [dừng]
Mốc A: 5 phim phong cách mới (bài học Dựng có, chưa thêm bài học Kịch bản) → đo việc 24 [dừng]
Giai đoạn L: CEO thêm 3 bài học Kịch bản → 3 phim → đo bằng T0 → CEO chốt từng bài [dừng]
Giai đoạn 1 (sửa src/, khi CEO bảo từng phần): 1A → 1B → 1C → 1D
  mỗi phần: code → test → báo CEO [dừng] → CEO bảo commit → CEO khởi động lại dashboard, làm 2–3 phim → đo → mục 14 [dừng]
Giai đoạn 2 (khi CEO bảo từng việc): C1 (sau T2 và 1B), C3 (nếu T4 đạt), C2 (nếu T3 đạt)
```

Vì sao L đứng sau Mốc A: bài học Kịch bản đổi kịch bản, mà kịch bản đổi thì số lỗi vòng 1 (chỉ số 7) cũng đổi. Thêm bài học Kịch bản trong lúc chờ 5 phim thì không còn biết chỉ số 7 đổi vì bài học Dựng hay vì kịch bản. CEO có thể đổi thứ tự này, nhưng khi đó việc 24 mất phép đo sạch.

Trong lúc chờ Mốc A, các bài học chặng Kịch bản do Claude đề xuất cứ để ở trạng thái chờ duyệt.

## 9. Giai đoạn 0 — làm thử ngoài repo

### 9.0. Quy ước chung

- Mọi script và file ra nằm trong `~/film-feedback-trial/t0` … `t6`; nhật ký và file tạm của `agy` nằm ở `~/film-feedback-trial/agy`. Không dùng scratchpad (mất khi hết phiên). Mỗi T có một `README.md` trong thư mục của nó.
- Không sửa `src/`, `test/` hay tài liệu khác. Kết quả chỉ ghi vào mục 13 file này.
- Script TypeScript là file `.mts`, chạy từ thư mục repo: `cd /Users/phungha/Agent_2 && npx tsx ~/film-feedback-trial/t1/make.mts`. Import code repo bằng **đường dẫn tuyệt đối**, như `~/highlight-cut-trial/locate.mts`, ví dụ `import { createVieneuTts } from "/Users/phungha/Agent_2/src/integrations/video/providers.ts";`.
- Biến môi trường: dòng đầu script gọi `process.loadEnvFile("/Users/phungha/Agent_2/.env")`. Không in, không ghi giá trị của biến nào.
- Giọng: `process.env.VIDEO_VOICE || "Hải Đăng"` (như `defaultVoice` ở `config.ts`; `defaultVoiceOf` của service là hàm riêng, không gọi được). Hiệu ứng giọng gốc là `NO_FX` (`voiceFx.ts`), vì `data/video/voice-settings.json` đang trống.
- VieNeu: `createVieneuTts({ baseUrl: process.env.VIENEU_URL || undefined, dir: process.env.VIENEU_DIR || undefined, apiKey: process.env.VIENEU_API_KEY || undefined, voicesDir: "/Users/phungha/Agent_2/data/video/voices" })`, giống `config.ts`. Luôn gọi `await tts.close()` trong `finally`; không gọi thì máy chủ giữ khoảng 1,4 GB thêm 10 phút. Nếu dashboard đang đọc giọng cho một video thì chờ nó xong rồi mới chạy.
- `agy`: `createAntigravityRunner({ bin: process.env.ANTIGRAVITY_CLI || "<home>/.local/bin/agy", model: process.env.VIDEO_VISUAL_MODEL || "gemini-4-hydrogen-high", workDir: "<home>/film-feedback-trial/agy", timeoutSec: 600, concurrency: 1 })`. **Không** dùng `data/antigravity` làm `workDir`: runner xoá file tạm trong thư mục đó lúc khởi tạo, sẽ phá lượt của dashboard đang chạy.
- Python đọc dữ liệu tải về chạy với `-I`. PIL dùng `~/lemo-opuscar/.venv/bin/python -I`; phiên âm dùng `~/VieNeu-TTS/.venv/bin/python -I`.

### T0. Máy đo thử

- Viết `~/film-feedback-trial/t0/measure.mts`, đối số tuỳ chọn là đuôi mã video (`measure.mts nw46 9utg`). Không có đối số thì đo mọi phim phong cách đã dựng: `engine === "styled"` và có `styled.builtKey`.
- Đọc `data/video/jobs.json`. Với mỗi phim, đọc thêm `data/video/jobs/<id>/film/narration.json` (`seconds`), `film/narration.wav`, `film/CREDITS`, `film/sources/photos.json`. File nào thiếu thì để ô trống.
- Mỗi phim một dòng, gồm các cột:
  - mã (4 ký tự), ngày tạo, `duration`;
  - số bài học Dựng và Kịch bản (`styled.lessons.build/script`, độ dài mảng);
  - số cảnh, số tiếng (tổng `words` của `script.scenes[].lines[].text`, đếm như `scriptLint`);
  - giây giọng, tốc độ cả phim;
  - tốc độ nói: chạy `ffmpeg -hide_banner -nostats -i film/narration.wav -af silencedetect=n=-40dB:d=0.15 -f null -`, cộng các `silence_duration`;
  - số cảnh có `onScreenText` khác rỗng;
  - số cảnh quá 2 câu: tách câu bằng `/(?<=[.!?…])\s+/` trên lời đọc của cảnh (các dòng nối bằng dấu cách);
  - số câu có từ 2 con số: số đếm bằng `/\d+(?:[.,]\d+)*(?:\s*[-–/]\s*\d+(?:[.,]\d+)*)*/g`, nên "2-1", "4-3-3", "1.250.000", "12/2026" mỗi cụm là một số;
  - số cảnh có chữ `photo:` trong `visual`;
  - số dòng `photo:` trong `CREDITS`: ảnh tiêu đề (`sources/headline-`) tách cột riêng;
  - số ảnh tải về theo `kind`.
- In bảng ra `t0/README.md`, ghi kèm `t0/films.json`. Dưới bảng, in trung vị của 9 phim mốc ở mục 5.
- **Xong khi**: bảng có đủ mọi phim phong cách đã dựng (14 phim lúc viết). Nếu số của 9 phim mốc lệch cột "Mốc" ở mục 5 quá 5% thì ghi số mới vào mục 13 kèm lý do lệch. Ghi luôn số đo cho 3 dòng "T0 đo" của mục 5.

### T1. Tốc độ đọc và quãng nghỉ

- **Lời đọc**: cảnh 1–3 của phim Vàng `vid-1796737532105-nw46` (`script.scenes[0..2]`).
- **Cách làm**: `~/film-feedback-trial/t1/make.mts` làm theo `voiceScene` (`service.ts`):
  - Mỗi dòng lời đọc: chữ qua `spokenScores` (`spokenText.ts`); tốc độ áp bằng `applyFx` (`voiceFx.ts`) với ffmpeg `"ffmpeg"`; ghép bằng `concatPcm` + `encodeWav` (`media.ts`).
  - **Câu khoá tối đa một mỗi cảnh**: là dòng đầu tiên có chữ số, hoặc có một chữ dài ≥ 3 ký tự của `onScreenText`. Đây là luật 1B sẽ viết vào code (code hiện nay coi mọi dòng như vậy là câu khoá). Câu khoá đọc chậm thêm `0.95`, có quãng nghỉ BEAT đứng trước. Sau câu hỏi cũng nghỉ BEAT. Chỗ khác nghỉ LINE. Cuối cảnh thêm đuôi cảnh.
- **Biến thể** (7 file):
  - 3 tốc độ (1,00 · 0,92 · 0,88) × 2 bộ quãng nghỉ: "hiện tại" (LINE 0,30 · BEAT 0,55 · đuôi cảnh 0,45 giây) và "dài" (0,45 · 0,70 · 0,60).
  - Thêm 1 file "tách câu": tốc độ 0,92, quãng nghỉ dài; mỗi câu trong một dòng lời đọc được đọc riêng, giữa các câu nghỉ LINE.
  - Tên file: `t1-<tốc độ>-<hien-tai|dai>[-tach-cau].wav`, ví dụ `t1-0.92-dai.wav`.
- **Giao nộp**: 7 file và `t1/README.md`, gồm bảng: file, tốc độ, quãng nghỉ, giây, tốc độ nói, tốc độ cả phim.
- **[dừng]** CEO nghe và chọn một biến thể.
- **T1b**, sau khi CEO chọn: đọc **cả** kịch bản `nw46` bằng biến thể đó, đo tốc độ nói và tốc độ cả phim. Ghi thêm độ dài dự kiến của phim 230 từ và 300 từ (= số từ / tốc độ cả phim).
- **Xong khi**: mục 13 có tốc độ, 3 quãng nghỉ, có tách câu hay không, tốc độ nói và tốc độ cả phim của T1b. Đây là số của `FILM_PACE` ở 1B.

### T2. Đọc tên và từ tiếng Anh

- **22 mục thử** (21 từ và 1 câu đối chứng):
  - Nhóm 1, từ và tên tiếng Anh: Microsoft, Champions League, check-in, Man City, Arsenal, Tottenham.
  - Nhóm 2, tên không phải tiếng Anh: Barca, Barcelona, Donnarumma, Guardiola, Kudus, Haaland.
  - Nhóm 3, tên Việt viết chữ La-tinh: Znews, VnExpress, VinFast, Vietcombank.
  - Nhóm 4, viết tắt: AI, OTP, QR, CNBC, SJC.
  - Câu đối chứng toàn tiếng Việt: "Ngoại hạng Anh có thêm một vòng đấu."
- **Câu mang từ**: ưu tiên câu thật trong kịch bản của 9 phim mốc; không có thì một câu ngắn như "Theo Znews, Barca thắng Man City hai một."
- **Biến thể** của mỗi từ (giọng và tốc độ theo T1; nếu T1 chưa chốt thì tốc độ 1,0):
  - A: nguyên văn.
  - B: **một** cách viết lại để bộ phiên âm tiếng Anh của VieNeu ra gần âm gốc, ví dụ "Barsa", "Zee News", "A I".
  - C: viết theo cách đọc của người Việt, ví dụ "Bác-xa", "Dét niu", "ây ai", "ô tê pê".
  - Viết đủ chữ A/B/C của 21 từ vào bảng README trước khi đọc.
- **In phiên âm** từng biến thể, đúng như máy chủ VieNeu làm:
  ```
  ~/VieNeu-TTS/.venv/bin/python -I -c 'import sys; sys.path.insert(0, "/Users/phungha/VieNeu-TTS/src"); from vieneu_utils.phonemize_text import phonemize_with_dict; print(phonemize_with_dict(sys.argv[1]))' "<câu>"
  ```
- **Tên file**: `t2/<từ viết thường, bỏ dấu, dấu cách thành ->-A|B|C.wav`, ví dụ `t2/man-city-B.wav`.
- **Giao nộp**: các file wav và `t2/README.md`, gồm bảng: nhóm, từ, chữ A/B/C, phiên âm A/B/C.
- **[dừng]** CEO nghe và chọn cách đọc cho **từng nhóm**, kèm từ ngoại lệ nếu có.
- **Xong khi**: mục 13 ghi cách chọn của từng nhóm và các ngoại lệ. Đây là đầu vào của C1.

### T4. Tìm ảnh "trước khi thay đổi"

- **Chủ đề**:
  - `vid-1796821264364-9utg` (nhà thờ trang trí hồng mùa Giáng sinh): thay đổi nhìn thấy được.
  - `vid-1796821241681-xqhg` (xe buýt miễn vé 2027): thay đổi về giá. Đây là phép đối chứng, kỳ vọng kết quả "không cần ảnh trước, dùng bảng cũ → mới".
- **Hỏi Gemini** bằng `agy` (cách gọi ở 9.0), tối đa 4 lượt. Ghi câu hỏi vào `t4/prompt.txt`, nguyên văn:
  > Chủ đề: <topic>. Nếu chủ đề nói về một thay đổi nhìn thấy được (công trình, con đường, phương tiện, sản phẩm, đội hình…), tìm 2–3 trang web (bài báo hoặc trang Wikimedia Commons) có ảnh chụp trạng thái TRƯỚC thay đổi. Mỗi dòng: `TRƯỚC: <url> | <năm chụp> | <ảnh cho thấy gì>`. Nếu thay đổi không nhìn thấy được (giá, luật) hoặc không tìm được, trả lời đúng một dòng `KHÔNG CÓ: <lý do>`. Không bịa đường dẫn.
- **Tải ảnh**, mỗi chủ đề đúng một lần:
  - Gom mọi URL của chủ đề thành một chuỗi, gọi `fetchSources(chuỗi)` (`brief.ts`; hàm đã chặn địa chỉ nội bộ).
  - Rồi gọi `downloadSourcePhotos(docs, "<home>/film-feedback-trial/t4/<mã>")` (`sourcePhotos.ts`). Không gọi hai lần cho cùng thư mục: hàm ghi đè `photos.json` và đánh số lại tên file.
- **Commons**: chép `src/integrations/video/commonsPhoto.mjs` thành `t4/commons-photo.mjs` (file ghi kết quả cạnh chính nó), rồi chạy `node t4/commons-photo.mjs "<cụm có năm>"`, ví dụ "<tên nhà thờ> 2019".
- **Giao nộp**: `t4/README.md`: số link Gemini trả, số link đọc được, số ảnh tải được, cột trống "CEO: đúng là ảnh trước?".
- **Xong khi**: CEO quyết làm C3 hay không; ghi vào mục 13.

### T6. Số đo ảnh

Chỉ đọc dữ liệu, không gọi AI. Dùng lại `t0/films.json` và đọc thêm `film/sources/photos.json` của mọi phim phong cách đã dựng.

- Mỗi phim một dòng:
  - số ảnh tải về theo `kind`;
  - số ảnh có `width` và số ảnh thiếu `width`;
  - số **ảnh lớn được**: `kind` khác `headline` và `width` ≥ 659 px với khung dọc, ≥ 1176 px với khung ngang, ≥ 661 px với khung vuông. Mốc này bằng 85% bề ngang vùng an toàn chia 1,25 (vùng an toàn rộng 968, 1728 và 972 px; lấy từ `safeZone` và `FRAME` ở `styledFilm.ts`);
  - số cảnh kịch bản xin ảnh (`photo:` trong `visual`) và số ảnh thật sự dùng (dòng `photo:` trong `CREDITS`).
- Dưới bảng, ghi đề xuất cho CEO:
  - `max`: số ảnh tối đa mỗi phim. Đề xuất 12, nhưng không quá trung vị số ảnh lớn được cộng 2.
  - Bốn mốc cỡ ảnh: ảnh chính ≥ 85% bề ngang vùng an toàn; máy đo báo khi ảnh chính một mình dưới 70%, hoặc mỗi ảnh của cặp trước/sau dưới 40%; phóng tối đa 1,25 lần.
- **Xong khi**: CEO chốt `max` và bốn mốc (hoặc giữ đề xuất); ghi vào mục 13.

### T3. Có đủ video kho dùng được không (Pixabay, Commons)

- **Điều kiện**: CEO đã thêm `PIXABAY_API_KEY` vào `.env`. Script lấy khoá qua `process.loadEnvFile`. Không in khoá, không ghi khoá hay URL có khoá vào file hay nhật ký; lỗi chỉ ghi mã HTTP.
- **Đọc điều khoản** trước khi gọi: https://pixabay.com/api/docs/ và https://pixabay.com/service/license-summary/. Ghi vào README: yêu cầu lưu tạm kết quả, cấm nhúng link trực tiếp, ghi nguồn, giới hạn lượt gọi, điều cấm (nhãn hiệu, người nhận ra được…).
- **Chủ đề**: 5 chủ đề, mỗi chủ đề 2 cụm tìm kiếm tiếng Anh:
  - Nhà thờ hồng: "pink church", "church christmas lights".
  - Xe buýt: "Ho Chi Minh City bus", "Saigon traffic".
  - Vàng: "gold bars", "jewelry store".
  - Barca–Man City: "football stadium crowd", "soccer fans".
  - Microsoft AI: "artificial intelligence", "server room".
- **Pixabay**: `GET https://pixabay.com/api/videos/?key=…&q=<cụm>&per_page=20&safesearch=true`, tối đa 40 lượt.
  - "Số kết quả" là `totalHits`.
  - Mỗi `hit` ghi: `duration`, `videos.medium` và `videos.large` (`width`, `height`, `size`), `tags`, `user`, `pageURL`.
- **Commons**: `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=filetype:video%20<cụm>&prop=videoinfo&viprop=url|size|mime|extmetadata|derivatives`.
  - User-Agent như `commonsPhoto.mjs`. Giấy phép lọc bằng `allowedLicense` của file đó (chép hàm sang script).
  - Commons không có bản "medium" và phần lớn là WebM: ghi `mime`, chọn bản `derivatives` gần 1280 px nhất nếu có.
- **"Dùng được"**: cạnh dài ≥ 1280 px, dài 3–60 giây, giấy phép hợp lệ (Pixabay: mọi video; Commons: qua `allowedLicense`), file ≤ 40 MB.
- **Tải mẫu**: mỗi chủ đề tải 2 video tốt nhất vào `t3/<chủ đề>/`. Sắp theo thứ tự: dài 5–30 giây trước, rồi cạnh dài gần 1920 px nhất, rồi lượt tải (`downloads`) cao hơn.
- **Giao nộp**: `t3/README.md`, gồm điều khoản và bảng: chủ đề, cụm, số kết quả và số dùng được ở Pixabay và Commons, cột trống "CEO: đúng chủ đề?".
- **Xong khi**: CEO quyết làm C2 hay không; ghi vào mục 13.

## 10. Mốc A và giai đoạn L

### Mốc A. Đo việc 24

- **Điều kiện**: có 5 phim phong cách mới đã "Duyệt xong" sau 2026-12-10, đều mang bài học Dựng (`styled.lessons.build` có phần tử).
- **Làm**:
  - Chạy `npm run video:film-metrics` và T0 trên 5 phim đó.
  - Ghi dòng "Lỗi thật ở vòng 1: có bài học dựng … không có …" vào mục "Quan sát" của [plan-video-lessons.md](plan-video-lessons.md) và vào mục 13 file này.
  - Sửa dòng việc 24 ở "Đã xong gần đây" của `PLAN.md`: phép đo đã xong, kèm con số.
- **[dừng]** CEO đọc số.

### Giai đoạn L. Thử luật bằng bài học Kịch bản

- **Bắt đầu khi**: Mốc A xong và CEO bảo.
- **CEO** thêm 3 bài học ở Cài đặt → Bài học → Thêm bài học, chọn "Kịch bản". Nguyên văn (mỗi bài ≤ 300 ký tự, cả 3 bài ≤ 1.500 ký tự):
  ```
  Phim 1–2 phút: lời đọc khoảng 230–300 từ. Chỉ nói tối đa 3 ý người xem cần nhớ; bỏ sự thật phụ không phục vụ ý nào (con số thứ hai cho cùng một ý, bối cảnh người xem không cần). Mỗi cảnh tối đa 2 câu, khoảng 30 từ. Người xem chỉ nghe một lần trên điện thoại.
  ```
  ```
  Mỗi câu nói tối đa 1 con số, chỉ giữ số người xem cần nhớ; số khác thì bỏ hoặc nói bằng lời ("gần gấp đôi", "hơn một nửa"). Tỉ số trận đấu như 2-1 tính là một số. Một câu nhiều số thì người nghe không nhớ được số nào.
  ```
  ```
  Khi cảnh kể một thay đổi, cho thấy cùng lúc trước và sau (cạnh nhau hoặc trên dưới), mỗi bên ghi mốc thời gian. Thay đổi nhìn thấy được (công trình, đường phố, xe, sản phẩm, đội hình): dùng ảnh thật nếu có, không có ảnh trước thì vẽ và ghi "Minh hoạ". Thay đổi về giá hay luật: bảng cũ → mới.
  ```
  Gọi tắt là L1 (cô đọng), L2 (con số), L3 (trước/sau). Bài học chỉ tới phim có bước kịch bản bắt đầu sau lúc thêm (T0 cho thấy qua cột số bài học Kịch bản).
- **Đo**: sau 3 phim mang đủ 3 bài, Sonnet chạy T0 trên 3 phim đó, so với trung vị 9 phim mốc, ghi vào mục 13. Với L3, liệt kê các cảnh kể một thay đổi và `visual` của chúng, để CEO tự đọc.
- **Đề xuất ngưỡng "đạt"** (CEO có thể sửa):
  - L1: ít nhất 2/3 phim trong 207–330 tiếng, và mỗi phim tối đa 2 cảnh quá 2 câu.
  - L2: mỗi phim tối đa 1 câu có từ 2 con số.
  - L3: CEO đọc và thấy đủ trước/sau.
- **[dừng]** CEO chốt cho từng bài một trong ba cách:
  - "giữ là bài học": đạt, không viết luật vào code;
  - "đưa vào code": chưa đạt, viết luật ở 1B (L1, L2) hoặc 1D (L3);
  - "bỏ".
- Dù chọn cách nào, cảnh báo bằng code của 1B (số tiếng, cảnh quá 2 câu, câu nhiều số) vẫn làm, vì đó là máy đo.

## 11. Giai đoạn 1 — sửa code, mỗi phần theo một góp ý

### 11.0. Chung cho mọi phần

- **Bắt đầu khi**: Mốc A xong (K8) và CEO bảo "làm phần 1x". 1B cần T1 và L đã chốt; 1D cần T6 đã chốt.
- Test mới đặt vào file mới `test/videoViewer.test.ts`, trừ:
  - test của `filmMetrics` vào `test/videoTools.test.ts`, nơi đang test hàm này;
  - test chạy `filmCheck.mjs` trên trang giả vào `test/videoTools.test.ts`, cạnh test đang có (tìm `filmCheck.mjs`);
  - test `voiceScene` theo mẫu `describe("voiceScene spoken scores"` trong `test/video.test.ts`.
- Test prompt kịch bản đi qua các hàm export: `scriptPrompt`, `polishPrompt` (`script.ts`), `scriptCritiquePrompt`, `scriptReviewPrompt` (`collab.ts`). Job test có `engine: "styled"`, `styled: { slug: "chalk", name: "Chalk", viewer: … }`: `styledOf` cần `styled.name`, không có thì trả `undefined`. Làm theo mẫu `test/styledEnding.test.ts`.
- Mỗi phần phải có test "phim cũ không đổi": cùng job nhưng không có `viewer` thì prompt không chứa câu luật mới, và các test cũ vẫn qua không phải sửa.
- **Xong khi** (chung cho mọi phần, cộng tiêu chí riêng của phần):
  - `npx tsc -p . --noEmit` sạch;
  - test các file liên quan qua;
  - báo CEO (file đã đổi, số test) rồi **[dừng]**.
- Khi CEO bảo commit:
  - chạy cả bộ `npx vitest run`; 5 test mở cổng 127.0.0.1 chỉ chạy được ngoài sandbox;
  - commit bằng tiếng Anh;
  - sửa `docs/auto-video.md` (mục "Phim phong cách"), dòng phim phong cách trong bảng "Muốn sửa X thì xem Y" của `AGENTS.md`, và dòng việc 25 của `PLAN.md`, cho đúng phần vừa làm.
- Sau commit, **CEO** khởi động lại dashboard và làm 2–3 phim. Sonnet đo (T0, hoặc `npm run video:film-metrics` khi 1A đã có), ghi mục 14, rồi **[dừng]**.
- Không cần sửa sơ đồ /flows: việc 25 không thêm bước nào vào luồng.

### 1A. Máy đo trong repo (`filmMetrics.ts`)

1. `script.ts`: export ba hàm thuần, dùng chung cho máy đo và `scriptLint`:
   - `sentencesOf(text)`: tách câu như T0;
   - `numbersIn(text)`: đếm số bằng regex của T0;
   - `wordCount(script)`: tổng tiếng của lời đọc, dùng hàm `words` đang có.
2. `filmMetrics.ts`:
   - `MetricJob` thêm `duration?` và `script.scenes?: { lines: { text: string }[]; onScreenText?: string; visual?: string }[]`.
   - `FilmMetrics` thêm `script?: { words; scenes; withText; longScenes; manyNumbers }`, `filmRate?` (tiếng / giây của phim) và `photos?: { used; headlines }`.
   - `filmMetrics(job, extra?: { credits?: string })` đọc `photo:` trong `credits`, tách ảnh tiêu đề như T0. Hàm vẫn thuần, không đọc file.
   - `formatFilmMetrics` thêm hai dòng:
     - "8. Lời đọc: N tiếng, X tiếng/giây; chữ khoá a/b cảnh; c cảnh quá 2 câu; d câu nhiều số";
     - "9. Ảnh: u ảnh (+h ảnh tiêu đề)".
   - `METRIC_TARGETS` thêm dòng 8 và 9 với mục tiêu của mục 5.
3. `src/scripts/filmMetrics.ts`:
   - đọc `data/video/jobs/<id>/film/CREDITS` (thiếu thì bỏ qua) và truyền vào `filmMetrics`;
   - đổi chữ "7 chỉ số" thành "các chỉ số", cả trong comment đầu file;
   - in thêm một dòng so phim gắn cờ với phim cũ: trung vị số tiếng và số cảnh có chữ khoá.
4. **Test**:
   - `numbersIn("Tỉ số 2-1, đội hình 4-3-3, giá 1.250.000 đồng từ 12/2026")` là 4;
   - `sentencesOf` không tách "1.250.000";
   - `formatFilmMetrics` in hai dòng mới; job không có `script` thì in "chưa có".
5. **Xong khi**: `npx vitest run test/videoTools.test.ts` qua, và `npm run video:film-metrics` in dòng 8–9 cho mọi phim, khớp số T0 (sai số do làm tròn).

### 1B. G4: ít chữ (chỉ số từ; không đổi tốc độ đọc và quãng nghỉ)

CEO chốt 2026-12-10: bỏ phần tốc độ, quãng nghỉ và tách câu (T1/T1b không làm, không có `FILM_PACE`, không sửa `voiceScene` và `sceneTiming`); **giữ** phần giảm số từ (K2). Cần: L đã chốt.

1. **File mới `src/integrations/video/viewerRules.ts`**. File này chỉ import kiểu (`import type`) để không tạo vòng import với `script.ts` và `styledFilm.ts`.
   ```ts
   export interface ViewerRules { words?: [number, number] }
   export const viewerOf = (j: { engine?: string; styled?: { viewer?: ViewerRules } }): ViewerRules | undefined => (j.engine === "styled" ? j.styled?.viewer : undefined);
   ```
   Comment trên `ViewerRules` nói lý do khó thấy: giá trị được chụp vào job để đổi số về sau không làm phim đã dựng phải dựng lại; phim không có trường này giữ luật cũ.
2. `styledFilm.ts`, `StyledState`: thêm `viewer?: ViewerRules`.
3. `script.ts`: thêm `FILM_WORDS` ngay dưới `WORDS`: chỉ có `1-2m: [230, 300]` (CEO chốt, K2). Các mốc độ dài khác không đổi (không còn tốc độ đo để suy ra); CEO bảo thì thêm.
4. `styledFilm.ts`: thêm `newViewerRules(o: { format; duration?; language? }): ViewerRules | undefined`. Trả `{ words: FILM_WORDS[durationOf(o)] }` khi phim tiếng Việt và có mốc trong `FILM_WORDS`; còn lại `undefined`. Hàm đặt ở `styledFilm.ts` vì 1D cần `safeZone`.
5. `service.ts`:
   - Chỗ tạo phim phong cách (có `ending: 1 as const`): thêm `viewer` khi `newViewerRules(...)` trả giá trị.
   - `setFilmStyle`: thêm `viewer: job.styled?.viewer` vào object dựng lại.
   - Chỗ `job.styled = { ...st, ...pick, … }` đã giữ `viewer` sẵn: không sửa.
6. `lengthOf` (`script.ts`): nếu `viewerOf(j)?.words` có thì dùng số đó thay cho `wordsFor`. Mở rộng kiểu tham số thêm `engine?` và `styled?`, đều tuỳ chọn.
7. `scriptLint`, khi `viewerOf(target)` có `words` (mở rộng kiểu `target` như bước 6):
   - Khoảng cảnh báo là `0.9×lo`–`1.1×hi` (207–330 với phim 1–2 phút).
   - Thêm hai cảnh báo; chữ của mỗi cảnh báo chép nguyên văn:
     - cảnh quá 2 câu hoặc quá 35 tiếng: `Cảnh có ${n} câu, ${w} tiếng: người xem chỉ nghe một lần. Giữ tối đa 2 câu, khoảng 30 tiếng.`
     - câu có từ 2 con số: `Câu có ${k} con số: "${câu cắt 60 ký tự}". Giữ một số người xem cần nhớ, số khác bỏ hoặc nói bằng lời.`
8. `collab.ts`, chỉ trong `styledCritiquePrompt` và `styledReviewPrompt`: với phim có `viewer.words`, thay "độ dài lệch xa mục tiêu" bằng "độ dài ngoài khoảng X–Y từ", và "a length far from the target" bằng "a length outside X–Y words" (X = 0.9×lo, Y = 1.1×hi). Prompt của AI phối hợp giữ nguyên.
9. **Chỉ khi giai đoạn L chốt "đưa vào code" cho L1 hoặc L2:**
    - Thêm `viewerRuleText(job, kind: "write" | "polish" | "critique" | "review")` vào `script.ts`, theo mẫu `closeRules`. Nó trả câu luật (tiếng Anh, riêng `"critique"` là tiếng Việt) khi phim có `viewer.words`, ngược lại trả `""`.
    - Chèn vào đủ 4 prompt, ngay trước khối bài học.
    - Nội dung là ý của L1/L2. Ở prompt phê bình: cảnh trên 3 câu, hoặc câu có từ 3 con số, ghi vào PHẢI SỬA; vi phạm nhẹ hơn ghi vào GỢI Ý. Ở prompt duyệt: là phần tay nghề, không phải lý do bác.
    - Báo CEO để CEO tự bỏ bài học tương ứng, tránh trùng.
10. **Test**:
    - `newViewerRules` cho phim 1–2 phút tiếng Việt ra `words: [230, 300]`; phim tiếng Anh và các mốc độ dài khác ra `undefined`.
    - `setFilmStyle` giữ `viewer`.
    - `lengthOf` của phim gắn cờ chứa "230–300"; phim cũ vẫn chứa "220–390".
    - `scriptLint`: phim gắn cờ có 320 tiếng thì không cảnh báo độ dài, 340 tiếng thì có; hai cảnh báo mới bật đúng; phim cũ không có các cảnh báo này.
    - Hai prompt duyệt của phim gắn cờ chứa "207–330".
    - Nếu làm bước 9: luật có ở 4 prompt của phim gắn cờ, không có ở phim cũ.
11. **Xong khi**: các test trên qua, cùng `test/video.test.ts`, `test/styledEnding.test.ts`, `test/plainWriting.test.ts`.

### 1C. G5: nhìn hình vẫn hiểu

1. `viewerRules.ts`: `ViewerRules` thêm `sight?: 1`. `newViewerRules` thêm `sight: 1` cho phim tiếng Việt.
2. `script.ts`: thêm `FILM_TEXT_RULE_SIGHT`, gồm hai gạch đầu dòng. Nguyên văn:
   ```
   - onScreenText: the scene's key words, at most 5 words (~28 characters) — the number with its unit, the name or the short phrase the scene is about (e.g. "3 nguyên lý chính", "Chênh lệch 40%"), never a repeat of the whole line. Give one on every scene but at most two (a scene whose picture already says it all, or a moment of feeling): many viewers watch with the sound off and follow the film by its pictures and these words. It is a label fixed to the thing it names (on the photograph, beside the bar, under the person), drawn into the picture in the film's own type — never a card over the top or a line standing alone. Smaller labels on a diagram belong in "visual", and a scene with an onScreenText does not quote the same words again in "visual" — there, say only where it sits and what it does.
   - Sound off: the pictures say it literally — the place, the person, the thing itself (a real photograph where the list has one), with a mark on the part that matters; a metaphor only where the thing itself cannot be shown. With the sound off, the pictures and key words alone carry the film's main points.
   ```
   Thêm `filmTextRule(job)`: trả `FILM_TEXT_RULE_SIGHT` khi `viewerOf(job)?.sight`, ngược lại trả `FILM_TEXT_RULE`. Thay hai chỗ dùng `FILM_TEXT_RULE` trong `scriptPrompt` và `polishPrompt` bằng `filmTextRule(job)`.
3. `polishPrompt`, việc 3: với phim có `sight`, thay "(and drop or change its "onScreenText")" bằng "(keep its "onScreenText", as a label on the thing drawn)".
4. `collab.ts`, với phim có `sight`:
   - `styledCritiquePrompt`: thay câu bắt đầu bằng `"onScreenText" là con số hoặc từ khoá nổi bật duy nhất của cảnh` bằng bản tiếng Việt của hai gạch đầu dòng ở bước 2. Cảnh thiếu chữ khoá ghi vào GỢI Ý.
   - `styledReviewPrompt`: thay câu bắt đầu bằng `"onScreenText" is the scene's one hero number` bằng ý của bước 2, thuộc phần tay nghề, không phải lý do bác.
5. `scriptLint`, với phim có `sight`: bỏ cảnh báo "trên 60% cảnh có chữ" (khối `withText / script.scenes.length > 0.6`). Thay bằng cảnh báo khi có trên 2 cảnh thiếu `onScreenText`, nguyên văn: `${n} cảnh thiếu chữ khoá (onScreenText): người xem tắt tiếng chỉ theo được bằng hình và chữ khoá. Thêm chữ khoá, gắn vào vật trong hình.` Phim cũ vẫn nhận cảnh báo cũ.
6. `styledFilm.ts`:
   - `FilmBrief` thêm `sight?: boolean`; nơi dựng brief trong `styledRun.ts` truyền `!!viewerOf(job)?.sight`.
   - `styledFilmPrompt`, danh sách "Brief:", ngay sau dòng nói về `onScreenText`: thêm một dòng khi `sight`. Ý: mỗi chữ khoá là nhãn gắn vào vật nó gọi tên; hiện theo trigger word như brief đã quy định (không đổi giờ hiện); ở trên hình ít nhất 2 giây; chữ hoa cao ít nhất 5% cạnh ngắn của khung (54 px); hình cho thấy chính vật đó như luật ở bước 2.
7. `filmWatchPrompt` và `filmReviewPrompt`: thêm tham số `sight?: boolean`; nơi gọi trong `styledRun.ts` truyền giá trị đó. Khi `sight`, thêm một tiêu chí: cảnh mà tắt tiếng thì không nói được ý (ẩn dụ khó hiểu, thiếu chữ khoá, chữ khoá quá nhỏ để đọc trên điện thoại).
8. **Test**:
   - prompt kịch bản của phim có `sight` chứa "Sound off" ở 3 prompt tiếng Anh, và chứa bản tiếng Việt ở `scriptCritiquePrompt`;
   - phim cũ vẫn chứa `"" on most scenes`;
   - cảnh báo lint mới bật khi có 3 cảnh thiếu chữ khoá; phim cũ vẫn nhận cảnh báo 60%;
   - prompt dựng và prompt xem của phim có `sight` chứa câu mới.
9. **Xong khi**: các test trên qua, cùng `test/video.test.ts` và `test/styledEnding.test.ts`.

### 1D. G1, G2: ảnh thật trước, ảnh to

Cần: T6 đã chốt `max` và bốn mốc.

1. `viewerRules.ts`:
   - `ViewerRules` thêm `photos?: { max: number; main: number; check: number; pair: number; minWidth: number }`.
   - Thêm `FILM_PHOTOS = { max, main, check, pair, upscale }` với số của T6; đề xuất `12, 0.85, 0.70, 0.40, 1.25`.
2. `newViewerRules`, phim tiếng Việt: thêm `photos: { max, main, check, pair, minWidth }`. `minWidth = ceil(main × bề ngang vùng an toàn / upscale)`; bề ngang vùng an toàn = `FRAME[format].w − z.left − z.right`, với `z = safeZone(format)`. Ra 659 px cho khung dọc, 1176 px cho khung ngang.
3. **Ảnh lớn được** = `kind !== "headline"` và `width >= viewer.photos.minWidth`. Ảnh thiếu `width` không lớn được.
4. `filmPhotoRule` (`script.ts`), bản tiếng Anh và tiếng Việt, khi phim có `viewer.photos`:
   - Cảnh nói về một nơi chốn, người, đội, vật hay sự kiện có ảnh trong danh sách (hoặc tìm được trên Commons) thì **dùng ảnh**, không vẽ lại.
   - Phần vẽ dành cho thứ máy ảnh không chụp được, và vẽ đè lên ảnh khi hai thứ gặp nhau.
   - Mỗi cảnh tối đa 1 ảnh; 2 ảnh chỉ cho cặp trước/sau. Cả phim tối đa `max` ảnh.
   - Câu về ảnh chụp tiêu đề: "sáu ảnh thật" / "the six photographs" đổi thành số `max`.
   - `photoLine` gắn thêm `[main]` sau ảnh lớn được.
   - Nhánh `film` của `scriptPrompt` có câu `a photograph only as the film's photograph rule says`: kiểm lại cho hợp luật mới.
5. `styledFilm.ts`, khi phim có `viewer.photos`. Nối số vào các prompt dựng và xem:
   - `FilmBrief` thêm `photoRules?: NonNullable<ViewerRules["photos"]>`; nơi dựng brief trong `styledRun.ts` truyền `viewerOf(job)?.photos`. `photoSection` và `filmFixPrompt` đọc số từ đó.
   - `filmReviewPrompt` và `filmWatchPrompt` thêm `bigPhotos?: boolean`; nơi gọi trong `styledRun.ts` truyền `!!viewerOf(job)?.photos`.
   - `head()` đã có `job`, nên đọc thẳng `viewerOf(job)?.photos`.
   - `photoSection`:
     - Câu "At most one photograph per scene and six in the whole film." đổi theo luật mới (số `max`, cặp trước/sau).
     - Thay gạch đầu dòng "A photograph is an object inside the style's world — … — never filling the frame." bằng luật cỡ ảnh. Giữ phần sau của gạch đó: không kéo giãn, không đổi màu, không sửa nội dung, logo giữ tỉ lệ.
     - Luật cỡ ảnh (ý): ảnh `[main]` là ảnh chính của cảnh, rộng ít nhất `main` × bề ngang vùng an toàn (ghi cả số px), cao tới hết vùng hình (tới mốc `drawing` của `safeZone`), vẫn trong vùng an toàn (khung dọc có lề phải rộng hơn ở nửa dưới: `lowerRight`). Được cắt khung, không kéo méo. Cho ảnh sống: đẩy vào hoặc trôi chậm 3–6% trong thời gian hiện. Chất của phong cách nằm ở viền ảnh (mép giấy, băng dính, ghim, khung) và ở nét vẽ đè lên ảnh (khoanh, mũi tên, nhãn, con số). Chỉ được nhỏ hơn khi là một ảnh của cặp trước/sau (mỗi ảnh ≥ `pair`), là logo, là ảnh chụp tiêu đề, hoặc là ảnh không có `[main]`.
     - Mỗi ảnh khai trong `window.TEXTS`: `{id: "photo:<file>", text: "", x0, y0, x1, y1, pass: true, photo: true}`, với `<file>` đúng như trong `photos.json`; thêm `logo: true` cho logo, `headline: true` cho ảnh chụp tiêu đề.
     - Danh sách ảnh gắn `[main]` như ở `filmPhotoRule`.
     - Gạch về ảnh chụp tiêu đề giữ nguyên "never filling the frame"; chỉ sửa số ảnh nếu câu có nhắc.
   - `PHOTO_REVIEW` thành hàm `photoReview(big?: boolean)`: khi `big`, bỏ "covering the whole frame" khỏi danh sách lỗi, thêm "a scene's main photograph left small (far below the frame's width) where it could be large".
   - `filmFixPrompt`: câu "never filling the frame, at most one per scene" đổi theo luật mới khi `big`.
   - `head()` (prompt chọn phong cách, câu "with a few real photographs or logos from the news sources placed in the style's world"): khi phim có `viewer.photos`, đổi thành ý: ảnh thật là ảnh chính của mọi cảnh nói về một nơi chốn, người hay vật có thật; phong cách sống ở viền ảnh và ở nét vẽ đè lên.
6. **Máy đo cỡ ảnh** (`filmCheck.mjs`):
   - Thêm đối số `--photos <check>,<pair>` (ví dụ `--photos 0.70,0.40`) và `--main <file>` (đường dẫn tới file liệt kê tên ảnh lớn được, mỗi dòng một tên). Không có `--photos` thì không đo ảnh: phim cũ được kiểm y như trước.
   - Đọc thêm cờ `photo`, `logo`, `headline` của từng hộp, ở chỗ `boxes: (window.TEXTS(t) || []).map(...)`.
   - Mỗi khung, lấy các hộp đang hiện theo `shown()` có `photo: true`, không `logo`, không `headline`, và có `id` là `photo:<tên>` với tên nằm trong file `--main`. `share` = bề rộng hộp (cắt theo khung) / bề ngang vùng an toàn.
   - Báo lỗi `{kind: "small", at, text: id, share, box}` khi khung chỉ có 1 ảnh như vậy mà `share < check`, hoặc có từ 2 ảnh mà một ảnh có `share < pair`. Lỗi cũng phải kéo dài từ `--hold` giây trở lên như các lỗi khác.
   - Bản in chữ (dòng `const what = …`) thêm nhánh cho `small`, ví dụ `photo only 41 % of the safe width`. Nhánh `overlap` đang đọc `d.other` sẽ lỗi nếu `small` rơi vào đó.
   - Kết quả JSON thêm `photos: [{ id, share }]`: `share` lớn nhất của mỗi ảnh trong cả phim.
   - Sửa comment đầu file.
7. **Nối dây**:
   - `styledRun.ts`, chỗ chép `film-check.mjs` vào dự án (khoảng dòng 98): khi phim có `viewer.photos`, ghi thêm `film/main-photos.txt`.
   - Hai lệnh chạy máy đo thêm `--photos` và `--main main-photos.txt`: lệnh của người dựng (`checkCommand` ở `styledFilm.ts`) và lệnh của `measureStyledFilm` (`styledRun.ts`, khoảng dòng 240).
8. `styledFilm.ts`:
   - `CheckDefect.kind` thêm `"small"` và `share?`; `parseFilmCheck` nhận `"small"` và trả thêm `photos`.
   - `checkIssues`: problem `Ảnh "<file>" chỉ rộng <x>% bề ngang vùng an toàn trong <s> giây`; fix `Phóng ảnh chính lên ít nhất <main>% bề ngang vùng an toàn (cắt khung, không kéo méo)`. Chữ mở đầu `Ảnh "` để trong một hằng số export (`SMALL_PHOTO_NOTE`).
9. `measureStyledFilm`, phim có `viewer.photos`:
   - lưu `st.photos = { shown, medianShare }` từ `photos` của kết quả JSON (thêm kiểu vào `StyledState`);
   - ảnh có dòng `photo:` trong `film/CREDITS` và nằm trong `main-photos.txt` mà máy đo không thấy lần nào thì thêm một ghi chú `source: "check"`: `Trang chưa khai báo ảnh "<file>" trong window.TEXTS (photo: true), máy đo không đo được cỡ ảnh`.
10. `filmMetrics.ts`:
    - `isGeometry` không tính ghi chú bắt đầu bằng `SMALL_PHOTO_NOTE`;
    - dòng 9 in thêm độ rộng trung vị khi có `st.photos`.
11. **Chỉ khi giai đoạn L chốt "đưa vào code" cho L3**: thêm ý của L3 vào `viewerRuleText` (4 prompt), điều kiện là phim có `viewer.photos`.
12. **Test**:
    - `filmPhotoRule` và `photoSection` của phim gắn cờ chứa số `max`, mốc px và `photo: true`, gắn `[main]` đúng ảnh; không còn "six" hay "sáu" ở các chỗ đó. Phim cũ vẫn chứa "six" và "never filling the frame".
    - `filmCheck.mjs` trên trang giả (theo test đang có trong `test/videoTools.test.ts`):
      - một ảnh 40% thì báo;
      - hai ảnh 45% thì không báo;
      - logo 20% thì không báo;
      - không có `--photos` thì không báo gì về ảnh;
      - chế độ in chữ không lỗi.
    - `parseFilmCheck`/`checkIssues` với lỗi `small`; `isGeometry` bỏ qua ghi chú ảnh nhỏ.
13. **Xong khi**: các test trên qua, cùng `test/videoTools.test.ts` và `test/video.test.ts`.

## 12. Giai đoạn 2 — công cụ mới

Mỗi việc chỉ bắt đầu khi mục T tương ứng đã chốt **và** CEO bảo làm. C2 và C3: Sonnet viết thiết kế chi tiết vào mục con của việc đó trước, theo ràng buộc dưới đây, rồi **[dừng]** chờ CEO duyệt mới viết code.

### C1. Đọc đúng tên nước ngoài (sau T2 và 1B)

- File mới `src/integrations/video/pronounce.ts`:
  - `SAY: { term: string; say: string }[]`: bảng tĩnh lấy từ lựa chọn của T2, cộng tên báo trong `OUTLETS` (`newsSources.ts`) nếu cách đọc T2 chọn khác chữ viết.
  - `applySay(text, entries)`:
    - khớp nguyên từ theo ranh giới chữ Unicode (chuẩn hoá NFC); từ dài khớp trước;
    - từ viết hoa toàn bộ (viết tắt) phân biệt hoa thường, để "Ai" đầu câu tiếng Việt không bị đổi; từ khác không phân biệt;
    - không đổi phần nằm trong một từ dài hơn ("Barca" không chạm vào "Barcelona").
  - Nếu T2 chốt một luật chung cho viết tắt (ví dụ đọc từng chữ cái kiểu Việt), thêm `acronymSay(word)` cho viết tắt 2–5 chữ cái chưa có trong bảng.
- `ViewerRules` thêm `say?: { term: string; say: string }[]`; `newViewerRules` chụp bản sao `SAY` cho phim tiếng Việt. Sửa bảng về sau chỉ tác dụng với phim tạo sau đó.
- `voiceScene`: khi `viewerOf(job)?.say` có, `said = spokenScores(applySay(line.text, say))`. Phụ đề giữ chữ gốc. Tên file clip tính theo `said`, nên chỉ phim gắn cờ đọc theo cách mới.
- Không làm giao diện, route hay lời đề xuất của Claude. Muốn thêm từ thì sửa bảng.
- **Test**: các trường hợp của `applySay`; `voiceScene` gửi đúng `said` cho TTS giả, phụ đề giữ chữ gốc; phim cũ không đổi.
- **Xong khi**: test qua; CEO nghe một phim mới có tên trong bảng.

### C2. Video kho từ Pixabay và Commons (sau T3, nếu CEO đồng ý)

Mục tiêu: cảnh về một khung cảnh chung có chuyển động (xe cộ, đám đông, chợ, dây chuyền, thời tiết) được dùng 2–5 giây video kho thay cho hình vẽ.

Ràng buộc và bẫy đã biết:
- Có cờ riêng trong `ViewerRules` (ví dụ `stock?: { max }`).
- Khoá: chỉ code tải video, trước khi dựng. Khoá không vào phiên dựng (`childEnv` bỏ `*_API_KEY` theo mặc định). Không ghi URL có khoá ra nhật ký.
- Video kho chỉ là cảnh chung, **không bao giờ được trình bày như chính sự kiện hay người được nói tới**. Trên hình có nhãn "Minh hoạ" và dòng nguồn "Video: Pixabay" hoặc "Video: <tác giả> / Wikimedia Commons, <giấy phép>" (`credit: true`).
- `CREDITS` thêm dòng `video: …`. `filmCreditsCheck` (`seo.ts`, khoảng dòng 302) đang coi mọi dòng không bắt đầu bằng `photo:` là nhạc hoặc phông, nên dòng `video:` sẽ bị chấm "không đạt" sai: phải sửa. `rightsChecks` xử lý video Commons như ảnh Commons.
- `tsconfig` không bật `allowJs`: không import `commonsPhoto.mjs` vào TypeScript (lỗi TS7016). Viết lại `allowedLicense` trong TypeScript, file `.mjs` giữ nguyên.
- Dùng lại `assertPublicUrl` và cách đọc giới hạn dung lượng đang có, không viết thêm bản thứ tư.
- Commons phần lớn là WebM, không có bản "medium".
- Làm theo điều khoản Pixabay đọc ở T3.
- `cleanup.ts` dọn thư mục video kho và khung tách của phim đã xong, như `film/out`.

### C3. Ảnh "trước khi thay đổi" (sau T4, nếu CEO đồng ý)

Mục tiêu: cảnh kể một thay đổi nhìn thấy được có ảnh thật của trạng thái trước.

Ràng buộc và bẫy đã biết:
- **Một đường dữ liệu.** Phần `looks` của bước nghiên cứu (`fieldResearchPrompt`, khi phim bật ảnh thật và có cờ) trả luôn các dòng `TRƯỚC: <url> | <năm> | <mô tả>` theo câu hỏi đã chạy được ở T4.
- Các URL đó đi chung **một** lượt `fetchSources` → `downloadSourcePhotos` với trang nguồn. Không gọi `downloadSourcePhotos` lần hai cho cùng phim: hàm ghi đè `photos.json`, chỉ giữ mục `commons`/`headline`, và đánh số lại `src-<trang>-<n>`.
- Ảnh "trước" mang năm chụp, ví dụ trường `before?: string` trong `SourcePhoto`. `filmPhotoRule` liệt kê chúng dưới tiêu đề riêng kèm năm.
- `rightsChecks` xử lý ảnh "trước" như ảnh báo.

## 13. Kết quả giai đoạn 0, Mốc A, giai đoạn L (Sonnet điền, CEO chốt)

| Mục | Kết quả | CEO chốt |
|---|---|---|
| T0 máy đo thử | Xong 2026-12-10, 13 phim phong cách (`~/film-feedback-trial/t0/README.md`). Trung vị 9 phim mốc: 397 tiếng (351–428), tốc độ nói 4,35 (4,12–4,98), tốc độ cả phim 3,23, 5 cảnh có chữ khoá (4–7), **7 cảnh quá 2 câu (4–12)**, **4 câu có từ 2 số (0–6)**, ảnh dùng trung vị 1 (0–5). Khớp cột "Mốc" ở mục 5, trừ "ảnh dùng": mốc ghi 2–5, thực đo 0–5 vì 4/9 phim mốc không có ảnh tải nào | |
| T1 tốc độ và quãng nghỉ (cả T1b) | CEO nghe 7 file và chốt 2026-12-10 (K14): **bỏ phần tốc độ, quãng nghỉ, tách câu của 1B; giữ phần giảm số từ**; T1b không làm. Giữ lại số đo: tốc độ nói 3,83 / 3,52 / 3,38 tiếng/giây ở 1,00 / 0,92 / 0,88 | CEO chốt |
| T2 cách đọc tên | CEO chọn xong (2026-12-10), file được chọn giữ ở `~/film-feedback-trial/t2/`: **A (nguyên văn)** cho Microsoft, Champions League, Man City, Arsenal, Tottenham, Barcelona, Donnarumma, Guardiola, Kudus, Haaland, VnExpress, VinFast, Vietcombank, AI; **B** cho Barca ("Barsa"); **C** cho check-in ("chếch-in"), Znews ("Dét niu"), OTP ("ô tê pê"), QR ("kiu a"), CNBC ("xi en bi xi"), SJC ("ét di xi"). Luật chung cho viết tắt: đọc từng chữ cái kiểu Việt (OTP, QR, CNBC, SJC); riêng AI để nguyên | CEO đã chọn |
| T4 ảnh "trước" | Xong, chờ CEO quyết C3. Nhà thờ hồng: Gemini trả 1 link (Commons, chụp 2012), tải được 1 ảnh dùng được (1920×1440, đúng nhà thờ, chưa trang trí); Commons tìm thêm 0 ảnh. Xe buýt: `KHÔNG CÓ` như kỳ vọng. Chi tiết `~/film-feedback-trial/t4/README.md` | |
| T6 số đo ảnh | CEO đồng ý đề xuất (2026-12-10): `max` = 12 ảnh mỗi phim; ảnh chính ≥ 85% bề ngang vùng an toàn; máy đo báo khi ảnh chính một mình dưới 70% hoặc mỗi ảnh của cặp trước/sau dưới 40%; phóng tối đa 1,25 lần | CEO đồng ý |
| T3 video kho | Xong, chờ CEO quyết C2 (`~/film-feedback-trial/t3/README.md`). Pixabay: 14–20/20 kết quả mỗi cụm đủ cỡ và độ dài, nhưng chủ đề Việt Nam/thương hiệu chỉ có cảnh gần giống. Commons: ít và phần lớn lạc đề. Điều khoản Pixabay: cache 24 giờ, cấm tải hàng loạt, không bắt buộc ghi nguồn, cấm bán file đứng riêng; không nói gì về YouTube kiếm tiền. Mẫu: 7 video tải về (3 lần lỗi), chọn theo thứ tự kế hoạch nên nhiều cái lạc đề | |
| Mốc A: chỉ số 7 trên 5 phim | Xong 2026-12-11, 5 phim `pa5a` `0lnz` `evb0` `vv32` `28xu` (đều ngày 10/12, 6 bài học Dựng, 0 bài Kịch bản). Lỗi thật ở vòng 1: **1,6 mỗi phim** (pa5a 4, 28xu 2, vv32 2, evb0 0, 0lnz 0) so với mốc 4,4 (13 phim không có bài học dựng: 4,2). Cả 5 phim âm thanh đạt, 3 phim sạch sau ≤1 vòng sửa, pa5a cần 3 vòng. T0 trên 5 phim (`~/film-feedback-trial/t0/mocA-README.md`): trung vị 389 tiếng (358–395), 5 cảnh quá 2 câu (3–7), 5 câu có từ 2 số (0–12). Kịch bản chưa đổi so với 9 phim mốc (397 / 7 / 4) nên chỉ số 7 giảm là do bài học Dựng | |
| L1 cô đọng | Đo 2026-12-12 trên 3 phim `15jl` `z4o9` `jvek` (đều ngày 11/12, 4 bài Kịch bản, 7 bài Dựng; T0 ở `~/film-feedback-trial/t0/README.md`): tiếng **336 / 302 / 319** (trung vị 319, mốc 397, giảm 20%); cảnh quá 2 câu **0 / 0 / 0** (mốc 7). Theo ngưỡng đề xuất: 2/3 phim trong 207–330 (15jl vượt 6 tiếng), cảnh quá 2 câu đạt. Chưa tới 230–300 | **Giữ là bài học** (CEO 2026-12-12: phim trong khoảng 207–300 tiếng là ổn; CEO sau đó bảo 1B giữ nguyên ngưỡng cảnh báo 207–330 theo kế hoạch) |
| L2 con số | Câu có từ 2 số **0 / 1 / 1** (mốc 4, mỗi phim tối đa 1 câu) — đạt ngưỡng đề xuất | **Giữ là bài học** (CEO 2026-12-12: đạt) |
| L3 trước/sau | CEO tự đọc. Cảnh kể thay đổi trong 3 phim: `15jl` cảnh 1 (bậc thang "Cuối tháng 1" → "11/12", mất gần 1/3), cảnh 2 (khối bạc "Tháng 1" → "Tháng 12", before-and-after), cảnh 8 (cột "Thế giới" cạnh "Trong nước"); `z4o9` cảnh 5 (cột "Trước vòng 11" → "Sau thứ Sáu", điểm nhảy 21 → 24), cảnh 9 (CAHN 18 → 21 "Nếu thắng"); `jvek` cảnh 9 ("Lịch cũ: 1/2027" gạch ngang trên "Lịch mới: 23/12/2027–21/1/2028"), cảnh 3 chỉ nhắc "hợp đồng cũ" không vẽ cũ/mới. Không cảnh nào dùng ảnh thật "trước" (không có ảnh); cả 3 đều dùng hình vẽ, chưa thấy nhãn "Minh hoạ" | **Đưa vào code** (CEO 2026-12-12: chưa ổn, vẫn thiếu ảnh thật ở vài chỗ cần chèn; viết luật ở 1D) |
| Phim giai đoạn L: lỗi dựng và chạy | `15jl` 1 lỗi thật ở vòng 1, `z4o9` 3, `jvek` **17** (14 lỗi vị trí chữ, kiểu Whiteboard, dựng 207 phút, 145 lượt; hai phim kia 33–35 phút). 15jl và z4o9 dừng ở "Tự duyệt dừng lại: Claude chưa duyệt kịch bản" lần chạy đầu (15:34 và 16:00 ngày 11/12), chạy lại từ "Viết lại kịch bản" thì Claude duyệt ở lần 3. Lý do bị bác nằm ở nguồn và kiểm chứng (z4o9: hai tỉ số tối 11/12 chưa kiểm chứng, link `vertexaisearch` trong mô tả; 15jl: ý lãi suất và bạc bị hiểu như của báo, thiếu nhãn "Cơ chế chung"), không nêu lý do nào liên quan 3 bài học Kịch bản | |

## 14. Quan sát sau mỗi phần

Đo trên 2–3 phim mới của mỗi phần, so với mốc ở mục 5.

| Phần | Phim | Tiếng | Giây | Tốc độ nói | Cảnh có chữ khoá | Ảnh dùng / cảnh | Rộng trung vị | Lỗi vòng 1 (chỉ số 1) | Lượt dựng (chỉ số 5) | CEO nhận xét |
|---|---|---|---|---|---|---|---|---|---|---|
