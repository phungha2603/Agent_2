import type { Agent, AgentResponse, SendOptions, TaskContext } from "../types.js";
import type { Semaphore } from "../orchestrator/semaphore.js";
import { formatContext } from "./context.js";

export type EngineName = "claude" | "gemini" | "muse" | "workspace";

/** Everything about one agent call, as the drawer shows it. */
export interface CallRecord {
  taskId: string;
  engine: EngineName;
  startedAt: string;
  endedAt: string;
  waitMs: number;
  /** Exactly what the agent received: the stage prompt plus its rendered context. */
  prompt: string;
  output: string;
  verdict?: string;
  error?: string;
}

export interface EngineActivityHooks {
  onWait?(taskId: string, engine: EngineName): void;
  onStart?(taskId: string, engine: EngineName): void;
  onEnd?(taskId: string, engine: EngineName): void;
  onCall?(record: CallRecord): void;
}

/**
 * Caps how many calls to one engine run at once, whichever stage (or the
 * planner, or the Gemini-down fallback) makes them — the limit lives on the
 * engine, not on any particular stage. Also records every call.
 */
export function limitAgent(agent: Agent, sem: Semaphore, engine: EngineName, hooks: EngineActivityHooks = {}): Agent {
  return {
    role: agent.role,
    async send(prompt: string, context: TaskContext, opts?: SendOptions): Promise<AgentResponse> {
      const id = opts?.taskId ?? "unknown";
      const waitStart = Date.now();
      hooks.onWait?.(id, engine);
      const release = await sem.acquire(id);
      if (opts?.signal?.aborted) {
        // Stopped while queued for this engine (or before the call began) — never start it.
        release();
        hooks.onEnd?.(id, engine);
        throw Object.assign(new Error("stopped by the CEO"), { name: "AbortError" });
      }
      const startedAt = new Date().toISOString();
      const waitMs = Date.now() - waitStart;
      hooks.onStart?.(id, engine);
      const rendered = `${prompt}\n\n${formatContext(context)}`;
      let res: AgentResponse | undefined;
      let error: string | undefined;
      try {
        res = await agent.send(prompt, context, opts);
        return res;
      } catch (err) {
        error = (err as Error).message;
        throw err;
      } finally {
        release();
        hooks.onEnd?.(id, engine);
        const output = res?.content ?? "";
        hooks.onCall?.({
          taskId: id,
          engine,
          startedAt,
          endedAt: new Date().toISOString(),
          waitMs,
          prompt: rendered,
          output,
          verdict: res?.verdict,
          error,
        });
      }
    },
    close: agent.close ? () => agent.close!() : undefined,
  };
}
