# Thử nghiệm: tự tìm và nhúng highlight chính chủ cho video Thể thao (mục 12)

> Opus 5.5 viết ngày 2026-12-09, Sonnet thực hiện. CEO chốt cùng ngày: **chỉ làm thử rồi báo lại; CEO "ok" thì mới sửa chính thức.**
> Bối cảnh: video Thể thao từ tab Xu hướng (ví dụ "Haaland ghi bàn, vì sao Man City vẫn thua Barcelona 1-2?") muốn cho người xem thấy pha bóng thật. Tự cắt cảnh trận đấu chèn vào phim vướng bản quyền (VTVcab, TV360, FPT Play giữ quyền tại Việt Nam; Content ID chặn). Hướng hợp lệ được chọn để thử: **nhúng video highlight của kênh chính chủ** (giải, câu lạc bộ, đơn vị giữ quyền) vào **trang chia sẻ** của việc 15, dưới video của mình. Không chèn vào file phim.

## 0. Câu hỏi thử nghiệm phải trả lời

| # | Câu hỏi |
|---|---|
| Q1 | Từ chủ đề của video (`job.topic`, `job.sources`), có tự tìm ra đúng trận (hai đội + ngày, mã trận API-Football) không? Chủ đề không phải một trận (ví dụ "Khủng hoảng nội bộ Man United") có bị bắt nhầm trận không? |
| Q2 | Kênh YouTube chính chủ nào đăng highlight của trận đó, sau bao lâu kể từ lúc trận kết thúc? Tỉ lệ tìm thấy trên các trận thử? |
| Q3 | Video tìm được có **nhúng được** không (`status.embeddable`), có **bị chặn ở Việt Nam** không (`contentDetails.regionRestriction`), và khi phát thật trong iframe có lỗi không (mã 100, 101, 150, 153)? |
| Q4 | ScoreBat (có gói miễn phí, chỉ nhúng video của kênh giải và câu lạc bộ đã xác minh) có trận đó không, có cần đăng ký mới lấy được dữ liệu không, nhúng ra dạng gì? Highlightly (trả phí) cho gì? |
| Q5 | Mỗi video tốn bao nhiêu quota YouTube; nên tích hợp thế nào (mục 4)? |

## 1. Việc không được làm

- **Không sửa `src/`, `test/`, tài liệu khác**, không commit. Script thử nằm ngoài repo (scratchpad hoặc `~/highlight-trial/`). Chỉ ghi kết quả vào mục 5 của file này và báo CEO trong chat.
- Không tải video về máy, không cắt clip, không chèn gì vào phim. Chỉ đọc metadata và nhúng iframe.
- Không đăng ký tài khoản (ScoreBat, Highlightly, RapidAPI…) và không dùng email của CEO. Cần token thì ghi "cần CEO đăng ký" rồi bỏ qua phần đó.
- Chỉ dùng `YOUTUBE_API_KEY` trong `.env` (đọc file, **không in key** ra màn hình, log hay báo cáo). Không dùng token OAuth đăng video của kênh.
- Key YouTube dùng chung với Trend Radar: không chạy gần mốc 09:00 và 21:00; tổng không quá **3.000 đơn vị quota** (`search.list` = 100 đơn vị, `videos.list`/`channels.list` = 1).
- `API_FOOTBALL_KEY` dùng chung với FbPredict: không quá khoảng 30 lần gọi.
- Không bật hay tắt VPN của CEO. Nếu máy đang bật VPN toàn máy thì ghi rõ trong kết quả (ảnh hưởng chặn vùng).

## 2. Chuẩn bị

1. Script Node 22 (`.mjs`, dùng `fetch` có sẵn), đọc `YOUTUBE_API_KEY` và `API_FOOTBALL_KEY` bằng cách tách dòng của `.env` trong repo.
2. Trận thử (8–10 trận), lấy mã trận từ API-Football (`/fixtures?date=YYYY-MM-DD&league=<id>&season=<năm>`; kiểm mã giải bằng `/leagues?search=`):
   - Man City – Barcelona, Champions League, đêm 08/12 hoặc 09/12/2026 (video `vid-1796784188304-dr8r`).
   - 1 trận Champions League khác cùng lượt.
   - 3 trận Ngoại hạng Anh gần nhất.
   - 2 trận LaLiga gần nhất.
   - 1 trận V.League 1 gần nhất.
3. Chủ đề để thử Q1: 3 video Thể thao trong `data/video/jobs.json` (`vid-1796784188304-dr8r` Haaland, `vid-1796742244676-6j4w` khủng hoảng Man United, `vid-1796742206692-i72z` cá cược Ngoại hạng Anh) và thêm 5 chủ đề Thể thao gần nhất của tab Xu hướng (`data/trendradar/`).
4. Kênh chính chủ cần thử. Lấy `channelId` bằng `channels.list?forHandle=@…` (1 đơn vị); không chắc handle thì `search.list?type=channel&q=…` (100 đơn vị), ghi lại để dùng lại:
   - Giải: UEFA Champions League, Premier League, LaLiga, V.League (VPF).
   - Câu lạc bộ: Man City, FC Barcelona và hai đội của mỗi trận còn lại.
   - Đơn vị giữ quyền ở Việt Nam: kênh bóng đá của FPT Play, VTVcab, TV360.

## 3. Các bước

### B1. Q1: chủ đề → trận

Cho mỗi chủ đề ở mục 2.3, thử cách đơn giản không cần AI: lấy các trận đã đá trong khoảng ngày tạo video −3 ngày đến +0 ngày của các giải ở mục 2.2; chọn trận khi **cả hai** tên đội (kèm tên gọi tắt: "Man City" = "Manchester City", "Barca" = "Barcelona", "MU"/"Man United" = "Manchester United"…) có trong `topic` hoặc `sources`. Có nhiều hơn một trận khớp thì ghi "mơ hồ".

**Xong khi:** có bảng ở mục 5.1: chủ đề → trận tìm được (hoặc "không phải trận", "mơ hồ") → đúng hay sai (Sonnet tự đối chiếu).

### B2. Q2: trận → video highlight chính chủ

Cho mỗi trận và mỗi kênh liên quan (giải của trận, hai câu lạc bộ, ba kênh Việt Nam):
`search.list?part=snippet&type=video&channelId=<id>&q=<đội nhà> <đội khách>&publishedAfter=<giờ bóng lăn, ISO>&order=date&maxResults=5`.
Chọn video có tên chứa tên cả hai đội (hoặc tên gọi tắt) và một trong các chữ "highlight", "highlights", "tóm tắt", "all goals". Ghi `videoId`, kênh, tiêu đề, độ trễ = `publishedAt` − (giờ bóng lăn + 2 giờ).

Để giữ quota, thử trước kênh của giải và kênh Việt Nam; chỉ tìm ở kênh câu lạc bộ khi hai kênh đó không có.

**Xong khi:** bảng ở mục 5.2, và tổng quota đã dùng.

### B3. Q3: nhúng được không, xem được ở Việt Nam không

1. `videos.list?part=status,contentDetails,snippet&id=<các id, tối đa 50>` → ghi `status.embeddable`, `contentDetails.regionRestriction` (`allowed`/`blocked` có `VN` không), `contentDetails.duration`.
2. Trang thử `embed-test.html` (ngoài repo), mỗi video một iframe:
   ```html
   <iframe src="https://www.youtube-nocookie.com/embed/<ID>?enablejsapi=1&origin=http://127.0.0.1:8765"
           referrerpolicy="strict-origin-when-cross-origin"
           allow="encrypted-media; picture-in-picture" allowfullscreen width="360" height="640"></iframe>
   ```
   Thêm YouTube IFrame API (`https://www.youtube.com/iframe_api`), ghi `onReady` và `onError` (mã lỗi) của từng player vào một `<pre id="log">`. Thiếu `referrerpolicy` thì YouTube có thể trả lỗi 153, nên giữ thuộc tính này.
3. Phục vụ bằng `python3 -m http.server 8765 --bind 127.0.0.1` trong thư mục đó. Mở `http://127.0.0.1:8765/embed-test.html` bằng công cụ Chrome DevTools (MCP), bấm phát từng video bằng `player.playVideo()` qua `evaluate_script`, đợi khoảng 10 giây, đọc `#log` và `getPlayerState()`. Chụp tối đa 1 ảnh.

**Xong khi:** bảng ở mục 5.3: mỗi video → nhúng được, chặn ở Việt Nam, phát được hay mã lỗi.

### B4. Q4: ScoreBat và Highlightly

1. Đọc trang tài liệu của ScoreBat (`https://www.scorebat.com/video-api/`): gói miễn phí có cần token không, giới hạn gì, điều khoản dùng (được nhúng ở trang của mình không, có phải ghi nguồn hay giữ quảng cáo không).
2. Có endpoint không cần token: gọi một lần, tìm các trận ở mục 2.2, ghi dạng nhúng (iframe của scorebat.com hay link YouTube trực tiếp) và có thấy trận không. Cần token: ghi "cần CEO đăng ký", dừng.
3. Highlightly: chỉ đọc tài liệu và bảng giá (gói miễn phí có không, bao nhiêu request/ngày, trả về gì). Không đăng ký.

**Xong khi:** mục 5.4 có hai đoạn ngắn.

### B5. Báo CEO

Điền mục 5.5 rồi báo CEO trong chat, gồm:
- Bảng tóm tắt: số trận tìm được highlight / tổng, độ trễ trung bình, số video bị chặn ở Việt Nam hoặc không nhúng được.
- Nguồn đề xuất (YouTube Data API trên danh sách kênh chính chủ, ScoreBat, hay kết hợp) và lý do.
- Quota mỗi video theo cách đề xuất.
- Rủi ro còn lại (chặn vùng, kênh tắt nhúng, khớp nhầm trận).

Rồi **dừng, chờ CEO "ok"**.

## 4. Hướng tích hợp nếu CEO ok (KHÔNG làm trong lần thử này)

> CEO đã ok ngày 2026-12-09. Kế hoạch làm thật: [plan-video-highlight-embed.md](plan-video-highlight-embed.md) (thay cho phác thảo dưới đây).

Cần việc 15 (trang chia sẻ) xong trước. Phác thảo để CEO hình dung, sẽ viết thành kế hoạch riêng khi được duyệt:
- Trang chia sẻ có thêm khối "Xem pha bóng chính chủ" dưới video của mình: tối đa 2 iframe `youtube-nocookie.com`. CSP của trang thêm `frame-src https://www.youtube-nocookie.com` (và `script-src` nếu dùng IFrame API).
- Lúc tạo link chia sẻ cho video Thể thao, code tìm trận và highlight như B1–B2 rồi lưu vào job (ví dụ `job.highlights: { videoId, channelTitle, title }[]`). Trên dashboard, CEO xem, bỏ hoặc thêm `videoId` bằng tay trước khi gửi link.
- Video bị chặn ở Việt Nam hoặc tắt nhúng: hiện nút mở trên YouTube thay cho iframe.
- Không đụng tới file phim và bản đăng YouTube/Facebook.

## 5. Kết quả thử (Sonnet điền, 2026-12-09; script ở `~/highlight-trial/`, không sửa `src/`)

Lệch khỏi kế hoạch: thay `search.list` (100 đơn vị) bằng `playlistItems.list` trên playlist uploads của kênh (1 đơn vị, lấy 100 video gần nhất rồi lọc tên đội + chữ highlight). Tổng quota YouTube khoảng 85 đơn vị; API-Football 4 lần gọi. Máy không bật VPN toàn máy (Tailscale đang tắt). Chủ đề Xu hướng thêm 5 cái không thử (chỉ 3 video có sẵn); V.League mùa 2026 chỉ có trận tháng 6 nên không có highlight để so.

### 5.1. Chủ đề → trận

| Chủ đề | Trận tìm được | Đúng? |
|---|---|---|
| Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona | Barcelona 2-1 Man City (mã 1635626) | Đúng |
| Toàn cảnh khủng hoảng nội bộ tại Man United | Không có (cần cả hai đội) | Đúng: không phải một trận |
| Người Việt sắp được đặt cược Ngoại hạng Anh, Cúp C1 | Không có | Đúng: không phải một trận |

Quy tắc "cả hai tên đội có trong chủ đề/nguồn" cho 3/3 đúng, nhưng mới thử trên 3 chủ đề và một tập trận nhỏ (9 trận). Dùng tên một đội thì sẽ bắt nhầm (Man United thi đấu 08/12 với Leipzig), nên phải giữ luật hai đội.

### 5.2. Trận → highlight chính chủ

| Trận | Kênh | videoId | Độ trễ sau trận (từ kick-off + 2 giờ) |
|---|---|---|---|
| Barcelona–Man City (08/12) | chưa có (xem dưới) | | |
| Man United–Leipzig (08/12) | RB Leipzig | rv4N2To-nnA, "Highlights" 1:59 | +1 giờ |
| Aston Villa–PSG (08/12) | chưa có | | |
| Tottenham–Arsenal (06/12) | Arsenal | GS6lpBFoaK0 (2 phút), O8dFeptjKlM, 8B_ivV8GEVU (10 phút) | +3,5 giờ; +16,6; +29,5 |
| Newcastle–Sunderland | Sunderland AFC | 2GB_zbDeDew (2:21), ZqGbQwtpbtk (11 phút) | +6; +32 giờ |
| Everton–Fulham | Everton, Fulham | sr6WBgan4-c, 7YsiJuINmYc | +6 giờ cả hai |
| Sevilla–Málaga (07/12) | không tìm ra highlight (có "Resumen" trên kênh Sevilla, tên đội có dấu nên lọc không bắt) | | |
| Atlético–Betis (06/12) | Atlético, Real Betis | ytgVIVLoN9c, m424g-sw7aE | +0,4; +1,6 giờ |
| Pho Hien–Bắc Ninh (V.League) | không có | | |

- Tìm thấy 6/9 trận; 3 trận không có gồm hai trận mới đá cách đây khoảng 7 giờ (kênh Man City, Barcelona, Villa mới đăng bản trực tiếp, chưa có highlight; UEFA không đăng highlight mọi trận trên kênh chính) và Sevilla–Málaga (lọc bỏ sót "Resumen"; cần thêm từ "resumen", "résumé", "melhores momentos").
- Độ trễ: 0,4 đến 6 giờ cho bản ngắn của câu lạc bộ; bản "Extended" 16 đến 32 giờ. Video Haaland tạo ngay sau trận sẽ chưa có highlight: phải chờ hoặc tìm lại lúc tạo link chia sẻ.
- Kênh Việt Nam vô dụng: `@TV360` ra kênh Thổ Nhĩ Kỳ (nhầm), VTVcab chỉ còn video năm 2016, FPT Play chỉ đăng trailer phim. Không có highlight bóng đá chính chủ tiếng Việt trên YouTube.
- Câu lạc bộ cùng một trận thường có hai bản (kênh nhà và kênh khách), kênh Premier League và LaLiga không đăng highlight đầy đủ (chủ yếu clip ngắn).

### 5.3. Nhúng và chặn vùng

| videoId | `embeddable` | Chặn ở VN | Phát trong iframe |
|---|---|---|---|
| rv4N2To-nnA (Leipzig) | true | **Có** (danh sách `allowed` không có VN) | Lỗi 150 |
| 8B_ivV8GEVU, O8dFeptjKlM, GS6lpBFoaK0 (Arsenal) | true | Không | Phát được |
| ZqGbQwtpbtk, 2GB_zbDeDew (Sunderland) | true | Không | Phát được |
| sr6WBgan4-c (Everton) | **false** | Không | Lỗi 150 |
| 7YsiJuINmYc (Fulham) | **false** | Không | Lỗi 150 |
| ytgVIVLoN9c (Atlético), m424g-sw7aE (Betis) | true | Không | Phát được |

Phát thử bằng `youtube-nocookie.com` + `referrerpolicy="strict-origin-when-cross-origin"` từ `http://127.0.0.1:8765`: 7/10 phát được, 3/10 lỗi 150 (1 chặn vùng, 2 tắt nhúng). Kiểm trước bằng `videos.list` (`status.embeddable`, `regionRestriction`) dự đoán đúng cả 10/10, nên có thể lọc trước khi hiện.

### 5.4. ScoreBat, Highlightly

ScoreBat: trang tài liệu `/video-api/` đứng sau bước kiểm tra "bạn là người" nên không đọc được (không vượt qua). Endpoint cũ `/video-api/v3/` không cần token nhưng ghi "deprecated, cập nhật lần cuối 27/04/2026", nên không dùng được cho trận tháng 12. API mới chắc cần đăng ký: ghi "cần CEO đăng ký", chưa xem điều khoản nhúng và quảng cáo.

Highlightly: có API bóng đá (950+ giải, có mục Highlights và "Geo restrictions"), gọi qua RapidAPI hoặc tài khoản riêng bằng khoá; gói Free/Basic bị hạn chế highlight và không có dữ liệu geo; không tìm được trang giá (`/pricing` 404). Chưa đăng ký nên chưa biết định dạng nhúng; cần CEO xem bảng giá nếu muốn.

### 5.5. Kết luận và đề xuất

- Tìm được highlight chính chủ cho 6/9 trận, độ trễ 0,4 đến 6 giờ với bản ngắn. Trong 10 video tìm được, 7 nhúng và phát được; 3 không (1 chặn vùng VN, 2 tắt nhúng) và lọc trước được bằng `videos.list`.
- Đề xuất: YouTube Data API trên danh sách kênh câu lạc bộ (handle → uploads playlist) cộng khớp tên đội. **Quota rất rẻ**: khoảng 2 đến 4 đơn vị mỗi video (2 playlistItems cho mỗi kênh nhà/khách + 1 videos.list), không cần `search.list`. Không dùng kênh Việt Nam. ScoreBat/Highlightly chỉ là phương án dự phòng, cần đăng ký.
- Trận nhận diện bằng API-Football (hai đội + ngày) đã đủ chính xác cho 3/3 chủ đề thử.
- Rủi ro: highlight chưa có lúc mới đá xong (cần tìm lại khi tạo link, hoặc bấm tìm lại tay); kênh chặn vùng VN hoặc tắt nhúng (xử lý bằng nút "Mở trên YouTube"); cần bảng tên đội có dấu và đa ngôn ngữ ("resumen"); danh sách handle kênh phải bảo trì; V.League chưa tìm được kênh chính chủ (VPF handle không ra).
- Chưa làm: mục 4 (tích hợp thật) chờ CEO "ok" và việc 15 xong.

### 5.6. Đo bổ sung (2026-12-09 12:45, thêm 18 đơn vị quota; tổng khoảng 103)

- Ba trận Cúp C1 đêm 08/12, gần 10 giờ sau giờ bóng lăn (khoảng 8 giờ sau khi hết trận): kênh Man City, Barcelona, UEFA, Aston Villa, PSG, Man United đều **chưa có** video nào mang chữ highlight. Tính cả bản của Leipzig (chặn ở VN) thì Cúp C1 đang là 0/3 trận xem được ở Việt Nam.
- Kênh của giải (bộ lọc lần đầu bỏ sót vì thiếu chữ "resumen"):
  - LaLiga (`@LaLiga`, "LALIGA EA SPORTS"): mỗi trận một video "… | RESUMEN LALIGA EA SPORTS", đăng khoảng 2 giờ sau giờ bóng lăn (Sevilla–Málaga 22:07, Atlético–Betis 22:15 UTC), có khi đăng hai bản; 4/4 mẫu nhúng được và không chặn VN.
  - Bundesliga (`@bundesliga`): mỗi trận một video "… | Highlights | …", đăng 23:00 UTC cùng ngày; 3/3 mẫu nhúng được, không chặn VN (thêm một bản tổng hợp cả vòng dài 28 phút, phải loại theo thời lượng).
  - Serie A (`@seriea`): mỗi trận hai bản; bản "SERIE A ENILIVE" (tiếng Ý) chặn VN (2/2), bản "Serie A 2026/27" (tiếng Anh) nhúng được và không chặn (2/2).
  - Ligue 1 (`@Ligue1`): 100 video gần nhất chỉ có tổng hợp theo vòng ("Résumé 13ème journée", 16 phút), không có bản từng trận.
- Wikidata (thuộc tính P2397, mã kênh YouTube chính thức; lọc theo giải P118): có mã kênh cho 18/20 đội Ngoại hạng Anh, 17/18 Bundesliga, 18/22 LaLiga (thiếu Atlético, Málaga), 19/27 Serie A và 13/21 Ligue 1 (danh sách P118 lẫn đội cũ, không đúng mùa hiện tại). Dùng được để dựng danh sách kênh, phần thiếu phải điền bằng handle rồi kiểm qua `channels.list`.
- Việc 15 chưa chạy thật lúc đo: Tailscale online, `tailscale serve` đang trỏ 443 → cổng 4000 trong tailnet (không phải Funnel), `.env` chưa có `VIDEO_SHARE_PORT`/`VIDEO_SHARE_PUBLIC_URL`, cổng 4100 chưa nghe, chưa có Funnel 8443.

## 6. Các cách khác đã tìm (2026-12-09), chưa chọn

Ghi lại để khỏi tìm lại; chi tiết và nguồn nằm trong phiên làm việc ngày 2026-12-09.
- Dựng lại bàn thắng bằng hoạt hình sa bàn (dữ liệu phút, người ghi bàn, kiến tạo từ API-Football). Toạ độ cú sút miễn phí và hợp lệ thì chưa có nguồn.
- Chuỗi 3–5 ảnh báo chí của cùng một pha, ghép kiểu stop-motion (mở rộng tính năng ảnh thật đang có).
- Xin phép chính thức: FPT Play "Creator League" (chương trình creator bóng đá với TikTok, ký 9/9/2026; Ngoại hạng Anh và V.League), VTVcab/TV360 (Cúp châu Âu 2024–2027), UC3 (kho lưu trữ của UEFA, videoarchive@uc3.com), IMG Replay (Ngoại hạng Anh), SNTV, Getty.
- Công cụ remix trên app: YouTube Shorts "Cut" (1–5 giây, tự ghi nguồn), TikTok Stitch (tối đa 5 giây), Facebook Reels Remix. CEO làm tay trên điện thoại.
- Đã loại: tự tải cảnh trận đấu từ YouTube hay TV; dùng AI tạo cảnh trông như thật có cầu thủ thật; quay trong sân.
