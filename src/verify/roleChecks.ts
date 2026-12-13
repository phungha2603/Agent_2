import { readFile } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { RoleCheck } from "../org/roles.js";
import { GENERIC_SECRET, PLACEHOLDER, SECRET_PATTERNS } from "../store/redact.js";

/**
 * Checks that come with a role, run during verification on top of the
 * project's own build/test commands. They only look at the files this
 * attempt wrote.
 *
 * "fail" findings fail verification, so the engineer gets them back as
 * feedback and fixes the same files. "warn" findings are things the engineer
 * may not be able to fix alone (a test file the guide's FILES line doesn't
 * allow, a plan-level verify command): they become a red warning the CEO
 * sees before shipping, and the reviewers see them in the verification log.
 */
export interface RoleCheckFinding {
  check: RoleCheck;
  level: "fail" | "warn";
  /** Vietnamese, for the dashboard and the log. */
  text: string;
}

export interface RoleCheckInput {
  cwd: string;
  /** Files this attempt wrote, relative to cwd. */
  files: string[];
  /** The verify commands this task runs. */
  commands: string[];
  /** The project as it was before this attempt (set when verification runs in an isolated copy): what the floor check compares against. */
  baseDir?: string;
}

const CODE_EXT = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "swift", "go", "rs", "java", "kt", "kts", "rb", "php", "cs", "c", "cc", "cpp", "h", "hpp", "m", "mm", "scala", "dart"]);

const ext = (file: string) => path.extname(file).slice(1).toLowerCase();
export const isCodeFile = (file: string) => CODE_EXT.has(ext(file));

/** Test files by the usual conventions across languages (tests/, __tests__/, *Tests.swift, test_x.py, x.test.ts, x_test.go …). */
export function isTestFile(file: string): boolean {
  const norm = file.replace(/\\/g, "/");
  if (/(^|\/)(tests?|__tests__|spec|specs|[A-Za-z]*Tests|[A-Za-z]*UITests)\//.test(norm)) return true;
  const base = norm.split("/").pop() ?? "";
  // test_data.json or test_users.csv are fixtures, not tests: the prefix form needs a code extension.
  return /^test_.+\.(py|rb|php|pl|sh|js|ts|go|rs|swift|kt|java|cs|lua)$|.+_test\.[a-z]+$|.+\.(test|spec)\.[a-z]+$|.+Tests?\.(swift|kt|java|cs|m)$/i.test(base);
}

/** Stubs left where the work was supposed to be. Plain abstract-method idioms are not flagged. */
const STUB_PATTERNS: RegExp[] = [
  /\b(?:TODO|FIXME)\b\s*:?\s*(?:implement|implementation|not implemented|fill in)/i,
  /fatalError\(\s*"[^"]*(?:TODO|unimplemented|not implemented)/i,
  /throw new Error\(\s*['"`][^'"`]*(?:not implemented|unimplemented|TODO)/i,
  /\b(?:unimplemented|todo)!\s*\(/,
  /raise NotImplementedError\(\s*['"][^'"]*(?:TODO|later|implement)/i,
];

async function read(cwd: string, file: string): Promise<string | undefined> {
  return readFile(path.join(cwd, file), "utf8").catch(() => undefined);
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

async function checkSecrets(input: RoleCheckInput): Promise<RoleCheckFinding[]> {
  const hits: string[] = [];
  for (const file of input.files) {
    const content = await read(input.cwd, file);
    if (!content) continue;
    // Docs and .env.example legitimately show `password = "..."`; a real token format is still a leak there.
    // Test fixtures hold made-up passwords by design; only a real token format counts there.
    const docLike = /(^|\/)\.env\.example$|\.md$/i.test(file) || isTestFile(file);
    const patterns = docLike ? SECRET_PATTERNS.filter((p) => p.name !== GENERIC_SECRET) : SECRET_PATTERNS;
    let found: string | undefined;
    for (const { name, re } of patterns) {
      // A placeholder on one line must not hide a real value further down: check every match.
      for (const m of content.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))) {
        if (PLACEHOLDER.test(m[1] ?? m[0])) continue;
        found = `${file}:${lineOf(content, m.index ?? 0)} — ${name}`;
        break;
      }
      if (found) break;
    }
    if (found) hits.push(found);
  }
  return hits.length
    ? [{ check: "secrets", level: "fail", text: `Có giá trị trông như secret thật trong file vừa ghi (${hits.join("; ")}). Đọc từ biến môi trường thay vì ghi cứng.` }]
    : [];
}

async function checkStubs(input: RoleCheckInput): Promise<RoleCheckFinding[]> {
  const hits: string[] = [];
  for (const file of input.files.filter((f) => isCodeFile(f) && !isTestFile(f))) {
    const content = await read(input.cwd, file);
    if (!content) continue;
    for (const re of STUB_PATTERNS) {
      const m = re.exec(content);
      if (m) {
        hits.push(`${file}:${lineOf(content, m.index)} (${m[0].slice(0, 60)})`);
        break;
      }
    }
  }
  return hits.length
    ? [{ check: "stubs", level: "fail", text: `Còn code giả/chưa viết trong phần được giao: ${hits.join("; ")}. Viết phần thật thay cho chỗ để trống.` }]
    : [];
}

function checkTests(input: RoleCheckInput): RoleCheckFinding[] {
  const code = input.files.filter((f) => isCodeFile(f) && !isTestFile(f));
  if (!code.length || input.files.some(isTestFile)) return [];
  return [
    {
      check: "tests",
      level: "warn",
      text: `Vai trò này phải kèm test cho code mới, nhưng lượt này ghi ${code.length} file code (${code.slice(0, 4).join(", ")}${code.length > 4 ? ", …" : ""}) mà không có file test nào.`,
    },
  ];
}

/** Comments that switch a checker off for the code they sit on. `@ts-expect-error` is left out: it fails once the error is gone. */
const SUPPRESSION = /@ts-ignore|@ts-nocheck|eslint-disable|#\s*noqa\b|#\s*type:\s*ignore|#\s*pylint:\s*disable|istanbul ignore|c8 ignore|Stryker disable|nosemgrep|gitleaks:allow|swiftlint:disable|\/\/\s*nolint\b/g;
/** A test switched off, or `.only`, which silently drops every other test in the file. */
const TEST_OFF = /\b(?:it|test|describe|context)\.(?:skip|only)\s*\(|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|@(?:pytest\.mark\.skip|unittest\.skip)\w*|\bt\.Skip(?:f|Now)?\(|\bXCTSkip\w*\(|@Disabled\b|@Ignore\b/g;
/** A catch that swallows the failure with nothing inside, not even a comment saying why. */
const EMPTY_CATCH = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}|\bexcept\b[^\n:]*:\s*(?:\n\s*)?pass\b(?!\s*#)/g;
const ASSERTION = /\bexpect\s*\(|\bassert\w*\b|\bXCTAssert\w*\(|\.should\b|\brequire\.\w+\(/g;
const TEST_CASE = /\b(?:it|test)\s*(?:\.each\s*\([^)]*\)\s*)?\(|\bdef test_\w+|\bfunc test\w+\(|\bfunc Test\w+\(|@Test\b/g;

const count = (re: RegExp, text: string | undefined) => (text ? (text.match(re) ?? []).length : 0);

/**
 * The cheap roads to a green check: silencing a checker, switching a test
 * off, swallowing an error, or thinning out a test that already existed.
 * Only what this attempt added counts, so a suppression the project already
 * had is not the engineer's to fix.
 */
async function checkFloor(input: RoleCheckInput): Promise<RoleCheckFinding[]> {
  const silenced: string[] = [];
  const off: string[] = [];
  const swallowed: string[] = [];
  const thinner: string[] = [];
  // Written straight into the project: the old content is gone, and an existing suppression would be blamed on this attempt.
  if (!input.baseDir) return [];
  for (const file of input.files.filter((f) => isCodeFile(f))) {
    const now = await read(input.cwd, file);
    const before = await read(input.baseDir, file);
    if (now === undefined) {
      if (before !== undefined && isTestFile(file)) thinner.push(`${file} (bị xoá)`);
      continue;
    }
    const added = (re: RegExp) => count(re, now) - count(re, before);
    if (isTestFile(file)) {
      if (added(TEST_OFF) > 0) off.push(file);
      if (before !== undefined) {
        const [a0, a1, t0, t1] = [count(ASSERTION, before), count(ASSERTION, now), count(TEST_CASE, before), count(TEST_CASE, now)];
        if (a1 < a0 || t1 < t0) thinner.push(`${file} (test ${t0} → ${t1}, câu kiểm ${a0} → ${a1})`);
      }
    } else {
      if (added(EMPTY_CATCH) > 0) swallowed.push(file);
    }
    if (added(SUPPRESSION) > 0) silenced.push(file);
  }
  const out: RoleCheckFinding[] = [];
  if (silenced.length) out.push({ check: "floor", level: "fail", text: `Lượt này thêm chú thích tắt kiểm tra (@ts-ignore, eslint-disable, noqa, type: ignore …) ở: ${silenced.join(", ")}. Bỏ chú thích đó và sửa lỗi mà công cụ báo.` });
  if (off.length) out.push({ check: "floor", level: "fail", text: `Lượt này thêm test bị tắt hoặc chỉ chạy riêng (.skip, .only, xit, @skip …) ở: ${off.join(", ")}. Để mọi test chạy; test sai thì sửa test hoặc sửa code.` });
  if (swallowed.length) out.push({ check: "floor", level: "fail", text: `Lượt này thêm khối catch/except rỗng ở: ${swallowed.join(", ")}. Xử lý lỗi, hoặc ghi một dòng chú thích trong khối nói vì sao bỏ qua được.` });
  if (thinner.length) out.push({ check: "floor", level: "warn", text: `Test có sẵn bị bớt đi so với trước lượt này: ${thinner.join("; ")}. Chỉ chấp nhận khi bản hướng dẫn yêu cầu bỏ hành vi đó.` });
  return out;
}

function hasXcodeProject(cwd: string): boolean {
  try {
    return existsSync(cwd) && readdirSync(cwd).some((n) => n.endsWith(".xcodeproj") || n.endsWith(".xcworkspace"));
  } catch {
    return false;
  }
}

function checkIosDestination(input: RoleCheckInput): RoleCheckFinding[] {
  if (!input.files.some((f) => /\.(swift|pbxproj|xcscheme)$/.test(f))) return [];
  const xcode = input.commands.filter((c) => /\bxcodebuild\b/.test(c));
  if (!xcode.length) {
    return hasXcodeProject(input.cwd)
      ? [{ check: "ios_destination", level: "warn", text: "Dự án có .xcodeproj nhưng lệnh kiểm tra không có xcodebuild — app iOS chưa được build thật trên Simulator." }]
      : [];
  }
  // A concrete simulator is named by name=, by OS=, or by the UDID that Xcode's own destination list prints.
  const concrete = xcode.some((c) => /platform=iOS Simulator,\s*(?:name|OS|id)=/.test(c) || /\bid=[0-9A-F]{8}-[0-9A-F]{4}-/i.test(c));
  const generic = xcode.some((c) => /generic\/platform=iOS Simulator/.test(c));
  return generic && !concrete
    ? [{ check: "ios_destination", level: "warn", text: "Lệnh xcodebuild chỉ dùng 'generic/platform=iOS Simulator' — cần build trên một simulator có tên cụ thể như nút Run của Xcode." }]
    : [];
}

/** A .json file that does not parse costs a whole review round for a missing comma; catch it here. */
async function checkJsonValid(input: RoleCheckInput): Promise<RoleCheckFinding[]> {
  const bad: string[] = [];
  for (const f of input.files.filter((x) => ext(x) === "json")) {
    const content = await read(input.cwd, f);
    if (content === undefined) continue;
    try {
      JSON.parse(content.replace(/^\uFEFF/, ""));
    } catch (e) {
      bad.push(`${f} (${(e as Error).message})`);
    }
  }
  return bad.length ? [{ check: "json_valid", level: "fail", text: `File JSON không parse được: ${bad.join("; ")}. Sửa cú pháp JSON.` }] : [];
}

export async function runRoleChecks(checks: RoleCheck[], input: RoleCheckInput): Promise<RoleCheckFinding[]> {
  if (!input.files.length) return [];
  const out: RoleCheckFinding[] = [];
  for (const check of checks) {
    if (check === "secrets") out.push(...(await checkSecrets(input)));
    else if (check === "stubs") out.push(...(await checkStubs(input)));
    else if (check === "tests") out.push(...checkTests(input));
    else if (check === "json_valid") out.push(...(await checkJsonValid(input)));
    else if (check === "ios_destination") out.push(...checkIosDestination(input));
    else if (check === "floor") out.push(...(await checkFloor(input)));
  }
  return out;
}
