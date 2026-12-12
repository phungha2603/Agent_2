import { describe, it, expect } from "vitest";
import { parseSlots, formatSlot, dayStart, slotTimes, nextSlot, lastSlot, longestGapMs } from "../src/integrations/trendSlots.js";

const HOUR = 3_600_000;
const SLOTS = [540, 1260]; // 09:00 and 21:00 Vietnam time
const DAY_START = Date.UTC(2026, 11, 7, 17); // 00:00 VN, 2026-12-08
const AM9 = Date.UTC(2026, 11, 8, 2); // 09:00 VN, 2026-12-08
const PM9 = Date.UTC(2026, 11, 8, 14); // 21:00 VN, 2026-12-08
const PREV_PM9 = Date.UTC(2026, 11, 7, 14); // 21:00 VN, 2026-12-07
const NEXT_AM9 = Date.UTC(2026, 11, 9, 2); // 09:00 VN, 2026-12-09

describe("parseSlots", () => {
  it("uses the default fallback when the value is missing", () => {
    expect(parseSlots(undefined)).toEqual([540, 1260]);
  });

  it("uses the default fallback for a blank value", () => {
    expect(parseSlots("  ")).toEqual([540, 1260]);
  });

  it("uses the fallback argument for an empty string", () => {
    expect(parseSlots("", "06:30")).toEqual([390]);
  });

  it("ignores the fallback when a value is given", () => {
    expect(parseSlots("10:00", "06:30")).toEqual([600]);
  });

  it.each(["off", "OFF", "none", "0"])("treats %s as no timer", (raw) => {
    expect(parseSlots(raw)).toEqual([]);
  });

  it("treats 00:00 as a valid midnight slot", () => {
    expect(parseSlots("00:00")).toEqual([0]);
  });

  it("accepts the last minute of the day", () => {
    expect(parseSlots("23:59")).toEqual([1439]);
  });

  it("trims spaces, accepts one-digit hours, dedupes and sorts", () => {
    expect(parseSlots("21:00, 9:05,21:00")).toEqual([545, 1260]);
  });

  it("throws for an hour above 23", () => {
    expect(() => parseSlots("24:00")).toThrow(/TRENDRADAR_SLOTS.*"24:00"/);
  });

  it("throws for a minute above 59", () => {
    expect(() => parseSlots("9:60")).toThrow(/TRENDRADAR_SLOTS.*"9:60"/);
  });

  it("throws for a value that is not HH:MM", () => {
    expect(() => parseSlots("9h")).toThrow(/TRENDRADAR_SLOTS.*"9h"/);
  });

  it("throws for an empty part between commas", () => {
    expect(() => parseSlots("09:00,,21:00")).toThrow(/TRENDRADAR_SLOTS.*""/);
  });
});

describe("formatSlot", () => {
  it("formats the start of the day", () => {
    expect(formatSlot(0)).toBe("00:00");
  });

  it("pads both the hour and the minute", () => {
    expect(formatSlot(545)).toBe("09:05");
  });

  it("formats the last minute of the day", () => {
    expect(formatSlot(1439)).toBe("23:59");
  });
});

describe("dayStart", () => {
  it("maps the last second of a Vietnam day to its start", () => {
    expect(dayStart(Date.UTC(2026, 11, 8, 16, 59, 59))).toBe(DAY_START);
  });

  it("returns Vietnam midnight itself", () => {
    expect(dayStart(Date.UTC(2026, 11, 8, 17))).toBe(Date.UTC(2026, 11, 8, 17));
  });

  it("uses the Vietnam day when it differs from the UTC day", () => {
    expect(dayStart(Date.UTC(2026, 11, 7, 18))).toBe(DAY_START);
  });
});

describe("slotTimes", () => {
  it("turns minutes of the day into UTC ms", () => {
    expect(slotTimes(DAY_START, SLOTS)).toEqual([AM9, PM9]);
  });

  it("returns an empty array for no slots", () => {
    expect(slotTimes(DAY_START, [])).toEqual([]);
  });

  it("handles the first and last minute of the day", () => {
    expect(slotTimes(DAY_START, [0, 1439])).toEqual([DAY_START, Date.UTC(2026, 11, 8, 16, 59)]);
  });
});

describe("nextSlot", () => {
  it("returns the first slot of today before it", () => {
    expect(nextSlot(Date.UTC(2026, 11, 8, 1), SLOTS)).toBe(AM9);
  });

  it("returns the following slot when now is exactly a slot", () => {
    expect(nextSlot(AM9, SLOTS)).toBe(PM9);
  });

  it("returns the first slot of tomorrow after the last slot", () => {
    expect(nextSlot(Date.UTC(2026, 11, 8, 15), SLOTS)).toBe(NEXT_AM9);
  });

  it("returns the first slot of tomorrow when now is the last slot", () => {
    expect(nextSlot(PM9, SLOTS)).toBe(NEXT_AM9);
  });

  it("uses the Vietnam day when it differs from the UTC day", () => {
    expect(nextSlot(Date.UTC(2026, 11, 7, 18), SLOTS)).toBe(AM9);
  });

  it("returns tomorrow's midnight for a single midnight slot at midnight", () => {
    expect(nextSlot(DAY_START, [0])).toBe(Date.UTC(2026, 11, 8, 17));
  });

  it("returns null for no slots", () => {
    expect(nextSlot(AM9, [])).toBe(null);
  });
});

describe("lastSlot", () => {
  it("returns the slot itself when now is exactly a slot", () => {
    expect(lastSlot(AM9, SLOTS)).toBe(AM9);
  });

  it("returns the previous slot between two slots", () => {
    expect(lastSlot(Date.UTC(2026, 11, 8, 8), SLOTS)).toBe(AM9);
  });

  it("returns the last slot late in the Vietnam day", () => {
    expect(lastSlot(Date.UTC(2026, 11, 8, 16, 59, 59), SLOTS)).toBe(PM9);
  });

  it("returns yesterday's last slot just before today's first", () => {
    expect(lastSlot(AM9 - 1, SLOTS)).toBe(PREV_PM9);
  });

  it("uses the Vietnam day when it differs from the UTC day", () => {
    expect(lastSlot(Date.UTC(2026, 11, 7, 18), SLOTS)).toBe(PREV_PM9);
  });

  it("returns null for no slots", () => {
    expect(lastSlot(AM9, [])).toBe(null);
  });
});

describe("longestGapMs", () => {
  it("returns 0 for no slots", () => {
    expect(longestGapMs([])).toBe(0);
  });

  it("returns a full day for a single slot", () => {
    expect(longestGapMs([540])).toBe(24 * HOUR);
  });

  it("returns 12 hours for evenly spaced slots", () => {
    expect(longestGapMs([540, 1260])).toBe(12 * HOUR);
  });

  it("finds the longest gap wrapping over midnight", () => {
    expect(longestGapMs([600, 900])).toBe(19 * HOUR);
  });

  it("finds the longest gap inside the day", () => {
    expect(longestGapMs([60, 1380])).toBe(22 * HOUR);
  });

  it("accepts unsorted input", () => {
    expect(longestGapMs([1260, 540, 600])).toBe(12 * HOUR);
  });
});
