import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { writeFileAtomic } from "../src/store/atomicWrite.js";

describe("writeFileAtomic", () => {
  it("writes the full content and leaves no temp file behind", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "atomic-write-test-"));
    const target = path.join(dir, "state.json");

    await writeFileAtomic(target, JSON.stringify({ hello: "world" }));

    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ hello: "world" });
    expect(readdirSync(dir)).toEqual(["state.json"]);
  });

  it("replaces existing content atomically rather than appending or truncating in place", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "atomic-write-test-"));
    const target = path.join(dir, "state.json");

    await writeFileAtomic(target, "a".repeat(1000));
    await writeFileAtomic(target, "short");

    expect(readFileSync(target, "utf8")).toBe("short");
    expect(readdirSync(dir)).toEqual(["state.json"]);
  });
});

describe("writeFileAtomic ordering", () => {
  it("applies concurrent writes to one file in call order and leaves no temp files", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "atomic-order-"));
    const target = path.join(dir, "state.json");
    await Promise.all(Array.from({ length: 20 }, (_, i) => writeFileAtomic(target, JSON.stringify({ n: i }))));
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ n: 19 });
    expect(readdirSync(dir)).toEqual(["state.json"]);
  });

  it("removes its temp file when the rename fails (target is a directory)", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "atomic-fail-"));
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.join(dir, "target"));
    await expect(writeFileAtomic(path.join(dir, "target"), "x")).rejects.toThrow();
    expect(readdirSync(dir)).toEqual(["target"]);
  });
});
