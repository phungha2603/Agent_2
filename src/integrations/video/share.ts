import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import express from "express";
import { UserError } from "../../orchestrator/scheduler.js";
import { writeFileAtomic } from "../../store/atomicWrite.js";
import type { HighlightItem } from "./highlights.js";
import type { VideoFormat, VideoStage } from "./types.js";

export interface ShareLink {
  token: string;
  jobId: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt?: string;
}
/** What the share page needs of a job; from VideoService.shareTarget. */
export interface ShareTarget {
  stage: VideoStage;
  output?: string;
  thumbnail?: string;
  title: string;
  description: string;
  format: VideoFormat;
}
export const SHARE_DAYS = [1, 7, 30, 0] as const; // 0 = never expires
export const SHARE_DEFAULT_DAYS = 7;

/** The public base URL of the share server: "" unless it is https://, without a trailing slash. */
export function shareUrl(value: string | undefined): string {
  const v = value?.trim();
  if (!v) return "";
  try {
    const u = new URL(v);
    if (u.protocol === "https:") return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    /* falls through to the warning */
  }
  console.warn("VIDEO_SHARE_PUBLIC_URL phải là địa chỉ https:// hợp lệ; chia sẻ video đang tắt.");
  return "";
}

const DAY_MS = 86_400_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
const shareable = (stage: VideoStage): boolean => stage === "approved" || stage === "published";

export class ShareLinks {
  private links: ShareLink[] = [];
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly target: (jobId: string) => ShareTarget | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /** Reads the file if present; drops links expired or revoked more than 30 days ago. */
  async init(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.file, "utf8")) as { links?: ShareLink[] };
      const cutoff = this.now() - 30 * DAY_MS;
      this.links = (data.links ?? []).filter((l) => {
        const gone = l.revokedAt ?? l.expiresAt;
        return !gone || Date.parse(gone) >= cutoff;
      });
    } catch {
      this.links = [];
    }
  }

  private save(): Promise<void> {
    const run = this.chain.then(() => writeFileAtomic(this.file, JSON.stringify({ links: this.links }, null, 2)));
    this.chain = run.catch(() => undefined);
    return run;
  }

  async create(jobId: string, days: number): Promise<ShareLink> {
    if (!(SHARE_DAYS as readonly number[]).includes(days)) throw new UserError("Hạn link chỉ được 1, 7, 30 ngày hoặc không hạn.");
    const target = this.target(jobId);
    if (!target) throw new UserError("Không tìm thấy video.");
    if (!shareable(target.stage)) throw new UserError("Chỉ chia sẻ được video đã duyệt hoặc đã đăng.");
    if (!target.output) throw new UserError("Video chưa có bản dựng.");
    const now = this.now();
    const link: ShareLink = {
      token: randomBytes(16).toString("base64url"),
      jobId,
      createdAt: new Date(now).toISOString(),
      expiresAt: days === 0 ? null : new Date(now + days * DAY_MS).toISOString(),
    };
    this.links.push(link);
    await this.save();
    return link;
  }

  private stateOf(l: ShareLink): "active" | "expired" | "revoked" {
    if (l.revokedAt) return "revoked";
    return l.expiresAt !== null && this.now() > Date.parse(l.expiresAt) ? "expired" : "active";
  }

  /** Newest first. */
  list(jobId: string): (ShareLink & { state: "active" | "expired" | "revoked" })[] {
    return this.links
      .filter((l) => l.jobId === jobId)
      .map((l) => ({ ...l, state: this.stateOf(l) }))
      .reverse();
  }

  async revoke(token: string): Promise<void> {
    const link = this.links.find((l) => l.token === token);
    if (!link) throw new UserError("Không tìm thấy đường dẫn.");
    link.revokedAt ??= new Date(this.now()).toISOString();
    await this.save();
  }

  /** Jobs with at least one live link whose video can still be shared. */
  activeJobIds(): string[] {
    const ids = new Set<string>();
    for (const l of this.links) {
      if (ids.has(l.jobId) || this.stateOf(l) !== "active") continue;
      const t = this.target(l.jobId);
      if (t && shareable(t.stage) && t.output) ids.add(l.jobId);
    }
    return [...ids];
  }

  resolve(token: string): { link: ShareLink; target: ShareTarget } | "expired" | undefined {
    if (!TOKEN_RE.test(token)) return undefined;
    const link = this.links.find((l) => l.token === token);
    if (!link || link.revokedAt) return undefined;
    const target = this.target(link.jobId);
    if (!target || !shareable(target.stage) || !target.output) return undefined;
    return this.stateOf(link) === "expired" ? "expired" : { link, target };
  }
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SIZE: Record<VideoFormat, [number, number]> = { short: [1080, 1920], square: [1080, 1080], long: [1920, 1080] };

function expiryLine(link: ShareLink): string {
  if (link.expiresAt === null) return "Đường dẫn không có hạn";
  const when = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric", hour12: false }).format(new Date(link.expiresAt));
  return `Đường dẫn hết hạn lúc ${when}`;
}

const VIDEO_ID = /^[\w-]{11}$/;
const hasFrame = (items: HighlightItem[] = []): boolean => items.some((i) => i.mode === "embed" && VIDEO_ID.test(i.videoId));

function highlightSection(items: HighlightItem[] = []): string {
  const rows = items
    .filter((i) => VIDEO_ID.test(i.videoId))
    .map((i) =>
      i.mode === "embed"
        ? `<iframe src="https://www.youtube-nocookie.com/embed/${i.videoId}" title="${esc(i.title)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>\n<p>${esc(i.title)} · Kênh ${esc(i.channelTitle)}</p>`
        : `<p><a href="https://www.youtube.com/watch?v=${i.videoId}" target="_blank" rel="noopener noreferrer">Xem highlight trên YouTube</a> · Kênh ${esc(i.channelTitle)}</p>`,
    );
  return rows.length ? `<section class="hl">\n<h2>Xem pha bóng</h2>\n${rows.join("\n")}\n</section>\n` : "";
}

export function sharePage(o: { token: string; publicUrl: string; link: ShareLink; target: ShareTarget; highlights?: HighlightItem[] }): string {
  const { token, publicUrl, link, target } = o;
  const base = `${publicUrl}/v/${token}`;
  const [w, h] = SIZE[target.format] ?? SIZE.short;
  const title = esc(target.title);
  const poster = target.thumbnail ? ` poster="/v/${token}/poster"` : "";
  const meta = [
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${esc(target.description.slice(0, 200))}">`,
    `<meta property="og:type" content="video.other">`,
    ...(target.thumbnail ? [`<meta property="og:image" content="${base}/poster">`, `<meta name="twitter:card" content="summary_large_image">`] : []),
    `<meta property="og:video" content="${base}/video.mp4">`,
    `<meta property="og:video:type" content="video/mp4">`,
    `<meta property="og:video:width" content="${w}">`,
    `<meta property="og:video:height" content="${h}">`,
  ].join("\n");
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
${meta}
<style>
body{margin:0;min-height:100vh;background:#111;color:#eee;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}
video{max-width:100%;max-height:80svh;background:#000}
h1{font-size:18px;margin:16px 0 4px;text-align:center}
p{font-size:13px;color:#aaa;margin:0}
.hl{width:100%;max-width:560px;margin-top:24px}
.hl h2{font-size:15px;margin:0 0 8px}
.hl iframe{display:block;width:100%;aspect-ratio:16/9;border:0;background:#000}
.hl p{margin:6px 0 16px}
.hl a{color:#eee}
</style>
</head>
<body>
<video controls playsinline preload="metadata" src="/v/${token}/video.mp4"${poster}></video>
<h1>${title}</h1>
<p>${esc(expiryLine(link))}</p>
${highlightSection(o.highlights)}</body>
</html>`;
}

const PAGE_CSP = "default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const FRAME_CSP = `${PAGE_CSP}; frame-src https://www.youtube-nocookie.com`;

function plainPage(message: string): string {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(message)}</title><style>body{background:#111;color:#eee;font:16px sans-serif;padding:32px;text-align:center}</style></head><body><p>${esc(message)}</p></body></html>`;
}

function hostnameOf(value: string): string {
  const h = value.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

/** The only routes that face the internet: nothing of the dashboard is mounted here. */
export function createShareApp(o: { links: ShareLinks; filePath: (jobId: string, name: string) => string | undefined; publicUrl: string; highlights?: (jobId: string) => HighlightItem[] }): express.Express {
  const app = express();
  app.disable("x-powered-by");
  let publicHost = "";
  try {
    publicHost = new URL(o.publicUrl).hostname.toLowerCase();
  } catch {
    /* an unusable URL leaves only loopback allowed */
  }
  const allowed = new Set(["127.0.0.1", "localhost", ...(publicHost ? [publicHost] : [])]);
  let warned = false;
  app.use((req, res, next) => {
    const host = hostnameOf(req.headers.host ?? "");
    if (!allowed.has(host)) {
      if (!warned) {
        warned = true;
        console.warn(`Video share server refused Host "${host}"`);
      }
      res.status(403).send("Host không được phép.");
      return;
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow: /\n");
  });
  const html = (res: express.Response, status: number, body: string, csp = PAGE_CSP) => {
    res.status(status).setHeader("Cache-Control", "no-store").setHeader("Content-Security-Policy", csp).type("html").send(body);
  };
  app.get("/v/:token", (req, res) => {
    const got = o.links.resolve(req.params.token);
    if (got === undefined) return html(res, 404, plainPage("Đường dẫn không tồn tại hoặc đã bị thu hồi."));
    if (got === "expired") return html(res, 410, plainPage("Đường dẫn đã hết hạn."));
    const highlights = o.highlights?.(got.link.jobId) ?? [];
    html(res, 200, sharePage({ token: req.params.token, publicUrl: o.publicUrl, link: got.link, target: got.target, highlights }), hasFrame(highlights) ? FRAME_CSP : PAGE_CSP);
  });
  const file = (pick: (t: ShareTarget) => string | undefined, cache: string) => (req: express.Request, res: express.Response) => {
    const got = o.links.resolve(req.params.token);
    if (!got || got === "expired") return void res.status(404).type("text/plain").send("Not found");
    const name = pick(got.target);
    const abs = name ? o.filePath(got.link.jobId, name) : undefined;
    if (!abs) return void res.status(404).type("text/plain").send("Not found");
    res.sendFile(abs, { headers: { "Cache-Control": cache } }, (err) => {
      if (err && !res.headersSent) res.status(404).type("text/plain").send("Not found");
    });
  };
  app.get("/v/:token/video.mp4", file((t) => t.output, "private, max-age=600"));
  app.get("/v/:token/poster", file((t) => t.thumbnail, "private, max-age=600"));
  app.use((_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });
  return app;
}
