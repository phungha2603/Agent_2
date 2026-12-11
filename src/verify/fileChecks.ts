import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export interface FileProblem {
  path: string;
  problems: string[];
}

const TOOL_TIMEOUT_MS = 30_000;

/**
 * Text that went through a Markdown/KaTeX renderer before reaching us — the
 * engineer's reply scraped from a chat page's rendered DOM — carries tell-tale
 * characters no source file should: math-italic letters (`$HOME` → 𝐻𝑂𝑀𝐸),
 * zero-width spaces, and the lone "∗" KaTeX makes of `*`.
 */
function renderedMarkdownSigns(content: string): string[] {
  const out: string[] = [];
  const math = content.match(/[\u{1D400}-\u{1D7FF}]/gu);
  if (math) out.push(`contains ${math.length} math-styled letter(s) such as "${math[0]}" — the text was rendered as Markdown/LaTeX, it is not the original source`);
  if (/​/.test(content)) out.push("contains zero-width spaces (U+200B) — a sign of text copied from a rendered page");
  if (/^\s*∗\s*$/m.test(content)) out.push('has a line that is only "∗" — a "*" that a Markdown/LaTeX renderer turned into a math symbol');
  return out;
}

/** A YAML key with nothing nested under it followed by a sibling, or a bare non-key line: what YAML looks like after its indentation was stripped. */
function yamlStructureProblems(content: string): string[] {
  const out: string[] = [];
  const lines = content.split(/\r?\n/);
  const indentOf = (l: string) => l.length - l.trimStart().length;
  const significant = (l: string) => l.trim() !== "" && !l.trimStart().startsWith("#");
  let blockIndent = -1;
  // The previous significant line, tracked as we go: searching back for it on every line made this quadratic.
  let prev: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!significant(line)) continue;
    const before = prev;
    prev = line;
    const indent = indentOf(line);
    if (blockIndent >= 0) {
      if (indent > blockIndent) continue;
      blockIndent = -1;
    }
    if (/^\t/.test(line)) out.push(`line ${i + 1}: indented with a tab (YAML only allows spaces)`);
    const body = line.trim();
    // Block scalar header, with the indentation and chomping indicators in either order: "|", "|-", "|2", "|2-", ">+1".
    if (/[:-]\s*[|>](?:[+-]?\d*|\d+[+-])\s*(#.*)?$/.test(body)) {
      blockIndent = indent;
      continue;
    }
    if (body === "---" || body === "..." || body.startsWith("- ") || body === "-" || body.startsWith("%")) continue;
    // Lines of a multi-line flow collection ("[a,", "b]", "{k: v,") are not "key: value" lines.
    if (/^[\[\]{}]/.test(body) || /[\]}],?$/.test(body) && !/^("[^"]*"|'[^']*'|[^\s"'#][^#]*?)\s*:(\s|$)/.test(body)) continue;
    const isKey = /^("[^"]*"|'[^']*'|[^\s"'#][^#]*?)\s*:(\s|$)/.test(body);
    if (!isKey) {
      // A plain scalar may continue on a more-indented line; anything else that isn't "key:" is broken.
      if (!before || indent <= indentOf(before)) out.push(`line ${i + 1}: "${body.slice(0, 60)}" is not a "key: value" or "- item" line — the indentation looks lost`);
      continue;
    }
  }
  // A key left empty ("push:" in a GitHub workflow) is valid YAML, so one
  // alone proves nothing. What flattening leaves behind is a whole file with
  // block-opening keys and not a single indented line.
  const openers = lines.filter((l) => significant(l) && /^[^\s#-][^#]*:\s*(#.*)?$/.test(l));
  const indented = lines.some((l) => significant(l) && indentOf(l) > 0);
  if (openers.length >= 2 && !indented) {
    out.push(`no line is indented although ${openers.length} keys (e.g. "${openers[0].trim()}") open nested blocks — the indentation looks lost`);
  }
  return out.slice(0, 5);
}

function runTool(cmd: string, args: string[]): Promise<{ ok: boolean; output: string; missing: boolean }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: TOOL_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve({ ok: true, output: "", missing: false });
      const missing = (err as NodeJS.ErrnoException).code === "ENOENT";
      resolve({ ok: false, output: `${stderr || stdout || err.message}`.trim().slice(0, 600), missing });
    });
  });
}

type ToolCheck = (file: string) => Promise<string | undefined>;

/** Wraps an external checker: a missing tool skips the check (logged by the caller as nothing found), it never fails the file. */
function tool(name: string, cmd: string, args: (file: string) => string[]): ToolCheck {
  return async (file) => {
    const r = await runTool(cmd, args(file));
    if (r.ok || r.missing) return undefined;
    return `${name} failed: ${r.output}`;
  };
}

const PY_PARSE = [
  "import ast,sys",
  "src=open(sys.argv[1],encoding='utf-8').read()",
  "try:",
  "    ast.parse(src,sys.argv[1])",
  "except SyntaxError as e:",
  "    print(f'line {e.lineno}: {e.msg}: {(e.text or \"\").strip()[:120]}'); sys.exit(1)",
].join("\n");

const python = tool("python syntax check", "python3", (f) => ["-I", "-c", PY_PARSE, f]);
const bashCheck = tool("bash -n", "bash", (f) => ["-n", f]);
const nodeCheck = tool("node --check", process.execPath, (f) => ["--check", f]);
const plutil = tool("plutil -lint", "plutil", (f) => ["-lint", "-s", f]);
const swiftParse = tool("swiftc -parse", "swiftc", (f) => ["-parse", f]);

function checksFor(relPath: string, content: string): ToolCheck[] {
  const ext = path.extname(relPath).toLowerCase();
  const newline = content.indexOf("\n");
  const shebang = content.startsWith("#!") ? (newline === -1 ? content : content.slice(0, newline)) : "";
  if (ext === ".py" || /python/.test(shebang)) return [python];
  if (ext === ".sh" || ext === ".bash" || /\b(ba)?sh\b/.test(shebang)) return [bashCheck];
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return [nodeCheck];
  if (ext === ".pbxproj" || ext === ".plist" || ext === ".entitlements" || ext === ".strings") return [plutil];
  if (ext === ".swift") return [swiftParse];
  return [];
}

/**
 * Checks one file's contents before (or after) it lands on disk: signs of
 * Markdown-rendered text, then the language's own syntax check where a tool
 * for it is installed. Returns human-readable problems; empty means clean.
 */
/** Markdown files that are empty, or whose code fences open without closing (a README that swallows its own tail). */
function markdownProblems(content: string): string[] {
  if (!content.trim()) return ["the file is empty"];
  let fence: { char: string; len: number; line: number } | undefined;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (!fence) {
      if (m[1][0] === "`" && m[2].includes("`")) continue; // inline code that happens to start a line
      fence = { char: m[1][0], len: m[1].length, line: i + 1 };
    } else if (m[1][0] === fence.char && m[1].length >= fence.len && !m[2].trim()) fence = undefined;
  }
  return fence ? [`the code fence opened at line ${fence.line} is never closed`] : [];
}

const MARKDOWN_FILE = /\.(md|mdx|markdown)$/i;
const DOC_ONLY_FILE = /(\.(md|mdx|markdown|txt|rst)|(^|\/)(LICENSE|LICENCE|NOTICE|CHANGELOG|\.gitignore|\.gitkeep))$/i;

/** Files that no command can exercise (docs, licences, ignore lists): nothing in a test log would ever name them. */
export function isDocOnlyFile(file: string): boolean {
  return DOC_ONLY_FILE.test(file);
}

/**
 * Relative links in Markdown files that point at nothing in the project. A README that sends the reader to a file
 * that does not exist is wrong whatever the tests say. `[text](path#anchor)`; web links, mailto and pure anchors are ignored.
 */
export async function docLinkProblems(root: string, files: { path: string; content: string }[]): Promise<FileProblem[]> {
  const out: FileProblem[] = [];
  for (const f of files.filter((x) => MARKDOWN_FILE.test(x.path))) {
    const broken: string[] = [];
    const prose = f.content.replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1[ \t]*$/gm, ""); // links inside code samples are samples
    for (const m of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = m[1].split("#")[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) continue;
      const abs = target.startsWith("/") ? path.join(root, target) : path.join(root, path.dirname(f.path), target);
      if (abs !== path.resolve(root) && !abs.startsWith(path.resolve(root) + path.sep)) continue; // not a sibling like <root>-extra
      try {
        await stat(abs);
      } catch {
        if (!broken.includes(target)) broken.push(target);
      }
    }
    if (broken.length) out.push({ path: f.path, problems: broken.map((b) => `links to "${b}", which is not in the project`) });
  }
  return out;
}

export async function checkFileContent(relPath: string, content: string, onDisk?: string): Promise<string[]> {
  const problems = renderedMarkdownSigns(content);
  const ext = path.extname(relPath).toLowerCase();
  const base = path.basename(relPath);
  if (MARKDOWN_FILE.test(relPath)) problems.push(...markdownProblems(content));

  if (ext === ".json" || base === "Package.resolved") {
    try {
      JSON.parse(content);
    } catch (err) {
      problems.push(`invalid JSON: ${(err as Error).message}`);
    }
  }
  if (ext === ".yml" || ext === ".yaml") problems.push(...yamlStructureProblems(content));
  if (ext === ".pbxproj" && !content.startsWith("// !$*UTF8*$!")) {
    problems.push('first line is not "// !$*UTF8*$!" — Xcode will refuse to open the project');
  }

  const checks = checksFor(relPath, content);
  if (checks.length && onDisk) {
    // Already on disk: check it where it is, so `node --check` sees the project's own package.json ("type": "module") and nothing is copied.
    const dir = path.dirname(onDisk);
    for (const check of checks) {
      const problem = await check(onDisk);
      if (problem) problems.push(problem.split(dir + path.sep).join(""));
    }
  } else if (checks.length) {
    const dir = await mkdtemp(path.join(tmpdir(), "filecheck-"));
    try {
      const file = path.join(dir, base);
      await writeFile(file, content, "utf8");
      for (const check of checks) {
        const problem = await check(file);
        if (problem) problems.push(problem.split(dir + path.sep).join(""));
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return problems;
}

const CHECK_CONCURRENCY = 4;

/** Runs `fn` over `items`, at most CHECK_CONCURRENCY at a time, keeping the results in input order. */
export async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, items.length) }, worker));
  return results;
}

export async function checkFiles(files: { path: string; content: string; onDisk?: string }[]): Promise<FileProblem[]> {
  const checked = await mapLimited(files, async (f) => ({ path: f.path, problems: await checkFileContent(f.path, f.content, f.onDisk) }));
  return checked.filter((f) => f.problems.length);
}

/** The same checks against files already written under `cwd` (a missing file is itself a problem). */
export async function checkWrittenFiles(cwd: string, relPaths: string[]): Promise<FileProblem[]> {
  const files: { path: string; content: string; onDisk: string }[] = [];
  const out: FileProblem[] = [];
  for (const p of relPaths) {
    try {
      const onDisk = path.resolve(cwd, p);
      files.push({ path: p, content: await readFile(onDisk, "utf8"), onDisk });
    } catch (err) {
      out.push({ path: p, problems: [`could not be read back from disk: ${(err as Error).message}`] });
    }
  }
  return [...out, ...(await checkFiles(files))];
}

export function formatFileProblems(problems: FileProblem[]): string {
  return problems.map((f) => `- ${f.path}\n${f.problems.map((p) => `    • ${p}`).join("\n")}`).join("\n");
}
