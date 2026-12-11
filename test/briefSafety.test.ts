import { describe, it, expect, vi } from "vitest";
import { assertPublicUrl, htmlText, linksIn, parseAudience, parseHook } from "../src/integrations/video/brief.js";

const lookupSpy = vi.hoisted(() =>
  vi.fn(async () => { throw new Error("DNS lookup must not run in tests"); }));
vi.mock("node:dns/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:dns/promises")>()),
  lookup: lookupSpy,
}));

const check = (u: string) => assertPublicUrl(u, false);

describe("assertPublicUrl", () => {
  it.each([
    "ftp://example.com/",
    "file:///etc/passwd",
  ])("rejects non-http protocol %s", async (u) => {
    await expect(check(u)).rejects.toThrow("chỉ hỗ trợ đường dẫn http/https");
  });

  it.each([
    "http://localhost/",
    "http://a.localhost/",
    "http://printer.local/",
    "http://svc.internal/",
    "http://LOCALHOST./",
  ])("rejects internal name %s", async (u) => {
    await expect(check(u)).rejects.toThrow("không cho phép truy cập địa chỉ nội bộ");
  });

  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "100.64.0.1",
    "224.0.0.1",
  ])("rejects private IPv4 %s", async (ip) => {
    await expect(check(`http://${ip}/`)).rejects.toThrow("không cho phép truy cập địa chỉ nội bộ");
  });

  it.each([
    "http://198.18.0.1/",
    "http://198.19.255.255/",
    "http://192.0.0.1/",
    "http://[64:ff9b::7f00:1]/",
    "http://[64:ff9b::a00:1]/",
    "http://[2002:7f00:1::]/",
    "http://[2002:c0a8:101::1]/",
  ])("rejects benchmarking, protocol-assignment and tunnelled internal address %s", async (u) => {
    await expect(check(u)).rejects.toThrow("không cho phép truy cập địa chỉ nội bộ");
  });

  it.each([
    "http://198.17.255.255/",
    "http://198.20.0.1/",
    "http://192.0.1.1/",
    "http://[64:ff9b::808:808]/",
    "http://[2002:808:808::]/",
  ])("accepts a neighbouring public address %s", async (u) => {
    await expect(check(u)).resolves.toBeInstanceOf(URL);
  });

  it.each([
    "http://2130706433/",
    "http://0x7f.1/",
  ])("rejects alternate spelling of 127.0.0.1: %s", async (u) => {
    await expect(check(u)).rejects.toThrow("không cho phép truy cập địa chỉ nội bộ");
  });

  it.each([
    "http://[::1]/",
    "http://[::]/",
    "http://[fc00::1]/",
    "http://[fe80::1]/",
    "http://[ff02::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:10.0.0.1]/",
  ])("rejects private IPv6 %s", async (u) => {
    await expect(check(u)).rejects.toThrow("không cho phép truy cập địa chỉ nội bộ");
  });

  it.each([
    { input: "http://8.8.8.8/", hostname: "8.8.8.8" },
    { input: "http://172.32.0.1/", hostname: "172.32.0.1" },
    { input: "http://100.128.0.1/", hostname: "100.128.0.1" },
    { input: "http://[2001:4860:4860::8888]/", hostname: "[2001:4860:4860::8888]" },
    { input: "https://vnexpress.net/a", hostname: "vnexpress.net" },
  ])("accepts public address $input", async ({ input, hostname }) => {
    const url = await check(input);
    expect(url.hostname).toBe(hostname);
  });

  it("keeps the full href of a public https URL", async () => {
    const url = await check("https://vnexpress.net/a");
    expect(url.href).toBe("https://vnexpress.net/a");
  });

  it("never looks up DNS", () => {
    expect(lookupSpy).not.toHaveBeenCalled();
  });
});

describe("htmlText", () => {
  it.each([
    {
      input: '<script type="text/javascript">alert("x")</script><style>p{color:red}</style><nav><a href="/">Menu</a></nav><p>Hello</p>',
      expected: "Hello",
    },
    {
      input: "<header>Top</header><p>Body</p><footer>Bottom</footer>",
      expected: "Body",
    },
    {
      input: "one<br>two<br/>three<br />four</p>five",
      expected: "one\ntwo\nthree\nfour\nfive",
    },
    {
      input: "a</p></p></p>b",
      expected: "a\nb",
    },
    {
      input: "&amp; &lt;b&gt; &quot;q&quot; it&#39;s a&nbsp;b",
      expected: `& <b> "q" it's a b`,
    },
    {
      input: "&#65;&#8364;&#x41;",
      expected: "A€A",
    },
    {
      input: "&#1114112;",
      expected: "&#1114112;",
    },
    {
      input: "",
      expected: "",
    },
    {
      input: "   \n\n  ",
      expected: "",
    },
  ])("extracts visible text", ({ input, expected }) => {
    expect(htmlText(input)).toBe(expected);
  });
});

describe("linksIn", () => {
  it.each([
    {
      input: "Read https://a.com/x and again https://a.com/x.",
      expected: ["https://a.com/x"],
    },
    {
      input: "https://a.com/1, https://b.com/2; https://c.com/3: https://d.com/4...",
      expected: ["https://a.com/1", "https://b.com/2", "https://c.com/3", "https://d.com/4"],
    },
    {
      input: '(see https://a.com/p) <a href="https://b.com/q">x</a> [https://c.com/r]',
      expected: ["https://a.com/p", "https://b.com/q", "https://c.com/r"],
    },
    {
      input: "http://1.example/ http://1.example/ http://2.example/ http://3.example/ http://4.example/ http://5.example/ http://6.example/",
      expected: [
        "http://1.example/",
        "http://2.example/",
        "http://3.example/",
        "http://4.example/",
        "http://5.example/",
      ],
    },
    {
      input: "",
      expected: [],
    },
    {
      input: "ftp://a.com www.b.com",
      expected: [],
    },
  ])("collects links", ({ input, expected }) => {
    expect(linksIn(input)).toEqual(expected);
  });
});

describe("parseAudience", () => {
  it.each(["general", "student", "expert"])("accepts %s", (value) => {
    expect(parseAudience(value)).toBe(value);
  });

  it.each([
    { value: "Expert" },
    { value: "" },
    { value: " general" },
    { value: "unknown" },
    { value: 1 },
    { value: null },
    { value: undefined },
    { value: {} },
  ])("rejects invalid value", ({ value }) => {
    expect(parseAudience(value)).toBe(undefined);
  });

  it.each(["toString", "constructor", "__proto__", "hasOwnProperty"])("rejects the inherited property %s", (value) => {
    expect(parseAudience(value)).toBe(undefined);
  });

  it("rejects a hook key", () => {
    expect(parseAudience("auto")).toBe(undefined);
  });
});

describe("parseHook", () => {
  it.each(["auto", "question", "myth", "result"])("accepts %s", (value) => {
    expect(parseHook(value)).toBe(value);
  });

  it.each([
    { value: "Expert" },
    { value: "" },
    { value: " general" },
    { value: "unknown" },
    { value: 1 },
    { value: null },
    { value: undefined },
    { value: {} },
  ])("rejects invalid value", ({ value }) => {
    expect(parseHook(value)).toBe(undefined);
  });

  it.each(["toString", "constructor", "__proto__", "hasOwnProperty"])("rejects the inherited property %s", (value) => {
    expect(parseHook(value)).toBe(undefined);
  });

  it("rejects an audience key", () => {
    expect(parseHook("general")).toBe(undefined);
  });
});
