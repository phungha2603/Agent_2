import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/** Compares fixed-length digests, so neither the time taken nor an early length check reveals how long the secret is. */
function safeEqual(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 5 * 60_000;
const MAX_TRACKED_IPS = 1000;

/**
 * HTTP Basic auth for the whole dashboard. Anyone who can reach it can make
 * the agents write code into VERIFY_CWD and run VERIFY_COMMANDS there, so
 * it must never be reachable without a login — this is the in-app layer,
 * on top of (or instead of) an access proxy in front. The browser caches
 * the credentials for the origin, so fetch() and EventSource send them too.
 */
export function basicAuth(user: string, password: string, now: () => number = Date.now) {
  // Wrong credentials per client address; a correct login is never blocked by an old failure count.
  const failures = new Map<string, { count: number; since: number }>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.socket?.remoteAddress ?? "?";
    const [scheme, encoded] = (req.headers.authorization ?? "").split(" ");
    if (scheme === "Basic" && encoded) {
      const decoded = Buffer.from(encoded, "base64").toString("utf8");
      const sep = decoded.indexOf(":");
      // Both compared before combining: no short-circuit that tells a right user name from a wrong one by timing.
      const userOk = safeEqual(sep === -1 ? decoded : decoded.slice(0, sep), user);
      const passOk = safeEqual(sep === -1 ? "" : decoded.slice(sep + 1), password);
      const record = failures.get(ip);
      const blocked = record && now() - record.since < FAILURE_WINDOW_MS && record.count >= MAX_FAILURES;
      if (blocked) {
        res.setHeader("Retry-After", String(Math.ceil((FAILURE_WINDOW_MS - (now() - record.since)) / 1000)));
        res.status(429).send("Quá nhiều lần đăng nhập sai. Thử lại sau vài phút.");
        return;
      }
      if (sep !== -1 && (userOk && passOk)) {
        failures.delete(ip);
        next();
        return;
      }
      const fresh = record && now() - record.since < FAILURE_WINDOW_MS ? record : { count: 0, since: now() };
      fresh.count++;
      failures.set(ip, fresh);
      if (failures.size > MAX_TRACKED_IPS) failures.delete(failures.keys().next().value as string);
    }
    res.setHeader("WWW-Authenticate", 'Basic realm="AI Company", charset="UTF-8"');
    res.status(401).send("Authentication required");
  };
}

export function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function hostnameOf(hostHeader: string): string {
  const h = hostHeader.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

/** Hostnames (no port) the dashboard answers to: loopback plus those of DASHBOARD_PUBLIC_URL / DASHBOARD_ALLOWED_HOSTS. */
export function allowedHostnames(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const out = new Set(["127.0.0.1", "localhost", "[::1]"]);
  const add = (v: string) => {
    try {
      out.add(new URL(v.includes("://") ? v : `http://${v}`).hostname.toLowerCase().replace(/^(?!\[)(.*:.*)$/, "[$1]"));
    } catch {
      /* ignore a malformed entry */
    }
  };
  if (env.DASHBOARD_PUBLIC_URL?.trim()) add(env.DASHBOARD_PUBLIC_URL.trim());
  for (const h of (env.DASHBOARD_ALLOWED_HOSTS ?? "").split(",")) if (h.trim()) add(h.trim());
  return out;
}

/**
 * Without a login the only protection is "reachable from this machine", and DNS
 * rebinding defeats it: evil.example resolves to 127.0.0.1 and the browser then
 * sends a matching Origin and Host. Refusing unknown Host headers closes that.
 */
export function hostGuard(allowed: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (allowed.has(hostnameOf(req.headers.host ?? ""))) return next();
    res.status(403).send("Host không được phép.");
  };
}

/** Same-origin check for browser-sent mutating calls; Origin may also be DASHBOARD_PUBLIC_URL behind a proxy. */
export function csrfGuard(extraOrigins: string[] = []) {
  const methods = new Set(["POST", "PUT", "DELETE", "PATCH"]);
  const extra = new Set(extraOrigins.map((o) => o.toLowerCase()));
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!methods.has(req.method)) return next();
    const source = req.headers.origin !== undefined ? req.headers.origin : req.headers.referer;
    if (source === undefined) return next();
    const expectedHost = req.headers.host?.toLowerCase();
    try {
      const url = new URL(source);
      if ((expectedHost && url.host.toLowerCase() === expectedHost) || extra.has(url.origin.toLowerCase())) return next();
    } catch {
      // Malformed Origin/Referer header — reject below.
    }
    res.status(403).json({ error: "Yêu cầu khác nguồn bị chặn." });
  };
}
