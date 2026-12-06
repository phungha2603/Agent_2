import { readFileSync } from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { JSDOM } from "jsdom";

const PUBLIC = path.resolve(process.cwd(), "src/dashboard/public");

const EMPTY_STATUS = { slots: [], engines: null, plan: null, telemetry: null, insights: null, control: { paused: false, directives: [] }, rebalance: null, teams: [], lessons: { pending: {}, accepted: {} }, settings: {} };

export const COMPANY_SCRIPTS = ["company/state.js", "company/org.js", "company/inbox.js", "company/edges.js", "company/views.js", "company/drawer.js", "company/events.js", "company/roles.js", "company/main.js"];

export interface DashboardPage {
  window: any;
  /** Evaluates code in the page's global scope (where the company scripts' top-level const/let live). */
  run<T = any>(code: string): T;
  fetchCalls: { url: string; method: string; body?: any }[];
  close(): Promise<void>;
}

/**
 * Loads the real index.html with common.js and the company/*.js scripts into jsdom. fetch answers from `routes`
 * (default: an empty JSON object, which the page treats as "nothing yet"); EventSource and
 * ResizeObserver are inert stand-ins.
 */
export async function loadDashboard(routes: Record<string, unknown> = {}): Promise<DashboardPage> {
  const html = readFileSync(path.join(PUBLIC, "index.html"), "utf8").replace(/<script[^>]*src=[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { url: "http://localhost:4000/", runScripts: "outside-only" });
  const w: any = dom.window;
  const fetchCalls: DashboardPage["fetchCalls"] = [];
  w.fetch = async (url: string, init: any = {}) => {
    fetchCalls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : undefined });
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    const body = key ? routes[key] : url.startsWith("/api/status") ? EMPTY_STATUS : {};
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  w.EventSource = class {
    addEventListener() {}
    close() {}
  };
  w.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  // jsdom's own animation-frame timer outlives window.close(); a plain window timer is cleared with it.
  w.requestAnimationFrame = (cb: FrameRequestCallback) => w.setTimeout(() => cb(0), 0);
  w.CSS ??= { escape: (v: string) => String(v).replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`) };
  w.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true });
  // As separate <script>s: top-level const/let must outlive each script, which an eval() would not give.
  const ctx = dom.getInternalVMContext();
  const exec = (code: string, filename = "snippet.js") => new vm.Script(code, { filename }).runInContext(ctx);
  // Same order as the <script> tags in index.html.
  for (const file of ["common.js", ...COMPANY_SCRIPTS]) exec(readFileSync(path.join(PUBLIC, file), "utf8"), file);
  await new Promise((r) => setTimeout(r, 20)); // the first loadStatus() settles
  return { window: w, run: (code) => exec(code) as any, fetchCalls, close: async () => {
      await new Promise((r) => setTimeout(r, 40)); // let the page's own pending promises finish before its window goes away
      w.close();
    },
  };
}
