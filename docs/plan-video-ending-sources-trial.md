# Số đo pha A: chụp tiêu đề bài báo (2026-12-09)

Thử ngoài repo bằng Chrome của máy (`executablePath`), 14 link, hai khung. Kế hoạch: [plan-video-ending-sources.md](plan-video-ending-sources.md). Không chép ảnh vào repo.

## Kết quả

- **Khung được chọn: điện thoại** (430×932, `deviceScaleFactor: 3`, UA iPhone Safari). Chụp được **12/14** trang, cả 12 ảnh đạt 4 tiêu chí (tiêu đề đủ chữ, không bị che, thấy ngày, không quá nửa ảnh là thứ khác); mỗi trang 2,2–3,6 giây.
- Khung máy tính (600×1100, `deviceScaleFactor: 2`) bị loại: 13/14 ra ảnh nhưng khoảng 6 ảnh cụt chữ bên phải hoặc dính thanh điều hướng (Dân trí, Lao Động, VTV, CafeF, 24h, VnExpress).
- Hai link `news.google.com/rss/articles/…` đều tự chuyển sang bài gốc (Znews, 24h). Phải chờ bằng `waitForURL(..., { waitUntil: "commit" })`; chờ mặc định theo `load` có lúc quá 15 giây.
- 2 trang không chụp được, đều có thẻ tiêu đề dự phòng: `vov.vn` (khung điện thoại gặp trang "Security Check in Progress", khung máy tính qua được) và một bài Znews dạng đặc biệt (`h1` có `display: none`, tiêu đề không hiện).
- Không thử được Bongda.com.vn và BBC (trang chủ không cho `curl` lấy link bài); 12 trong 14 link là 12 báo khác nhau cộng 2 link Google News.

## Thuật toán chốt (đã chỉnh so với bản trong kế hoạch)

1. Tìm `h1` **trước khi ẩn**; không ẩn phần tử chứa `h1` hoặc nằm trong `h1`. Bộ chọn ẩn khớp theo **từ** (`(^|[\s_-])(audio|player|share|social|ads|banner|cookie|popup)([\s_-]|$)`), không khớp chuỗi con (bản đầu ẩn nhầm vỏ trang vì class như `heads`).
2. Không có `h1` hiện (≥ 15 ký tự): lấy phần tử **đầu tiên** hiện có chữ đúng bằng `og:title` (VTV không dùng `h1` cho tiêu đề). Lấy phần tử cuối thì dính khối "Dòng sự kiện" lặp tiêu đề.
3. Dòng ngày: phần tử có chữ khớp mẫu ngày/giờ, ≤ 160 ký tự, ≤ 6 con, **không chứa 15 ký tự đầu của tiêu đề**, nằm từ 120 px trên đỉnh `h1` tới 500 px dưới đáy `h1` (Tuổi Trẻ, Thanh Niên, VnExpress, VietNamNet đặt ngày phía trên tiêu đề).
4. Chuyên mục: phần tử chữ < 40 ký tự trong 80 px phía trên `h1`, **bỏ qua** phần tử nằm trong `nav, header, ul, li, form` (bản đầu lấy cả thanh menu).
5. Vùng cắt: `x = 0`, bề rộng cả khung; `top = min(chuyên mục, ngày, h1) − 16`; `bottom = max(h1, ngày) + 16`; cao 80–700 px.
6. `goto` 25 giây `domcontentloaded`, chờ thêm 2 giây; link Google News chờ chuyển hướng.

## Giới hạn đã biết (cách xử lý ở pha B)

- Vài ảnh còn dính một dải thanh menu, ticker hoặc ảnh bìa mỏng ở mép trên/dưới (Tiền Phong, Người Lao Động, CafeF, 24h, Lao Động): chỉ xấu mắt, tiêu đề vẫn đủ. Người dựng được dặn đặt ảnh như một vật của thế giới phong cách và không phủ kín khung.
- Znews bài có khối tỉ số giữa tiêu đề và ngày: ảnh cao khoảng nửa là khối tỉ số.
- Trang chặn trình duyệt tự động hoặc ẩn tiêu đề: không có ảnh, người dựng vẽ thẻ tiêu đề từ `meta` (tên báo, tiêu đề, ngày).
