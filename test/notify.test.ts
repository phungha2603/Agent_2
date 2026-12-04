import { describe, expect, it, vi } from "vitest";
import { createMacNotifier } from "../src/dashboard/notify.js";

describe("createMacNotifier", () => {
  it("is off outside macOS and with NOTIFY=0", () => {
    expect(createMacNotifier({ platform: "linux", env: {} })).toBeUndefined();
    expect(createMacNotifier({ platform: "darwin", env: { NOTIFY: "0" } })).toBeUndefined();
  });

  it("batches events that arrive together into one notification", () => {
    vi.useFakeTimers();
    const shown: [string, string][] = [];
    const notify = createMacNotifier({ platform: "darwin", env: {}, show: (t, b) => shown.push([t, b]) })!;
    notify("Chờ bạn duyệt", "AG-03 E1.S1");
    notify("Chờ bạn duyệt", "AG-04 E1.S2");
    expect(shown).toHaveLength(0);
    vi.advanceTimersByTime(4000);
    expect(shown).toEqual([["Công ty AI · 2 cập nhật", "Chờ bạn duyệt: AG-03 E1.S1 · Chờ bạn duyệt: AG-04 E1.S2"]]);
    notify("Kế hoạch hoàn tất", "goal");
    vi.advanceTimersByTime(4000);
    expect(shown[1]).toEqual(["Công ty AI · Kế hoạch hoàn tất", "goal"]);
    vi.useRealTimers();
  });
});

describe("notification text", () => {
  it("passes text through argv and survives NUL bytes and a trailing quote at the length limit", async () => {
    vi.resetModules();
    const calls: any[] = [];
    vi.doMock("node:child_process", () => ({ execFile: (...a: any[]) => calls.push(a) }));
    const { createMacNotifier: make } = await import("../src/dashboard/notify.js");
    vi.useFakeTimers();
    const notify = make({ platform: "darwin", env: {} })!;
    notify('t\0itle', "a".repeat(239) + '"\\');
    vi.advanceTimersByTime(4000);
    vi.useRealTimers();
    vi.doUnmock("node:child_process");
    const argv: string[] = calls[0][1];
    expect(argv.join("\n")).not.toContain("\0");
    expect(argv.slice(-2)[0]).toBe("a".repeat(239) + '"');
    expect(argv.some((a) => a.includes("a".repeat(50)) && a.startsWith("display"))).toBe(false);
  });
});
