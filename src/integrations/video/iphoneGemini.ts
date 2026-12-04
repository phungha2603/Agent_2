import { spawn, execFile, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { childEnv } from "./env.js";
import { webModeOf, type GeminiWebImages } from "./geminiWeb.js";

const run = promisify(execFile);

/** The iPhone itself can't draw right now (no cable, WebDriverAgent won't start, certificate untrusted): retrying is pointless. */
export class DrawerUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrawerUnavailable";
  }
}

export interface IphoneGeminiOptions {
  model: string;
  timeoutSec: number;
  /** WebDriverAgent source (a copy of appium-webdriveragent). */
  wdaDir: string;
  /** Bundle id WebDriverAgentRunner is signed as; the runner app is `<id>.xctrunner`. */
  wdaBundleId: string;
  /** Apple team that signs WebDriverAgent; free teams expire the signature every 7 days. */
  teamId?: string;
  /** Default: the first iPhone on USB. */
  udid?: string;
  port: number;
  /** pymobiledevice3 executable. */
  pmd: string;
}

const GEMINI = "com.google.gemini";

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new Error("stopped by the CEO"));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("stopped by the CEO"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function killChild(child: ChildProcess | undefined, graceMs = 3000): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      child.removeListener("exit", finish);
      child.removeListener("close", finish);
      resolve();
    };
    child.once("exit", finish);
    child.once("close", finish);
    try {
      child.kill("SIGTERM");
    } catch {
      finish();
      return;
    }
    const killTimer = setTimeout(() => {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      } catch {
        // Process already exited.
      }
      finish();
    }, graceMs);
    killTimer.unref?.();
  });
}

/**
 * Pictures from the Gemini app on a USB iPhone, driven by WebDriverAgent over
 * HTTP (forwarded with pymobiledevice3). Same contract as gemini.google.com:
 * one picture at a time, each in a fresh temporary chat, the mode picker must
 * read the requested model and thinking level. Reference pictures go in through
 * the device pasteboard (Paste in the prompt box); the picture comes out through
 * the app's Save into Photos, then the new DCIM file is copied over USB — the
 * copy button only gives a 572-pixel preview. Saved pictures stay in Photos:
 * the CEO deletes them by hand.
 */
export function createIphoneGeminiImages(opts: IphoneGeminiOptions): GeminiWebImages {
  const want = webModeOf(opts.model);
  const base = `http://127.0.0.1:${opts.port}`;
  const runner = `${opts.wdaBundleId}.xctrunner`;
  const derived = path.join(opts.wdaDir, "build-agent2");
  let forward: ChildProcess | undefined;
  let agent: ChildProcess | undefined;
  let agentLog = "";
  let udid: string | undefined;
  let session = "";
  let queue: Promise<unknown> = Promise.resolve();

  const pmd = async (args: string[], timeout = 60_000) =>
    (await run(opts.pmd, args, { timeout, maxBuffer: 64 << 20, env: childEnv() })).stdout;

  async function call(method: string, p: string, body?: unknown, timeout = 60_000, signal?: AbortSignal): Promise<any> {
    const sig = signal ? AbortSignal.any([AbortSignal.timeout(timeout), signal]) : AbortSignal.timeout(timeout);
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: sig,
    });
    const text = await res.text();
    let json: { value?: any } | undefined;
    try {
      json = text ? (JSON.parse(text) as { value?: any }) : undefined;
    } catch {
      json = undefined;
    }
    const wdaErr = json?.value && typeof json.value === "object" && typeof json.value.error === "string" ? json.value : undefined;
    if (!res.ok || wdaErr) {
      const detail = wdaErr ? `${wdaErr.error}${wdaErr.message ? `: ${wdaErr.message}` : ""}` : text.slice(0, 200) || `HTTP ${res.status}`;
      throw new Error(`WebDriverAgent lỗi (${method} ${p}, ${res.status}): ${detail}`);
    }
    return json?.value;
  }
  const s = (p: string) => `/session/${session}${p}`;
  const ready = () => call("GET", "/status", undefined, 3000).then((v) => Boolean(v?.ready), () => false);

  async function device(): Promise<string> {
    const list = JSON.parse(await pmd(["usbmux", "list"]).catch(() => "[]")) as { UniqueDeviceID: string; DeviceClass: string; ConnectionType: string }[];
    const found = list.find((d) => d.ConnectionType === "USB" && d.DeviceClass === "iPhone" && (!opts.udid || d.UniqueDeviceID === opts.udid));
    if (!found) throw new DrawerUnavailable("Không thấy iPhone qua cáp USB — cắm cáp và mở khoá iPhone.");
    return found.UniqueDeviceID;
  }

  async function hasXctestrun(): Promise<boolean> {
    const productsDir = path.join(derived, "Build", "Products");
    if (!existsSync(productsDir)) return false;
    try {
      const files = await readdir(productsDir);
      return files.some((f) => f.endsWith(".xctestrun"));
    } catch {
      return false;
    }
  }

  async function startAgent(): Promise<"ok" | "rebuild"> {
    agentLog = "";
    if (!(await hasXctestrun())) return "rebuild";
    await killChild(agent);
    const child = spawn(
      "xcodebuild",
      ["-project", "WebDriverAgent.xcodeproj", "-scheme", "WebDriverAgentRunner", "-destination", `id=${udid}`, "-derivedDataPath", derived, "test-without-building"],
      { cwd: opts.wdaDir, stdio: ["ignore", "pipe", "pipe"], env: childEnv() },
    );
    agent = child;
    const keep = (b: Buffer) => (agentLog = (agentLog + b.toString()).slice(-20_000));
    child.stdout!.on("data", keep);
    child.stderr!.on("data", keep);
    let exited = false;
    child.on("exit", () => {
      exited = true;
      if (agent === child) agent = undefined;
    });
    for (let i = 0; i < 120 && !exited; i++) {
      if (await ready()) return "ok";
      await sleep(1000);
    }
    await killChild(child);
    if (/not trusted|explicitly trusted/i.test(agentLog)) {
      throw new DrawerUnavailable("iPhone chưa tin cậy chứng chỉ WebDriverAgent — Cài đặt → Cài đặt chung → Quản lý VPN & thiết bị → Apple Development → Tin cậy.");
    }
    if (/device is locked|Unlock/i.test(agentLog)) throw new DrawerUnavailable("iPhone đang khoá — mở khoá và tắt Tự động khoá.");
    // An expired free-team signature shows up as a launch or profile failure: sign again once.
    if (/profile|expired|code signature|entitlements|Failed to background|xctestrun/i.test(agentLog)) return "rebuild";
    throw new DrawerUnavailable(`WebDriverAgent không chạy: ${agentLog.split("\n").filter((l) => /error/i.test(l)).slice(-1)[0]?.trim().slice(0, 200) ?? "không rõ"}`);
  }

  async function build() {
    if (!opts.teamId) throw new DrawerUnavailable("Thiếu IPHONE_TEAM_ID để ký WebDriverAgent.");
    // Ensure no previous xcodebuild holds locks on derivedDataPath.
    await killChild(agent);
    try {
      await run(
        "xcodebuild",
        ["-project", "WebDriverAgent.xcodeproj", "-scheme", "WebDriverAgentRunner", "-destination", `id=${udid}`, "-derivedDataPath", derived,
          "-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration", `DEVELOPMENT_TEAM=${opts.teamId}`, "CODE_SIGN_STYLE=Automatic",
          `PRODUCT_BUNDLE_IDENTIFIER=${opts.wdaBundleId}`, "build-for-testing"],
        { cwd: opts.wdaDir, timeout: 600_000, maxBuffer: 64 << 20, env: childEnv() },
      );
    } catch (e) {
      const out = String((e as { stdout?: string }).stdout ?? "");
      const why = out.split("\n").find((l) => / error: /.test(l))?.trim().slice(0, 250) ?? (e as Error).message.slice(0, 200);
      throw new DrawerUnavailable(`Ký/build WebDriverAgent lỗi (Xcode còn đăng nhập Apple ID?): ${why}`);
    }
  }

  /** WebDriverAgent answering on the forwarded port, started (and signed again if needed) when it isn't. */
  async function ensure() {
    if (await ready()) {
      // Answering before we started it: a WebDriverAgent left running by an earlier dashboard.
      udid ??= await device();
      return;
    }
    udid = await device();
    if (!forward || forward.exitCode !== null) {
      await killChild(forward);
      const child = spawn(opts.pmd, ["usbmux", "forward", "--serial", udid, String(opts.port), "8100"], { stdio: "ignore", env: childEnv() });
      forward = child;
      child.on("exit", () => {
        if (forward === child) forward = undefined;
      });
      await sleep(1500);
      if (await ready()) return;
    }
    await killChild(agent);
    if ((await startAgent()) === "ok") return;
    await build();
    if ((await startAgent()) === "ok") return;
    throw new DrawerUnavailable(`WebDriverAgent không chạy sau khi ký lại: ${agentLog.slice(-300).replace(/\s+/g, " ")}`);
  }

  async function find(pred: string, signal?: AbortSignal): Promise<string[]> {
    const v = await call("POST", s("/elements"), { using: "predicate string", value: pred }, 60_000, signal);
    return Array.isArray(v) ? v.map((e: { ELEMENT: string }) => e.ELEMENT) : [];
  }
  async function wait(pred: string, sec = 15, signal?: AbortSignal): Promise<string> {
    const end = Date.now() + sec * 1000;
    for (;;) {
      if (signal?.aborted) throw new Error("stopped by the CEO");
      const [id] = await find(pred, signal);
      if (id) return id;
      if (Date.now() > end) throw new Error(`app Gemini không có: ${pred}`);
      await sleep(500, signal);
    }
  }
  async function tap(pred: string, sec = 15, signal?: AbortSignal) {
    await call("POST", s(`/element/${await wait(pred, sec, signal)}/click`), {}, 60_000, signal);
    await sleep(800, signal);
  }
  async function activate(bundleId: string, signal?: AbortSignal) {
    await call("POST", s("/wda/apps/activate"), { bundleId }, 60_000, signal);
    await sleep(1500, signal);
  }
  async function acceptAlert(signal?: AbortSignal) {
    const text = await call("GET", s("/alert/text"), undefined, 10_000, signal).catch(() => undefined);
    if (typeof text === "string") {
      await call("POST", s("/alert/accept"), {}, 15_000, signal).catch(() => undefined);
      await sleep(1000, signal);
    }
  }

  const IMAGE_EXT_RE = /\.(png|jpe?g|heic)$/i;

  async function dcim(): Promise<Set<string>> {
    try {
      const top = (await pmd(["afc", "ls", "--udid", udid!, "/DCIM"], 30_000))
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const appleFolders = top
        .map((entry) => path.posix.basename(entry.replace(/\/+$/, "")))
        .filter((name) => /^1\d+APPLE$/i.test(name))
        .sort((a, b) => Number(a.slice(0, -5)) - Number(b.slice(0, -5)) || a.localeCompare(b));
      const newest = appleFolders[appleFolders.length - 1];
      if (newest) {
        const folderPath = `/DCIM/${newest}`;
        const entries = (await pmd(["afc", "ls", "--udid", udid!, folderPath], 30_000))
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => IMAGE_EXT_RE.test(l))
          .map((l) => (l.startsWith("/DCIM/") ? l : `${folderPath}/${path.posix.basename(l)}`));
        return new Set(entries);
      }
    } catch {
      // Fall back to full recursive scan below.
    }
    return new Set(
      (await pmd(["afc", "ls", "-r", "--udid", udid!, "/DCIM"], 120_000))
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => IMAGE_EXT_RE.test(l)),
    );
  }

  async function waitFileStable(remotePath: string, signal?: AbortSignal): Promise<void> {
    let prev = -1;
    for (let i = 0; i < 10; i++) {
      if (signal?.aborted) throw new Error("stopped by the CEO");
      let size = -1;
      try {
        const statOut = await pmd(["afc", "stat", "--udid", udid!, remotePath], 15_000);
        const m = /st_size['":\s]+(\d+)/i.exec(statOut);
        if (m) size = Number(m[1]);
      } catch {
        // If afc stat isn't available, settle briefly and proceed.
        await sleep(800, signal);
        return;
      }
      if (size > 0 && size === prev) return;
      prev = size;
      await sleep(400, signal);
    }
  }

  const attachments = async (signal?: AbortSignal) => (await find("name == 'kROBAttachmentStripRemoveButtonAXID'", signal)).length;

  async function pastePrompt(prompt: string, signal?: AbortSignal): Promise<void> {
    const pastePred = "label == 'Dán' OR label == 'Paste'";
    try {
      await activate(runner, signal);
      await call("POST", s("/wda/setPasteboard"), { content: Buffer.from(prompt, "utf8").toString("base64"), contentType: "plaintext" }, 30_000, signal);
      await activate(GEMINI, signal);
      const box = await wait("name == 'kROBInputTextViewAXID'", 15, signal);
      await call("POST", s(`/wda/element/${box}/touchAndHold`), { duration: 1.0 }, 30_000, signal);
      await sleep(800, signal);
      await tap(pastePred, 6, signal);
      await acceptAlert(signal);
      await sleep(500, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      // Fallback to typing via WDA keys if pasteboard/paste menu failed.
      await activate(GEMINI, signal).catch(() => undefined);
      const box = await wait("name == 'kROBInputTextViewAXID'", 15, signal);
      await call("POST", s(`/element/${box}/click`), {}, 30_000, signal);
      await call("POST", s("/wda/keys"), { value: [...prompt] }, 60_000, signal);
      await sleep(500, signal);
    }
  }

  async function drawOne(prompt: string, dir: string, baseName: string, refs: string[], signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw new Error("stopped by the CEO");
    await ensure();
    if (signal?.aborted) throw new Error("stopped by the CEO");
    const v = await call("POST", "/session", { capabilities: { alwaysMatch: { bundleId: GEMINI, shouldWaitForQuiescence: false } } }, 60_000, signal);
    session = v?.sessionId ?? "";
    if (!session) throw new DrawerUnavailable(`WebDriverAgent không mở được app Gemini: ${JSON.stringify(v).slice(0, 200)}`);
    try {
      const closePred = "(label == 'Đóng' OR label == 'Close') AND type == 'XCUIElementTypeButton'";
      const savePred = "label == 'Tải hình ảnh xuống' OR label == 'Lưu' OR label == 'Save' OR label == 'Download image' OR label == 'Save image'";
      const newChatPred = "label == 'Cuộc trò chuyện mới' OR label == 'New chat'";
      const tempChatPred = "label == 'Bắt đầu cuộc trò chuyện tạm thời' OR label == 'Trò chuyện tạm thời' OR label == 'Temporary chat' OR label == 'Start temporary chat'";
      const createImgPred = "name == 'kROBInputChipButtonAXID_image_generation' OR label == 'Tạo hình ảnh' OR label == 'Create image'";
      const pastePred = "label == 'Dán' OR label == 'Paste'";
      const sendPred = "name == 'kROBInputSendButtonAXID' OR label == 'Gửi' OR label == 'Send'";
      const goodRespPred = "label == 'Câu trả lời tốt' OR label == 'Good response'";

      if ((await find(savePred, signal)).length) await tap(closePred, 15, signal); // a viewer left open
      if ((await find(newChatPred, signal)).length) await tap(newChatPred, 15, signal);
      await tap(tempChatPred, 15, signal);
      // The picker is the header button labelled "<family> <level>", e.g. "Neon Cao"; the app keeps the last choice.
      const picker = await wait(`type == 'XCUIElementTypeButton' AND label BEGINSWITH '${want.family} '`, 10, signal).catch(() => undefined);
      const mode = picker ? String(await call("GET", s(`/element/${picker}/attribute/label`), undefined, 30_000, signal)) : "";
      if (!want.level.some((l) => mode.endsWith(l))) {
        throw new DrawerUnavailable(`app Gemini không ở chế độ ${opts.model} (đang là: ${mode || "khác"}) — chọn lại trong app trên iPhone.`);
      }
      await tap("name == 'kROBInputAddAttachmentButtonAXID'", 15, signal);
      await tap(createImgPred, 15, signal);
      const before = await attachments(signal);
      for (const ref of refs) {
        if (signal?.aborted) throw new Error("stopped by the CEO");
        // The pasteboard can only be written while the WebDriverAgent runner is the foreground app.
        await activate(runner, signal);
        await call("POST", s("/wda/setPasteboard"), { content: (await readFile(ref)).toString("base64"), contentType: "image" }, 60_000, signal);
        await activate(GEMINI, signal);
        await call("POST", s(`/wda/element/${await wait("name == 'kROBInputTextViewAXID'", 15, signal)}/touchAndHold`), { duration: 1.0 }, 30_000, signal);
        await sleep(1000, signal);
        await tap(pastePred, 8, signal);
        await acceptAlert(signal);
        await sleep(2000, signal);
      }
      const added = (await attachments(signal)) - before;
      if (added < refs.length) throw new Error(`chỉ đính kèm được ${added}/${refs.length} ảnh tham chiếu`);
      await pastePrompt(prompt, signal);
      await tap(sendPred, 15, signal);

      const cell = "name == 'ImageGenerationCell.ImageView'";
      const deadline = Date.now() + opts.timeoutSec * 1000;
      let wordsOnly = 0;
      while (!(await find(cell, signal)).length) {
        if (signal?.aborted) throw new Error("stopped by the CEO");
        if (Date.now() > deadline) throw new Error(`app Gemini không trả ảnh sau ${opts.timeoutSec} giây`);
        // The answer's action bar shows once it is finished: finished with no picture = answered in words (a refusal).
        wordsOnly = (await find(goodRespPred, signal)).length ? wordsOnly + 1 : 0;
        if (wordsOnly >= 3) throw new Error("Gemini trả lời bằng chữ, không vẽ");
        await sleep(2000, signal);
      }
      await sleep(2000, signal);
      const had = await dcim();
      await tap(cell, 15, signal);
      await tap(savePred, 15, signal);
      await acceptAlert(signal);
      let saved: string | undefined;
      for (let i = 0; i < 30 && !saved; i++) {
        if (signal?.aborted) throw new Error("stopped by the CEO");
        saved = [...(await dcim())].filter((f) => !had.has(f)).sort().pop();
        if (!saved) await sleep(1000, signal);
      }
      await tap(closePred, 10, signal).catch(() => undefined);
      if (!saved) throw new Error("đã bấm Lưu nhưng không thấy ảnh mới trong thư viện Ảnh của iPhone");
      await waitFileStable(saved, signal);
      await mkdir(dir, { recursive: true });
      const ext = path.extname(saved).toLowerCase();
      const name = `${baseName}${ext}`;
      const localPath = path.join(dir, name);
      await pmd(["afc", "pull", "--udid", udid!, saved, localPath], 120_000);
      if (ext === ".heic") {
        const pngName = `${baseName}.png`;
        const pngPath = path.join(dir, pngName);
        await run("sips", ["-s", "format", "png", localPath, "--out", pngPath], { timeout: 60_000, env: childEnv() });
        await rm(localPath, { force: true });
        return pngName;
      }
      return name;
    } finally {
      if (session) {
        const sid = session;
        session = "";
        await call("DELETE", `/session/${sid}`, undefined, 10_000).catch(() => undefined);
      }
    }
  }

  return {
    name: "Gemini iPhone",
    mode: `${want.family} ${want.level[0]}`,
    draw(prompt, dir, baseName, refs, signal) {
      const job = queue.then(() => drawOne(prompt, dir, baseName, refs, signal));
      queue = job.catch(() => undefined);
      return job;
    },
    check() {
      const job = queue.then(ensure);
      queue = job.catch(() => undefined);
      return job;
    },
    async close() {
      await Promise.all([killChild(agent), killChild(forward)]);
    },
  };
}
