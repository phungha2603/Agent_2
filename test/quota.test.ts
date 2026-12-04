import { describe, expect, it } from "vitest";
import { quotaResumeAt } from "../src/orchestrator/quota.js";
import { runVerification } from "../src/verify/runner.js";

describe("quotaResumeAt", () => {
  const now = new Date(2026, 10, 25, 18, 21); // 18:21 local
  it("reads the reset time from the Claude CLI's usage-limit message (the one that stalled the VocabApp run)", () => {
    const at = quotaResumeAt("claude CLI reported an error: You've hit your 5-hour limit · resets 7:50pm (Asia/Saigon) · out of usage credits", now)!;
    expect([at.getHours(), at.getMinutes()]).toEqual([19, 52]); // 7:50pm + 2 min buffer
    expect(at.getDate()).toBe(25);
  });
  it("rolls a time that has already passed today to tomorrow, and handles 24h / am forms", () => {
    expect(quotaResumeAt("usage limit reached, resets 9am", now)!.getDate()).toBe(26);
    expect(quotaResumeAt("You've hit your limit · resets 23:00", now)!.getHours()).toBe(23);
  });
  it("ignores durations ('resets in 5 seconds') and reads the time in the zone the message names", () => {
    expect(quotaResumeAt("usage limit reached, resets 5 seconds", now)).toBeUndefined();
    expect(quotaResumeAt("limit hit, resets in 3 hours", now)).toBeUndefined();
    const at = quotaResumeAt("You've hit your limit · resets 7pm (UTC)", new Date(Date.UTC(2026, 10, 25, 12, 0)))!;
    expect(at.toISOString()).toBe("2026-11-25T19:02:00.000Z");
    const tomorrow = quotaResumeAt("limit · resets 9:00 (GMT+7)", new Date(Date.UTC(2026, 10, 25, 12, 0)))!;
    expect(tomorrow.toISOString()).toBe("2026-11-26T02:02:00.000Z"); // 09:00 in GMT+7 is 02:00Z, already past today
    expect(quotaResumeAt("limit · resets 7pm (Asia/Saigon)", new Date(Date.UTC(2026, 10, 25, 5, 0)))!.toISOString()).toBe("2026-11-25T12:02:00.000Z");
  });
  it("leaves every other error to the normal retries", () => {
    expect(quotaResumeAt("MCP error -32000: Connection closed", now)).toBeUndefined();
    expect(quotaResumeAt("You've hit your 5-hour limit", now)).toBeUndefined(); // no time given
  });
});

describe("runVerification timeout", () => {
  it("kills a command that runs past its timeout instead of holding the workspace forever", async () => {
    const res = await runVerification({ cwd: process.cwd(), commands: ["sleep 5"], timeoutSec: 1 });
    expect(res.passed).toBe(false);
    expect(res.log).toMatch(/timed out after 1s/);
  });
});
