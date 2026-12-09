import { describe, expect, it } from "vitest";
import { spokenScores } from "../src/integrations/video/spokenText.js";

const CHANGE: [string, string][] = [
  ["Haaland ghi bàn, nhưng Man City vẫn thua Barcelona 1-2.", "Haaland ghi bàn, nhưng Man City vẫn thua Barcelona 1 2."],
  ["Phút 73, Semenyo chuyền vào, Haaland đánh đầu gỡ hòa 1-1.", "Phút 73, Semenyo chuyền vào, Haaland đánh đầu gỡ hòa 1 1."],
  ["Theo Znews, anh cứa lòng, ấn định 2-1.", "Theo Znews, anh cứa lòng, ấn định 2 1."],
  ["Man City dẫn 2-0 rồi thua 2-3.", "Man City dẫn 2 0 rồi thua 2 3."],
  ["Họ thắng 3-2 sau hiệp phụ, 5-4 ở loạt luân lưu.", "Họ thắng 3 2 sau hiệp phụ, 5 4 ở loạt luân lưu."],
  ["Barcelona 2-1 Man City là kết quả bất ngờ.", "Barcelona 2 1 Man City là kết quả bất ngờ."],
  ["Tỉ số 1–2 khiến fan sốc.", "Tỉ số 1 2 khiến fan sốc."],
  ["Thua 0-3 ở phút 45-50.", "Thua 0 3 ở phút 45-50."],
  ["Đội hình 4-3-3 đổi sang 4-2-3-1 rồi 3-5-2.", "Đội hình 4 3 3 đổi sang 4 2 3 1 rồi 3 5 2."],
  ["Kim cương 4-1-2-1-2 và 4-4-2.", "Kim cương 4 1 2 1 2 và 4 4 2."],
  ["Arsenal thắng Chelsea 10-0.", "Arsenal thắng Chelsea 10 0."],
  ["Từ 10-15 người.", "Từ 10 đến 15 người."],
  ["Giá vàng tăng 2-3% trong tuần.", "Giá vàng tăng 2 đến 3% trong tuần."],
  ["Mất 2-3 năm để hồi phục.", "Mất 2 đến 3 năm để hồi phục."],
  ["Man City thắng 2-3 trận liên tiếp.", "Man City thắng 2 đến 3 trận liên tiếp."],
  ["Khoảng 5-7 ngày.", "Khoảng 5 đến 7 ngày."],
  ["Trong 3-4 tuần tới.", "Trong 3 đến 4 tuần tới."],
  ["Họ ghi 1-2 bàn mỗi trận.", "Họ ghi 1 đến 2 bàn mỗi trận."],
  ["Lãi suất 6-7 điểm phần trăm.", "Lãi suất 6 đến 7 điểm phần trăm."],
  ["Nhiệt độ 30-35 độ.", "Nhiệt độ 30 đến 35 độ."],
  ["Hà Nội cách 2-3 giờ bay.", "Hà Nội cách 2 đến 3 giờ bay."],
];
const KEEP = ["Ngày 12-5.", "Ngày 12-5 năm nay.", "Giai đoạn 2024-2025, mùa 2025-26.", "Ngày 9-12-2026.", "Dãy 1-2-3.", "Phút 45-50 là lúc đổi người.", "Mã 0912-345-678.", "Không có số nào."];

describe("spokenScores", () => {
  it.each(CHANGE)("đổi: %s", (input, output) => {
    expect(spokenScores(input)).toBe(output);
  });
  it.each(KEEP.map((s) => [s]))("giữ nguyên: %s", (s) => {
    expect(spokenScores(s)).toBe(s);
  });
});
