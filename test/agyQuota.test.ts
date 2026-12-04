import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AntigravityQuotaExhausted, agyQuotaFailure } from "../src/agents/antigravity.js";
import { AGY_FALLBACK_CLAUDE_MODEL, AgyQuotaGate, type AgyQuotaState } from "../src/orchestrator/agyQuota.js";
import type { Agent, SendOptions } from "../src/types.js";

describe("agyQuotaFailure", () => {
  it("reads the time left from 'resets in XhYm'", () => {
    expect(agyQuotaFailure("Error: RESOURCE_EXHAUSTED: model quota used up, resets in 2h14m")).toEqual({ resetInMs: (2 * 60 + 14) * 60_000 });
    expect(agyQuotaFailure("Quota exhausted · reset sau 3h 5m")).toEqual({ resetInMs: (3 * 60 + 5) * 60_000 });
    expect(agyQuotaFailure("quota exceeded; resets in 45 minutes")).toEqual({ resetInMs: 45 * 60_000 });
    expect(agyQuotaFailure("429 quota resets in 1d 2h")).toEqual({ resetInMs: 26 * 3_600_000 });
  });

  it("is a quota failure without a reset time when none is named", () => {
    expect(agyQuotaFailure("RESOURCE_EXHAUSTED (429)")).toEqual({});
  });

  it("is undefined for any other failure", () => {
    expect(agyQuotaFailure("agy failed: model not found")).toBeUndefined();
  });
});

describe("AgyQuotaGate", () => {
  let dir: string;
  let now: number;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "agy-quota-"));
    now = Date.parse("2026-12-04T10:00:00Z");
  });
  const gates: AgyQuotaGate[] = [];
  afterEach(async () => {
    await Promise.all(gates.splice(0).map((g) => g.idle()));
    await rm(dir, { recursive: true, force: true });
  });

  const makeGate = () => {
    const g = new AgyQuotaGate({ file: path.join(dir, "agy-quota.json"), now: () => now });
    gates.push(g);
    return g;
  };

  function fakes(agyOut = { value: true }) {
    const calls: { who: string; opts?: SendOptions }[] = [];
    const gemini: Agent = {
      role: "gemini",
      async send(_p, _c, opts) {
        if (opts?.tier === "strong") {
          calls.push({ who: "agy", opts });
          if (agyOut.value) throw new AntigravityQuotaExhausted("resets in 2h", 2 * 3_600_000);
          return { role: "gemini", content: "agy answer" };
        }
        calls.push({ who: "light", opts });
        return { role: "gemini", content: "light answer" };
      },
    };
    const claude: Agent = {
      role: "claude",
      async send(_p, _c, opts) {
        calls.push({ who: "claude", opts });
        return { role: "claude", content: "claude answer" };
      },
    };
    return { gemini, claude, calls, agyOut };
  }

  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("passes calls that are not strong straight through", async () => {
    const gate = makeGate();
    const f = fakes();
    const res = await gate.wrap(f.gemini, f.claude).send("REVIEW: x", {} as never, {});
    expect(res.content).toBe("light answer");
    expect(gate.snapshot()).toBeNull();
  });

  it("asks once, waits for the CEO, then answers with Claude Sonnet without tools", async () => {
    const gate = makeGate();
    const asked: AgyQuotaState[] = [];
    gate.on("exhausted", (s) => asked.push(s));
    const f = fakes();
    const agent = gate.wrap(f.gemini, f.claude);
    const a = agent.send("REVIEW: a", {} as never, { tier: "strong", strongModel: "gemini-x" });
    const b = agent.send("PLAN: b", {} as never, { tier: "strong" });
    await flush();
    expect(asked).toHaveLength(1);
    expect(gate.snapshot()?.resetAt).toBe(new Date(now + 2 * 3_600_000).toISOString());
    expect(f.calls.filter((c) => c.who !== "agy")).toHaveLength(0);

    await gate.decide("claude");
    expect((await a).content).toBe("claude answer");
    expect((await b).content).toBe("claude answer");
    const claudeCalls = f.calls.filter((c) => c.who === "claude");
    expect(claudeCalls).toHaveLength(2);
    expect(claudeCalls[0].opts).toMatchObject({ model: AGY_FALLBACK_CLAUDE_MODEL, tools: "", tier: undefined, strongModel: undefined });
    expect(JSON.parse(await readFile(path.join(dir, "agy-quota.json"), "utf8")).choice).toBe("claude");
  });

  it("uses the light Gemini when chosen", async () => {
    const gate = makeGate();
    const f = fakes();
    const p = gate.wrap(f.gemini, f.claude).send("REVIEW: a", {} as never, { tier: "strong" });
    await flush();
    await gate.decide("light");
    expect((await p).content).toBe("light answer");
  });

  it("goes back to agy at the reset time", async () => {
    const gate = makeGate();
    const f = fakes();
    const agent = gate.wrap(f.gemini, f.claude);
    const p = agent.send("REVIEW: a", {} as never, { tier: "strong" });
    await flush();
    await gate.decide("wait");
    f.agyOut.value = false;
    now += 2 * 3_600_000 + 1;
    expect(gate.snapshot()).toBeNull(); // the time is up: cleared, and the waiting call tries agy again
    expect((await p).content).toBe("agy answer");
  });

  it("a waiting call stops on Stop", async () => {
    const gate = makeGate();
    const f = fakes();
    const ctrl = new AbortController();
    const p = gate.wrap(f.gemini, f.claude).send("REVIEW: a", {} as never, { tier: "strong", signal: ctrl.signal });
    await flush();
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("keeps the decision across a restart", async () => {
    const first = makeGate();
    const f = fakes();
    void first.wrap(f.gemini, f.claude).send("REVIEW: a", {} as never, { tier: "strong" }).catch(() => {});
    await flush();
    await first.decide("light");
    await first.idle();
    const second = makeGate();
    await second.init();
    expect(second.snapshot()?.choice).toBe("light");
  });

  it("refuses a decision when the quota is not out", async () => {
    await expect(makeGate().decide("claude")).rejects.toThrow(/không hết/);
  });

  it("asks the CEO again for a later exhaustion once agy has answered after a re-check", async () => {
    const gate = new AgyQuotaGate({ file: path.join(dir, "agy-quota.json"), now: () => now, recheckMs: 1000 });
    gates.push(gate);
    let agyDown = true;
    const gemini: Agent = {
      role: "gemini",
      async send(_p, _c, opts) {
        if (opts?.tier !== "strong") return { role: "gemini", content: "light" };
        if (agyDown) throw new AntigravityQuotaExhausted("quota, no reset time"); // no reset time named
        return { role: "gemini", content: "agy" };
      },
    };
    const claude: Agent = { role: "claude", async send() { return { role: "claude", content: "claude" }; } };
    const asked: AgyQuotaState[] = [];
    gate.on("exhausted", (st) => asked.push(st));
    const agent = gate.wrap(gemini, claude);

    const first = agent.send("REVIEW: a", {} as never, { tier: "strong" });
    await flush();
    await gate.decide("light");
    expect((await first).content).toBe("light");
    expect(asked).toHaveLength(1);

    now += 1500; // re-check time passes; agy works again
    agyDown = false;
    expect((await agent.send("REVIEW: b", {} as never, { tier: "strong" })).content).toBe("agy");

    now += 24 * 3_600_000; // days later, exhausted again
    agyDown = true;
    const again = agent.send("REVIEW: c", {} as never, { tier: "strong" });
    await flush();
    expect(asked).toHaveLength(2); // the old "light" choice was not silently reused
    await gate.decide("claude");
    expect((await again).content).toBe("claude");
  });

  it("does not spin when the reset time is already in the past", async () => {
    const gate = makeGate();
    let calls = 0;
    const gemini: Agent = {
      role: "gemini",
      async send() {
        calls++;
        throw new AntigravityQuotaExhausted("quota", -1000);
      },
    };
    const claude: Agent = { role: "claude", async send() { return { role: "claude", content: "claude" }; } };
    const asked: AgyQuotaState[] = [];
    gate.on("exhausted", (st) => asked.push(st));
    const p = gate.wrap(gemini, claude).send("REVIEW: a", {} as never, { tier: "strong" });
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toBe(1);
    expect(asked).toHaveLength(1);
    await gate.decide("claude");
    expect((await p).content).toBe("claude");
  });
});

import { servedModel } from "../src/agents/antigravity.js";

describe("agy output checks", () => {
  it("does not read a quota failure out of an unrelated 429", () => {
    expect(agyQuotaFailure("listening on port 4290, id 1429, 429 lines written")).toBeUndefined();
    expect(agyQuotaFailure("HTTP status 429 Too Many Requests")).toEqual({});
  });

  it("confirms a model only when the log resolved exactly that name", () => {
    const log = "Resolving model gemini-3-pro\nPropagating selected model override to backend\n";
    expect(servedModel(log, "gemini-3-pro")).toBe(true);
    expect(servedModel(log, "gemini-3")).toBe(false);
    expect(servedModel("Resolving model gemini-3.1\nPropagating selected model override to backend", "gemini-3")).toBe(false);
  });
});
