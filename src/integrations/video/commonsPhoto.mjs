// Wikimedia Commons photo search for the builder of a styled film (copied to the film folder as commons-photo.mjs).
//   node commons-photo.mjs "<english words>" [--max 4]
// Saves up to --max photos (default 4, at most 6 per call, 30 per film) into sources/commons/ next to this script
// and adds each to sources/photos.json with its author and licence. Only CC0, public domain, CC BY and CC BY-SA
// are taken; the licence is checked here, not by the builder. Prints one JSON line per saved photo, or {"found":0}.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const UA = "AutoVideo/1.0 (styled film builder)";
const API = "https://commons.wikimedia.org/w/api.php";
const MAX_PER_CALL = 6;
const MAX_PER_FILM = 30;
const MAX_BYTES = 8 * 1024 * 1024;
const MIN_SIDE = 600;
const EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };

/** CC0, public domain, CC BY and CC BY-SA: anything with NC or ND, GFDL on its own, fair use or no licence at all is refused. */
export function allowedLicense(shortName) {
  const s = String(shortName ?? "").trim();
  if (!s) return false;
  if (/\b(NC|ND)\b|-NC|-ND|GFDL|fair use|copyright|all rights/i.test(s)) return false;
  return /^CC0\b/i.test(s) || /^(public domain|PD\b|PD-)/i.test(s) || /^CC[ -]BY(-SA)?\b/i.test(s);
}

const text = (html) => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();
const slug = (q) => q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "photo";

/** The usable results of a Commons query answer, best match first. */
export function pickPhotos(answer, max) {
  const pages = Object.values(answer?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out = [];
  for (const p of pages) {
    const i = p.imageinfo?.[0];
    const meta = i?.extmetadata ?? {};
    const license = text(meta.LicenseShortName?.value);
    if (!i || !EXT[i.mime] || !allowedLicense(license)) continue;
    if (Math.min(i.width ?? 0, i.height ?? 0) < MIN_SIDE) continue;
    out.push({
      url: i.thumburl || i.url,
      page: i.descriptionurl,
      author: text(meta.Artist?.value).slice(0, 120),
      license,
      licenseUrl: text(meta.LicenseUrl?.value),
      caption: text(meta.ImageDescription?.value).slice(0, 200) || text(p.title?.replace(/^File:/, "")),
      mime: i.mime,
      width: i.thumbwidth || i.width,
      height: i.thumbheight || i.height,
    });
    if (out.length >= max) break;
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const mi = args.indexOf("--max");
  const max = Math.max(1, Math.min(MAX_PER_CALL, mi >= 0 ? Number(args[mi + 1]) || 4 : 4));
  const query = args.filter((a, i) => a !== "--max" && !(mi >= 0 && i === mi + 1)).join(" ").trim();
  if (!query) {
    console.error('usage: node commons-photo.mjs "<english words>" [--max 4]');
    process.exit(2);
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dir = path.join(here, "sources");
  const listFile = path.join(dir, "photos.json");
  const list = await readFile(listFile, "utf8").then((t) => JSON.parse(t), () => []);
  const have = list.filter((p) => p.kind === "commons").length;
  if (have >= MAX_PER_FILM) {
    console.log(JSON.stringify({ found: 0, why: `already ${MAX_PER_FILM} Commons photos in this film` }));
    return;
  }
  const params = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: `${query} filetype:bitmap`, gsrnamespace: "6", gsrlimit: "20",
    prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1600",
  });
  const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Commons ${res.status}`);
  const picks = pickPhotos(await res.json(), Math.min(max, MAX_PER_FILM - have));
  await mkdir(path.join(dir, "commons"), { recursive: true });
  let saved = 0;
  for (const p of picks) {
    const file = `commons/${slug(query)}-${have + saved + 1}${EXT[p.mime]}`;
    const dest = path.join(dir, file);
    const part = `${dest}.part`;
    try {
      const img = await fetch(p.url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
      if (!img.ok) continue;
      const buf = Buffer.from(await img.arrayBuffer());
      if (!buf.length || buf.length > MAX_BYTES) continue;
      await writeFile(part, buf);
      await rename(part, dest);
    } catch {
      continue;
    } finally {
      await rm(part, { force: true }).catch(() => {});
    }
    const item = { file, url: p.url, page: p.page, site: "Wikimedia Commons", author: p.author, license: p.license, licenseUrl: p.licenseUrl, caption: p.caption, kind: "commons", width: p.width, height: p.height };
    list.push(item);
    saved++;
    console.log(JSON.stringify(item));
  }
  await writeFile(listFile, JSON.stringify(list, null, 1));
  if (!saved) console.log(JSON.stringify({ found: 0 }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(String(e?.message ?? e));
    process.exit(1);
  });
}
