# Giao diện dashboard

Quy ước giao diện và cách kiểm tra. Tổng quan ở [AGENTS.md](../AGENTS.md).

- Giao diện dashboard theo hướng "bàn dựng phim" (unslop + Impeccable, 30/11/2026):
  - nền xám than, một màu nhấn hổ phách `--accent`; chữ mang màu nhấn dùng `--accent-ink` (đủ tương phản cả sáng/tối);
  - font Be Vietnam Pro, số và timecode dùng JetBrains Mono (`--mono`);
  - icon chỉ qua `ico(name)` trong `common.js` (bộ Lucide; HTML tĩnh dùng `<span data-ico="…">`);
  - không emoji/ký tự làm icon, không glow, gradient màu, viền một bên, chữ in hoa giãn; chữ ≥ 12px;
  - lớp CSS mới của trang nào có file riêng thì nằm ở file đó (`company.css`, `trends.css`, `fbpredict.css`, `video.css`); các trang còn lại nằm cuối `style.css` ("Unslop pass", "Impeccable pass"), lớp sau đè lớp trước.
- Kiểm tra giao diện: `npx impeccable detect --json src/dashboard/public/`. Với trang đã render, chụp DOM bằng Playwright rồi `detect` thư mục đó, vì kết nối SSE làm `detect <url>` treo. Các phát hiện còn lại là báo nhầm đã biết: sọc Gantt, ảnh bìa phủ kín khung, `<img>` LumReels đang ẩn.
- Màn duyệt video là hộp thoại (`role=dialog`, giữ focus, trả focus khi đóng):
  - thanh quyết định dính đáy; phím ⌘↵ duyệt, Space phát/dừng, J/K nhảy cảnh;
  - duyệt xong tự mở việc tiếp theo;
  - thẻ video không bung ra: chi tiết mở ở Ngăn chi tiết bên phải; duyệt chỉ làm trong màn duyệt.
- Trang `/video`:
  - CSS riêng ở `video.css`, nạp sau `style.css`; các lớp `.vid-*` cũ vẫn ở `style.css`, chưa gom (muốn đè luật cũ thì dùng selector có id hoặc thêm class, vì khối `@media` không tăng độ ưu tiên);
  - Ngăn chi tiết `#vid-detail` có 4 tab (Tổng quan, Xuất bản & chia sẻ, Kịch bản & AI, Nhật ký), cả 4 khung nằm sẵn trong DOM, đổi tab không vẽ lại; dòng trạng thái, nhật ký và thời gian từng bước được vá tại chỗ (`renderDetail`);
  - hộp thoại tạo video `#vid-create` ở tầng modal (z-index 70/65), nháp vẫn lưu ở `sessionStorage`;
  - Màn duyệt: từ khổ 1101px mỗi cột cuộn riêng, cột phải có tab, ô góp ý từng cảnh thu gọn sau nút "Góp ý";
  - nhật ký là danh sách (gộp dòng `Cảnh n/m`, cảnh báo và lỗi có icon, link rút gọn thành tên miền, 40 dòng gần nhất server gửi);
  - lựa chọn lọc nhớ ở `localStorage` khoá `vid-prefs-v1`; "Ẩn đã dừng" bật sẵn.
- unslop (`claude plugin install unslop@heydamir --scope local`) và Impeccable (`npx impeccable install --providers=claude --project`) cài cục bộ, không commit: `.claude/skills/impeccable`, `.claude/agents`, `.claude/settings.local.json`, `.impeccable/` nằm trong `.gitignore`. Impeccable thêm hook dò lỗi thiết kế sau mỗi lần sửa file giao diện.
- Chụp giao diện: dùng Playwright trong `node_modules` (`chromium.launch({ executablePath: Chrome })`); `chrome --headless --screenshot` không chạy timer nên đường nối SVG không hiện.
- Trang `/github` (Nguồn GitHub): thẻ repo lọc theo tab và tiến trình, dữ liệu tĩnh ở `public/github-sources.json`; trang cuối trong thanh chuyển trang (`PAGES` ở `common.js`).
- Trang `/trends` (Xu hướng), đứng ngay sau "Luồng nghiệp vụ": CSS riêng ở `trends.css` (chỉ `trends.html` nhúng; class `.tr-*`, không dùng `.gh-*`/`.seo-table`). Thanh trạng thái có 4 bước, đồng hồ, nút Dừng / Kiểm tra cấu hình / Thu ngay; dải 4 ô số; lọc theo lĩnh vực, xu hướng, phân loại, hợp 18–40, đa nguồn, ẩn nhạy cảm, đã ghim; sắp xếp; lựa chọn lọc nhớ ở `localStorage` (`trends-prefs-v1`), ghim ở `trends-pinned-v1` (lưu kèm bản tóm tắt vì trang chỉ nhận top 200). Khung trang vẽ một lần để ô tìm kiếm giữ chữ (bỏ qua `input` khi đang gõ dấu), danh sách chỉ vẽ lại khi dữ liệu đổi và nhớ thẻ đang mở. Sáu trang không vừa một hàng trên điện thoại nên `.app-nav` được phép xuống dòng.
- Trang `/fbpredict` (FbPredict), đứng ngay sau "Xu hướng": CSS riêng ở `fbpredict.css` (class `.fb-*`; tab dùng `.tab` của `style.css`). Thanh trạng thái (mỗi giải một huy hiệu EPL/BUN/SA kèm ngày dữ liệu tới, chỉ tô đỏ khi cũ quá 8 ngày; khi chạy thì stepper và đồng hồ "Đã chạy"; nút Cập nhật ngay / Dừng / Kiểm tra cấu hình), dòng cảnh báo chỉ hiện khi có lỗi thật, rồi 4 tab (`role="tablist"`, phím ← →): Trận sắp đá, Sổ kèo, Độ tin cậy (3 ô tổng quan, nút Chạy backtest, thanh khoảng ROI 95%), Lượt chạy (lưới 4 ô cấu hình). Tab Trận có hai hàng chip lọc kèm số (giải; Nên đánh, Cân nhắc, Đội hình chính thức, Có tin lực lượng), ô tìm đội (so tên không dấu), nút Đặt lại, và chú giải quy tắc đề xuất gập trong `<details>`; trên cùng là khung "Kế tiếp / Sau đó" (giờ đá kế tiếp, đếm ngược cập nhật mỗi 30 giây, số ô nên đánh/cân nhắc, bấm tên trận thì mở thẻ và cuộn tới); trận xếp theo giờ đá và nhóm theo ngày rồi theo khung giờ, mọi ngày giờ tính theo giờ Việt Nam (`vnDay`, `dayOf`); trận đã hoặc đang đá gom vào nhóm "Đã/đang đá" gập sẵn ở cuối; mỗi trận một thẻ gập thành một dòng (giờ đá, tên trận, huy hiệu giải, số ô Nên đánh/Cân nhắc, "Đội hình chính thức" khác "Tin vắng mặt") kèm dòng tối đa 3 kèo đề xuất nổi bật khi gập, mặc định chỉ mở các trận của giờ đá kế tiếp, có nút Mở tất cả / Gập tất cả, thẻ đã mở hay gập nhớ ở `localStorage` khoá `fb-expanded`; thẻ mở ra có lưới 3 loại cược × 2 hiệp (≤ 720px xếp dọc), mỗi ô dùng một mốc cho cả hàng giá (lưới Cửa / Hợp lý / giá nhà cái / EV, một dòng đề xuất) và là nút mở thang mốc (bấm một mốc thì điền vào biểu mẫu nhập kèo) ngay tại chỗ, không vẽ lại cả danh sách; Esc đóng. Danh sách không vẽ lại khi đang gõ giá trong nó, vẽ bù khi con trỏ rời đi. Tab Sổ kèo có lọc chung giải / loại cược / hiệp cho mọi khung, ô tìm đội lọc cả KPI, phân rã và danh sách (bảng 18 ô và log-loss là số của công cụ nên không lọc theo đội), 4 ô KPI của kèo đã đề xuất (tỷ lệ thắng tính theo nửa kèo, lãi/ROI, 20 kèo gần nhất bấm được), 4 cách xem (theo ngày bấm được để lọc danh sách, theo giải, theo loại & hiệp, 18 ô), danh sách có chế độ Kèo đề xuất / Toàn bộ sổ, chip kết quả (Thắng, Hoà tiền, Thua…), cột KQ trận lấy từ `settlement.value`, chi tiết từng kèo mở tại chỗ và nút "Xem thêm 50 kèo". Lựa chọn lọc nhớ ở `localStorage`, khoá `fb-filter` (có `ledgerAll`, thay `ledgerPicked`), chỉ nhận khoá và giá trị đã biết. Trang không tự tính xác suất: chỉ đếm, cộng, chia các số công cụ đã ghi và nhân bốn số để ra EV khi đang gõ giá. Khi công cụ chưa có dòng lệnh, trang hiện file mẫu của hợp đồng kèm dòng báo "dữ liệu mẫu".

## Trang công ty AI (`/`)

- CSS riêng nằm ở `company.css` (chỉ `index.html` nhúng, sau `style.css`); sửa giao diện công ty thì sửa ở đó để không chạm 5 trang còn lại. Lớp mới dùng tiền tố `co-`.
- JS tách thành `company/*.js` nạp bằng `<script>` thường theo thứ tự trong `index.html` (cùng một phạm vi toàn cục, không dùng `import`); `test/helpers/dashboardDom.ts` nạp cùng danh sách đó.
- Tầng chồng: topbar 30 < hộp duyệt 50 < drawer 60 < modal 70 < toast 80.
- Hộp duyệt: danh sách bên trái, chi tiết bên phải, thanh quyết định dính đáy; phím `J`/`K` chuyển mục, `⌘↵` duyệt, `Esc` đóng tầng trên cùng.
- Không dùng `MutationObserver` quét cả trang (từng chạy mỗi giây); thẻ bấm được cần `tabindex="0" role="button"` ngay trong template.

