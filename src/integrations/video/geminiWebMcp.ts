import { webModeOf, GeminiWebSignedOut } from "./geminiWeb.js";

/**
 * Watches whole videos on gemini.google.com by driving Chrome through the
 * chrome-devtools-mcp server (github.com/ChromeDevTools/chrome-devtools-mcp),
 * run as a child process the way Muse's server is. Same profile, same mode
 * check and same one-chat-per-look as `geminiWeb.ts` (Playwright); only the
 * driver differs. Chrome is closed after IDLE_CLOSE_MS without a look, so the
 * cookies Google rotated last are written while nothing can interrupt it.
 */
export interface GeminiWebMcpWatch {
  readonly model: string;
  watch(prompt: string, files: string[], signal?: AbortSignal): Promise<string>;
  close(): Promise<void>;
}

const IDLE_CLOSE_MS = 120_000;
/** Pinned: the version this was built and measured on. A newer one is tried by setting CHROME_DEVTOOLS_MCP_VERSION. */
export const MCP_VERSION = "1.15.0";

/** Mode picker, thinking level and the pick-up of the reply, as page scripts (the page is Vietnamese or English). */
const pickMode = (want: ReturnType<typeof webModeOf>) => `async () => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  const picker = document.querySelector('[data-test-id=bard-mode-menu-button]');
  const all = () => [...document.querySelectorAll('gem-menu-item')];
  const visible = () => all().filter((e) => e.offsetParent);
  const open = async () => { if (!visible().length) { picker.click(); await w(900); } };
  await open();
  const mode = visible().find((e) => (e.textContent || '').includes(${JSON.stringify(want.mode)}));
  if (!mode) return { error: 'mode item missing' };
  if (mode.getAttribute('aria-checked') !== 'true') { mode.click(); await w(900); await open(); }
  const lv = new RegExp(${JSON.stringify(`^\\s*(${want.level.join("|")})\\b`)});
  const isLevel = (e) => lv.test(e.textContent || '');
  const level = all().find(isLevel);
  if (level && level.getAttribute('aria-checked') !== 'true') {
    visible().find((e) => /Cấp độ tư duy|Thinking level/.test(e.textContent || ''))?.click();
    await w(800);
    (visible().find(isLevel) ?? all().find(isLevel))?.click();
    await w(900);
  }
  if (visible().length) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return { label: picker.getAttribute('aria-label') || '' };
}`;

const OPEN_CHAT = `async () => {
  for (let i = 0; i < 60 && !document.querySelector('[data-test-id=bard-mode-menu-button]'); i++) await new Promise((r) => setTimeout(r, 500));
  // The signed-out page has the mode picker too, and its "Sign in" link can render a moment after it.
  let signIn = false, account = false;
  for (let i = 0; i < 8 && !signIn && !account; i++) {
    await new Promise((r) => setTimeout(r, 750));
    signIn = [...document.querySelectorAll('button, a')].some((e) => /^\\s*(Đăng nhập|Sign in)\\s*$/.test(e.textContent || ''));
    account = !!document.querySelector("a[href*='accounts.google.com/SignOutOptions'], [aria-label*='Tài khoản Google'], [aria-label*='Google Account']");
  }
  if (signIn) return { signedOut: true };
  const tmp = document.querySelector("button[aria-label*='tạm thời'], button[aria-label*='emporary']");
  if (tmp) { tmp.click(); await new Promise((r) => setTimeout(r, 800)); }
  return { signedOut: false };
}`;

const WAIT_UPLOADED = (n: number, ms: number) => `async () => {
  const end = Date.now() + ${ms};
  while (Date.now() < end) {
    const shown = document.querySelectorAll("uploader-file-preview, [data-test-id='uploaded-file-preview']").length;
    const busy = [...document.querySelectorAll("mat-progress-spinner, [role=progressbar]")].filter((e) => e.offsetParent).length;
    if (shown >= ${n} && !busy) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}`;

// A long video can still be processing after its preview shows: the send button is enabled only when it is ready.
// A page whose send button this does not recognise is not waited on (Enter sends it all the same).
const WAIT_SEND = `async () => {
  const sel = "button.send-button, button[aria-label^='Gửi'], button[aria-label^='Send']";
  const end = Date.now() + 120000;
  for (let i = 0; Date.now() < end; i++) {
    const all = [...document.querySelectorAll(sel)];
    if (all.some((e) => !e.disabled && e.offsetParent) || (i >= 6 && !all.length)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}`;

const ENSURE_SENT = `async () => {
  const sel = "button.send-button, button[aria-label^='Gửi'], button[aria-label^='Send']";
  for (let attempt = 0; attempt < 3; attempt++) {
    for (let i = 0; i < 20; i++) {
      if (document.querySelector('user-query, model-response')) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    [...document.querySelectorAll(sel)].find((e) => !e.disabled && e.offsetParent)?.click();
  }
  return !!document.querySelector('user-query, model-response');
}`;

/** One slice of the wait for the reply: the copy button appears with the finished reply, and the text must have stopped changing. */
const POLL_REPLY = (last: string) => `async () => {
  const end = Date.now() + 20000;
  let last = ${JSON.stringify(last)}, steady = 0;
  while (Date.now() < end) {
    const r = [...document.querySelectorAll('model-response')].pop();
    const text = (r?.innerText || '').trim();
    const done = !!r?.querySelector("button[aria-label='Sao chép'], button[aria-label='Copy']");
    steady = text && text === last && done ? steady + 1 : 0;
    last = text;
    if (steady >= 2) return { done: true, text };
    await new Promise((r2) => setTimeout(r2, 2000));
  }
  return { done: false, text: last };
}`;

const BUTTON_UID = /uid=(\S+) button "(?:Nội dung tải lên và công cụ|Upload & tools)"/;
const UPLOAD_UID = /uid=(\S+) \S+ "(?:Tải tệp lên|Upload files?)[^"]*"/;
const PROMPT_UID = /uid=(\S+) textbox "(?:Nhập câu lệnh cho Gemini|Enter a prompt for Gemini)"/;

export function createGeminiWebMcp(opts: { chrome: string; profileDir: string; model: string; timeoutSec: number; /** Folders the files handed over may be in. */ roots: string[]; version?: string; headless?: boolean }): GeminiWebMcpWatch {
  const want = webModeOf(opts.model);
  type Conn = { client: import("@modelcontextprotocol/sdk/client/index.js").Client; close(): Promise<void> };
  let conn: Promise<Conn> | undefined;
  let closing: Promise<void> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;

  async function close() {
    clearTimeout(idle);
    if (closing) await closing;
    const target = conn;
    if (!target) return;
    const run = (async () => {
      try {
        await (await target.catch(() => undefined))?.close().catch(() => undefined);
      } finally {
        if (conn === target) conn = undefined;
      }
    })();
    closing = run;
    try {
      await run;
    } finally {
      if (closing === run) closing = undefined;
    }
  }

  const start = async (): Promise<Conn> => {
    if (closing) await closing;
    if (conn) return conn;
    const created = (async (): Promise<Conn> => {
      const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
      const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
      const transport = new StdioClientTransport({
        command: "npx",
        args: [
          "-y",
          `chrome-devtools-mcp@${opts.version ?? MCP_VERSION}`,
          "--executablePath",
          opts.chrome,
          "--userDataDir",
          opts.profileDir,
          ...(opts.headless ? ["--headless"] : []),
          // Google collects usage statistics and sends trace URLs to CrUX by default: nothing of ours goes there.
          "--usageStatistics=false",
          "--performanceCrux=false",
          ...opts.roots.flatMap((r) => ["--filesystemRoot", r]),
          // Not the real keychain = Chrome can't decrypt the profile's Google cookies (and rewrites them); see geminiWeb.ts.
          "--ignoreDefaultChromeArg=--enable-automation",
          "--ignoreDefaultChromeArg=--use-mock-keychain",
          "--ignoreDefaultChromeArg=--password-store=basic",
          "--chromeArg=--disable-blink-features=AutomationControlled",
        ],
        // The default child environment: PATH and HOME, none of the dashboard's keys.
        stderr: "ignore",
      });
      const client = new Client({ name: "agent2-film-watch", version: "1" });
      await client.connect(transport);
      return { client, close: () => client.close() };
    })().catch((err) => {
      if (conn === created) conn = undefined;
      throw new Error(`Không chạy được chrome-devtools-mcp (${(err as Error).message.split("\n")[0]}).`);
    });
    conn = created;
    return created;
  };

  async function watchOne(prompt: string, files: string[], signal?: AbortSignal): Promise<string> {
    const stopped = () => new Error("Đã huỷ xem video.");
    if (signal?.aborted) throw stopped();
    const { client } = await start();
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<string> => {
      const res: any = await client.callTool({ name, arguments: args }, undefined, { timeout: 15 * 60_000, signal });
      const text = (res.content as { text?: string }[]).map((x) => x.text ?? "").join("\n");
      if (res.isError) throw new Error(`${name}: ${text.slice(0, 300)}`);
      return text;
    };
    const run = async <T>(pageId: number, fn: string): Promise<T> => {
      const text = await call("evaluate_script", { pageId, function: fn, waitForStableDom: false });
      const m = /```json\n([\s\S]*?)\n```/.exec(text);
      if (!m) throw new Error(`evaluate_script không trả JSON: ${text.slice(0, 200)}`);
      return JSON.parse(m[1]) as T;
    };
    const opened = await call("new_page", { url: "https://gemini.google.com/app" });
    const pageId = Number(/(\d+): [^\n]*\[selected\]/.exec(opened)?.[1]);
    if (!Number.isFinite(pageId)) throw new Error(`không đọc được mã trang: ${opened.slice(0, 200)}`);
    try {
      const chat = await run<{ signedOut: boolean }>(pageId, OPEN_CHAT);
      if (chat.signedOut) throw new GeminiWebSignedOut();
      const mode = await run<{ label?: string; error?: string }>(pageId, pickMode(want));
      const label = mode.label ?? "";
      if (!label.includes(want.family) || !want.level.some((l) => label.includes(l))) {
        throw new Error(`gemini.google.com không chọn được ${opts.model} (đang là: ${label || mode.error || "không rõ"}) — không xem.`);
      }
      await call("click", { pageId, uid: BUTTON_UID.exec(await call("take_snapshot", { pageId }))?.[1] ?? "" });
      await new Promise((r) => setTimeout(r, 900));
      const upload = UPLOAD_UID.exec(await call("take_snapshot", { pageId }))?.[1];
      if (!upload) throw new Error("không thấy mục tải tệp lên trong menu của gemini.google.com");
      await call("upload_file", { pageId, uid: upload, filePaths: files });
      if (!(await run<boolean>(pageId, WAIT_UPLOADED(files.length, 180_000)))) throw new Error("gemini.google.com không nhận xong tệp video sau 180 giây.");
      const box = PROMPT_UID.exec(await call("take_snapshot", { pageId }))?.[1];
      if (!box) throw new Error("không thấy ô nhập câu lệnh của gemini.google.com");
      await call("click", { pageId, uid: box });
      await call("fill", { pageId, uid: box, value: prompt });
      await run<boolean>(pageId, WAIT_SEND);
      await call("press_key", { pageId, key: "Enter" });
      // A send that did not start (no question block in the chat 10 seconds later) is repeated with the button: one look once ended with nothing sent.
      if (!(await run<boolean>(pageId, ENSURE_SENT))) throw new Error("gemini.google.com không nhận lệnh gửi.");

      const deadline = Date.now() + opts.timeoutSec * 1000;
      let last = "";
      for (;;) {
        if (signal?.aborted) throw stopped();
        const got = await run<{ done: boolean; text: string }>(pageId, POLL_REPLY(last));
        if (got.done) return got.text;
        last = got.text;
        if (Date.now() > deadline) throw new Error(`gemini.google.com chưa trả lời xong sau ${opts.timeoutSec} giây${last ? `: ${last.replace(/\s+/g, " ").slice(0, 200)}` : ""}`);
      }
    } finally {
      await call("close_page", { pageId }).catch(() => undefined);
    }
  }

  return {
    model: opts.model,
    watch(prompt, files, signal) {
      clearTimeout(idle);
      pending++;
      const run = queue.then(() => watchOne(prompt, files, signal));
      queue = run
        .catch(() => undefined)
        .then(() => {
          if (--pending === 0) (idle = setTimeout(() => void close(), IDLE_CLOSE_MS)).unref?.();
        });
      // A look that failed or was stopped leaves Chrome in an unknown state: it is closed, and the next look starts afresh.
      return run.catch(async (err) => {
        if (pending <= 1) await close();
        throw err;
      });
    },
    close,
  };
}
