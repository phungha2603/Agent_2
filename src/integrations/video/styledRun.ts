import { agyNeedsCeo } from "../../agents/antigravity.js";
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { saidAt } from "./shots.js";
import { measureMix, shortTermLoudness } from "./music.js";
import { run } from "./clipTools.js";
import { spawn } from "node:child_process";
import { childEnv } from "./env.js";
import { outroSourceLine, sourceRefs, sourceTag } from "./newsSources.js";
import { FILM_CHECK, FILM_REVIEW_ROUNDS, MAIN_PHOTOS, MIX_KIT, OUTRO_SEC, SCENES_SHEET, sceneSheet, FRAME, buildStyledFilm, checkIssues, cuesSrt, filmCues, isStyleChange, mixProblem, stemProblems, STEM_RULES, filmReviewPrompt, filmWatchPrompt, fixStyledFilm, endingProblem, FREEZE, freezeIssues, parseBlack, parseFreeze, parseFilmCheck, parseRmsSeries, parseFilmReview, parseFilmWatch, realitySection, reviewTimes, safeArg, type FilmBrief, type FilmCue, type FilmFrame, type FilmIssue, type FilmStyle, type FixMode } from "./styledFilm.js";
import { langOf } from "./types.js";
import { ownUsed } from "./ownPhotos.js";
import { isMainPhoto, viewerOf } from "./viewerRules.js";
import type { SceneAsset } from "./types.js";
import { COMMONS_PHOTO_SRC, MIX_KIT_SRC, FILM_CHECK_SRC, exists, hash, now, type FilmSpan, type JobWithSource, type VideoService } from "./service.js";

/** The members of VideoService the styled-film steps use. */
export type StyledHost = Pick<VideoService, "deps" | "dataDir" | "library" | "log" | "setPhase" | "save" | "jobDir" | "lessons" | "claudeFor" | "frameAt" | "clipTools" | "voiceScene" | "narrationFile" | "filmStyles" | "failScenes" | "beatPauses" | "afterRender">;

/** After a build: how many of the attached photographs the film shows, for the owner to see; nothing depends on it. */
async function logOwnUsed(host: StyledHost, job: JobWithSource, project: string): Promise<void> {
  const own = job.sourcePhotos?.own ?? [];
  if (!own.length) return;
  const used = ownUsed(await readFile(path.join(project, "CREDITS"), "utf8").catch(() => ""), own);
  const left = own.map((p) => p.file).filter((f) => !used.includes(f));
  host.log(job, `Ảnh đính kèm: dùng ${used.length}/${own.length}${left.length ? ` (chưa dùng: ${left.join(", ")})` : ""}.`);
}

/**
 * A styled film: our voice for every scene, joined into one narration with
 * line and word timings and its subtitles already grouped; then Claude builds
 * the whole film in the style (styledFilm.ts) in the job's film/ folder. Code
 * measures what it can on the build (text against the safe zone, black frames,
 * the mix), Gemini looks at it, and Claude fixes what both found, round after
 * round until a look finds nothing (at most FILM_REVIEW_ROUNDS). A retry
 * repeats neither a finished build nor a finished round. The owner's note at
 * the final review (`ceoFix`) is fixed in the built film, script and voice kept.
 */
export async function produceStyled(
  host: StyledHost,
  job: JobWithSource, signal: AbortSignal): Promise<void> {
  const script = job.script!;
  const dir = host.jobDir(job.id);
  await mkdir(dir, { recursive: true });
  const voiced: SceneAsset[] = [];
  const errors: { scene: number; error: string }[] = [];
  host.setPhase(job, "Giọng đọc");
  for (const [i, scene] of script.scenes.entries()) {
    if (signal.aborted) return;
    host.log(job, `Cảnh ${i + 1}/${script.scenes.length}: giọng đọc…`);
    try {
      const a = await host.voiceScene(job, scene, i, dir, undefined, signal);
      const said = saidAt(a.captions, scene.triggerWord);
      voiced.push({ ...a, image: "", triggerMs: said === undefined ? undefined : Math.round(said * 1000) });
    } catch (err) {
      if (signal.aborted) return;
      errors.push({ scene: i + 1, error: `Giọng đọc: ${(err as Error).message}` });
    }
  }
  host.failScenes(job, errors);
  job.scenes = voiced;
  const project = path.join(dir, "film");
  await mkdir(project, { recursive: true });
  const narration = await host.narrationFile(job.id);
  await copyFile(narration.path, path.join(project, "narration.wav"));
  // Line and word timings over the whole narration, so the film needs no speech recognition;
  // per scene, its stretch, the silence put before it and the second its trigger words are said.
  const pauses = host.beatPauses(job);
  let at = 0;
  const lines: { scene: number; text: string; start: number; end: number }[] = [];
  const words: { text: string; start: number; end: number }[] = [];
  const spans: FilmSpan[] = [];
  for (const [i, a] of voiced.entries()) {
    if (pauses[i]) {
      // The silence closes the scene before it, so the stretches stay end to end.
      at += pauses[i];
      spans[i - 1].end = +at.toFixed(3);
    }
    for (const c of a.captions) {
      lines.push({ scene: i + 1, text: c.text, start: +(at + c.start).toFixed(3), end: +(at + c.end).toFixed(3) });
      for (const w of c.words ?? []) words.push({ text: w.text, start: +(at + w.start).toFixed(3), end: +(at + w.end).toFixed(3) });
    }
    const word = script.scenes[i].triggerWord;
    spans.push({ scene: i + 1, start: +at.toFixed(3), end: +(at + a.durationSec).toFixed(3), ...(pauses[i] ? { pauseBefore: pauses[i] } : {}), ...(word && a.triggerMs !== undefined ? { trigger: { words: word, at: +(at + a.triggerMs / 1000).toFixed(3) } } : {}) });
    at += a.durationSec;
  }
  const cues = filmCues(lines, at, job.format);
  // Films made under the ending rules hold their closing picture after the last word; the narration's own length stays `seconds`.
  const refs = sourceRefs(job);
  const sourceLine = job.styled?.ending ? outroSourceLine(refs, langOf(job)) : undefined;
  const outro = job.styled?.ending ? { start: +at.toFixed(3), end: +(at + OUTRO_SEC).toFixed(3), ...(sourceLine ? { sourceLine } : {}) } : undefined;
  await writeFile(path.join(project, "narration.json"), JSON.stringify({ seconds: +at.toFixed(3), scenes: spans, ...(outro ? { outro: { start: outro.start, end: outro.end } } : {}), cues, lines, words }, null, 1));
  const st = job.styled!;
  st.spans = spans.map(({ scene, start, end }) => ({ scene, start, end }));
  const style = (await host.filmStyles()).find((s) => s.slug === st.slug);
  if (!style) throw new Error(`Không còn phong cách "${st.name}" trong Lemo-Opuscar.`);
  const film = path.join(project, "film.mp4");
  // A change of style is a request to the writers: the script that followed it is what the film is built from.
  const requests = job.feedback.filter((f) => !isStyleChange(f));
  const key = hash("film", style.slug, job.format, langOf(job), job.sourcePhotos?.on ? "photos" : "", script.title, st.idea ?? "", at.toFixed(2), requests.join("\n"), JSON.stringify(script.scenes.map((sc) => [sc.lines.map((l) => l.text), sc.visual, sc.onScreenText ?? "", sc.triggerWord ?? ""])));
  const built = st.builtKey === key && (await exists(film));
  // The subtitles of a built film are the builder's: ours are only its starting point.
  if (!built) await writeFile(path.join(project, langOf(job) === "en" ? "subtitles_en.srt" : "subtitles_vi.srt"), cuesSrt(cues));
  // A note waiting to be fixed in place goes into a build from scratch as one more note.
  if (!built && st.ceoFix) {
    st.filmNotes = [...(st.filmNotes ?? []), st.ceoFix];
    st.ceoFix = undefined;
  }
  const check = await copyFile(FILM_CHECK_SRC, path.join(project, FILM_CHECK)).then(() => true, () => false);
  // What every build would otherwise write or read again: the scenes as one page, the mixing plumbing.
  await writeFile(path.join(project, SCENES_SHEET), sceneSheet(script, spans, at, outro, { refs, lang: langOf(job) }));
  const kit = await copyFile(MIX_KIT_SRC, path.join(project, MIX_KIT)).then(() => true, () => false);
  // The photographs large enough to be a scene's main picture: the geometry check measures only these.
  const photoRules = viewerOf(job)?.photos;
  if (photoRules) await writeFile(path.join(project, MAIN_PHOTOS), `${(job.sourcePhotos?.items ?? []).filter((p) => isMainPhoto(p, photoRules)).map((p) => p.file).join("\n")}\n`);
  // The lessons of a build are fixed when it starts: a resumed or finished build keeps its own, so a lesson approved later never rebuilds a film.
  if (!built && st.buildingKey !== key) st.lessons = { ...st.lessons, build: host.lessons.forPrompt("build") };
  const brief: FilmBrief & { model?: string } = {
    sight: !!viewerOf(job)?.sight,
    photoRules,
    language: job.language,
    lib: host.deps.styledFilm!.lib,
    style,
    project,
    script,
    format: job.format,
    seconds: at,
    outro: outro ? OUTRO_SEC : undefined,
    sources: refs,
    sourceLine,
    idea: st.idea,
    notes: [...requests, ...(st.filmNotes ?? [])],
    ownerNotes: job.notes,
    audience: job.audience,
    referenceBrief: job.referenceBrief,
    musicMood: job.musicMood || script.music,
    reality: realitySection(job.research ?? "") || undefined,
    fontsDir: await filmFonts(host, ),
    check,
    kit,
    library: host.library,
    model: host.deps.styledFilm!.model,
    photos: job.sourcePhotos?.on ? { items: job.sourcePhotos.items ?? [], commons: true } : undefined,
    lessons: st.lessons?.build?.map((l) => l.text),
  };
  if (brief.photos) await copyFile(COMMONS_PHOTO_SRC, path.join(project, "commons-photo.mjs")).catch(() => {});
  if (!built) {
    const resumed = st.buildingKey === key;
    // What an earlier version of the film rendered is not this film: without these, an old cut would pass for the new build and an old poster for its thumbnail.
    if (!resumed) await Promise.all(["film.mp4", "poster.jpg"].map((f) => rm(path.join(project, f), { force: true })));
    st.buildingKey = key;
    await host.save();
    host.log(job, `Claude dựng phim phong cách "${style.name}" bằng code (vẽ, nhạc, phụ đề)${resumed ? ", làm tiếp từ phần lần chạy trước đã xong" : ""} — thường 30–90 phút, tốn nhiều hạn mức Claude…`);
    host.setPhase(job, resumed ? "Claude dựng tiếp phim" : "Claude dựng phim");
    await buildStyledFilm(host.claudeFor(job, "film"), { ...brief, resumed }, signal);
    if (signal.aborted) return;
    st.builtKey = key;
    await host.save();
    await logOwnUsed(host, job, project);
  } else if (st.ceoFix) {
    const asked = st.ceoFix.split("\n").map((l) => l.trim()).filter(Boolean);
    host.log(job, "Claude sửa bản dựng theo yêu cầu của bạn, giữ kịch bản và giọng — thường 5–10 phút…");
    host.setPhase(job, "Claude sửa theo góp ý của bạn");
    const answer = await fixStyledFilm(host.claudeFor(job, "ceofix"), { ...brief, mode: "ceo", issues: asked.map((problem) => ({ scene: 1, at: 0, problem, fix: "" })) }, signal);
    if (signal.aborted) return;
    if (answer) host.log(job, `Claude: ${answer.slice(-1200)}`);
    await logOwnUsed(host, job, project);
    st.filmNotes = [...(st.filmNotes ?? []), st.ceoFix];
    st.ceoFix = undefined;
    // The cut changed: one more look at it, and one more fix at most.
    st.review = { key, at: now(), rounds: [], clean: false, done: false, maxRounds: 1 };
    await host.save();
  }
  if ((host.deps.collab?.reviewRounds ?? 0) > 0) {
    if (st.review?.key !== key) st.review = { key, at: now(), rounds: [], clean: false, done: false };
    const rv = st.review;
    const cap = rv.maxRounds ?? FILM_REVIEW_ROUNDS;
    // Measure and look, fix, look again: until a look finds nothing, at most `cap` rounds. Finished rounds survive a retry.
    while (!rv.done) {
      const round = rv.rounds.length + 1;
      // What code can measure joins the first round: Gemini sees a frame or two a scene, code reads every text box of the page.
      if (round === 1) host.setPhase(job, `Máy đo · vòng 1/${cap}`);
      const measured = round === 1 ? await measureStyledFilm(host, job, film, brief, spans, signal) : [];
      if (signal.aborted) return;
      host.setPhase(job, `Gemini xem · vòng ${round}/${cap}`);
      const look = await reviewStyledFilm(host, job, film, style, spans, cues, rv.rounds, cap, signal);
      if (signal.aborted) return;
      if (!look && !measured.length) {
        // Gemini could not look (or is not set up): leave rv.done false for a later retry, and go on with the film as built.
        rv.at = now();
        await host.save();
        break;
      }
      const issues = [...measured, ...(look?.issues ?? [])].sort((a, b) => a.at - b.at);
      if (!issues.length) Object.assign(rv, { clean: true, done: true });
      else {
        for (const x of issues) host.log(job, `${x.source === "check" ? "Máy đo" : "Gemini"} · vòng ${round} · cảnh ${x.scene} (${x.at.toFixed(1)} giây): ${x.problem}${x.fix ? ` → ${x.fix}` : ""}`);
        host.log(job, `Vòng ${round}/${cap}: Claude sửa ${issues.length} lỗi${measured.length ? ` (${measured.length} do máy đo, ${issues.length - measured.length} do Gemini thấy)` : " Gemini tìm thấy"} rồi dựng lại phim…`);
        host.setPhase(job, `Claude sửa ${issues.length} lỗi · vòng ${round}/${cap}`);
        const answer = await fixStyledFilm(host.claudeFor(job, "fix"), { ...brief, issues, mode: look?.via ?? "frames", earlier: rv.rounds.map((r) => r.answer) }, signal);
        if (signal.aborted) return;
        if (answer) host.log(job, `Claude: ${answer.slice(-1200)}`);
        rv.rounds.push({ issues, answer });
        if (rv.rounds.length >= cap) {
          rv.done = true;
          host.log(job, `⚠ Đã đủ ${cap} vòng xem và sửa — lần sửa cuối chưa được Gemini xem lại, bạn kiểm tra các giây được ghi ở màn xem video.`);
        }
      }
      rv.at = now();
      await host.save();
    }
  }
  // Gemini judges the picture and cannot judge the mix: the first round measured it for the fix; this is the film as it now stands.
  host.setPhase(job, "Đo âm thanh");
  const mix = await measureMix(film, host.deps.ffmpeg).catch(() => undefined);
  const mixBad = mixProblem(mix);
  st.mix = mix;
  if (mix) host.log(job, mixBad ? `⚠ Âm thanh phim lệch mục tiêu: ${mixBad}. Bấm "Sửa bản dựng" ở màn xem video để Claude chỉnh mix.` : `Âm thanh phim đạt: ${mix.lufs.toFixed(1)} LUFS, đỉnh ${mix.truePeak.toFixed(1)} dBTP.`);
  const name = `film-${hash(String(Date.now()))}.mp4`; // a new name per build, so the browser never shows a cached old cut
  await copyFile(film, path.join(dir, name));
  job.output = name;
  const sec = (await host.clipTools().duration(path.join(dir, name))) ?? at;
  // The builder's poster is a frame without subtitles; a frame cut from the film always carries the burned-in subtitle.
  const poster = path.join(project, "poster.jpg");
  if (((await stat(poster).catch(() => undefined))?.size ?? 0) > 5000) {
    const thumb = `thumb-${name}.jpg`;
    await copyFile(poster, path.join(dir, thumb));
    job.thumbnail = thumb;
  } else job.thumbnail = (await host.frameAt(path.join(dir, name), path.join(dir, `thumb-${name}.png`), sec * 0.3, signal)) ? `thumb-${name}.png` : undefined;
  if (signal.aborted) return;
  job.thumbFrame = job.thumbnail;
  // maxRounds marks a cut the owner had fixed in place: its script, and so its publishing pack, did not change.
  host.afterRender(job, `Phim phong cách "${style.name}" đã xong (${Math.round(sec)} giây).`, st.review?.key === key && st.review.maxRounds !== undefined);
}

/** The shared fonts a styled film may copy from (data/video/fonts), or undefined when the folder holds none. */
async function filmFonts(
  host: StyledHost,
  ): Promise<string | undefined> {
  const dir = path.join(host.dataDir, "fonts");
  return (await readdir(dir).catch(() => [] as string[])).some((f) => /\.(ttf|otf|woff2?)$/i.test(f)) ? dir : undefined;
}

/**
 * What code can tell about a built film without a model: text outside the safe zone, under the
 * subtitle box or over other text (the page's own window.TEXTS, read by filmCheck.mjs in the
 * library's headless browser), wholly black stretches, stretches where the whole frame stands
 * still while the voice speaks, and a mix off its target. Each becomes a
 * note for the builder. Anything that cannot be measured is skipped with a line in the log.
 */
async function measureStyledFilm(
  host: StyledHost,
  job: JobWithSource, film: string, brief: FilmBrief, spans: FilmSpan[], signal: AbortSignal): Promise<FilmIssue[]> {
  const issues: FilmIssue[] = [];
  const sceneAt = (t: number) => Math.max(1, spans.findIndex((sp) => t >= sp.start && t < sp.end) + 1 || spans.length);
  if ((await exists(path.join(brief.lib, "core", "render", "page.mjs"))) && (await exists(path.join(brief.project, "index.html")))) {
    const { w, h } = FRAME[job.format];
    const out = await outputOf(process.execPath, [FILM_CHECK_SRC, brief.project, "--lib", brief.lib, "--size", `${w}x${h}`, "--safe", safeArg(job.format), ...(brief.photoRules ? ["--photos", `${brief.photoRules.check},${brief.photoRules.pair}`, "--main", path.join(brief.project, MAIN_PHOTOS)] : []), "--json"], signal, 900_000);
    if (signal.aborted) return [];
    const report = parseFilmCheck(out);
    if (!report) host.log(job, "⚠ Máy chưa đo được vị trí chữ của phim (trang không khai báo window.TEXTS hoặc không mở được) — phần này chỉ còn Gemini xem.");
    else {
      if (!report.subtitleSeen) host.log(job, "⚠ Trang phim không khai báo hộp phụ đề trong window.TEXTS: máy không đo được phụ đề đè hình.");
      const found = checkIssues(report.defects, spans, 12, brief.photoRules?.main);
      if (brief.photoRules) {
        const shares = report.photos.map((x) => x.share).sort((a, b) => a - b);
        job.styled!.photos = { shown: shares.length, medianShare: shares.length ? shares[shares.length >> 1] : 0 };
        // A photograph the script and CREDITS give as shown, large enough to measure, that the page never declared in window.TEXTS: the check cannot see its size.
        const credited = (await readFile(path.join(brief.project, "CREDITS"), "utf8").catch(() => "")).split("\n").filter((l) => l.startsWith("photo:")).map((l) => l.slice(6).split("|")[0].trim().replace(/^sources\//, ""));
        const main = new Set((await readFile(path.join(brief.project, MAIN_PHOTOS), "utf8").catch(() => "")).split("\n").map((x) => x.trim()).filter(Boolean));
        for (const f of credited.filter((x) => main.has(x) && !report.photos.some((y) => y.id.endsWith(x)))) found.push({ scene: 1, at: 0, problem: `Trang chưa khai báo ảnh "${f}" trong window.TEXTS (photo: true), máy đo không đo được cỡ ảnh`, fix: `Khai báo ảnh trong window.TEXTS: {id: "photo:${f}", text: "", x0, y0, x1, y1, pass: true, photo: true}`, source: "check" });
      }
      host.log(job, found.length ? `Máy đo vị trí chữ suốt phim: ${report.defects.length} chỗ chữ ra ngoài vùng an toàn, bị phụ đề đè hoặc đè nhau.` : "Máy đo vị trí chữ suốt phim: không chỗ nào ra ngoài vùng an toàn hay đè nhau.");
      issues.push(...found);
    }
  }
  const seconds = spans[spans.length - 1]?.end ?? 0;
  const black = await run(host.deps.ffmpeg ?? "ffmpeg", ["-hide_banner", "-nostats", "-i", film, "-vf", `blackdetect=d=1:pic_th=0.995:pix_th=0.06,freezedetect=n=${FREEZE.noise}:d=${FREEZE.minSec}`, "-an", "-f", "null", "-"], 20_000, { signal, timeoutMs: 600_000 }).catch(() => "");
  if (signal.aborted) return [];
  // A fade from black at the very start, or to black at the very end, is a choice; a black second in between is a break.
  for (const b of parseBlack(black).filter((x) => x.start > 0.5 && x.end < seconds - 0.5).slice(0, 4)) {
    issues.push({ scene: sceneAt(b.start), at: +b.start.toFixed(1), problem: `Khung hình đen hoàn toàn từ giây ${b.start.toFixed(1)} tới ${b.end.toFixed(1)}`, fix: "Nối liền hai cảnh; chỉ giữ nếu khung đen là chủ ý của phong cách", source: "check" });
  }
  if (!black) host.log(job, "⚠ Máy chưa đo được đứng hình (ffmpeg không chạy được).");
  else {
    const still = freezeIssues(parseFreeze(black, seconds), spans, parseBlack(black));
    host.log(job, still.length ? `Máy đo đứng hình: ${still.length} quãng cả khung đứng yên từ ${FREEZE.minSec} giây khi giọng đang đọc.` : "Máy đo đứng hình: không quãng nào cả khung đứng yên khi giọng đang đọc.");
    issues.push(...still);
  }
  const mixBad = mixProblem(await measureMix(film, host.deps.ffmpeg).catch(() => undefined));
  if (mixBad) issues.push({ scene: 1, at: 0, problem: `Âm thanh cả phim lệch mục tiêu: ${mixBad}`, fix: "Hạ hoặc nâng bản mix, xử lý đỉnh âm, rồi mux lại bằng mux.sh", source: "check" });
  issues.push(...(await measureStems(host, job, brief.project, sceneAt)));
  if (brief.outro) issues.push(...(await measureEnding(host, job, film, brief.outro, spans, signal)));
  return issues;
}

/** The outro of a film made under the ending rules: held after the last word, the music resolving to silence by the last frame. */
async function measureEnding(host: StyledHost, job: JobWithSource, film: string, outro: number, spans: FilmSpan[], signal: AbortSignal): Promise<FilmIssue[]> {
  const voiceEnd = spans[spans.length - 1]?.end ?? 0;
  const duration = await host.clipTools().duration(film);
  const out = await outputOf(host.deps.ffmpeg ?? "ffmpeg", ["-hide_banner", "-nostats", "-ss", String(voiceEnd), "-i", film, "-vn", "-af", "aresample=48000,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-"], signal, 120_000);
  if (signal.aborted) return [];
  const rms = parseRmsSeries(out);
  if (duration === undefined || !rms.length) {
    host.log(job, "⚠ Máy chưa đo được đuôi phim (ffmpeg không đọc được âm thanh sau chữ cuối).");
    return [];
  }
  const problem = endingProblem({ duration, voiceEnd, outro, rms });
  host.log(job, `Máy đo đuôi phim: ${(duration - voiceEnd).toFixed(1)} giây sau chữ cuối, tiếng ở khung cuối ${rms[rms.length - 1].toFixed(0)} dBFS.`);
  return problem ? [{ scene: spans.length, at: +voiceEnd.toFixed(1), problem, fix: 'Kéo dài phim tới hết đuôi phim (narration.json "outro"), giữ hình kết, cho nhạc đi tới nốt kết rồi tắt dần tới khung cuối; mux lại', source: "check" }] : [];
}

/** The layers the builder wrote to out/stems against the voice: notes for the builder when the pen, chalk or music sits too close to it. */
export async function measureStems(
  host: StyledHost,
  job: JobWithSource, project: string, sceneAt: (t: number) => number): Promise<FilmIssue[]> {
  const dir = path.join(project, "out", "stems");
  const ff = host.deps.ffmpeg ?? "ffmpeg";
  const hasVoice = await exists(path.join(dir, "voice.wav"));
  const hasFoley = await exists(path.join(dir, "foley.wav"));
  const level = (n: string) => shortTermLoudness(path.join(dir, `${n}.wav`), ff).catch(() => undefined);
  if (!hasVoice || !hasFoley) {
    return [{ scene: 1, at: 0, problem: `Thiếu ${[!hasVoice && "out/stems/voice.wav", !hasFoley && "out/stems/foley.wav"].filter(Boolean).join(", ")} nên máy không đo được tiếng động dưới giọng`, fix: "Ghi các lớp âm thanh ra out/stems như mục Sound craft, rồi mux lại", source: "check" }];
  }
  const [voice, foley, music] = await Promise.all([level("voice"), level("foley"), exists(path.join(dir, "music.wav")).then((ok) => (ok ? level("music") : undefined))]);
  if (!voice || !foley) {
    host.log(job, "⚠ Máy chưa đo được tiếng động dưới giọng (ffmpeg không đọc được stems).");
    return [];
  }
  const issues: FilmIssue[] = [];
  const f = stemProblems(voice, foley, STEM_RULES.foleyUnder, "Tiếng động chất liệu", STEM_RULES.foleyClosest);
  const m = music ? stemProblems(voice, music, STEM_RULES.musicUnder, "Nhạc nền") : undefined;
  const fix = "Hạ tiếng chất liệu/nhạc, cho nó nhỏ xuống dưới mỗi câu nói và khoét 2–4 kHz; ghi lại stems rồi mux lại";
  if (f.problem) issues.push({ scene: sceneAt(f.closestAt), at: +f.closestAt.toFixed(1), problem: f.problem, fix, source: "check" });
  if (m?.problem) issues.push({ scene: sceneAt(m.closestAt), at: +m.closestAt.toFixed(1), problem: m.problem, fix, source: "check" });
  host.log(job, `Máy đo tiếng dưới giọng: tiếng động thấp hơn giọng ${Number.isFinite(f.median) ? f.median.toFixed(1) : "?"} LU (gần nhất ${Number.isFinite(f.closestGap) ? f.closestGap.toFixed(1) : "?"})${m ? `, nhạc ${Number.isFinite(m.median) ? m.median.toFixed(1) : "?"} LU` : ""}.`);
  return issues;
}

/** What a command printed on stdout, whatever its exit code ("" when it could not run): a check that finds defects exits non-zero. */
function outputOf(bin: string, args: string[], signal: AbortSignal, timeoutMs: number): Promise<string> {
  if (signal.aborted) return Promise.resolve("");
  return new Promise((resolve) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], env: childEnv() });
    let out = "";
    const stop = () => p.kill("SIGKILL");
    const timer = setTimeout(stop, timeoutMs);
    signal.addEventListener("abort", stop, { once: true });
    const done = (text: string) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve(text);
    };
    p.stdout!.on("data", (c) => (out = (out + c).slice(-2_000_000)));
    p.on("error", () => done(""));
    p.on("close", () => done(out));
  });
}

/**
 * Gemini looks at the built film for what its builder cannot see in its
 * own work: wrong Vietnamese on screen, text cut off, subtitles over the
 * action, a picture that does not show what is said. The whole film as a
 * video when Gemini web is set up (`via: "video"`), else frames of it — per
 * scene, just after its trigger words and near its end. undefined = it could
 * not look (the film is used as built); a lost sign-in stops the video.
 */
async function reviewStyledFilm(
  host: StyledHost,
  job: JobWithSource,
  film: string,
  style: FilmStyle,
  spans: FilmSpan[],
  cues: FilmCue[],
  earlier: { issues: FilmIssue[]; answer: string }[],
  cap: number,
  signal: AbortSignal,
): Promise<{ issues: FilmIssue[]; via: FixMode } | undefined> {
  if (host.deps.filmWatch) {
    try {
      return { issues: await watchStyledFilm(host, job, film, style, spans, cues, earlier, cap, signal), via: "video" };
    } catch (e) {
      if (signal.aborted) return undefined;
      const canFrames = Boolean(host.deps.strong && host.deps.aiFixModels);
      host.log(job, `⚠ Gemini web không xem được cả phim (${(e as Error).message.slice(0, 200)}) — ${canFrames ? "xem từng khung hình qua agy." : "dùng phim như Claude đã dựng."}`);
      if (!canFrames) return undefined;
    }
  }
  if (!host.deps.strong || !host.deps.aiFixModels) return undefined;
  const model = host.deps.aiFixModels.review;
  const out = path.join(host.jobDir(job.id), "film-review");
  try {
    await rm(out, { recursive: true, force: true });
    await mkdir(out, { recursive: true });
    const frames: FilmFrame[] = [];
    for (const [k, t] of reviewTimes(spans.map((s) => ({ start: s.start, end: s.end, triggerAt: s.trigger?.at }))).entries()) {
      if (signal.aborted) return undefined;
      const file = path.join(out, `frame-${String(k + 1).padStart(2, "0")}.jpg`);
      if (!(await host.frameAt(film, file, t.at, signal))) continue;
      // The whole subtitle on screen then, not the three or four words being said.
      const heard = cues.find((c) => t.at >= c.start && t.at <= c.end) ?? cues.filter((c) => c.start <= t.at).pop();
      frames.push({ file, scene: t.scene, at: t.at, said: heard?.text ?? "", trigger: t.trigger ? spans[t.scene - 1].trigger?.words : undefined, picture: job.script!.scenes[t.scene - 1].visual });
    }
    // A film with an outro: one more look at the closing picture, after the last word.
    if (job.styled?.ending && spans.length) {
      const start = spans[spans.length - 1].end;
      const at = +(start + OUTRO_SEC * 0.7).toFixed(1);
      const total = await host.clipTools().duration(film);
      const file = path.join(out, `frame-${String(frames.length + 1).padStart(2, "0")}.jpg`);
      const line = outroSourceLine(sourceRefs(job), langOf(job));
      if (total !== undefined && at <= total - 0.2 && (await host.frameAt(film, file, at, signal))) {
        frames.push({ file, scene: spans.length, at, said: "", outro: true, picture: `the outro: the closing picture of the film, complete and holding; nothing new arrives${line ? `; a small line reads "${line}"` : ""}` });
      }
    }
    if (!frames.length) throw new Error("không lấy được khung hình nào từ film.mp4");
    host.log(job, `Vòng ${earlier.length + 1}/${cap}: Gemini ${model} xem ${frames.length} khung hình của phim${earlier.length ? " sau khi Claude sửa" : ""}: chữ tiếng Việt, phụ đề, hình có khớp lời…`);
    // The groups go to agy together; its own queue (ANTIGRAVITY_CONCURRENCY) decides how many run at once.
    const groups: FilmFrame[][] = [];
    for (let k = 0; k < frames.length; k += 6) groups.push(frames.slice(k, k + 6));
    const settled = await Promise.allSettled(
      groups.map(async (group) => {
        const groupScenes = new Set(group.map((f) => f.scene));
        // Only include earlier round notes relevant to this 6-frame group to keep prompt focused and compact.
        const scopedEarlier = earlier
          .map((r) => ({ issues: r.issues.filter((it) => groupScenes.has(it.scene)), answer: r.answer }))
          .filter((r) => r.issues.length > 0);
        const prompt = filmReviewPrompt({ sight: !!viewerOf(job)?.sight, bigPhotos: !!viewerOf(job)?.photos, ownPhotos: !!job.sourcePhotos?.own?.length, language: job.language, photos: !!job.sourcePhotos?.on, title: job.script!.title, style, format: job.format, idea: job.styled?.idea, frames: group, earlier: scopedEarlier });
        const extra = { model, files: group.map((f) => f.file) };
        const res = await host.deps.strong!.ask(prompt, signal, undefined, extra);
        try {
          return parseFilmReview(res.text, group);
        } catch (err) {
          if (signal.aborted) throw err;
          const again = await host.deps.strong!.ask(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, signal, undefined, extra);
          return parseFilmReview(again.text, group);
        }
      }),
    );
    const found: FilmIssue[][] = [];
    let failedGroups = 0;
    for (const r of settled) {
      if (r.status === "fulfilled") found.push(r.value);
      else {
        if (agyNeedsCeo(r.reason)) throw r.reason;
        failedGroups++;
        if (!signal.aborted) host.log(job, `⚠ Một nhóm khung hình không xem được (${(r.reason as Error)?.message?.slice(0, 160) ?? "lỗi"}) — tiếp tục với các nhóm còn lại.`);
      }
    }
    if (!found.length && failedGroups > 0) throw new Error("mọi nhóm khung hình đều không xem được");
    const issues = found.flat().sort((a, b) => a.at - b.at);
    if (!issues.length) host.log(job, "Gemini xem xong: không thấy lỗi nào trong các khung hình.");
    return { issues, via: "frames" };
  } catch (e) {
    if (signal.aborted) return undefined;
    if (agyNeedsCeo(e)) throw e;
    host.log(job, `⚠ Gemini không xem được bản dựng (${(e as Error).message.slice(0, 200)}) — dùng phim như Claude đã dựng.`);
    return undefined;
  }
}

/**
 * The look of reviewStyledFilm with the whole film handed over as a video (a 720-pixel copy
 * with its sound) to Gemini on gemini.google.com, so it sees motion and hears the narration it reads
 * the subtitles against. Throws when it could not look; the caller then falls back to frames.
 */
async function watchStyledFilm(
  host: StyledHost,
  job: JobWithSource,
  film: string,
  style: FilmStyle,
  spans: FilmSpan[],
  cues: FilmCue[],
  earlier: { issues: FilmIssue[]; answer: string }[],
  cap: number,
  signal: AbortSignal,
): Promise<FilmIssue[]> {
  const { model, watch } = host.deps.filmWatch!;
  const out = path.join(host.jobDir(job.id), "film-review");
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  // Text must stay readable on a phone (Vietnamese diacritics), so the short side keeps 720 pixels; the rest is squeezed to upload fast.
  const small = path.join(out, "film-watch.mp4");
  await run(host.deps.ffmpeg ?? "ffmpeg", ["-v", "error", "-y", "-i", film, "-vf", "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-movflags", "+faststart", small], 800, { signal, timeoutMs: 600_000 });
  const seconds = (await host.clipTools().duration(small)) ?? spans[spans.length - 1]?.end ?? 0;
  const refs = sourceRefs(job);
  const scenes = spans.map((sp, i) => ({
    scene: sp.scene,
    start: sp.start,
    end: sp.end,
    said: cues.filter((c) => c.scene === sp.scene).map((c) => c.text).join(" "),
    picture: job.script!.scenes[i].visual,
    trigger: sp.trigger,
    sourceTag: sourceTag(job.script!.scenes[i].source, refs, langOf(job)),
  }));
  const voiceEnd = spans[spans.length - 1]?.end ?? 0;
  const outro = job.styled?.ending ? { start: voiceEnd, end: voiceEnd + OUTRO_SEC, sourceLine: outroSourceLine(refs, langOf(job)) } : undefined;
  const prompt = filmWatchPrompt({ sight: !!viewerOf(job)?.sight, bigPhotos: !!viewerOf(job)?.photos, ownPhotos: !!job.sourcePhotos?.own?.length, outro, language: job.language, photos: !!job.sourcePhotos?.on, title: job.script!.title, style, format: job.format, idea: job.styled?.idea, seconds, scenes, earlier });
  host.log(job, `Vòng ${earlier.length + 1}/${cap}: Gemini ${model} xem cả phim (${Math.round(seconds)} giây) trên gemini.google.com${earlier.length ? " sau khi Claude sửa" : ""}: chữ tiếng Việt, phụ đề, hình khớp lời, chuyển động và âm thanh…`);
  const text = await watch(prompt, [small], signal);
  let issues: FilmIssue[];
  try {
    issues = parseFilmWatch(text, scenes, seconds);
  } catch (err) {
    if (signal.aborted) throw err;
    const again = await watch(`${prompt}\n\nYour previous answer could not be used: ${(err as Error).message}. Answer again with only the corrected \`\`\`json block.`, [small], signal);
    issues = parseFilmWatch(again, scenes, seconds);
  }
  issues.sort((a, b) => a.at - b.at);
  if (!issues.length) host.log(job, "Gemini xem xong cả phim: không thấy lỗi nào.");
  return issues;
}

