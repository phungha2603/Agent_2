import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { Company, isUserError, UserError } from "../orchestrator/scheduler.js";
import { buildAgents, buildFbPredictDeps, buildPipelineConfig, buildProjectConfigSnapshot, buildSchedulerSettings, buildHighlightCutTools, buildTrendRadarDeps, buildVideoDeps, companyModelMap, companyRoleModels, onAgyBlocked, unblockAgy } from "../config.js";
import { createMacNotifier } from "./notify.js";
import { batchPhone, createTelegramNotifier } from "./telegram.js";
import { createGithubOps } from "../verify/gitProject.js";
import { ContentSeoService } from "../integrations/contentSeo.js";
import { VideoService } from "../integrations/video/service.js";
import { HighlightCuts } from "../integrations/video/highlightCut.js";
import { Highlights, clubMentioned, createHighlightApi, loadHighlightClubs } from "../integrations/video/highlights.js";
import { SHARE_DEFAULT_DAYS, ShareLinks, createShareApp, shareUrl, type ShareTarget } from "../integrations/video/share.js";
import { TrendRadarService, type TrendRun, type TrendTopic } from "../integrations/trendRadar.js";
import type { TrendReport } from "../integrations/trendReport.js";
import { FbPredictService, type FbRun } from "../integrations/fbPredict.js";
import { allowedHostnames, basicAuth, csrfGuard, hostGuard, isLoopback } from "./auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.DASHBOARD_PORT ?? 4000);
// Loopback by default: reachable from this machine only (and from a tunnel
// or reverse proxy running on it). Exposing it on a network interface is an
// explicit choice, and then a login is required — see below.
const HOST = process.env.DASHBOARD_HOST || "127.0.0.1";
const AUTH_USER = process.env.DASHBOARD_USER;
const AUTH_PASSWORD = process.env.DASHBOARD_PASSWORD;
const AUTH_ENABLED = Boolean(AUTH_USER && AUTH_PASSWORD);
const SLOT_DEBOUNCE_MS = 120;
const MAX_REF_UPLOAD_BYTES = 400 * 1024 * 1024;
const ALLOWED_REF_EXTS = new Set(["mp4", "mov", "webm", "m4v", "mkv"]);

if (!isLoopback(HOST) && !AUTH_ENABLED) {
  console.error(
    `Refusing to listen on ${HOST} without a login: anyone who reaches the dashboard can make the agents write and run code. ` +
      "Set DASHBOARD_USER and DASHBOARD_PASSWORD, or keep DASHBOARD_HOST=127.0.0.1 behind a tunnel/proxy.",
  );
  process.exit(1);
}
if (process.env.DASHBOARD_REQUIRE_AUTH === "1" && !AUTH_ENABLED) {
  console.error(
    "Refusing to start: DASHBOARD_REQUIRE_AUTH=1 is set without DASHBOARD_USER and DASHBOARD_PASSWORD.",
  );
  process.exit(1);
}
if (process.env.DASHBOARD_PUBLIC_URL?.trim() && !AUTH_ENABLED) {
  console.warn(
    "[CẢNH BÁO BẢO MẬT] DASHBOARD_PUBLIC_URL đang được đặt nhưng chưa có DASHBOARD_USER/DASHBOARD_PASSWORD. " +
      "Hãy đặt DASHBOARD_USER và DASHBOARD_PASSWORD (và DASHBOARD_REQUIRE_AUTH=1) để bảo vệ dashboard.",
  );
}
const SUMMARY_DEBOUNCE_MS = 400;

const notifier = createMacNotifier();
const phone = createTelegramNotifier();
// The company's own milestones are batched for the phone; the desktop notifier batches by itself.
const companyPhone = batchPhone(phone, 4000);

// One set of agents for the whole process: in particular one Muse MCP
// server, so there's only ever one Chrome on the Muse profile.
const agents = buildAgents();
const company = new Company({
  agents,
  pipeline: buildPipelineConfig(),
  settings: buildSchedulerSettings(),
  projectConfig: buildProjectConfigSnapshot,
  notify: (title, body, path) => {
    notifier?.(title, body);
    companyPhone?.(`Công ty AI · ${title}`, body, path);
  },
  projectsRoot: process.env.PROJECTS_ROOT?.trim() || undefined,
  github: process.env.GITHUB_PROJECTS === "0" ? undefined : createGithubOps({ visibility: process.env.GITHUB_PROJECTS_VISIBILITY === "public" ? "public" : "private" }),
});

const contentSeo = process.env.CONTENTSEO_DIR?.trim() ? new ContentSeoService(process.env.CONTENTSEO_DIR.trim()) : undefined;
const video = new VideoService(buildVideoDeps(agents.muse));
// A share link shows the cut with real goals once the CEO chose it for the share page (highlightCut.ts).
const shareLinks = new ShareLinks(path.join(video.dataDir, "shares.json"), (id): ShareTarget | undefined => {
  const t = video.shareTarget(id);
  const cut: string | undefined = t && highlights.cutFile(id, "share", t.output);
  return t && cut ? { ...t, output: cut } : t;
});
const SHARE_PORT = Number(process.env.VIDEO_SHARE_PORT) || 0;
const SHARE_URL = shareUrl(process.env.VIDEO_SHARE_PUBLIC_URL); // "" unless a valid https:// URL
const shareOn = Boolean(SHARE_PORT && SHARE_URL);
const ytKey = process.env.YOUTUBE_API_KEY?.trim();
const afKey = process.env.API_FOOTBALL_KEY?.trim();
const highlightClubs = loadHighlightClubs();
const highlightApi = process.env.VIDEO_HIGHLIGHTS !== "0" && ytKey && afKey ? createHighlightApi({ youtubeKey: ytKey, footballKey: afKey }) : undefined;
let cuts: HighlightCuts | undefined;
const cutTools = highlightApi ? buildHighlightCutTools(video.deps) : undefined;
const highlights = new Highlights({
  file: path.join(video.dataDir, "highlights.json"),
  clubs: highlightClubs,
  api: highlightApi,
  job: (id) => video.highlightSource(id),
  // Videos with a share link, and the styled films of the last 3 days that name a club (so no football call is spent on other topics).
  activeJobs: (): string[] => [...new Set([...shareLinks.activeJobIds(), ...video.highlightCandidates().filter((c) => clubMentioned(c.text, highlightClubs)).map((c) => c.id)])],
  onItem: (jobId) => cuts?.request(jobId),
  // Without the cut tools nobody can look at a picture, so a title that does not say highlight is never used.
  verify: cutTools ? (jobId) => cuts?.verify(jobId) : undefined,
  notify: (jobId, item) => phone?.("Auto Video · Đã gắn highlight", `${video.shareTarget(jobId)?.title ?? ""}\n${item.title} (kênh ${item.channelTitle})${item.mode === "link" ? "\nKênh tắt nhúng: trang chia sẻ chỉ hiện nút mở YouTube." : ""}`, `/video?job=${encodeURIComponent(jobId)}`),
});
cuts = cutTools && highlightApi ? new HighlightCuts({ ...cutTools, highlights, api: highlightApi, job: (id) => video.cutSource(id), notify: (jobId, title, body) => phone?.(title, body, `/video?job=${encodeURIComponent(jobId)}`) }) : undefined;
video.publishFileOverride = (id) => highlights.cutFile(id, "all", video.shareTarget(id)?.output);
const trendDeps = buildTrendRadarDeps();
const trends = trendDeps ? new TrendRadarService(trendDeps) : undefined;
const fbDeps = buildFbPredictDeps();
const fbPredict = fbDeps ? new FbPredictService(fbDeps) : undefined;

function publicOrigins(): string[] {
  try {
    return process.env.DASHBOARD_PUBLIC_URL?.trim() ? [new URL(process.env.DASHBOARD_PUBLIC_URL.trim()).origin] : [];
  } catch {
    return [];
  }
}

const app = express();
app.disable("x-powered-by");
// For uptime checks; says nothing about the company.
app.get("/healthz", (_req, res) => res.json({ ok: true }));
if (AUTH_ENABLED) app.use(basicAuth(AUTH_USER!, AUTH_PASSWORD!));
if (!AUTH_ENABLED) app.use(hostGuard(allowedHostnames()));
app.use("/api", csrfGuard(publicOrigins()));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
// Three separate pages in one process: the AI company at /, Content SEO and Auto Video on their own.
app.get("/video", (_req, res) => res.sendFile(path.join(__dirname, "public", "video.html")));
app.get("/seo", (_req, res) => res.sendFile(path.join(__dirname, "public", "seo.html")));
app.get("/flows", (_req, res) => res.sendFile(path.join(__dirname, "public", "flows.html")));
app.get("/trends", (_req, res) => res.sendFile(path.join(__dirname, "public", "trends.html")));
app.get("/fbpredict", (_req, res) => res.sendFile(path.join(__dirname, "public", "fbpredict.html")));
app.get("/github", (_req, res) => res.sendFile(path.join(__dirname, "public", "github.html")));

/** Express 4 doesn't catch rejected promises — without this, one bad request crashes the server. */
const route = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** A file download whose name may hold Vietnamese letters: Express writes the RFC 5987 form, a raw non-ASCII header value would be a 500. */
function sendDownload(res: Response, filename: string, type: string, content: string) {
  res.attachment(filename);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type(type).send(content);
}

app.get("/api/models", (_req, res) => res.json({ steps: companyModelMap(), roles: companyRoleModels() }));
app.get("/api/status", route(async (_req, res) => res.json(await company.statusSnapshot())));
app.get("/api/timeline", route(async (_req, res) => res.json(await company.timeline())));
app.get("/api/scoreboard", route(async (_req, res) => res.json(await company.scoreboard())));
app.get("/api/roles/:id", route(async (req, res) => res.json(await company.roleDetail(req.params.id))));
app.get("/api/tasks/:id/detail", route(async (req, res) => res.json(await company.taskDetail(req.params.id))));
app.get("/api/artifacts", route(async (_req, res) => res.json(await company.listArtifacts())));
app.get("/api/projects", route(async (_req, res) => res.json(await company.projects())));
app.get("/api/projects/:id/guide", route(async (req, res) => {
  const guide = await company.projectGuide(req.params.id);
  if (req.query.download) {
    res.setHeader("Content-Disposition", `attachment; filename="${guide.filename.replace(/"/g, "")}"`);
    res.type("text/markdown").send(guide.content);
  } else {
    res.json(guide);
  }
}));
// The AI conversation of a plan, task by task and stage by stage; ?download=1 (with task/stage/round to narrow it) as Markdown.
app.get("/api/conversation", route(async (req, res) => {
  if (!req.query.download) {
    // Full prompts and replies only for the thread being read; the others are read as sizes only.
    return res.json(await company.conversation(str(req.query.plan), str(req.query.task) ?? ""));
  }
  const round = req.query.round === undefined ? undefined : Number(str(req.query.round));
  if (round !== undefined && !Number.isInteger(round)) return res.status(400).json({ error: "round phải là số nguyên" });
  const f = await company.conversationFile(str(req.query.plan) ?? "", { taskId: str(req.query.task), stage: str(req.query.stage), round });
  sendDownload(res, f.filename, "text/markdown", f.content);
}));
app.get("/api/artifacts/content", route(async (req, res) => {
  const art = await company.artifactContent(str(req.query.taskId) ?? "", (str(req.query.kind) ?? "") as any, str(req.query.path));
  if (req.query.download) {
    sendDownload(res, art.filename, "text/plain", art.content);
  } else {
    res.json(art);
  }
}));

// ---- Server-Sent Events: one card at a time, instead of polling the whole grid ----
/** Which page an event belongs to: each page subscribes to its own (`?topic=`), so Video is not flooded with the company's card updates. */
type Topic = "company" | "video" | "seo" | "trends" | "fbpredict";
const topicOf = (event: string): Topic => (event === "video" ? "video" : event === "contentseo" ? "seo" : event === "trends" ? "trends" : event === "fbpredict" ? "fbpredict" : "company");
const clients = new Map<Response, Topic | null>();
const MAX_SSE_CLIENTS = 50;
/** A client that has not read this much is stalled (lost network, sleeping laptop): dropped instead of buffering for it. */
const MAX_SSE_BACKLOG_BYTES = 2 * 1024 * 1024;
const dropClient = (c: Response) => {
  clients.delete(c);
  try {
    c.end();
  } catch {
    // Ignore errors while tearing down a dead SSE stream.
  }
};
const broadcast = (event: string, data: unknown) => {
  const topic = topicOf(event);
  let frame: string | undefined;
  for (const [c, want] of [...clients]) {
    if (want && want !== topic) continue;
    try {
      if (c.writableEnded || c.destroyed || c.writableLength > MAX_SSE_BACKLOG_BYTES) {
        dropClient(c);
        continue;
      }
      c.write((frame ??= `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    } catch {
      dropClient(c);
    }
  }
};
/** Whether anyone is watching this page: a snapshot nobody will receive is not worth computing. */
const watching = (topic: Topic) => [...clients.values()].some((want) => want === null || want === topic);

/**
 * Runs `fn` at most once at a time: a trigger during a run is remembered and
 * answered by one more run afterwards, so a slow earlier snapshot can never
 * arrive after a newer one.
 */
function debounced(ms: number, fn: () => Promise<void> | void, topic: Topic = "company"): () => void {
  let timer: NodeJS.Timeout | null = null;
  let inFlight = false;
  let dirty = false;
  const run = async () => {
    if (inFlight) {
      dirty = true;
      return;
    }
    inFlight = true;
    try {
      if (watching(topic)) await Promise.resolve(fn()).catch(() => {});
    } finally {
      inFlight = false;
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  };
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, ms);
  };
  return schedule;
}

// Telemetry and the bottleneck/handoff summary depend on every slot — recompute them at most a few times a second.
const pushSummary = debounced(SUMMARY_DEBOUNCE_MS, async () => {
  broadcast("telemetry", await company.telemetry());
  broadcast("insights", await company.insights());
  broadcast("control", company.control());
});

const pendingSlots = new Map<string, NodeJS.Timeout>();
company.on("slot", (slotId: string) => {
  pushSummary();
  if (pendingSlots.has(slotId)) return;
  pendingSlots.set(
    slotId,
    setTimeout(async () => {
      pendingSlots.delete(slotId);
      if (watching("company")) broadcast("slot", await company.slotSnapshot(slotId).catch(() => null));
    }, SLOT_DEBOUNCE_MS),
  );
});
company.on("plan", debounced(SLOT_DEBOUNCE_MS, async () => broadcast("plan", await company.planSnapshot())));
company.on("engines", debounced(SLOT_DEBOUNCE_MS, () => broadcast("engines", company.engineSnapshot())));
company.on("control", pushSummary);
company.on("rebalance", debounced(SLOT_DEBOUNCE_MS, () => broadcast("rebalance", company.rebalanceSnapshot())));
// Streamed text arrives token by token. Each chunk already carries the buffer so far, so only the latest per task is kept and sent about ten times a second.
const liveBuffer = new Map<string, unknown>();
let liveTimer: NodeJS.Timeout | null = null;
company.on("live", (chunk: { id?: string }) => {
  if (!watching("company")) return;
  liveBuffer.set(String(chunk?.id ?? ""), chunk);
  liveTimer ??= setTimeout(() => {
    liveTimer = null;
    const batch = [...liveBuffer.values()];
    liveBuffer.clear();
    for (const c of batch) broadcast("live", c);
  }, 100);
});
company.on("call", (c) => broadcast("call", c));
company.on("lessons", debounced(SLOT_DEBOUNCE_MS, async () => broadcast("lessons", await company.lessonsSummary())));
company.on("agyQuota", (s) => broadcast("agyQuota", s));
company.on("agyQuotaExhausted", (s: { resetAt?: string }) => {
  const mins = s.resetAt ? Math.max(0, Math.ceil((Date.parse(s.resetAt) - Date.now()) / 60_000)) : undefined;
  const when =
    mins !== undefined
      ? `Hạn mức reset sau ${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, "0")}m (lúc ${new Date(s.resetAt!).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}).`
      : "agy không báo giờ reset.";
  const ask = "Chọn trên dashboard: chuyển sang Claude Sonnet 5.5, dùng Gemini nhẹ, hoặc chờ reset. Các bước cần agy đang chờ bạn.";
  notifier?.("Công ty AI · Gemini (agy) hết hạn mức", when);
  phone?.("Công ty AI · Gemini (agy) hết hạn mức", `${when}\n${ask}`, "/");
});
onAgyBlocked((err) => {
  notifier?.("Gemini (agy) bị Google chặn", "Cần xác minh tài khoản Google. Mọi lượt agy đã dừng.");
  phone?.("Gemini (agy) bị Google chặn — mọi lượt agy đã dừng", err.message, "/video");
});
contentSeo?.on("change", debounced(300, () => broadcast("contentseo", contentSeo.snapshot()), "seo"));
video.on("change", debounced(300, () => broadcast("video", video.snapshot()), "video"));
video.on("finished", (job) => {
  const what: Record<string, string> = { script_review: "Kịch bản chờ duyệt", image_review: "Ảnh chờ duyệt", final_review: "Video chờ xem", published: "Đã đăng", failed: "Lỗi" };
  const title = job.script?.title ?? job.topic ?? "";
  if (!what[job.stage]) return;
  notifier?.(`Auto Video · ${what[job.stage]}`, job.stage === "failed" && job.error ? `${title} — ${job.error.slice(0, 140)}` : title);
  phone?.(`Auto Video · ${what[job.stage]}`, job.stage === "failed" && job.error ? `${title}\n${job.error}` : title, `/video?job=${encodeURIComponent(job.id)}`);
});
trends?.on("change", debounced(300, () => broadcast("trends", trends.snapshot()), "trends"));
trends?.on("finished", (run: TrendRun, fresh: TrendTopic[]) => {
  if (!run.ok) return void (run.userStopped || notifier?.("Xu hướng · Lỗi", run.error ?? ""));
  // Nothing new since the last round = nothing sent.
  if (!fresh.length) return;
  const lines = fresh.map((t, i) => `${i + 1}. ${t.title} (điểm ${Math.round(t.score)} · ${t.sources.length} nguồn)`);
  notifier?.(`Xu hướng · ${fresh.length} chủ đề mới`, fresh[0].title);
  phone?.(`Xu hướng · ${fresh.length} chủ đề mới`, lines.join("\n"), "/trends");
});
fbPredict?.on("change", debounced(300, () => broadcast("fbpredict", fbPredict.statusSnapshot()), "fbpredict"));
fbPredict?.on("finished", (run: FbRun) => {
  if (!run.ok && !run.userStopped) notifier?.("FbPredict · Lỗi", run.error ?? "");
});
trends?.on("report", (report: TrendReport, body: string) => {
  const title = `Xu hướng · Báo cáo ngày ${report.days[report.days.length - 1]?.date.slice(5).split("-").reverse().join("/") ?? ""}`;
  notifier?.(title, report.warnings[0] ?? "Không có cảnh báo");
  phone?.(title, body, "/trends");
});
contentSeo?.on("finished", (run) => {
  const what = { done: "Xong", partial: "Xong một phần", quota: "Dừng vì hết quota Gemini", failed: "Lỗi", stopped: "Đã dừng", running: "" }[run.status as string] ?? run.status;
  notifier?.(`Content SEO · ${what}`, `${run.domain} / ${run.keyword}${run.result ? ` — ${run.result} bài` : ""}`);
});

app.get("/api/events", (req, res) => {
  if (clients.size >= MAX_SSE_CLIENTS) return void res.status(503).set("Retry-After", "10").send("Quá nhiều kết nối SSE.");
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 3000\n\n");
  const t = String(req.query.topic ?? "");
  clients.set(res, t === "company" || t === "video" || t === "seo" || t === "trends" || t === "fbpredict" ? t : null);
  const cleanup = () => {
    clearInterval(ping);
    clients.delete(res);
  };
  const ping = setInterval(() => {
    try {
      if (res.writableEnded || res.destroyed || res.writableLength > MAX_SSE_BACKLOG_BYTES) throw new Error("closed");
      res.write(": ping\n\n");
    } catch {
      cleanup();
      dropClient(res);
    }
  }, 25000);
  req.on("close", cleanup);
  res.on("close", cleanup);
});

// ---- commands ----
const ok = (res: Response, extra?: object | void) => res.json({ ok: true, ...(extra ?? {}) });

app.post("/api/slots/:id/run", route(async (req, res) => ok(res, await company.runSlot(req.params.id, str(req.body?.goal)))));
app.post("/api/slots/:id/gate", route(async (req, res) => ok(res, await company.setGate(req.params.id, Boolean(req.body?.enabled)))));

app.post("/api/tasks/:id/decision", route(async (req, res) => {
  const action = str(req.body?.action) ?? (req.body?.approved ? "approve" : "reject");
  if (!["approve", "reject", "revise"].includes(action)) return res.status(400).json({ error: "action phải là approve, reject hoặc revise" });
  await company.decide(req.params.id, action as "approve" | "reject" | "revise", str(req.body?.feedback), {
    confirmWarnings: req.body?.confirmWarnings === true,
  });
  ok(res);
}));
app.post("/api/tasks/:id/retry", route(async (req, res) => (unblockAgy(), ok(res, await company.retryTask(req.params.id)))));
app.post("/api/tasks/:id/move", route(async (req, res) => {
  await company.moveTask(req.params.id, str(req.body?.toSlot) ?? "", req.body?.position === "top" ? "top" : "bottom");
  ok(res);
}));
app.post("/api/approve-all", route(async (req, res) => ok(res, { approved: await company.approveAllWaiting(Array.isArray(req.body?.excludeIds) ? req.body.excludeIds.filter((x: unknown): x is string => typeof x === "string") : []) })));

app.post("/api/steer", route(async (req, res) => {
  const directive = await company.steer(str(req.body?.slotId) ?? null, str(req.body?.text) ?? "", Boolean(req.body?.redo));
  ok(res, { directive });
}));
app.post("/api/steer/:id/remove", route(async (req, res) => ok(res, await company.removeDirective(req.params.id))));

app.post("/api/artifacts/send", route(async (req, res) => {
  const result = await company.sendArtifact(
    { taskId: str(req.body?.taskId) ?? "", kind: req.body?.kind, path: str(req.body?.path) },
    str(req.body?.toSlot) ?? "",
    str(req.body?.note),
  );
  ok(res, result);
}));

app.post("/api/engines/:engine/promote", route(async (req, res) => {
  await company.promote(req.params.engine as any, str(req.body?.id) ?? "");
  ok(res);
}));
app.post("/api/roles/:id/lessons", route(async (req, res) => ok(res, { lesson: await company.addRoleLesson(req.params.id, str(req.body?.text) ?? "") })));
app.post("/api/lessons/:id/:decision", route(async (req, res) => {
  const decision = req.params.decision;
  if (decision !== "accept" && decision !== "dismiss" && decision !== "remove") return res.status(400).json({ error: "decision phải là accept, dismiss hoặc remove" });
  ok(res, { lesson: await company.decideRoleLesson(req.params.id, decision, str(req.body?.text) || undefined) });
}));
app.post("/api/rebalance", route(async (_req, res) => ok(res, { proposal: await company.proposeRebalance() })));
app.post("/api/rebalance/:id/apply", route(async (req, res) => {
  // Whole, non-negative numbers only, each once: NaN or a repeat from a hand-made request must not reach the proposal.
  const indexes = Array.isArray(req.body?.indexes) ? [...new Set<number>(req.body.indexes.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0))] : undefined;
  ok(res, await company.applyRebalance(req.params.id, indexes));
}));
app.post("/api/rebalance/dismiss", route(async (_req, res) => ok(res, company.dismissRebalance())));

app.get("/api/agy-quota", (_req, res) => res.json(company.agyQuotaSnapshot()));
app.post("/api/agy-quota/decision", route(async (req, res) => ok(res, await company.decideAgyQuota(str(req.body?.choice) ?? ""))));
app.post("/api/control/pause", route(async (_req, res) => ok(res, await company.pause())));
app.post("/api/control/resume", route(async (_req, res) => (unblockAgy(), ok(res, await company.resume()))));
app.post("/api/control/stop", route(async (_req, res) => ok(res, await company.stop())));

/** Opens the macOS folder dialog on the machine running the dashboard and returns the chosen path ("" when cancelled). */
app.post("/api/pick-folder", route(async (_req, res) => {
  if (process.platform !== "darwin") throw new UserError("Cửa sổ chọn thư mục chỉ có trên macOS — hãy gõ đường dẫn.");
  const script = 'POSIX path of (choose folder with prompt "Chọn thư mục dự án (nên là thư mục riêng)")';
  const picked = await new Promise<string>((resolve, reject) => {
    execFile("osascript", ["-e", script], { timeout: 10 * 60_000 }, (err, stdout, stderr) => {
      if (err) return /-128|User canceled/i.test(stderr + err.message) ? resolve("") : reject(new UserError(`Không mở được cửa sổ chọn thư mục: ${stderr.trim().slice(0, 200) || err.message}`));
      resolve(stdout.trim());
    });
  });
  ok(res, { path: picked.replace(/\/+$/, "") });
}));

app.post("/api/run-all", route(async (req, res) => {
  const goal = (str(req.body?.goal) ?? "").trim();
  if (!goal) return res.status(400).json({ error: "Thiếu mục tiêu." });
  const plan = await company.startPlan(goal, str(req.body?.projectDir), {
    autoApprove: req.body?.autoApprove === true,
    skipClaudeReviewWhenGreen: req.body?.skipClaudeReviewWhenGreen === true,
    githubRepo: req.body?.githubRepo === true,
    githubExisting: str(req.body?.githubExisting),
  });
  ok(res, { planId: plan.id });
}));
/** { dir?, verifyCommands? } from a request body — commands as a list or as one command per line. */
function planProject(body: any): {
  dir?: string;
  verifyCommands?: string[];
  taskCommands?: Record<string, string[]>;
  handoffOn?: "done" | "checkpoint_final";
  autoApprove?: boolean;
  skipClaudeReviewWhenGreen?: boolean;
  githubRepo?: boolean;
  githubExisting?: string;
} {
  const dir = str(body?.projectDir);
  const raw = body?.verifyCommands;
  const verifyCommands = Array.isArray(raw)
    ? raw.filter((c: unknown): c is string => typeof c === "string")
    : typeof raw === "string"
      ? raw.split("\n")
      : undefined;
  let taskCommands: Record<string, string[]> | undefined;
  if (body?.taskCommands && typeof body.taskCommands === "object") {
    taskCommands = {};
    for (const [id, v] of Object.entries(body.taskCommands as Record<string, unknown>)) {
      if (typeof v === "string") taskCommands[id] = v.split("\n");
      else if (Array.isArray(v)) taskCommands[id] = v.filter((c): c is string => typeof c === "string");
    }
  }
  const handoff = str(body?.handoffOn);
  const handoffOn = handoff === "done" || handoff === "checkpoint_final" ? handoff : undefined;
  const autoApprove = typeof body?.autoApprove === "boolean" ? body.autoApprove : undefined;
  const skipClaudeReviewWhenGreen = typeof body?.skipClaudeReviewWhenGreen === "boolean" ? body.skipClaudeReviewWhenGreen : undefined;
  const githubRepo = typeof body?.githubRepo === "boolean" ? body.githubRepo : undefined;
  const githubExisting = typeof body?.githubExisting === "string" ? body.githubExisting : undefined;
  return { dir, verifyCommands, taskCommands, handoffOn, autoApprove, skipClaudeReviewWhenGreen, githubRepo, githubExisting };
}
app.post("/api/plan/:id/project", route(async (req, res) => ok(res, await company.updatePlanProject(req.params.id, planProject(req.body)))));
app.post("/api/plan/:id/decision", route(async (req, res) =>
  ok(res, await company.decidePlan(req.params.id, Boolean(req.body?.approved), str(req.body?.feedback), planProject(req.body), { allowMissingInputs: req.body?.allowMissingInputs === true, allowDirtyTree: req.body?.allowDirtyTree === true })),
));
app.post("/api/plan/:id/retry", route(async (req, res) => (unblockAgy(), ok(res, await company.retryPlan(req.params.id)))));
app.post("/api/plan/:id/budget", route(async (req, res) => ok(res, await company.setPlanBudget(req.params.id, Number(req.body?.limit)))));
// ---------- "Xu hướng" tab (the Trend Radar tool, a project of its own) ----------
app.get("/api/trends", (_req, res) => res.json(trends ? trends.snapshot() : null));
const needTrends = () => {
  if (!trends) throw new UserError("Chưa cấu hình TRENDRADAR_DIR trong .env.");
  return trends;
};
app.post("/api/trends/run", route(async (_req, res) => ok(res, { run: needTrends().startRun("manual") })));
app.post("/api/trends/stop", route(async (_req, res) => ok(res, needTrends().stopRun())));
app.post("/api/trends/check", route(async (_req, res) => ok(res, { check: await needTrends().check() })));
// ---------- "FbPredict" tab (the FootPredict Maxwell tool, a project of its own) ----------
app.get("/api/fbpredict", (_req, res) => res.json(fbPredict ? fbPredict.snapshot() : null));
const needFb = () => {
  if (!fbPredict) throw new UserError("Chưa cấu hình FBPREDICT_DIR trong .env.");
  return fbPredict;
};
app.post("/api/fbpredict/run", route(async (req, res) => ok(res, { run: needFb().startRun("manual", req.body?.kind === "backtest" ? "backtest" : "daily") })));
app.post("/api/fbpredict/stop", route(async (_req, res) => ok(res, needFb().stopRun())));
app.post("/api/fbpredict/check", route(async (_req, res) => ok(res, { check: await needFb().check() })));
app.post("/api/fbpredict/quotes", route(async (req, res) =>
  ok(res, { quote: await needFb().addQuote({ matchId: str(req.body?.matchId) ?? "", market: str(req.body?.market) ?? "", period: str(req.body?.period) ?? "", line: Number(req.body?.line), prices: req.body?.prices && typeof req.body.prices === "object" ? req.body.prices : {}, book: str(req.body?.book) }) }),
));
app.post("/api/fbpredict/quotes/void", route(async (req, res) => ok(res, await needFb().voidQuote(str(req.body?.id) ?? ""))));
// ---------- Auto Content SEO tab (an existing project, run as-is) ----------
app.get("/api/contentseo", (_req, res) => res.json(contentSeo ? contentSeo.snapshot() : null));
const needContentSeo = () => {
  if (!contentSeo) throw new UserError("Chưa cấu hình CONTENTSEO_DIR trong .env.");
  return contentSeo;
};
app.post("/api/contentseo/run", route(async (req, res) => ok(res, await needContentSeo().startRun({ domain: str(req.body?.domain), keyword: str(req.body?.keyword), links: req.body?.links }))));
app.post("/api/contentseo/run/stop", route(async (_req, res) => ok(res, needContentSeo().stopRun())));
app.post("/api/contentseo/bot/start", route(async (_req, res) => ok(res, needContentSeo().startBot())));
app.post("/api/contentseo/bot/stop", route(async (_req, res) => ok(res, needContentSeo().stopBot())));
app.post("/api/contentseo/check", route(async (_req, res) => ok(res, await needContentSeo().check())));

// What waits for you on each page, for the counts on the page switcher.
app.get("/api/nav-badges", route(async (_req, res) => {
  const t = await company.telemetry();
  res.json({ company: t.waitingAll, video: video.waitingCount(), seo: 0, trends: trends ? trends.attentionCount() : 0, fbpredict: fbPredict ? fbPredict.attentionCount() : 0 });
}));

// ---------- Auto Video tab ----------
app.get("/api/video", (_req, res) => res.json(video.snapshot()));
app.get("/api/video/voices", route(async (_req, res) => res.json(await video.voices())));
app.get("/api/video/music", route(async (_req, res) => res.json(await video.musicTracks())));
app.get("/api/video/styles", route(async (_req, res) => res.json(await video.filmStyles())));
app.get("/api/video/file/:kind/:id/:name", (req, res) => {
  const kind = req.params.kind === "series" ? "series" : "job";
  const file = video.filePath(kind, req.params.id, req.params.name);
  if (!file) return res.status(404).end();
  res.sendFile(file, (err) => err && !res.headersSent && res.status(404).end());
});
app.get("/api/video/lumreels/templates", route(async (_req, res) => res.json(await video.lumreelsTemplates())));
app.get("/api/video/lumreels/thumb/:id", route(async (req, res) => {
  const r = await video.lumreelsThumb(req.params.id);
  if (!r.ok) return res.status(404).end();
  res.type(r.headers.get("content-type") ?? "image/webp").setHeader("Cache-Control", "max-age=86400");
  res.send(Buffer.from(await r.arrayBuffer()));
}));
app.post("/api/video/voices", express.raw({ type: () => true, limit: "20mb" }), route(async (req, res) => {
  ok(res, await video.addVoice(String(req.query.name ?? ""), req.body as Buffer, String(req.query.ext ?? "").toLowerCase(), String(req.query.lang ?? "")));
}));
// A photograph the owner attaches to a styled film; it waits in a scratch folder until the film is created.
app.post("/api/video/photos", express.raw({ type: () => true, limit: "9mb" }), route(async (req, res) => {
  ok(res, await video.addPhotoUpload(req.body as Buffer, String(req.query.ext ?? "")));
}));
app.post("/api/video/jobs/:id/photos", route(async (req, res) => ok(res, await video.addOwnPhotos(String(req.params.id), req.body?.photos, typeof req.body?.note === "string" ? req.body.note : undefined))));
app.get("/api/video/jobs/:id/own/:file", route(async (req, res) => {
  const p = video.ownFilePath(String(req.params.id), String(req.params.file));
  if (!p) throw new UserError("Không có ảnh này.");
  res.sendFile(p);
}));

// A reference video for "make it feel like this one" (rea-video breaks it down when the job starts).
app.post(
  "/api/video/refs",
  route(async (req, res) => {
    const ext = String(req.query.ext ?? "");
    const cleanExt = ext.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!ALLOWED_REF_EXTS.has(cleanExt)) throw new UserError("Video mẫu phải là mp4, mov, webm, m4v hoặc mkv.");
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_REF_UPLOAD_BYTES) {
      return res.status(413).json({ error: "File video mẫu vượt quá giới hạn 400 MB." });
    }
    const tmp = path.join(os.tmpdir(), `ref-upload-${randomBytes(8).toString("hex")}.tmp`);
    const hash = createHash("sha1");
    let total = 0;
    let oversized = false;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        total += chunk.length;
        if (total > MAX_REF_UPLOAD_BYTES) {
          oversized = true;
          cb(new Error("LIMIT_EXCEEDED"));
          return;
        }
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(req, meter, createWriteStream(tmp, { flags: "wx" }));
      const digest = hash.digest("hex");
      const svc = video as VideoService & {
        addReferenceFromFile?: (tmpFile: string, ext: string, hashHex?: string) => Promise<{ id: string }>;
      };
      const result = svc.addReferenceFromFile
        ? await svc.addReferenceFromFile(tmp, ext, digest)
        : await video.addReference(await readFile(tmp), ext);
      ok(res, result);
    } catch (err) {
      if (oversized) return res.status(413).json({ error: "File video mẫu vượt quá giới hạn 400 MB." });
      throw err;
    } finally {
      await unlink(tmp).catch(() => {});
    }
  }),
);
// rea-video's report on a render, with its pictures.
app.get(/^\/api\/video\/jobs\/([\w-]+)\/ai-look\/(.+)$/, (req, res) => {
  let rel: string;
  try {
    rel = decodeURIComponent(req.params[1]);
  } catch {
    return res.status(400).json({ error: "Đường dẫn tệp không hợp lệ." });
  }
  const file = video.aiLookFile(req.params[0], rel);
  if (!file) return res.status(404).end();
  res.setHeader("Content-Security-Policy", "default-src 'self' 'unsafe-inline' data:; script-src 'none'; object-src 'none'; base-uri 'none'");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(file, (err) => err && !res.headersSent && res.status(404).end());
});
app.post("/api/video/voices/remove", route(async (req, res) => ok(res, await video.removeVoice(String(req.body?.name ?? "")))));
app.post("/api/video/voices/fx", route(async (req, res) => ok(res, { fx: await video.setVoiceFx(String(req.body?.name ?? ""), req.body ?? {}) })));
app.get("/api/video/voices/preview", route(async (req, res) => res.sendFile(await video.previewVoice(String(req.query.name ?? ""), String(req.query.lang ?? "")))));
app.get("/api/video/voices/clip", route(async (req, res) => res.sendFile(await video.voiceClip(String(req.query.name ?? "")))));
app.get("/api/video/jobs/:id/script.txt", route(async (req, res) => {
  const { name, text } = video.scriptText(req.params.id);
  res.attachment(name).type("text/plain; charset=utf-8").send(text);
}));
app.get("/api/video/cleanup", route(async (_req, res) => {
  const plan = await video.cleanupPlan();
  const jobs = new Map(video.snapshot().jobs.map((j) => [j.id, j.script?.title ?? j.topic]));
  res.json({ totalBytes: plan.totalBytes, items: plan.items.map((x) => ({ bytes: x.bytes, reason: x.reason, what: path.basename(x.path), title: x.jobId ? jobs.get(x.jobId) ?? x.jobId : "Thư mục không còn video" })) });
}));
app.post("/api/video/cleanup", route(async (_req, res) => ok(res, { freed: await video.cleanup() })));
const lessonsSent = () => ({ script: video.lessons.forPrompt("script").map((l) => l.id), build: video.lessons.forPrompt("build").map((l) => l.id) });
app.get("/api/video/lessons", route(async (_req, res) => res.json({ lessons: video.lessons.list(), sent: lessonsSent() })));
app.post("/api/video/lessons", route(async (req, res) => {
  await video.lessons.add({ stage: req.body?.stage, text: String(req.body?.text ?? ""), status: "accepted", by: "ceo" });
  video.emit("change");
  ok(res);
}));
app.post("/api/video/lessons/:id/:decision", route(async (req, res) => {
  const decision = req.params.decision;
  if (decision !== "accept" && decision !== "dismiss" && decision !== "remove") throw new UserError("Quyết định không hợp lệ.");
  await video.lessons.decide(req.params.id, decision, { text: typeof req.body?.text === "string" ? req.body.text : undefined, stage: req.body?.stage });
  video.emit("change");
  ok(res);
}));
app.post("/api/video/jobs/:id/lessons", route(async (req, res) => ok(res, await video.proposeLessons(req.params.id, { force: true }))));
/** What the "Bản có highlight" block needs besides the cut itself. */
const cutInfo = (id: string) => {
  const cut = highlights.cut(id);
  return { on: Boolean(cuts), published: video.cutSource(id)?.published ?? false, stale: Boolean(cut?.from && cut.from !== video.shareTarget(id)?.output) };
};
app.get("/api/video/jobs/:id/shares", route(async (req, res) => {
  res.json({ configured: shareOn, links: shareLinks.list(req.params.id).map((l) => ({ ...l, url: shareOn ? `${SHARE_URL}/v/${l.token}` : undefined })), highlights: { on: highlights.on, state: highlights.state(req.params.id) ?? null }, cut: cutInfo(req.params.id) });
}));
app.post("/api/video/jobs/:id/shares", route(async (req, res) => {
  if (!shareOn) throw new UserError("Chưa bật chia sẻ: đặt VIDEO_SHARE_PORT và VIDEO_SHARE_PUBLIC_URL trong .env, khởi động lại dashboard, rồi bật Tailscale Funnel (docs/operations.md).");
  const link = await shareLinks.create(req.params.id, req.body?.days === undefined ? SHARE_DEFAULT_DAYS : Number(req.body.days));
  if (highlights.on) void highlights.refresh(req.params.id).catch(() => undefined);
  res.json({ link, url: `${SHARE_URL}/v/${link.token}` });
}));
app.post("/api/video/jobs/:id/highlights/refresh", route(async (req, res) => res.json({ state: await highlights.refresh(req.params.id, true) })));
app.post("/api/video/jobs/:id/highlights/attach", route(async (req, res) => {
  const got = await highlights.attach(req.params.id, String(req.body?.url ?? ""), req.body?.confirmed === true);
  res.json("needsConfirm" in got ? got : { state: got });
}));
app.post("/api/video/jobs/:id/highlights/remove", route(async (req, res) => res.json({ state: await highlights.remove(req.params.id, String(req.body?.videoId ?? "")) })));
app.post("/api/video/jobs/:id/highlights/cut/use", route(async (req, res) => {
  const use = req.body?.use;
  if (use !== "share" && use !== "all") throw new UserError("use phải là share hoặc all.");
  const cut = highlights.cut(req.params.id);
  const info = cutInfo(req.params.id);
  if (!cut || cut.status !== "ready" || !cut.file) throw new UserError("Chưa có bản có highlight để dùng.");
  if (info.stale) throw new UserError("Phim đã dựng lại sau khi làm bản có highlight: bấm Làm lại.");
  if (use === "all" && info.published) throw new UserError("Video đã đăng: bản có highlight chỉ dùng được cho trang chia sẻ.");
  await highlights.setCut(req.params.id, { ...cut, useFor: use });
  res.json({ cut: highlights.cut(req.params.id), info: cutInfo(req.params.id) });
}));
app.post("/api/video/jobs/:id/highlights/cut/unuse", route(async (req, res) => {
  const cut = highlights.cut(req.params.id);
  if (cut) {
    const { useFor: _useFor, ...rest } = cut;
    await highlights.setCut(req.params.id, rest);
  }
  res.json({ cut: highlights.cut(req.params.id), info: cutInfo(req.params.id) });
}));
app.post("/api/video/jobs/:id/highlights/cut/dismiss", route(async (req, res) => {
  const cut = highlights.cut(req.params.id);
  if (!cut) throw new UserError("Chưa có bản có highlight.");
  const { useFor: _useFor, ...rest } = cut;
  await highlights.setCut(req.params.id, { ...rest, status: "dismissed", at: new Date().toISOString() });
  res.json({ cut: highlights.cut(req.params.id), info: cutInfo(req.params.id) });
}));
app.post("/api/video/jobs/:id/highlights/cut/redo", route(async (req, res) => {
  if (!cuts) throw new UserError("Bản có highlight đang tắt: cần yt-dlp, Lemo-Opuscar, Claude CLI, agy, khoá YOUTUBE_API_KEY và API_FOOTBALL_KEY, và VIDEO_HIGHLIGHT_CUT khác 0 (docs/operations.md).");
  if (!highlights.state(req.params.id)?.items.length) throw new UserError("Video này chưa có highlight để cắt: tìm hoặc dán link highlight trước.");
  if (cuts.busy(req.params.id)) throw new UserError("Đang làm bản có highlight cho video này.");
  unblockAgy();
  cuts.request(req.params.id, true);
  res.json({ ok: true });
}));
app.post("/api/video/shares/:token/revoke", route(async (req, res) => {
  await shareLinks.revoke(req.params.token);
  res.json({ ok: true });
}));
app.get("/api/video/jobs/:id/detail", route(async (req, res) => res.json(video.jobDetail(req.params.id))));
app.get("/api/video/jobs/:id/subtitles.srt", route(async (req, res) => {
  const f = await video.subtitlesFile(req.params.id);
  res.download(f.path, f.name);
}));
app.get("/api/video/jobs/:id/post.txt", route(async (req, res) => {
  const { name, text } = await video.postText(req.params.id);
  res.attachment(name).type("text/plain; charset=utf-8").send(text);
}));
app.get("/api/video/jobs/:id/narration.wav", route(async (req, res) => {
  const f = await video.narrationFile(req.params.id);
  res.download(f.path, f.name);
}));
app.post("/api/video/explainer", route(async (req, res) => ok(res, { job: await video.createExplainer(req.body ?? {}) })));
app.post("/api/video/series", route(async (req, res) => ok(res, { series: await video.createSeries(req.body ?? {}) })));
app.post("/api/video/series/:id", route(async (req, res) => ok(res, { series: await video.updateSeries(req.params.id, req.body ?? {}) })));
app.post("/api/video/series/:id/portraits", route(async (req, res) => ok(res, { series: await video.makePortraits(req.params.id) })));
app.post("/api/video/series/:id/episode", route(async (req, res) => ok(res, { job: await video.createEpisode(req.params.id, req.body ?? {}) })));
app.post("/api/video/jobs/:id/script", route(async (req, res) => ok(res, await video.decideScript(req.params.id, String(req.body?.action), str(req.body?.feedback)))));
app.post("/api/video/jobs/:id/style", route(async (req, res) => ok(res, await video.setFilmStyle(req.params.id, String(req.body?.style ?? "")))));
app.post("/api/video/jobs/:id/images", route(async (req, res) => ok(res, await video.decideImages(req.params.id, String(req.body?.action), req.body?.redo))));
app.post("/api/video/jobs/:id/ai-fix/analyze", route(async (req, res) => ok(res, await video.analyzeAiLook(req.params.id))));
app.post("/api/video/jobs/:id/ai-fix/apply", route(async (req, res) => ok(res, await video.applyAiFix(req.params.id, req.body?.items))));
app.post("/api/video/jobs/:id/final", route(async (req, res) => ok(res, await video.decideFinal(req.params.id, String(req.body?.action), str(req.body?.feedback)))));
app.post("/api/video/jobs/:id/publish", route(async (req, res) =>
  ok(res, await video.publish(req.params.id, { youtube: req.body?.youtube === true, facebook: req.body?.facebook === true, privacy: str(req.body?.privacy), publishAt: str(req.body?.publishAt) })),
));
app.post("/api/video/jobs/:id/retry", route(async (req, res) => (unblockAgy(), ok(res, await video.retry(req.params.id, req.body?.scene === undefined ? undefined : Number(req.body.scene), str(req.body?.from))))));
app.post("/api/video/jobs/:id/pause", route(async (req, res) => ok(res, await video.pause(req.params.id))));
app.post("/api/video/jobs/:id/resume", route(async (req, res) => (unblockAgy(), ok(res, await video.resume(req.params.id)))));
app.post("/api/video/jobs/:id/music", route(async (req, res) => ok(res, await video.setMusicMood(req.params.id, String(req.body?.mood ?? "")))));
app.post("/api/video/jobs/:id/followup", route(async (req, res) => ok(res, { job: await video.createFollowUp(req.params.id, Number(req.body?.index)) })));
app.post("/api/video/jobs/:id/seo", route(async (req, res) => ok(res, await video.updateSeo(req.params.id, req.body ?? {}))));
app.post("/api/video/jobs/:id/stop", route(async (req, res) => ok(res, await video.stop(req.params.id))));
app.post("/api/video/jobs/:id/remove", route(async (req, res) => ok(res, await video.remove(req.params.id))));
app.post("/api/video/jobs/:id/stats", route(async (req, res) => ok(res, await video.refreshStats(req.params.id))));
app.post("/api/video/stats", route(async (_req, res) => ok(res, await video.refreshAllStats())));

// Manual housekeeping: temp files, shadow workspaces unused for N days (?days=), compressed old call logs.
app.post("/api/maintenance/cleanup", route(async (req, res) => {
  const days = req.body?.shadowDays === undefined ? undefined : Number(req.body.shadowDays);
  if (days !== undefined && !(Number.isFinite(days) && days >= 0)) return res.status(400).json({ error: "shadowDays phải là số ngày không âm" });
  ok(res, { report: await company.cleanup({ shadowDays: days }) });
}));

app.post("/api/reset", route(async (_req, res) => ok(res, await company.reset())));

app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  if (isUserError(err)) return void res.status(400).json({ error: err.message });
  // Body-parser failures carry their own status: a bad JSON body is the caller's mistake, not a server fault.
  if (err.type === "entity.too.large" || err.status === 413) return void res.status(413).json({ error: "Nội dung gửi lên quá lớn." });
  if (err.type === "entity.parse.failed" || err.status === 400) return void res.status(400).json({ error: "JSON gửi lên không hợp lệ." });
  console.error(err);
  res.status(500).json({ error: "Lỗi nội bộ của máy chủ. Chi tiết nằm trong log." });
});

await company.init();
await contentSeo?.init();
await trends?.init();
await fbPredict?.init();
await video.init();
await shareLinks.init();
await highlights.init();
const server = app.listen(PORT, HOST, () => {
  console.log(`AI Company dashboard: http://${isLoopback(HOST) ? "localhost" : HOST}:${PORT}${AUTH_ENABLED ? " (login required)" : ""}`);
});
// Own port, loopback only (Tailscale Funnel points here): nothing of the dashboard is reachable through it.
const shareServer = shareOn
  ? createShareApp({ links: shareLinks, filePath: (id, name) => video.filePath("job", id, name), publicUrl: SHARE_URL, highlights: (jobId) => highlights.shown(jobId) }).listen(SHARE_PORT, "127.0.0.1", () => console.log(`Video share server: http://127.0.0.1:${SHARE_PORT} → ${SHARE_URL}`))
  : undefined;

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await companyPhone?.flush?.().catch(() => {});
  await phone?.flush?.().catch(() => {});
  server.close();
  shareServer?.close();
  highlights.close();
  cuts?.close();
  for (const c of clients.keys()) {
    try {
      c.end();
    } catch {
      // Ignore already-closed SSE connections.
    }
  }
  clients.clear();
  contentSeo?.close();
  trends?.close();
  fbPredict?.close();
  // A close that hangs must not keep the process alive for ever; the work still running is lost either way.
  await Promise.race([Promise.allSettled([video.close(), company.close()]), new Promise((r) => setTimeout(r, 10_000))]);
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
