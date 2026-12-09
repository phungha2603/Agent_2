import { mkdtemp, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ShareLinks, createShareApp, shareUrl, sharePage, type ShareTarget } from "../src/integrations/video/share.js";

const DAY = 86_400_000;
const target = (over: Partial<ShareTarget> = {}): ShareTarget => ({ stage: "approved", output: "final.mp4", thumbnail: "thumb.png", title: "Tiêu đề", description: "Mô tả", format: "short", ...over });

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "share-"));
  const file = path.join(dir, "shares.json");
  const jobs = new Map<string, ShareTarget>([["j1", target()]]);
  let now = Date.parse("2026-12-09T00:00:00Z");
  const make = () => new ShareLinks(file, (id) => jobs.get(id), () => now);
  const links = make();
  await links.init();
  return { dir, file, jobs, links, make, tick: (ms: number) => (now += ms) };
}

describe("ShareLinks", () => {
  it("creates a 22-character token with the chosen expiry", async () => {
    const { links } = await setup();
    const a = await links.create("j1", 7);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Date.parse(a.expiresAt!) - Date.parse(a.createdAt)).toBe(7 * DAY);
    expect((await links.create("j1", 0)).expiresAt).toBeNull();
    await expect(links.create("j1", 5)).rejects.toThrow(/1, 7, 30/);
  });

  it("refuses a video that is not approved, has no cut, or does not exist", async () => {
    const { links, jobs } = await setup();
    jobs.set("j2", target({ stage: "final_review" }));
    jobs.set("j3", target({ output: undefined }));
    await expect(links.create("j2", 7)).rejects.toThrow(/đã duyệt/);
    await expect(links.create("j3", 7)).rejects.toThrow(/bản dựng/);
    await expect(links.create("nope", 7)).rejects.toThrow(/Không tìm thấy video/);
  });

  it("resolves, expires, revokes and follows the video's stage", async () => {
    const { links, jobs, tick } = await setup();
    const a = await links.create("j1", 7);
    expect(links.resolve(a.token)).toMatchObject({ link: { token: a.token } });
    expect(links.resolve("short")).toBeUndefined();
    jobs.get("j1")!.stage = "final_review";
    expect(links.resolve(a.token)).toBeUndefined();
    jobs.get("j1")!.stage = "published";
    expect(links.resolve(a.token)).toBeDefined();
    jobs.delete("j1");
    expect(links.resolve(a.token)).toBeUndefined();
    jobs.set("j1", target());
    tick(7 * DAY + 1);
    expect(links.resolve(a.token)).toBe("expired");
    const b = await links.create("j1", 7);
    await links.revoke(b.token);
    expect(links.resolve(b.token)).toBeUndefined();
    expect(links.list("j1").map((l) => l.state)).toEqual(["revoked", "expired"]);
    await expect(links.revoke("x".repeat(22))).rejects.toThrow(/Không tìm thấy đường dẫn/);
  });

  it("keeps links across restarts and drops those long gone", async () => {
    const { links, make, tick } = await setup();
    const a = await links.create("j1", 1);
    const b = await links.create("j1", 0);
    expect(links.list("j1")).toHaveLength(2);
    tick(31 * DAY + 2 * DAY);
    const again = make();
    await again.init();
    expect(again.list("j1").map((l) => l.token)).toEqual([b.token]);
    expect(again.list("j1").map((l) => l.token)).not.toContain(a.token);
  });
});

describe("shareUrl", () => {
  it("accepts only https and strips the trailing slash", () => {
    expect(shareUrl("https://m.ts.net:8443/")).toBe("https://m.ts.net:8443");
    expect(shareUrl("http://m.ts.net")).toBe("");
    expect(shareUrl(undefined)).toBe("");
  });
});

describe("sharePage", () => {
  const link = { token: "a".repeat(22), jobId: "j1", createdAt: "2026-12-09T00:00:00Z", expiresAt: null };
  it("escapes the title, and has absolute og URLs and the format's size", () => {
    const html = sharePage({ token: link.token, publicUrl: "https://m.ts.net:8443", link, target: target({ title: "<script>alert(1)</script>" }) });
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain(`og:video" content="https://m.ts.net:8443/v/${link.token}/video.mp4"`);
    expect(html).toContain('og:video:width" content="1080"');
    expect(html).toContain("og:image");
  });
  it("has no og:image without a thumbnail", () => {
    const html = sharePage({ token: link.token, publicUrl: "https://m.ts.net:8443", link, target: target({ thumbnail: undefined }) });
    expect(html).not.toContain("og:image");
    expect(html).not.toContain("poster=");
  });
});

describe("share server", () => {
  it("serves only the share routes, with Range, and refuses other hosts", async () => {
    const { dir, links, jobs, tick } = await setup();
    await writeFile(path.join(dir, "final.mp4"), Buffer.alloc(4096, 7));
    const app = createShareApp({ links, filePath: (id, name) => (jobs.has(id) ? path.join(dir, name) : undefined), publicUrl: "https://m.ts.net:8443" });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const a = await links.create("j1", 7);
      const page = await fetch(`${base}/v/${a.token}`);
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toContain("text/html");
      const part = await fetch(`${base}/v/${a.token}/video.mp4`, { headers: { Range: "bytes=0-99" } });
      expect(part.status).toBe(206);
      expect((await part.arrayBuffer()).byteLength).toBe(100);
      expect((await fetch(`${base}/api/video`)).status).toBe(404);
      expect((await fetch(`${base}/v/${"b".repeat(22)}`)).status).toBe(404);
      const withHost = (host: string) =>
        new Promise<number>((resolve, reject) => {
          const port = (server.address() as AddressInfo).port;
          http.get({ host: "127.0.0.1", port, path: `/v/${a.token}`, headers: { Host: host } }, (res) => (res.resume(), resolve(res.statusCode ?? 0))).on("error", reject);
        });
      expect(await withHost("evil.example")).toBe(403);
      expect(await withHost("m.ts.net:8443")).toBe(200);
      tick(8 * DAY);
      expect((await fetch(`${base}/v/${a.token}`)).status).toBe(410);
    } finally {
      server.close();
    }
  });
});
