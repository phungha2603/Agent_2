// Geometry check of a Lemo-Opuscar film page, by reading the text boxes the page itself reports.
//   node film-check.mjs <project> --lib <library> --size WxH [--safe left,top,right,bottom[,lowerFrom,lowerRight]]
//                       [--step 0.25] [--hold 0.75] [--photos 0.70,0.40 --main main-photos.txt] [--json]
// The page must define window.TEXTS(t) → [{id, text, x0, y0, x1, y1, pass?}] (the library's readcheck
// contract) and report the subtitle box under the id "__subtitle__" (with pass: true).
// Over the whole film it reports text that, for --hold seconds or longer without a break:
//   outside   lies outside the safe zone (the subtitle box included);
//   subtitle  lies under the subtitle box;
//   overlap   lies over another text;
//   small     (only with --photos) a main photograph shown small: a box with photo: true whose id is "photo:<file>",
//             <file> being a line of the --main file, narrower than the first number of --photos (a share of the safe
//             width) while it is the only such photograph on screen, or than the second number while another is too.
//             Boxes with logo: true or headline: true are left alone. The report lists each photograph's widest share.
// Text marked pass: true (not meant to be read in full) is left alone, the subtitle box excepted, unless it
// also carries credit: true (a credit line: not timed by readcheck, but held to the safe zone and kept clear
// of other text and of the subtitles), and so is text with less than a quarter of its box in the frame (a page whose camera moves keeps reporting
// what it has passed).
// --safe: pixels kept free at each edge, and optionally a wider right margin below a share of the
// height (the column of buttons on a vertical video). Default: 5 % of the frame on every side.
// Exit code: 0 nothing found · 1 defects (or no subtitle box reported) · 2 could not check.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SUBTITLE = "__subtitle__";
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const stop = (msg) => {
  console.error(`film-check: ${msg}`);
  process.exit(2);
};
const dir = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : "";
const lib = opt("--lib", process.env.LIB || "");
const size = /^(\d+)x(\d+)$/.exec(opt("--size", "1920x1080"));
const STEP = Number(opt("--step", 0.25));
const HOLD = Number(opt("--hold", 0.75));
const json = args.includes("--json");
if (!dir || !lib || !size) stop("usage: node film-check.mjs <project> --lib <library> --size WxH [--safe l,t,r,b[,from,right]] [--step 0.25] [--hold 0.75] [--json]");
if (!(STEP > 0) || !(HOLD >= 0)) stop("--step must be above 0 and --hold not below 0");
const photoOpt = opt("--photos", "");
const [photoOne, photoPair] = photoOpt ? photoOpt.split(",").map(Number) : [0, 0];
if (photoOpt && !(photoOne > 0 && photoPair > 0)) stop(`bad --photos "${photoOpt}"`);
const mainRaw = opt("--main", "");
const mainPhotos = new Set(photoOpt && mainRaw ? readFileSync(mainRaw, "utf8").split("\n").map((x) => x.trim().replace(/^sources\//, "")).filter(Boolean) : []);
const W = Number(size[1]);
const H = Number(size[2]);
const safeRaw = opt("--safe", "");
const nums = safeRaw ? safeRaw.split(",").map(Number) : [W * 0.05, H * 0.05, W * 0.05, H * 0.05];
if (nums.length < 4 || nums.some((n) => !Number.isFinite(n) || n < 0)) stop(`bad --safe "${safeRaw}"`);
const [left, top, right, bottom, lowerFrom = 1, lowerRight = right] = nums;

const { openDemo, closeServer } = await import(pathToFileURL(path.join(path.resolve(lib), "core", "render", "page.mjs")).href).catch((e) => stop(`cannot load the library's page tools from "${lib}": ${e.message}`));
const { browser, page } = await openDemo(dir, { w: W, h: H, gl: false });
const res = await page.evaluate(({ STEP }) => {
  if (typeof window.TEXTS !== "function") return { noTexts: true };
  if (!(window.DUR > 0)) return { noDur: true };
  const frames = [];
  for (let t = 0; t <= window.DUR; t += STEP) {
    window.render(t);
    frames.push({
      t: Math.round(t * 1000) / 1000,
      boxes: (window.TEXTS(t) || []).map((b) => ({ id: String(b.id), text: String(b.text ?? ""), x0: Number(b.x0), y0: Number(b.y0), x1: Number(b.x1), y1: Number(b.y1), pass: Boolean(b.pass), credit: Boolean(b.credit), photo: Boolean(b.photo), logo: Boolean(b.logo), headline: Boolean(b.headline) })),
    });
  }
  return { frames };
}, { STEP });
await browser.close();
closeServer();

if (res.noTexts || res.noDur || !res.frames.some((f) => f.boxes.length)) {
  const why = res.noTexts ? "the page has no window.TEXTS(t)" : res.noDur ? "window.DUR is not a positive number" : "window.TEXTS(t) never returned any text over the whole film";
  if (json) console.log(JSON.stringify({ checked: false, why }));
  stop(`NOT CHECKED — ${why}. This is not a pass.`);
}

const TOL = 1; // a box on the line is inside
// Per defect, its longest unbroken stretch: text that only crosses a margin while the camera moves is no defect.
const found = new Map();
const hit = (key, d) => {
  const e = found.get(key);
  if (e && d.at - e.last <= STEP * 1.5) {
    e.last = d.at;
    e.run.seconds += STEP;
  } else found.set(key, { last: d.at, run: { ...d, seconds: STEP }, best: e?.best });
  const now = found.get(key);
  if (!now.best || now.run.seconds > now.best.seconds) now.best = now.run;
};
const cross = (a, b) => ({ w: Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h: Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) });
const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
let subtitleSeen = false;
let texts = 0;
const widest = new Map();
const safeWidth = W - left - right;
for (const f of res.frames) {
  // On screen = at least a quarter of the box inside the frame: less is text on its way in or out, not a label placed there.
  const shown = (b) => Math.max(0, Math.min(b.x1, W) - Math.max(b.x0, 0)) * Math.max(0, Math.min(b.y1, H) - Math.max(b.y0, 0)) >= 0.25 * (b.x1 - b.x0) * (b.y1 - b.y0);
  const boxes = f.boxes.filter((b) => [b.x0, b.y0, b.x1, b.y1].every(Number.isFinite) && b.x1 > b.x0 && b.y1 > b.y0 && shown(b));
  const sub = boxes.find((b) => b.id === SUBTITLE);
  const read = boxes.filter((b) => b.id !== SUBTITLE && (!b.pass || b.credit));
  if (sub) subtitleSeen = true;
  texts = Math.max(texts, read.length);
  for (const b of sub ? [...read, sub] : read) {
    const r = W - (b.y1 > H * lowerFrom ? lowerRight : right);
    const edge = b.x0 < left - TOL ? "left" : b.x1 > r + TOL ? "right" : b.y0 < top - TOL ? "top" : b.y1 > H - bottom + TOL ? "bottom" : "";
    if (edge) hit(`outside|${b.id}|${b.id === SUBTITLE ? "" : b.text}`, { kind: "outside", at: f.t, text: b.id === SUBTITLE ? SUBTITLE : b.text, edge, box: [b.x0, b.y0, b.x1, b.y1].map(Math.round) });
  }
  if (sub)
    for (const b of read) {
      const c = cross(b, sub);
      if (c.w > 4 && c.h > 4) hit(`subtitle|${b.id}|${b.text}`, { kind: "subtitle", at: f.t, text: b.text, box: [b.x0, b.y0, b.x1, b.y1].map(Math.round) });
    }
  if (photoOpt) {
    const shares = boxes
      .filter((b) => b.photo && !b.logo && !b.headline && b.id.startsWith("photo:") && mainPhotos.has(b.id.slice(6).replace(/^sources\//, "")))
      .map((b) => ({ b, share: Math.max(0, Math.min(b.x1, W) - Math.max(b.x0, 0)) / safeWidth }));
    for (const { b, share } of shares) {
      widest.set(b.id, Math.max(widest.get(b.id) ?? 0, share));
      if (share < (shares.length > 1 ? photoPair : photoOne)) hit(`small|${b.id}`, { kind: "small", at: f.t, text: b.id, share: Math.round(share * 100) / 100, box: [b.x0, b.y0, b.x1, b.y1].map(Math.round) });
    }
  }
  for (let i = 0; i < read.length; i++)
    for (let k = i + 1; k < read.length; k++) {
      const c = cross(read[i], read[k]);
      // Labels that only touch are fine: a fifth of the smaller box has to be covered.
      if (c.w > 4 && c.h > 4 && c.w * c.h > 0.2 * Math.min(area(read[i]), area(read[k]))) hit(`overlap|${read[i].id}|${read[i].text}|${read[k].id}|${read[k].text}`, { kind: "overlap", at: f.t, text: read[i].text, other: read[k].text, box: [read[i].x0, read[i].y0, read[i].x1, read[i].y1].map(Math.round) });
    }
}
const defects = [...found.values()].map((e) => e.best).filter((d) => d.seconds >= HOLD - 1e-9).map((d) => ({ ...d, seconds: Math.round(d.seconds * 100) / 100 })).sort((a, b) => a.at - b.at);

if (json) console.log(JSON.stringify({ checked: true, size: { w: W, h: H }, safe: { left, top, right, bottom, lowerFrom, lowerRight }, step: STEP, hold: HOLD, subtitleSeen, defects, ...(photoOpt ? { photos: [...widest].map(([id, share]) => ({ id, share: Math.round(share * 100) / 100 })) } : {}) }));
else {
  for (const d of defects) {
    const what = d.kind === "outside" ? `outside the safe zone (${d.edge})` : d.kind === "subtitle" ? "under the subtitle box" : d.kind === "small" ? `photo only ${Math.round(d.share * 100)} % of the safe width` : `over the text ${JSON.stringify(d.other.slice(0, 24))}`;
    console.log(`BAD at ${d.at.toFixed(2)}s for ${d.seconds.toFixed(2)}s  ${JSON.stringify(d.text.slice(0, 32))} ${what}  box ${d.box.slice(0, 2).join(",")}–${d.box.slice(2).join(",")}`);
  }
  if (!subtitleSeen) console.log(`BAD no box with the id "${SUBTITLE}" was ever reported: subtitles could not be checked against the drawing. Report the subtitle box in window.TEXTS (pass: true).`);
  console.log(defects.length || !subtitleSeen ? `film-check: ${defects.length} defect${defects.length === 1 ? "" : "s"}${subtitleSeen ? "" : ", no subtitle box"} (frame ${W}x${H}, safe zone left ${left} top ${top} right ${right}${lowerRight !== right ? ` / ${lowerRight} below ${Math.round(lowerFrom * 100)} %` : ""} bottom ${bottom})` : `film-check: OK — every text inside the safe zone, clear of the subtitles and of other text (${res.frames.length} moments)`);
}
process.exit(defects.length || !subtitleSeen ? 1 : 0);
