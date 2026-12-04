import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "../../store/atomicWrite.js";

/**
 * awesome-opus5-5-videos (github.com/yihui-dev/awesome-opus5-5-videos, MIT):
 * 703 prompts people used to have Claude write videos as code (motion
 * graphics, explainers, 3D scenes, interactive). The whole library is
 * written to one Markdown file Claude can search when it codes a scene or a
 * film; the few closest to the scene at hand also go into its prompt.
 * Prompts are ideas to adapt, never content to copy (names, brands, people).
 */

export interface LibraryPrompt {
  slug: string;
  category: string;
  tech: string[];
  prompt: string;
}

export interface PromptLibrary {
  /** The full library as one Markdown file (written once). */
  file: string;
  count: number;
  /** The prompts closest to these words, explainer and motion first. */
  pick(words: string, n?: number): LibraryPrompt[];
}

const STOP = new Set(["the", "and", "with", "for", "that", "this", "from", "into", "your", "you", "are", "make", "video", "animation", "create", "using", "show", "showing", "should"]);
const tokens = (t: string) => t.toLowerCase().match(/[a-z][a-z-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];

export async function loadPromptLibrary(repoDir: string, outDir: string): Promise<PromptLibrary> {
  const raw = JSON.parse(await readFile(path.join(repoDir, "data", "videos.json"), "utf8")) as any[];
  const list: LibraryPrompt[] = raw
    .filter((x) => typeof x?.prompt === "string" && x.prompt.trim())
    .map((x) => ({ slug: String(x.slug), category: String(x.category ?? "other"), tech: Array.isArray(x.tech_tags) ? x.tech_tags.map(String) : [], prompt: x.prompt.trim() }));
  const order = ["explainer", "motion", "3d", "interactive"];
  const byCat = [...new Set([...order, ...list.map((p) => p.category)])];
  const md = [
    "# Prompt library: videos Claude wrote as code (awesome-opus5-5-videos, MIT)",
    "",
    `${list.length} prompts by category. Use them as ideas for layout, motion and pacing; never copy a creator's names, brands or people.`,
    "",
    ...byCat.flatMap((c) => {
      const items = list.filter((p) => p.category === c);
      return items.length ? [`## ${c} (${items.length})`, "", ...items.flatMap((p) => [`### ${p.slug}${p.tech.length ? ` [${p.tech.join(", ")}]` : ""}`, "", p.prompt, ""])] : [];
    }),
  ].join("\n");
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, "prompt-library.md");
  await writeFileAtomic(file, md);
  const index = list.map((p) => ({ p, words: new Set(tokens(p.prompt)) }));
  return {
    file,
    count: list.length,
    pick(words, n = 4) {
      const want = [...new Set(tokens(words))];
      return index
        .map(({ p, words: w }) => ({ p, score: want.reduce((s, x) => s + (w.has(x) ? 1 : 0), 0) + (p.category === "explainer" ? 1.5 : p.category === "motion" ? 1 : 0) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, n)
        .map((x) => x.p);
    },
  };
}
