import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const data = JSON.parse(readFileSync("src/dashboard/public/github-sources.json", "utf8")) as {
  repos: { name: string; url: string; area: string; process: string; purpose: string; files: string[]; fork: string; ideas?: string[] }[];
  rejected: { name: string; reason: string }[];
};
const doc = readFileSync("docs/external-repos.md", "utf8") + readFileSync("README.md", "utf8") + readFileSync("src/integrations/video/english_tts_worker.py", "utf8") + readFileSync("src/integrations/video/imagefix_worker.py", "utf8");

describe("GitHub sources page data", () => {
  it("lists each repo once, with what the page shows", () => {
    expect(new Set(data.repos.map((r) => r.url)).size).toBe(data.repos.length);
    for (const r of data.repos) {
      expect(r.url).toBe(`https://github.com/${r.name}`);
      expect(r.area && r.process && r.purpose).toBeTruthy();
      expect(r.files.length).toBeGreaterThan(0);
    }
  });
  it("points at code that exists and at repos the docs mention", () => {
    for (const r of data.repos) {
      for (const f of r.files) expect(existsSync(f), `${r.name}: ${f}`).toBe(true);
      expect(doc.toLowerCase(), r.name).toContain(r.name.toLowerCase());
    }
  });
  it("names the ideas taken from repos that are not installed", () => {
    const idea = data.repos.filter((r) => r.process === "Lấy ý (không cài)");
    expect(idea.length).toBeGreaterThanOrEqual(6);
    for (const r of idea) expect(r.ideas?.length, r.name).toBeGreaterThan(0);
  });
  it("gives a reason for every rejected source", () => {
    expect(data.rejected.length).toBeGreaterThan(0);
    for (const x of data.rejected) expect(x.reason).toBeTruthy();
  });
});
