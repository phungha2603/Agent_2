import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chromeEndpoint, webModeOf } from "../src/integrations/video/geminiWeb.js";

describe("webModeOf", () => {
  it("maps an Antigravity model id to the web picker's mode and thinking level", () => {
    expect(webModeOf("gemini-4-neon-medium")).toEqual({ mode: "4 Neon", family: "Neon", level: ["Trung bình", "Medium"] });
    expect(webModeOf("gemini-4-carbon-high").level).toEqual(["Cao", "High"]);
  });

  it("refuses a model the picker does not offer", () => {
    expect(() => webModeOf("gemini-3.5-flash-lite")).toThrow(/không phải model/);
    expect(() => webModeOf("gemini-4-neon-xhigh")).toThrow();
  });
});

describe("chromeEndpoint", () => {
  it("reads the port and browser path Chrome writes when remote debugging is on", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "chrome-port-"));
    const file = path.join(dir, "DevToolsActivePort");
    await writeFile(file, "9222\n/devtools/browser/5f5b6853-aa45\n");
    expect(await chromeEndpoint(file)).toBe("ws://127.0.0.1:9222/devtools/browser/5f5b6853-aa45");
  });

  it("stops the drawer (DrawerUnavailable) when debugging is off or the file is malformed", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "chrome-port-"));
    await expect(chromeEndpoint(path.join(dir, "missing"))).rejects.toMatchObject({ name: "DrawerUnavailable", message: expect.stringContaining("chrome://inspect") });
    const bad = path.join(dir, "DevToolsActivePort");
    await writeFile(bad, "not-a-port\n");
    await expect(chromeEndpoint(bad)).rejects.toMatchObject({ name: "DrawerUnavailable" });
  });
});
