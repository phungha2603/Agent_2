import type { LessonStage } from "./lessonBlock.js";

/** The first batch of lessons, drawn on 2026-12-10 from ten films (docs/plan-video-lessons.md, section 5, B6). `tails` end the ids of the films they came from. */
export const LESSON_SEEDS: { stage: LessonStage; text: string; evidence: string; tails: string[] }[] = [
  {
    stage: "build",
    text: "Đường kẻ, mũi tên, vòng khoanh, con dấu, nam châm và bút vẽ không được đi qua hay che chữ: chừa khoảng hở quanh chữ hoặc đổi đường đi, xét cả khung cuối của mỗi chuyển động.",
    evidence: 'Khoảng 21 lần ở 7 phim, 6 phong cách (đường quỹ đạo cắt chữ "3%", con dấu đè "19 MU")',
    tails: ["uq2u", "6j4w", "naqz", "nw46", "7krp", "i72z", "xqhg"],
  },
  {
    stage: "build",
    text: "Khi máy quay phóng to hoặc lia, mọi nhãn và vật đang được gọi tên phải nằm trọn trong khung ở cả khung đầu lẫn khung cuối của cú máy; xem ảnh tĩnh ở hai khung đó trước khi render.",
    evidence: 'Khoảng 7 lần ở 2 phim ("đường khô" chỉ còn "ng khô", máy bay mất đuôi)',
    tails: ["7krp", "35co"],
  },
  {
    stage: "build",
    text: "Khi chuyển cảnh hoặc dán thẻ mới lên chỗ cũ, cho nhãn cũ rời đi hết rồi nhãn mới mới hiện ở chỗ đó; không để nhãn cũ đọng lại cạnh hay dưới thẻ mới.",
    evidence: "3 lần ở 3 phim; một nhãn lỗi qua 3 vòng sửa",
    tails: ["i72z", "6j4w", "xqhg"],
  },
  {
    stage: "build",
    text: "Đặt ảnh thật, hình chính và nhãn của chúng phía trên dải phụ đề, xét cả lúc chúng đang rơi hay trượt vào và lúc máy quay lùi ra toàn cảnh.",
    evidence: "5 lần ở 3 phim (phụ đề đè ảnh ăn mừng, đè chân quạt)",
    tails: ["naqz", "7krp", "35co"],
  },
  {
    stage: "build",
    text: "Lời đọc nêu bao nhiêu vật (bốn lực, ba yêu cầu) thì hình phải có đủ bấy nhiêu, và vật vừa được gọi tên phải hiện ngay lúc lời đọc nói tới.",
    evidence: 'Khoảng 7 lần ở 4 phim ("bốn lực" mà chỉ có 2 mũi tên)',
    tails: ["xqhg", "35co", "uq2u", "dr8r"],
  },
  {
    stage: "build",
    text: "Ở phong cách chữ viết tay (phấn, bút dạ, bút chì), nhãn có dấu tiếng Việt hoặc chữ số phải đủ to để không bị đọc nhầm trên điện thoại; trước khi render, xem ảnh tĩnh thu nhỏ cỡ điện thoại của các nhãn đó.",
    evidence: '"mủ cao su" bị đọc thành "má cao su", "3.750" thành "3.150"; chữ trong mã đúng, chữ trên hình quá nhỏ',
    tails: ["dr8r", "nw46"],
  },
  {
    stage: "build",
    text: "Khi sửa một lỗi bố cục ở một cảnh, soát mọi cảnh dùng cùng kiểu bố cục hoặc cùng đoạn mã và sửa luôn; lỗi chỉ sửa đúng chỗ được chỉ thường quay lại ở vòng sau.",
    evidence: "Một khung chữ lỗi qua 3 vòng; một nhãn qua 3 vòng; hộp nguồn qua 2 vòng",
    tails: ["uq2u", "i72z", "naqz"],
  },
];
