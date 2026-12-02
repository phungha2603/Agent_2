import { spawn, execFile, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  const pmd = async (args: string[], timeout = 60_000) => (await run(opts.pmd, args, { timeout, maxBuffer: 64 << 20 })).stdout;

  async function call(method: string, p: string, body?: unknown, timeout = 60_000): Promise<any> {
    const res = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    return ((await res.json()) as { value: any }).value;
  }
  const s = (p: string) => `/session/${session}${p}`;
  const ready = () => call("GET", "/status", undefined, 3000).then((v) => Boolean(v?.ready), () => false);

  async function device(): Promise<string> {
    const list = JSON.parse(await pmd(["usbmux", "list"]).catch(() => "[]")) as { UniqueDeviceID: string; DeviceClass: string; ConnectionType: string }[];
    const found = list.find((d) => d.ConnectionType === "USB" && d.DeviceClass === "iPhone" && (!opts.udid || d.UniqueDeviceID === opts.udid));
    if (!found) throw new DrawerUnavailable("Không thấy iPhone qua cáp USB — cắm cáp và mở khoá iPhone.");
    return found.UniqueDeviceID;
  }

  async function startAgent(): Promise<"ok" | "rebuild"> {
    agentLog = "";
    const xctestrun = existsSync(path.join(derived, "Build", "Products"));
    if (!xctestrun) return "rebuild";
    agent = spawn("xcodebuild", ["-project", "WebDriverAgent.xcodeproj", "-scheme", "WebDriverAgentRunner", "-destination", `id=${udid}`, "-derivedDataPath", derived, "test-without-building"], {
      cwd: opts.wdaDir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const keep = (b: Buffer) => (agentLog = (agentLog + b.toString()).slice(-20_000));
    agent.stdout!.on("data", keep);
    agent.stderr!.on("data", keep);
    let exited = false;
    agent.on("exit", () => {
      exited = true;
      agent = undefined;
    });
    for (let i = 0; i < 120 && !exited; i++) {
      if (await ready()) return "ok";
      await sleep(1000);
    }
    agent?.kill("SIGTERM");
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
    try {
      await run(
        "xcodebuild",
        ["-project", "WebDriverAgent.xcodeproj", "-scheme", "WebDriverAgentRunner", "-destination", `id=${udid}`, "-derivedDataPath", derived,
          "-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration", `DEVELOPMENT_TEAM=${opts.teamId}`, "CODE_SIGN_STYLE=Automatic",
          `PRODUCT_BUNDLE_IDENTIFIER=${opts.wdaBundleId}`, "build-for-testing"],
        { cwd: opts.wdaDir, timeout: 600_000, maxBuffer: 64 << 20 },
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
      forward = spawn(opts.pmd, ["usbmux", "forward", "--serial", udid, String(opts.port), "8100"], { stdio: "ignore" });
      forward.on("exit", () => (forward = undefined));
      await sleep(1500);
      if (await ready()) return;
    }
    agent?.kill("SIGTERM");
    if ((await startAgent()) === "ok") return;
    await build();
    if ((await startAgent()) === "ok") return;
    throw new DrawerUnavailable(`WebDriverAgent không chạy sau khi ký lại: ${agentLog.slice(-300).replace(/\s+/g, " ")}`);
  }

  async function find(pred: string): Promise<string[]> {
    const v = await call("POST", s("/elements"), { using: "predicate string", value: pred });
    return Array.isArray(v) ? v.map((e: { ELEMENT: string }) => e.ELEMENT) : [];
  }
  async function wait(pred: string, sec = 15, signal?: AbortSignal): Promise<string> {
    const end = Date.now() + sec * 1000;
    for (;;) {
      if (signal?.aborted) throw new Error("stopped by the CEO");
      const [id] = await find(pred);
      if (id) return id;
      if (Date.now() > end) throw new Error(`app Gemini không có: ${pred}`);
      await sleep(500);
    }
  }
  async function tap(pred: string, sec = 15, signal?: AbortSignal) {
    await call("POST", s(`/element/${await wait(pred, sec, signal)}/click`), {});
    await sleep(800);
  }
  async function activate(bundleId: string) {
    await call("POST", s("/wda/apps/activate"), { bundleId });
    await sleep(1500);
  }
  async function acceptAlert() {
    const text = await call("GET", s("/alert/text"));
    if (typeof text === "string") {
      await call("POST", s("/alert/accept"), {});
      await sleep(1000);
    }
  }
  const dcim = async () => new Set((await pmd(["afc", "ls", "-r", "--udid", udid!, "/DCIM"], 120_000)).split("\n").map((l) => l.trim()).filter((l) => /\.(png|jpe?g|heic)$/i.test(l)));
  const attachments = async () => (await find("name == 'kROBAttachmentStripRemoveButtonAXID'")).length;

  async function drawOne(prompt: string, dir: string, baseName: string, refs: string[], signal?: AbortSignal): Promise<string> {
    await ensure();
    const v = await call("POST", "/session", { capabilities: { alwaysMatch: { bundleId: GEMINI, shouldWaitForQuiescence: false } } });
    session = v?.sessionId ?? "";
    if (!session) throw new DrawerUnavailable(`WebDriverAgent không mở được app Gemini: ${JSON.stringify(v).slice(0, 200)}`);
    const close = "label == 'Đóng' AND type == 'XCUIElementTypeButton'";
    if ((await find("label == 'Tải hình ảnh xuống'")).length) await tap(close); // a viewer left open
    if ((await find("label == 'Cuộc trò chuyện mới'")).length) await tap("label == 'Cuộc trò chuyện mới'");
    await tap("label == 'Bắt đầu cuộc trò chuyện tạm thời'", 15, signal);
    // The picker is the header button labelled "<family> <level>", e.g. "Neon Cao"; the app keeps the last choice.
    const picker = await wait(`type == 'XCUIElementTypeButton' AND label BEGINSWITH '${want.family} '`, 10).catch(() => undefined);
    const mode = picker ? String(await call("GET", s(`/element/${picker}/attribute/label`))) : "";
    if (!want.level.some((l) => mode.endsWith(l))) {
      throw new DrawerUnavailable(`app Gemini không ở chế độ ${opts.model} (đang là: ${mode || "khác"}) — chọn lại trong app trên iPhone.`);
    }
    await tap("name == 'kROBInputAddAttachmentButtonAXID'");
    await tap("name == 'kROBInputChipButtonAXID_image_generation'");
    const before = await attachments();
    for (const ref of refs) {
      // The pasteboard can only be written while the WebDriverAgent runner is the foreground app.
      await activate(runner);
      await call("POST", s("/wda/setPasteboard"), { content: (await readFile(ref)).toString("base64"), contentType: "image" });
      await activate(GEMINI);
      await call("POST", s(`/wda/element/${await wait("name == 'kROBInputTextViewAXID'")}/touchAndHold`), { duration: 1.0 });
      await sleep(1000);
      await tap("label == 'Dán'", 8);
      await acceptAlert();
      await sleep(2000);
    }
    if ((await attachments()) - before < refs.length) throw new Error(`chỉ đính kèm được ${(await attachments()) - before}/${refs.length} ảnh tham chiếu`);
    const box = await wait("name == 'kROBInputTextViewAXID'");
    await call("POST", s(`/element/${box}/click`), {});
    await call("POST", s("/wda/keys"), { value: [...prompt] });
    await sleep(500);
    await tap("name == 'kROBInputSendButtonAXID'");

    const cell = "name == 'ImageGenerationCell.ImageView'";
    const deadline = Date.now() + opts.timeoutSec * 1000;
    let wordsOnly = 0;
    while (!(await find(cell)).length) {
      if (signal?.aborted) throw new Error("stopped by the CEO");
      if (Date.now() > deadline) throw new Error(`app Gemini không trả ảnh sau ${opts.timeoutSec} giây`);
      // The answer's action bar shows once it is finished: finished with no picture = answered in words (a refusal).
      wordsOnly = (await find("label == 'Câu trả lời tốt'")).length ? wordsOnly + 1 : 0;
      if (wordsOnly >= 3) throw new Error("Gemini trả lời bằng chữ, không vẽ");
      await sleep(2000);
    }
    await sleep(2000);
    const had = await dcim();
    await tap(cell);
    await tap("label == 'Tải hình ảnh xuống'");
    await acceptAlert();
    let saved: string | undefined;
    for (let i = 0; i < 30 && !saved; i++) {
      saved = [...(await dcim())].filter((f) => !had.has(f)).sort().pop();
      if (!saved) await sleep(1000);
    }
    await tap(close).catch(() => undefined);
    if (!saved) throw new Error("đã bấm Lưu nhưng không thấy ảnh mới trong thư viện Ảnh của iPhone");
    await mkdir(dir, { recursive: true });
    const name = `${baseName}${path.extname(saved).toLowerCase()}`;
    await pmd(["afc", "pull", "--udid", udid!, saved, path.join(dir, name)], 120_000);
    return name;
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
      agent?.kill("SIGTERM");
      forward?.kill("SIGTERM");
    },
  };
}
