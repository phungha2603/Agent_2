/**
 * The Trend Radar timer's fixed times of day, in Vietnam time. A slot is a
 * minute of the day (09:00 = 540); the dashboard is only open part of the day,
 * so the service runs a slot late (see `catchUpAt` in trendRadar.ts) rather
 * than skipping it.
 */

export const VN_OFFSET_MS = 7 * 3_600_000;
export const DAY_MS = 86_400_000;
/** A good run this soon before a slot already covers it: no second run right after one. */
export const COVER_MS = 3 * 3_600_000;

/** "09:00,21:00" → [540, 1260]. Empty, "off" or "0" → no timer. Anything unreadable throws, so a typo does not silently switch the timer off. */
export function parseSlots(raw: string | undefined, fallback = "09:00,21:00"): number[] {
  const value = (raw ?? "").trim() === "" ? fallback : raw!.trim();
  if (/^(off|none|0)$/i.test(value)) return [];
  const out = new Set<number>();
  for (const part of value.split(",")) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`TRENDRADAR_SLOTS không hợp lệ: "${part.trim()}" (dạng đúng: 09:00,21:00).`);
    out.add(Number(m[1]) * 60 + Number(m[2]));
  }
  return [...out].sort((a, b) => a - b);
}

export const formatSlot = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Start (UTC ms) of the Vietnam calendar day that contains `ms`. */
export const dayStart = (ms: number) => Math.floor((ms + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;

/** The slot times (UTC ms) of the Vietnam day that starts at `startMs`. */
export const slotTimes = (startMs: number, slots: number[]) => slots.map((m) => startMs + m * 60_000);

/** First slot strictly after `nowMs`; null when there are no slots. */
export function nextSlot(nowMs: number, slots: number[]): number | null {
  if (!slots.length) return null;
  const today = dayStart(nowMs);
  return [...slotTimes(today, slots), ...slotTimes(today + DAY_MS, slots)].find((t) => t > nowMs) ?? null;
}

/** Latest slot at or before `nowMs` (today's or yesterday's); null when there are no slots. */
export function lastSlot(nowMs: number, slots: number[]): number | null {
  if (!slots.length) return null;
  const today = dayStart(nowMs);
  const all = [...slotTimes(today - DAY_MS, slots), ...slotTimes(today, slots)].filter((t) => t <= nowMs);
  return all.length ? all[all.length - 1] : null;
}

/** The longest wait between two slots, wrapping over midnight: 12 hours for 09:00 and 21:00. */
export function longestGapMs(slots: number[]): number {
  if (!slots.length) return 0;
  const sorted = [...slots].sort((a, b) => a - b);
  let max = 0;
  for (let i = 0; i < sorted.length; i++) {
    const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 1440;
    max = Math.max(max, next - sorted[i]);
  }
  return max * 60_000;
}
