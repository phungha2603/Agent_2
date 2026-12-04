import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { basicAuth, isLoopback } from "../src/dashboard/auth.js";

let close: (() => void) | undefined;
afterEach(() => close?.());

async function serve(): Promise<string> {
  const app = express();
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.use(basicAuth("ceo", "s3cret:with:colons"));
  app.get("/api/status", (_req, res) => res.json({ secret: true }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  close = () => server.close();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const header = (user: string, pass: string) => ({ Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` });

describe("basicAuth", () => {
  it("lets the right credentials through, password colons included", async () => {
    const base = await serve();
    const res = await fetch(`${base}/api/status`, { headers: header("ceo", "s3cret:with:colons") });
    expect(res.status).toBe(200);
  });

  it("rejects no credentials, a wrong password and a wrong user, and asks the browser to log in", async () => {
    const base = await serve();
    for (const headers of [{}, header("ceo", "nope"), header("someone", "s3cret:with:colons")]) {
      const res = await fetch(`${base}/api/status`, { headers });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Basic/);
    }
  });

  it("leaves the health check open for uptime monitors", async () => {
    const base = await serve();
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
  });
});

describe("basicAuth rate limit", () => {
  it("answers 429 after 10 wrong logins from one address, and still lets no wrong login through", async () => {
    const base = await serve();
    for (let i = 0; i < 10; i++) expect((await fetch(`${base}/api/status`, { headers: header("ceo", `bad${i}`) })).status).toBe(401);
    const blocked = await fetch(`${base}/api/status`, { headers: header("ceo", "bad-again") });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    // Even the right password waits out the window once blocked: otherwise guessing never stops being possible.
    expect((await fetch(`${base}/api/status`, { headers: header("ceo", "s3cret:with:colons") })).status).toBe(429);
  });

  it("does not count a request with no credentials (the browser's first visit)", async () => {
    const base = await serve();
    for (let i = 0; i < 15; i++) expect((await fetch(`${base}/api/status`)).status).toBe(401);
    expect((await fetch(`${base}/api/status`, { headers: header("ceo", "s3cret:with:colons") })).status).toBe(200);
  });
});

describe("isLoopback", () => {
  it("knows which hosts only this machine can reach", () => {
    expect(["127.0.0.1", "localhost", "::1"].every(isLoopback)).toBe(true);
    expect(["0.0.0.0", "192.168.1.5", "::"].some(isLoopback)).toBe(false);
  });
});

import { allowedHostnames, csrfGuard, hostGuard } from "../src/dashboard/auth.js";

describe("hostGuard (DNS rebinding)", () => {
  async function guarded(publicUrl?: string): Promise<string> {
    const app = express();
    app.use(hostGuard(allowedHostnames({ DASHBOARD_PUBLIC_URL: publicUrl })));
    app.use(csrfGuard(publicUrl ? [new URL(publicUrl).origin] : []));
    app.post("/api/x", (_req, res) => res.json({ ok: true }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    close = () => server.close();
    return `127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  const post = (hostPort: string, headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) => {
      import("node:http").then(({ request }) => {
        const [h, p] = hostPort.split(":");
        const req = request({ host: h, port: Number(p), path: "/api/x", method: "POST", headers }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on("error", reject);
        req.end();
      });
    });

  it("rejects a foreign Host even when Origin matches it", async () => {
    const hp = await guarded();
    expect(await post(hp, { Host: "evil.com:4000", Origin: "http://evil.com:4000" })).toBe(403);
    expect(await post(hp, { Host: hp, Origin: `http://${hp}` })).toBe(200);
  });

  it("accepts the DASHBOARD_PUBLIC_URL host and origin behind a proxy", async () => {
    const hp = await guarded("https://dash.example.ts.net");
    expect(await post(hp, { Host: "dash.example.ts.net", Origin: "https://dash.example.ts.net" })).toBe(200);
  });
});
