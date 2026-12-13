import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";

/** Draws pictures on gemini.google.com, in a Chrome profile signed in to the plan (`npm run gemini-web:login`). */
export interface GeminiWebImages {
  /** Who draws, for logs and the model table: "Gemini web", "Gemini Chrome" or "Gemini iPhone". */
  readonly name: string;
  /** The mode it must run in, as the picker shows it, e.g. "Neon Trung bình". */
  readonly mode: string;
  /** Draws one picture into `dir` and returns its file name (`baseName` + the downloaded extension). */
  draw(prompt: string, dir: string, baseName: string, refs: string[], signal?: AbortSignal): Promise<string>;
  /** Throws when the drawer can't run at all (device gone, agent down); absent = nothing to ask before drawing. */
  check?(): Promise<void>;
  /**
   * Hands whole video files to the chat and returns the reply as text: the mode picker must read the
   * requested model first. Absent = this drawer cannot watch (the iPhone one).
   */
  watch?(prompt: string, files: string[], signal?: AbortSignal): Promise<string>;
  close(): Promise<void>;
}

/** The profile has no Google session: retrying cannot help, only `npm run gemini-web:login` does. */
export class GeminiWebSignedOut extends Error {
  constructor(message = "Chưa đăng nhập gemini.google.com trong profile — chạy npm run gemini-web:login.") {
    super(message);
    this.name = "GeminiWebSignedOut";
  }
}

/** The CEO's own Chrome can't be reached: retrying is pointless until it is open with remote debugging on. Same name as the iPhone's, so the service stops the stage. */
class ChromeUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrawerUnavailable";
  }
}

const CHROME_HOW = "mở Chrome, bật cổng gỡ lỗi ở chrome://inspect/#remote-debugging rồi bấm Chạy lại";

/**
 * The browser endpoint of a running Chrome whose remote debugging was turned on at chrome://inspect:
 * Chrome writes the port and the browser path into DevToolsActivePort in its profile folder.
 */
export async function chromeEndpoint(portFile: string): Promise<string> {
  const text = await readFile(portFile, "utf8").catch(() => "");
  const [port, browserPath] = text.trim().split("\n").map((l) => l.trim());
  if (!/^\d+$/.test(port ?? "") || !browserPath?.startsWith("/devtools/browser/")) {
    throw new ChromeUnavailable(`Chrome chưa bật cổng gỡ lỗi (không đọc được ${portFile}): ${CHROME_HOW}.`);
  }
  return `ws://127.0.0.1:${port}${browserPath}`;
}

/** Chrome is closed after this long without a picture, so its cookies are written while nothing can interrupt it. */
const IDLE_CLOSE_MS = 120_000;

const LEVELS: Record<string, string[]> = { low: ["Thấp", "Low"], medium: ["Trung bình", "Medium"], high: ["Cao", "High"] };

/**
 * "gemini-4-neon-medium" → the picker's mode ("4 Neon") and thinking level
 * ("Trung bình"/"Medium", by UI language). Anything else is not a model the web picker offers.
 */
export function webModeOf(model: string): { mode: string; family: string; level: string[] } {
  const m = /^gemini-(\d+)-([a-z]+)-(low|medium|high)$/.exec(model);
  if (!m) throw new Error(`${model} không phải model chọn được trên gemini.google.com (dạng gemini-<số>-<tên>-low|medium|high).`);
  const family = m[2][0].toUpperCase() + m[2].slice(1);
  return { mode: `${m[1]} ${family}`, family, level: LEVELS[m[3]] };
}

/**
 * One Chrome (Playwright, real Chrome binary, the signed-in profile) kept
 * open between pictures, one picture at a time. Each picture is a fresh
 * temporary chat, so nothing piles up in the account's history. Before
 * sending, the mode picker must read the requested model and thinking level,
 * or the picture is not drawn. Not the real keychain = Chrome can't decrypt
 * the profile's Google cookies, hence the default args dropped below.
 *
 * With `attach`, nothing is launched: it connects to the CEO's own running Chrome (signed in to the
 * plan, remote debugging turned on), works in tabs of its own and only disconnects when idle, so the
 * CEO's tabs and Chrome itself are never closed.
 */
export function createGeminiWebImages(
  opts: { model: string; timeoutSec: number; headless?: boolean } & ({ chrome: string; profileDir: string; attach?: undefined } | { attach: { portFile: string } }),
): GeminiWebImages {
  const want = webModeOf(opts.model);
  const attach = opts.attach;
  let ctx: Promise<BrowserContext> | undefined;
  // Attached: closing means disconnecting, never closing the CEO's Chrome or its tabs.
  let detach: (() => Promise<void>) | undefined;
  let closing: Promise<void> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;

  async function close() {
    clearTimeout(idle);
    if (closing) {
      await closing;
      if (!ctx) return;
    }
    const target = ctx;
    if (!target) return;
    let runClose: Promise<void> | undefined;
    runClose = (async () => {
      const c = await target.catch(() => undefined);
      try {
        if (c) await (detach ?? (() => c.close()))().catch(() => undefined);
      } finally {
        if (ctx === target) ctx = undefined;
        if (closing === runClose) closing = undefined;
      }
    })();
    closing = runClose;
    await runClose;
  }

  const browser = async (): Promise<BrowserContext> => {
    // Wait for any in-flight close to release Chrome's profile lock before relaunching.
    if (closing) await closing;
    if (ctx) return ctx;
    const created = (async () => {
      const { chromium } = await import("playwright");
      if (opts.attach) {
        const endpoint = await chromeEndpoint(opts.attach.portFile);
        // Attaching walks every open tab of the CEO's Chrome: 4–11 s measured with 11 tabs, once over 30 s.
        const b = await chromium.connectOverCDP(endpoint, { timeout: 90_000 }).catch((err: Error) => {
          throw new ChromeUnavailable(`Không nối được vào Chrome đang mở (${err.message.split("\n")[0].slice(0, 160)}): ${CHROME_HOW}.`);
        });
        const c = b.contexts()[0];
        if (!c) {
          await b.close().catch(() => undefined);
          throw new ChromeUnavailable(`Chrome đang mở không có cửa sổ nào: ${CHROME_HOW}.`);
        }
        detach = () => b.close();
        b.on("disconnected", () => {
          if (ctx === created) ctx = undefined;
        });
        return c;
      }
      const c = await chromium.launchPersistentContext(opts.profileDir, {
        executablePath: opts.chrome,
        headless: opts.headless ?? false,
        ignoreDefaultArgs: ["--enable-automation", "--use-mock-keychain", "--password-store=basic"],
        args: ["--disable-blink-features=AutomationControlled"],
        viewport: { width: 1280, height: 900 },
        acceptDownloads: true,
      });
      c.on("close", () => {
        if (ctx === created) ctx = undefined;
      });
      return c;
    })().catch((err) => {
      if (ctx === created) ctx = undefined;
      if ((err as Error).name === "DrawerUnavailable") throw err;
      throw new Error(`Không mở được Chrome cho gemini.google.com (${(err as Error).message.split("\n")[0]}). Chrome của profile này có đang mở (npm run gemini-web:login)?`);
    });
    ctx = created;
    return created;
  };

  async function selectMode(page: Page) {
    const picker = page.locator("[data-test-id=bard-mode-menu-button]");
    const items = page.locator("gem-menu-item");
    const open = async () => {
      if (!(await page.locator("gem-menu-item:visible").count())) {
        await picker.click();
        await page.waitForTimeout(800);
      }
    };
    await open();
    const mode = items.filter({ hasText: want.mode }).first();
    if ((await mode.getAttribute("aria-checked")) !== "true") {
      await mode.click();
      await page.waitForTimeout(800);
      await open();
    }
    const level = items.filter({ hasText: new RegExp(`^\\s*(${want.level.join("|")})\\b`) }).first();
    // The levels are rendered only once the "Thinking level" submenu is open (seen 2026-12-13).
    const showLevels = async () => {
      if (await level.count()) return;
      await open();
      await items.filter({ hasText: /Cấp độ tư duy|Thinking level/ }).first().click();
      await page.waitForTimeout(800);
    };
    await showLevels();
    if ((await level.getAttribute("aria-checked", { timeout: 10_000 })) !== "true") {
      await level.click();
      await page.waitForTimeout(800);
      await showLevels();
    }
    const levelOn = (await level.getAttribute("aria-checked", { timeout: 10_000 }).catch(() => null)) === "true";
    if (await page.locator("gem-menu-item:visible").count()) await page.keyboard.press("Escape");
    // The picker's label names the level on some pages ("Neon Cao") and only the family on others ("Hydrogen").
    const label = (await picker.getAttribute("aria-label")) ?? "";
    if (!label.includes(want.family) || !(levelOn || want.level.some((l) => label.includes(l)))) {
      throw new Error(`gemini.google.com không chọn được ${opts.model} (đang là: ${label || "không rõ"}) — không vẽ.`);
    }
  }

  async function openTool(page: Page, name: RegExp) {
    await page.locator("button[aria-label='Nội dung tải lên và công cụ'], button[aria-label='Upload & tools']").first().click();
    await page.waitForTimeout(700);
    // Each entry exists twice: a hidden button and the visible gem-menu-item that works.
    return page.locator("gem-menu-item:visible, [role=menuitem]:visible, [role=menuitemcheckbox]:visible").filter({ hasText: name }).first();
  }

  /** A fresh temporary chat in the requested mode; throws GeminiWebSignedOut when the profile has no Google session. */
  async function openChat(page: Page) {
    await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded" });
    await page.locator("[data-test-id=bard-mode-menu-button]").waitFor({ timeout: 30_000 });
    // The signed-out page has the mode picker too, and its "Sign in" link can render a moment after it:
    // wait for the link or for the account button, whichever shows who this is.
    const signIn = page.locator("button, a").filter({ hasText: /^\s*(Đăng nhập|Sign in)\s*$/ });
    const account = page.locator("a[href*='accounts.google.com/SignOutOptions'], [aria-label*='Tài khoản Google'], [aria-label*='Google Account']");
    for (let i = 0; i < 8 && !(await signIn.count()) && !(await account.count()); i++) await page.waitForTimeout(750);
    if (await signIn.count()) throw attach ? new GeminiWebSignedOut("Chrome đang mở chưa đăng nhập gemini.google.com — đăng nhập tài khoản Gemini trong Chrome đó rồi bấm Chạy lại.") : new GeminiWebSignedOut();
    const temporary = page.locator("button[aria-label*='tạm thời'], button[aria-label*='emporary']").first();
    if (await temporary.count()) {
      await temporary.click();
      await page.waitForTimeout(800);
    }
    await selectMode(page);
  }

  async function drawOne(prompt: string, dir: string, baseName: string, refs: string[], signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw new Error("Đã huỷ vẽ ảnh.");
    const c = await browser();
    const page = await c.newPage();
    const onAbort = () => void page.close().catch(() => undefined);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await openChat(page);
      if (refs.length) {
        const upload = await openTool(page, /Tải tệp lên|Upload files?/);
        const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 15_000 }), upload.click()]);
        await chooser.setFiles(refs);
        // Wait for uploaded file previews to settle and upload spinners to clear, with a bounded timeout fallback.
        const previews = page.locator("uploader-file-preview, [data-test-id='uploaded-file-preview'], .file-preview-container img, button[aria-label*='Xoá tệp'], button[aria-label*='Remove file']");
        const uploading = page.locator("mat-progress-spinner:visible, [role='progressbar']:visible");
        const uploadDeadline = Date.now() + Math.max(15_000, 5_000 + 4_000 * refs.length);
        while (Date.now() < uploadDeadline) {
          if (signal?.aborted) throw new Error("Đã huỷ vẽ ảnh.");
          const shown = await previews.count().catch(() => 0);
          const busy = await uploading.count().catch(() => 0);
          if (shown >= refs.length && busy === 0) break;
          await page.waitForTimeout(400);
        }
        await page.waitForTimeout(800);
      }
      await (await openTool(page, /^\s*(Tạo hình ảnh|Create image)\s*$/)).click();
      await page.waitForTimeout(700);
      const box = page.locator("[aria-label='Nhập câu lệnh cho Gemini'], [aria-label='Enter a prompt for Gemini']").first();
      await box.click();
      await box.fill(prompt);
      const sendBtn = page.locator("button.send-button:not([disabled]), button[aria-label='Gửi']:not([disabled]), button[aria-label='Send message']:not([disabled]), button[aria-label='Send']:not([disabled])").first();
      await sendBtn.waitFor({ state: "visible", timeout: 10_000 }).catch(() => undefined);
      await page.keyboard.press("Enter");

      const response = page.locator("model-response").last();
      const image = response.locator("generated-image img.loaded");
      const deadline = Date.now() + opts.timeoutSec * 1000;
      const said = async () => (await response.innerText().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 300);
      // A finished reply gets its action bar (copy button); finished with no picture at all = Gemini answered in words (a refusal).
      const finished = response.locator("button[aria-label='Sao chép'], button[aria-label='Copy']");
      let wordsOnly = 0;
      while (!(await image.count())) {
        if (signal?.aborted) throw new Error("stopped by the CEO");
        if (Date.now() > deadline) {
          const text = await said();
          throw new Error(`gemini.google.com không trả ảnh sau ${opts.timeoutSec} giây${text ? `. Gemini nói: ${text}` : ""}`);
        }
        wordsOnly = (await finished.count()) && !(await response.locator("generated-image").count()) ? wordsOnly + 1 : 0;
        if (wordsOnly >= 3) throw new Error(`Gemini trả lời bằng chữ, không vẽ: ${(await said()) || "không rõ"}`);
        await page.waitForTimeout(2000);
      }
      await page.waitForTimeout(1500);
      await mkdir(dir, { recursive: true });
      // In the CEO's own Chrome the download button saved nothing (measured 2026-12-13); the shown picture is the full
      // 1530×2720 one, a same-origin blob, so it is copied out through a canvas. A picture the canvas can't read falls back to the button.
      if (attach) {
        const dataUrl = await image
          .first()
          .evaluate((img: HTMLImageElement) => {
            const c = document.createElement("canvas");
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            c.getContext("2d")!.drawImage(img, 0, 0);
            return c.toDataURL("image/png");
          })
          .catch(() => "");
        if (dataUrl.startsWith("data:image/png;base64,")) {
          const name = `${baseName}.png`;
          await writeFile(path.join(dir, name), Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"));
          return name;
        }
      }
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 120_000 }),
        response.locator("download-generated-image-button button, button[aria-label*='kích thước đầy đủ'], button[aria-label*='full size']").first().click(),
      ]);
      const ext = path.extname(download.suggestedFilename()).toLowerCase() || ".png";
      const name = `${baseName}${ext}`;
      await download.saveAs(path.join(dir, name));
      return name;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await page.close().catch(() => undefined);
    }
  }

  /** One whole video (or several) in a fresh chat; the reply once it has stopped growing. */
  async function watchOne(prompt: string, files: string[], signal?: AbortSignal): Promise<string> {
    const stopped = () => new Error("Đã huỷ xem video.");
    if (signal?.aborted) throw stopped();
    const c = await browser();
    const page = await c.newPage();
    const onAbort = () => void page.close().catch(() => undefined);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      await openChat(page);
      const upload = await openTool(page, /Tải tệp lên|Upload files?/);
      const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 15_000 }), upload.click()]);
      await chooser.setFiles(files);
      const previews = page.locator("uploader-file-preview, [data-test-id='uploaded-file-preview']");
      const uploading = page.locator("mat-progress-spinner:visible, [role='progressbar']:visible");
      const uploadDeadline = Date.now() + 180_000;
      for (;;) {
        if (signal?.aborted) throw stopped();
        if ((await previews.count().catch(() => 0)) >= files.length && !(await uploading.count().catch(() => 0))) break;
        if (Date.now() > uploadDeadline) throw new Error("gemini.google.com không nhận xong tệp video sau 180 giây.");
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(800);
      const box = page.locator("[aria-label='Nhập câu lệnh cho Gemini'], [aria-label='Enter a prompt for Gemini']").first();
      await box.click();
      await box.fill(prompt);
      // A long video can still be processing after its preview shows: the send button is enabled only when it is ready.
      // A page whose send button this does not recognise is not waited on (Enter sends it all the same).
      const send = page.locator("button.send-button, button[aria-label^='Gửi'], button[aria-label^='Send']");
      for (let i = 0, end = Date.now() + 120_000; Date.now() < end; i++) {
        if (signal?.aborted) throw stopped();
        const ready = send.locator(":scope:not([disabled])");
        if ((await ready.count().catch(() => 0)) || (i >= 6 && !(await send.count().catch(() => 0)))) break;
        await page.waitForTimeout(500);
      }
      await page.keyboard.press("Enter");

      const response = page.locator("model-response").last();
      const finished = response.locator("button[aria-label='Sao chép'], button[aria-label='Copy']");
      const deadline = Date.now() + opts.timeoutSec * 1000;
      let last = "";
      let steady = 0;
      for (;;) {
        if (signal?.aborted) throw stopped();
        const text = (await response.innerText().catch(() => "")).trim();
        // The copy button appears with the finished reply; the text must also have stopped changing.
        steady = text && text === last && (await finished.count()) ? steady + 1 : 0;
        last = text;
        if (steady >= 2) return text;
        if (Date.now() > deadline) throw new Error(`gemini.google.com chưa trả lời xong sau ${opts.timeoutSec} giây${text ? `: ${text.replace(/\s+/g, " ").slice(0, 200)}` : ""}`);
        await page.waitForTimeout(2000);
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await page.close().catch(() => undefined);
    }
  }

  /** Runs `job` one at a time on the shared Chrome and closes it once idle (see `idle` above). */
  function inQueue<T>(job: () => Promise<T>): Promise<T> {
    clearTimeout(idle);
    pending++;
    const run = queue.then(job);
    queue = run
      .catch(() => undefined)
      .then(() => {
        // A Chrome killed with the dashboard loses the session cookies Google rotated last, and the
        // next start is signed out: closed properly once idle, it has nothing unwritten to lose.
        if (--pending === 0) (idle = setTimeout(() => void close(), IDLE_CLOSE_MS)).unref?.();
      });
    return run;
  }

  return {
    name: attach ? "Gemini Chrome" : "Gemini web",
    mode: `${want.family} ${want.level[0]}`,
    // Attached: before a batch, make sure the CEO's Chrome can be reached at all (a closed Chrome stops the stage instead of failing every scene).
    ...(attach ? { check: () => inQueue(async () => void (await browser())) } : {}),
    draw(prompt, dir, baseName, refs, signal) {
      return inQueue(() => drawOne(prompt, dir, baseName, refs, signal));
    },
    watch(prompt, files, signal) {
      return inQueue(() => watchOne(prompt, files, signal));
    },
    close,
  };
}
