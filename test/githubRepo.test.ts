import { describe, expect, it } from "vitest";
import { parseGithubRepo } from "../src/verify/gitProject.js";

describe("parseGithubRepo", () => {
  it("accepts owner/name, https and ssh forms", () => {
    expect(parseGithubRepo("octo/cat")).toBe("octo/cat");
    expect(parseGithubRepo(" https://github.com/octo/cat.git ")).toBe("octo/cat");
    expect(parseGithubRepo("https://github.com/octo/cat/")).toBe("octo/cat");
    expect(parseGithubRepo("git@github.com:octo/cat.git")).toBe("octo/cat");
  });
  it("rejects other hosts and junk", () => {
    expect(parseGithubRepo("https://gitlab.com/octo/cat")).toBeUndefined();
    expect(parseGithubRepo("octo")).toBeUndefined();
    expect(parseGithubRepo("a/b; rm -rf /")).toBeUndefined();
  });
});
