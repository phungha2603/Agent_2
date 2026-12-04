# Auto Video — ghi chú đo đạc (lịch sử)

Bản ghi các lần đo và thử để hiểu *vì sao* [auto-video.md](auto-video.md) chọn như vậy. Không phải quy tắc hiện hành; AI sửa code không cần đọc trừ khi định đổi một lựa chọn đã đo.

- **Nghiên cứu**: một lượt `agy` cả bản mất 204 giây, hai lượt song song 145 giây (03/12/2026) → chia đôi.
- **iPhone vẽ ảnh** (02/12/2026): 22–31 giây vẽ, ~60–70 giây cả lượt; mỗi ảnh tham chiếu thêm ~45 giây (2 ảnh: 164 giây); gõ prompt ~60 ký tự/giây. `gemini-web` mất 50–240 giây/ảnh và hay treo/mất đăng nhập nên bỏ; đã thử CloakBrowser (treo, không ra ảnh sau 6 phút) và nodriver (chưa kết luận) — bỏ.
- **Ảnh góc hai** (02/12/2026): Gemini giữ đúng người/áo/xe, cắt giữa hai clip giống hai máy quay. Gửi ảnh thứ hai làm "khung cuối" thì Muse chỉ theo ý chứ không đáp vào đúng ảnh (xe đổi kiểu); nhắc "nối tiếp clip trước" không kèm ảnh thì ra người và xe khác.
- **Luật mốc giây cho clip** (đo 02/12/2026 trên 12 clip): ba video trước luật dùng 22–29% số giây clip và gần như chỉ cắt ở 4 giây đầu; video đầu sau luật dùng 52% (46/88 giây), 4 cảnh cắt 2–3 đoạn từ cùng một clip. Thử A/B 03/12/2026 trên 6 ảnh, ba nhịp so với một nhịp: hoà về lỗi (4/6 sạch mỗi bên), bản một nhịp ít chuyển động hơn và khi hỏng thì hỏng dài hơn → giữ ba nhịp.
- **`clipWatch`** (03/12/2026): flash-lite gắn cờ cả 10 giây vì máy quay di chuyển và tự mâu thuẫn; Hydrogen bắt đúng "người ngồi ghế tách thành hai", "mặt đất biến dạng thành gợn sóng", clip sạch để yên; qua `agy` 24–54 giây mỗi clip. Khoá API free gọi được `gemini-4-hydrogen` nhưng chỉ 20 lượt/ngày mỗi khoá (hai khoá hết trong một buổi) → không dùng. Hơi nóng trên xe đỗ đo được 0,0007–0,0010 (lý do có `STILL_SCORE_LOCKED`).
- **Clip chờ**: clip làm được mất 1–2 phút, clip bị từ chối từng treo 15 phút; 3 phút không đủ khi proxy chậm → `CLIP_WAIT_SEC` = 5 phút.
- **Tài khoản Muse** (02/12/2026): cùng proxy Mỹ, cùng phút, `.muse-profile` làm được clip còn `.muse-profile-3` bị từ chối ba lần → `.muse-profile-3` nằm trong `MUSE_NO_VIDEO_PROFILES`.
- **`shots.ts`**: trước 02/12/2026 đoạn quay 2–3,5 giây; đo trung bình 2,5 giây/đoạn khiến hình chạy nhanh hơn chữ → nâng lên 2,5–4,5. Phụ đề đã khớp giọng, lệch ~0,08 giây ở chỗ ngừng.
- **Chọn phong cách**: trước 03/12/2026 ô đổi phong cách từng chọn sẵn "lựa chọn thứ hai", một lần bấm nhầm là mất hướng hình → mặc định trống + xác nhận. Claude từng viết khối JSON đầu thiếu `idea` rồi viết lại bản đủ, video dừng ở "Lỗi" → `lastUsable`.
- **`ANTIGRAVITY_CONCURRENCY=3`**: 3 lượt xem ảnh cùng lúc 33 giây so với 88 giây lần lượt (03/12/2026).
- **Giọng tiếng Anh**: Kokoro ~1–3 giây cho câu 6 giây, Chatterbox chậm ngang thời gian thực; Kokoro 2,7–3,3 từ/giây trên hai đoạn mẫu (cần đo lại trên video thật); VieNeu đọc tiếng Anh tệ (CEO nghe 03/12/2026).
- **Logo Gemini** (03/12/2026): bước dò chữ báo "sạch" cho cả 5/5 ảnh còn logo của một video nên logo vào cả clip Muse → xoá theo vị trí ngay sau khi vẽ (~2,5 giây/ảnh; ô 96 px cách mép phải và mép dưới 64–160 px trên ảnh 1536×2752; ảnh tỉ lệ khác chưa đo vị trí).
- **Remotion**: 24 hình/giây khớp clip Muse (30 bị lặp khung, rea-video bắt được).
- **Mốc ngày**: nghiên cứu hai nửa từ 03/12/2026; schema cảnh `shotType` từ 03/12/2026 (theo góp ý của Gemini); iPhone là máy vẽ từ 02/12/2026; tự duyệt phim phong cách và đếm token từ 04/12/2026.
