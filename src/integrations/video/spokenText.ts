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
const words = (s: string): string[] => s.toLowerCase().split(/[\s,()"“”'‘’]+/u).filter(Boolean);

/** Rewrites scores, formations and unit ranges so the voice reads them right; captions keep the original text. */
export function spokenScores(text: string): string {
  // Formations: 3–5 single digits 1–6 that add up to 10 outfield players (4-3-3, 4-2-3-1, 4-1-2-1-2).
  let out = text.replace(new RegExp(`(?<![\\d.,:/]|${DASH})[1-6](?:\\s*${DASH}\\s*[1-6]){2,4}(?![\\d]|${DASH}\\d|[.,:/]\\d)`, "gu"), (m) => {
    const parts = m.split(new RegExp(`\\s*${DASH}\\s*`, "u")).map(Number);
    return parts.reduce((a, b) => a + b, 0) === 10 ? parts.join(" ") : m;
  });
  const pair = new RegExp(`(?<![\\d.,:/]|${DASH}\\s?)(\\d{1,2})\\s*${DASH}\\s*(\\d{1,2})(?![\\d]|\\s*${DASH}\\s*\\d|[.,:/]\\d)`, "gu");
  out = out.replace(pair, (m: string, a: string, b: string, at: number, whole: string) => {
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
