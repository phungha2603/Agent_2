import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Agent, AgentResponse, SendOptions, TaskContext } from "../types.js";
import { writeFileAtomic } from "../store/atomicWrite.js";

/** What the strong Gemini calls do while agy's quota is used up. */
export type AgyChoice = "claude" | "light" | "wait";
export const AGY_CHOICES: readonly AgyChoice[] = ["claude", "light", "wait"];

/** The model the CEO can switch agy's calls to. */
export const AGY_FALLBACK_CLAUDE_MODEL = "claude-sonnet-5-5";

export interface AgyQuotaState {
  since: string;
  /** When agy said its quota comes back; unset when it did not say. */
  resetAt?: string;
  message: string;
  /** Unset = waiting for the CEO; until then the calls that need agy wait. */
  choice?: AgyChoice;
  decidedAt?: string;
}

/** With no reset time from agy, a decision holds this long, then agy is tried again (and the same decision carries on if it is still out). */
const UNKNOWN_RESET_RECHECK_MS = 30 * 60_000;
/** setTimeout's largest delay. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function abortError(): Error {
  return Object.assign(new Error("stopped by the CEO"), { name: "AbortError" });
}

/**
 * Stands between the company and agy (the strong Gemini). When agy's quota
 * runs out it asks the CEO once for the whole company, instead of each call
 * quietly falling back: answer with Claude Sonnet, with the light Gemini, or
 * wait until the reset. The calls that need agy wait for that answer; other
 * work goes on. At the reset time agy is used again.
 *
 * Events: "change" (state changed), "exhausted" (a new question for the CEO).
 */
export class AgyQuotaGate extends EventEmitter {
  private state?: AgyQuotaState;
  /** The decision of a state whose reset time was unknown, reapplied if agy is still out when tried again. */
  private carryChoice?: AgyChoice;
  private waiters = new Set<() => void>();
  private expiryTimer?: NodeJS.Timeout;
  private saving: Promise<void> = Promise.resolve();
  private readonly file: string;
  private readonly now: () => number;
  private readonly recheckMs: number;

  constructor(opts: { file?: string; now?: () => number; recheckMs?: number } = {}) {
    super();
    this.file = opts.file ?? path.resolve(process.cwd(), "data/agy-quota.json");
    this.now = opts.now ?? Date.now;
    this.recheckMs = opts.recheckMs ?? UNKNOWN_RESET_RECHECK_MS;
  }

  async init(): Promise<void> {
    try {
      const saved = JSON.parse(await readFile(this.file, "utf8")) as AgyQuotaState | null;
      if (saved?.since) this.state = saved;
    } catch {
      // No saved state: agy is assumed available.
    }
    if (this.state) this.armExpiry();
    this.active();
  }

  snapshot(): AgyQuotaState | null {
    return this.active() ?? null;
  }

  async decide(choice: AgyChoice): Promise<AgyQuotaState> {
    const s = this.active();
    if (!s) throw new Error("Hạn mức agy hiện không hết, không có gì để chọn.");
    s.choice = choice;
    s.decidedAt = new Date(this.now()).toISOString();
    this.armExpiry();
    await this.save();
    this.emit("change", s);
    this.wake();
    return s;
  }

  /** Wraps the company's Gemini agent: strong-tier calls go through the gate; everything else passes straight through. */
  wrap(gemini: Agent, claude: Agent): Agent {
    return {
      role: gemini.role,
      send: (prompt, context, opts) => (opts?.tier === "strong" ? this.sendStrong(gemini, claude, prompt, context, opts) : gemini.send(prompt, context, opts)),
    };
  }

  private async sendStrong(gemini: Agent, claude: Agent, prompt: string, context: TaskContext, opts: SendOptions): Promise<AgentResponse> {
    let toldWaiting = false;
    for (;;) {
      if (opts.signal?.aborted) throw abortError();
      const s = this.active();
      if (!s) {
        try {
          const res = await gemini.send(prompt, context, { ...opts, strongQuota: "throw" });
          // agy answered: the quota is back, so the next exhaustion is a new event the CEO must be asked about.
          this.carryChoice = undefined;
          return res;
        } catch (err) {
          if ((err as Error).name !== "AntigravityQuotaExhausted" || opts.signal?.aborted) throw err;
          await this.exhausted(err as Error & { resetInMs?: number });
          continue;
        }
      }
      const offAgy: SendOptions = { ...opts, tier: undefined, strongModel: undefined, strongQuota: undefined };
      if (s.choice === "claude") {
        opts.onChunk?.(`\n…(agy hết hạn mức — trả lời bằng Claude ${AGY_FALLBACK_CLAUDE_MODEL})…\n`);
        // No tools, like every Claude review: the prompt already carries what the step needs.
        return claude.send(prompt, context, { ...offAgy, model: AGY_FALLBACK_CLAUDE_MODEL, tools: "", maxTurns: undefined, permitTools: undefined });
      }
      if (s.choice === "light") {
        opts.onChunk?.("\n…(agy hết hạn mức — trả lời bằng Gemini nhẹ)…\n");
        return gemini.send(prompt, context, offAgy);
      }
      if (!toldWaiting) {
        toldWaiting = true;
        opts.onChunk?.(s.choice === "wait" ? "\n…(agy hết hạn mức — chờ tới lúc reset)…\n" : "\n…(agy hết hạn mức — chờ Sếp chọn cách chạy tiếp)…\n");
      }
      await this.waitForChange(opts.signal);
    }
  }

  private async exhausted(err: Error & { resetInMs?: number }): Promise<void> {
    if (this.active()) return; // another call already reported it
    const now = this.now();
    this.state = {
      since: new Date(now).toISOString(),
      resetAt: err.resetInMs && err.resetInMs > 0 ? new Date(now + err.resetInMs).toISOString() : undefined,
      message: err.message,
    };
    const carried = this.carryChoice;
    this.carryChoice = undefined;
    if (carried) {
      this.state.choice = carried;
      this.state.decidedAt = this.state.since;
    }
    this.armExpiry();
    this.emit("change", this.state);
    if (!carried) this.emit("exhausted", this.state);
    await this.save();
  }

  /** The current state, or undefined once its time is up (cleared then, so agy is tried again). */
  private active(): AgyQuotaState | undefined {
    const s = this.state;
    if (!s) return undefined;
    const end = this.endOf(s);
    if (end === undefined || this.now() < end) return s;
    this.carryChoice = s.resetAt ? undefined : s.choice;
    this.state = undefined;
    clearTimeout(this.expiryTimer);
    void this.save();
    this.emit("change", null);
    this.wake();
    return undefined;
  }

  private endOf(s: AgyQuotaState): number | undefined {
    if (s.resetAt) return Date.parse(s.resetAt);
    return s.decidedAt ? Date.parse(s.decidedAt) + this.recheckMs : undefined;
  }

  private armExpiry(): void {
    clearTimeout(this.expiryTimer);
    const end = this.state && this.endOf(this.state);
    if (end === undefined) return;
    this.expiryTimer = setTimeout(() => {
      // A wait longer than the timer limit was cut short: arm the rest, or a "wait" choice would never be woken.
      if (this.active()) this.armExpiry();
    }, Math.min(MAX_TIMER_MS, Math.max(0, end - this.now())));
    this.expiryTimer.unref?.();
  }

  private wake(): void {
    const all = [...this.waiters];
    this.waiters.clear();
    for (const w of all) w();
  }

  private waitForChange(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        this.waiters.delete(done);
        reject(abortError());
      };
      this.waiters.add(done);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  /** One write at a time, in order, so an older state never lands after a newer one. */
  private save(): Promise<void> {
    const content = JSON.stringify(this.state ?? null, null, 2);
    this.saving = this.saving
      .then(() => writeFileAtomic(this.file, content))
      .catch((err) => console.warn(`Không ghi được trạng thái hạn mức agy: ${(err as Error).message}`));
    return this.saving;
  }

  /** Resolves once every pending write has landed. */
  idle(): Promise<void> {
    return this.saving;
  }
}
