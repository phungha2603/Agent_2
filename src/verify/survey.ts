import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { checkFileContent, mapLimited } from "./fileChecks.js";
import { dirtyFiles } from "./gitProject.js";

const SKIP_DIRS = new Set([".git", ".build", ".swiftpm", ".venv", "node_modules", "DerivedData", "build", "dist", "__pycache__", "xcuserdata"]);
const CHECKED = /\.(py|sh|bash|js|mjs|cjs|jsx|ts|tsx|go|swift|json|ya?ml|pbxproj|plist|resolved)$/i;
const isPythonTestFile = (f: string) => /(^|\/)test_[^/]*\.py$/.test(f) || /_test\.py$/.test(f);
const isJsTestFile = (f: string) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(f);
const MAX_FILES = 400;
const MAX_LISTED = 150;
const MAX_BYTES = 512 * 1024;
const SURVEY_MAX_CHARS = 22_000;

export interface ProjectSurvey {
  files: string[];
  broken: { path: string; problems: string[] }[];
  /** Test classes that compile but contain no test — "passing" while testing nothing. */
  emptyTests: string[];
  truncated: boolean;
  /** The project's own contract and manifests (SPEC/ARCHITECTURE/README headings and opening, package.json …), shortened. */
  contract?: string;
  /** Top-level functions, classes, exports and CLI subcommands of the source files — the surface a new plan must not break. */
  apiSurface?: string[];
  /** What the existing tests lock in (network ban, exit codes, fixture checksums, import whitelist), per test file. */
  testInvariants?: string[];
  /** Files with uncommitted changes (empty for a non-git folder or a clean tree). */
  dirty?: string[];
}

const CONTRACT_DOCS = ["SPEC.md", "ARCHITECTURE.md", "README.md"];
const MANIFESTS = ["package.json", "pyproject.toml", "Cargo.toml", "Package.swift"];
const CONTRACT_CHARS = 5000;
const MANIFEST_CHARS = 800;
const SURFACE_MAX_FILES = 25;
const SURFACE_NAMES_PER_FILE = 12;
const SOURCE = /\.(py|ts|tsx|js|mjs)$/;
const DEFINITION = /^(?:export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const)\s+(\w+)|(?:async\s+)?def\s+([A-Za-z]\w*)|class\s+(\w+))/;
const SUBCOMMAND = /add_parser\(\s*["']([\w-]+)["']/g;

const INVARIANT_MARKERS: [RegExp, string][] = [
  [/\b(socket\.socket|urlopen|no[_ -]?network|forbid\w* network|block\w* network)\b/i, "network is forbidden or faked"],
  [/\b(sleep\b[^\n]{0,40}(>=?|<)\s*\d|forbid\w* sleep|no[_ -]?sleep)/i, "bans long sleeps"],
  [/(returncode|exit_code|SystemExit|\.code)\b[^\n]{0,50}\b(==|assertEqual\(|,)\s*[1-9]\b|exit[ _]?(code)?[^\n]{0,20}\b[1-9]\b[^\n]{0,30}(must|should|expect)/i, "pins non-zero exit codes"],
  [/\b(sha256|sha1|md5|hashlib|checksum)\b/i, "checks file hashes (fixtures/config byte-for-byte?)"],
  [/\b(ALLOWED_IMPORTS|allowed[_ ]imports?|stdlib_module_names|sys\.stdlib)/i, "whitelists imports"],
  [/\b(ast\.(parse|walk)|import ast)\b/, "scans source code with the AST"],
];

async function readHead(abs: string, max: number): Promise<string | undefined> {
  try {
    if ((await stat(abs)).size > 5 * 1024 * 1024) return undefined;
    return (await readFile(abs, "utf8")).slice(0, max);
  } catch {
    return undefined;
  }
}

/** Headings of a document, then as much of its opening as the budget allows. */
function digest(text: string, budget: number): string {
  const headings = text.split("\n").filter((l) => /^#{1,3}\s/.test(l)).slice(0, 40).join("\n");
  const opening = text.slice(0, Math.max(0, budget - headings.length - 40));
  return `${opening}${text.length > opening.length ? "\n…" : ""}${headings && text.length > opening.length ? `\n[headings]\n${headings}` : ""}`.slice(0, budget);
}

async function contractSummary(dir: string, files: string[]): Promise<string | undefined> {
  const parts: string[] = [];
  let budget = CONTRACT_CHARS;
  for (const doc of CONTRACT_DOCS) {
    if (!files.includes(doc) || budget < 500) continue;
    const text = await readHead(path.join(dir, doc), 60_000);
    if (!text) continue;
    const share = doc === "SPEC.md" ? Math.min(budget, 3500) : Math.min(budget, 1500);
    const d = digest(text, share);
    budget -= d.length;
    parts.push(`--- ${doc} ---\n${d}`);
  }
  for (const m of MANIFESTS) {
    if (!files.includes(m)) continue;
    const text = await readHead(path.join(dir, m), MANIFEST_CHARS);
    if (text) parts.push(`--- ${m} ---\n${text.trim()}`);
  }
  return parts.length ? parts.join("\n") : undefined;
}

async function surfaceOf(dir: string, files: string[]): Promise<string[]> {
  const sources = files.filter((f) => SOURCE.test(f) && !isPythonTestFile(f) && !isJsTestFile(f) && !/(^|\/)tests?\//.test(f)).slice(0, SURFACE_MAX_FILES);
  const out: string[] = [];
  for (const f of sources) {
    const text = await readHead(path.join(dir, f), 200_000);
    if (!text) continue;
    const names: string[] = [];
    for (const line of text.split("\n")) {
      const m = DEFINITION.exec(line);
      const name = m && (m[1] ?? m[2] ?? m[3]);
      // Python private helpers and test-looking names carry no contract.
      if (name && !name.startsWith("_") && names.length < SURFACE_NAMES_PER_FILE && !names.includes(name)) names.push(name);
    }
    const subs = [...text.matchAll(SUBCOMMAND)].map((m) => m[1]);
    if (names.length || subs.length) out.push(`${f}: ${names.join(", ")}${subs.length ? ` | CLI subcommands: ${[...new Set(subs)].join(", ")}` : ""}`);
  }
  return out;
}

async function invariantsOf(dir: string, files: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of files.filter((x) => isPythonTestFile(x) || isJsTestFile(x) || /(^|\/)tests?\/.*\.(py|ts|js)$/.test(x)).slice(0, 40)) {
    const text = await readHead(path.join(dir, f), 200_000);
    if (!text) continue;
    const marks = INVARIANT_MARKERS.filter(([re]) => re.test(text)).map(([, label]) => label);
    if (marks.length) out.push(`${f}: ${marks.join("; ")}`);
  }
  return out;
}

async function walk(root: string, rel = "", out: string[] = []): Promise<string[]> {
  if (out.length >= MAX_FILES) return out;
  let entries;
  try {
    entries = await readdir(path.join(root, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (out.length >= MAX_FILES) break;
    if (e.name === ".DS_Store") continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) await walk(root, p, out);
    } else if (e.isFile()) {
      out.push(p);
    }
  }
  return out;
}

/**
 * What is actually in an existing project, for the planner (which cannot
 * read files): its file list, files failing the same content/syntax checks
 * the pipeline applies, and test classes with no tests. A plan built from
 * the goal text alone once missed four test files whose bodies had been
 * wiped — they compiled, so nothing reported them.
 */
export async function surveyProject(dir: string): Promise<ProjectSurvey | undefined> {
  try {
    if (!(await stat(dir)).isDirectory()) return undefined;
  } catch {
    return undefined;
  }
  const files = await walk(dir);
  if (!files.length) return undefined;
  const broken: ProjectSurvey["broken"] = [];
  const emptyTests: string[] = [];
  const checked = await mapLimited(files.filter((p) => CHECKED.test(p)), async (f) => {
    const abs = path.join(dir, f);
    try {
      if ((await stat(abs)).size > MAX_BYTES) return undefined;
      const content = await readFile(abs, "utf8");
      // In place: no copy to a temp folder, and `node --check` sees the project's own package.json.
      return { f, content, problems: await checkFileContent(f, content, abs) };
    } catch {
      return undefined; // a broken symlink or a file that vanished is not a finding
    }
  });
  for (const item of checked) {
    if (!item) continue;
    const { f, content, problems } = item;
    if (problems.length) broken.push({ path: f, problems: problems.map((p) => p.split("\n")[0].slice(0, 200)) });
    if (/\.swift$/.test(f) && /:\s*XCTestCase\b/.test(content) && !/\bfunc\s+test\w*\s*\(/.test(content)) emptyTests.push(f);
    // Swift Testing marks tests with @Test, not a test-prefixed name.
    if (/\.swift$/.test(f) && /^\s*import\s+Testing\b/m.test(content) && !/@Test\b/.test(content)) emptyTests.push(f);
    if (isPythonTestFile(f) && !/^\s*(?:async\s+)?def\s+test_?/m.test(content)) emptyTests.push(f);
    if (isJsTestFile(f) && !/\b(?:it|test)(?:\.\w+)?\s*\(/.test(content)) emptyTests.push(f);
    if (/_test\.go$/.test(f) && !/^func\s+Test\w*\s*\(/m.test(content)) emptyTests.push(f);
  }
  const [contract, apiSurface, testInvariants, dirty] = await Promise.all([contractSummary(dir, files), surfaceOf(dir, files), invariantsOf(dir, files), dirtyFiles(dir)]);
  return { files, broken, emptyTests, truncated: files.length >= MAX_FILES, contract, apiSurface, testInvariants, dirty };
}

export function formatSurvey(s: ProjectSurvey): string {
  const lines = [
    `Files (${s.files.length}${s.truncated ? "+, list truncated" : ""}): ${s.files.slice(0, MAX_LISTED).join(", ")}${s.files.length > MAX_LISTED ? ", …" : ""}`,
  ];
  if (s.broken.length) {
    lines.push(`Files that fail automatic content/syntax checks (${s.broken.length}):`, ...s.broken.map((b) => `- ${b.path}: ${b.problems.join("; ")}`));
  } else {
    lines.push("No file fails the automatic content/syntax checks.");
  }
  if (s.emptyTests.length) lines.push(`Test files that contain no test functions (${s.emptyTests.length}): ${s.emptyTests.join(", ")}`);
  if (s.dirty?.length) lines.push(`Uncommitted changes in the project's git repository (${s.dirty.length}): ${s.dirty.slice(0, 30).join(", ")}${s.dirty.length > 30 ? ", …" : ""}`);
  if (s.contract) lines.push("Project contract and manifests (read these before planning; a subtask must not contradict them):", s.contract);
  if (s.apiSurface?.length) lines.push("Existing public surface (functions, classes, exports, CLI subcommands — subtasks must keep these working):", ...s.apiSurface.map((l) => `- ${l}`));
  if (s.testInvariants?.length) {
    lines.push(
      "Rules the existing tests already lock in — a subtask that asks for the opposite will be rejected, so plan around them or have a subtask change those tests on purpose:",
      ...s.testInvariants.map((l) => `- ${l}`),
    );
  }
  return lines.join("\n").slice(0, SURVEY_MAX_CHARS);
}
