import type { VideoStage } from "./types.js";
import { numbersIn, sentencesOf, spokenWords } from "./script.js";
import { FREEZE_NOTE, MIX_TARGET, SMALL_PHOTO_NOTE, declinedNotes, type FilmIssue, type StyledState } from "./styledFilm.js";

/** What the indicators of a styled film are read from: the job as it is stored. */
export interface MetricJob {
  id: string;
  topic?: string;
  duration?: string;
  script?: { title?: string; scenes?: { lines: { text: string }[]; onScreenText?: string }[] };
  scenes?: { durationSec?: number }[];
  stageLog?: { stage: VideoStage; at: string }[];
  styled?: StyledState;
}

type Steps = { turns: number; output: number; cacheRead: number; calls: number };

export interface FilmMetrics {
  id: string;
  title: string;
  style: string;
  seconds: number;
  /** 1. Round 1: every note, those code measured, and those about where text sits (measured, or worded so by the reviewer). */
  round1?: { issues: number; measured: number; geometry: number; real: number };
  /** 2. Notes the builder declined over all rounds, and those it put down to a frame caught while something was being drawn. */
  declined?: { notes: number; of: number; midDraw: number };
  /** 3. Fix rounds, and whether the last look found nothing. */
  rounds?: { fixes: number; clean: boolean; done: boolean };
  /** 4. The mix of the film as it stands. */
  mix?: { lufs: number; truePeak: number; ok: boolean };
  /** 5. Claude's turns and tokens for the build and for the fixes, and the minutes the video spent producing. */
  build?: Steps;
  fix?: Steps;
  producingMin: number;
  /** 6. Fixes of the built film to the owner's note: calls, turns, and the minutes from the request back to the final review. */
  ownerFix?: { calls: number; turns: number; minutes: number };
  /** 7. How many lessons the script and the build of this film were given. */
  lessons?: { script: number; build: number };
  /** 8. The narration: words, words per second of the film, scenes with a key text, scenes of more than two sentences, sentences with two numbers or more. */
  script?: { words: number; scenes: number; withText: number; longScenes: number; manyNumbers: number };
  filmRate?: number;
  /** 9. Photographs the film shows, and the headline screenshots counted apart. */
  photos?: { used: number; headlines: number; shown?: number; medianShare?: number };
}

/** The mix an explainer is held to when the films are compared: tighter than what sends a film back for a fix (MIX_TARGET). */
export const METRIC_MIX = { lufs: MIX_TARGET.lufs, tolerance: 1.5, maxTruePeak: MIX_TARGET.maxTruePeak };

const GEOMETRY = /cắt|tràn|đè|che khuất|che mất|che lấp|mép|ngoài khung|ngoài vùng|chồng|lấn/i;
const MID_DRAW = /mid-animation|đang (vẽ|viết|chạy|hiện)|(vẽ|viết) dở|chưa (vẽ|viết|hiện) xong|bắt (giữa|trúng|đúng lúc)|giữa (hai|chừng)|caught/i;

export const isGeometry = (x: FilmIssue): boolean => !(x.source === "check" && (x.problem.startsWith(FREEZE_NOTE) || x.problem.startsWith(SMALL_PHOTO_NOTE))) && (x.source === "check" || GEOMETRY.test(x.problem));

/** Notes of round 1 that Gemini made and the builder did not decline: the real faults. Code-measured notes are left out. */
const realFirst = (r: { issues: FilmIssue[]; answer: string } | undefined): number => {
  const no = new Set(declinedNotes(r?.answer ?? ""));
  return (r?.issues ?? []).filter((x, k) => x.source !== "check" && !no.has(k + 1)).length;
};

const minutes = (ms: number) => Math.round(ms / 6000) / 10;

/** The indicators of one styled film; undefined for a video that is not a built styled film. `extra.credits` is the film's CREDITS file. */
export function filmMetrics(job: MetricJob, nowMs = Date.now(), extra?: { credits?: string }): FilmMetrics | undefined {
  const st = job.styled;
  if (!st?.builtKey) return undefined;
  const rv = st.review;
  const first = rv?.rounds[0]?.issues;
  const answers = (rv?.rounds ?? []).flatMap((r) => r.answer.split("\n").filter((l) => declinedNotes(l).length));
  const log = job.stageLog ?? [];
  let producing = 0;
  let owner = 0;
  log.forEach((e, i) => {
    const end = i + 1 < log.length ? new Date(log[i + 1].at).getTime() : nowMs;
    const ms = Math.max(0, end - new Date(e.at).getTime());
    // A fix of the built film goes from the final review straight back to producing; its thumbnail is drawn in the step after.
    const fromReview = log[i - 1]?.stage === "final_review";
    const afterOwnerFix = e.stage === "seo" && log[i - 1]?.stage === "producing" && log[i - 2]?.stage === "final_review";
    if (e.stage === "producing" && i + 1 < log.length) producing += ms;
    if ((e.stage === "producing" && fromReview && i + 1 < log.length) || afterOwnerFix) owner += ms;
  });
  const step = (name: string): Steps | undefined => {
    const u = st.usage?.byStep[name];
    return u ? { turns: u.turns, output: u.output, cacheRead: u.cacheRead, calls: u.calls } : undefined;
  };
  const ownerCalls = step("ceofix");
  const mix = st.mix;
  const scenes = job.script?.scenes;
  const seconds = Math.round(st.spans?.[st.spans.length - 1]?.end ?? (job.scenes ?? []).reduce((n, a) => n + (a.durationSec ?? 0), 0));
  const spoken = scenes ? scenes.map((sc) => sc.lines.map((l) => l.text).join(" ")) : [];
  const photoLines = extra?.credits?.split("\n").filter((l) => l.startsWith("photo:"));
  return {
    id: job.id,
    title: job.script?.title || job.topic || job.id,
    style: st.name,
    seconds,
    round1: rv ? { issues: first?.length ?? 0, measured: first?.filter((x) => x.source === "check").length ?? 0, geometry: first?.filter(isGeometry).length ?? 0, real: realFirst(rv?.rounds[0]) } : undefined,
    declined: rv ? { notes: answers.length, of: rv.rounds.reduce((n, r) => n + r.issues.length, 0), midDraw: answers.filter((l) => MID_DRAW.test(l)).length } : undefined,
    rounds: rv ? { fixes: rv.rounds.length, clean: rv.clean, done: rv.done } : undefined,
    mix: mix ? { ...mix, ok: Math.abs(mix.lufs - METRIC_MIX.lufs) <= METRIC_MIX.tolerance && mix.truePeak <= METRIC_MIX.maxTruePeak } : undefined,
    build: step("film"),
    fix: step("fix"),
    producingMin: minutes(producing),
    lessons: st.lessons ? { script: st.lessons.script?.length ?? 0, build: st.lessons.build?.length ?? 0 } : undefined,
    script: scenes
      ? {
          words: spokenWords({ scenes } as Parameters<typeof spokenWords>[0]),
          scenes: scenes.length,
          withText: scenes.filter((sc) => sc.onScreenText?.trim()).length,
          longScenes: spoken.filter((t) => sentencesOf(t).length > 2).length,
          manyNumbers: spoken.reduce((n, t) => n + sentencesOf(t).filter((x) => numbersIn(x) >= 2).length, 0),
        }
      : undefined,
    filmRate: scenes && seconds ? Math.round((spokenWords({ scenes } as Parameters<typeof spokenWords>[0]) / seconds) * 100) / 100 : undefined,
    photos: photoLines ? { used: photoLines.filter((l) => !l.includes("sources/headline-")).length, headlines: photoLines.filter((l) => l.includes("sources/headline-")).length, ...(st.photos ? { shown: st.photos.shown, medianShare: st.photos.medianShare } : {}) } : undefined,
    ownerFix: ownerCalls ? { calls: ownerCalls.calls, turns: ownerCalls.turns, minutes: minutes(owner) } : undefined,
  };
}

const vi = (text: string) => text.replace(".", ",");
const big = (n: number) => (n >= 1e6 ? `${vi((n / 1e6).toFixed(2))}M` : n >= 1000 ? `${vi((n / 1000).toFixed(1))}K` : String(n));
const steps = (s: Steps | undefined) => (s ? `${s.turns} lượt, ${big(s.output)} token ra, ${big(s.cacheRead)} cache đọc` : "chưa đo");

/** One film's indicators as lines of text, each beside the target it is held to. */
export function formatFilmMetrics(m: FilmMetrics): string {
  const r1 = m.round1;
  const rows: [string, string][] = [
    ["1. Lỗi vòng 1", r1 ? `${r1.issues} lỗi, trong đó ${r1.geometry} về vị trí chữ (máy đo ${r1.measured}), thật ${r1.real}` : "chưa xem bản dựng"],
    ["2. Ghi chú bị bác", m.declined ? `${m.declined.notes}/${m.declined.of}, trong đó ${m.declined.midDraw} vì khung chụp lúc đang vẽ dở` : "chưa xem bản dựng"],
    ["3. Vòng sửa", m.rounds ? `${m.rounds.fixes} vòng, ${m.rounds.clean ? "lần xem cuối sạch" : m.rounds.done ? "hết vòng, lần sửa cuối chưa được xem lại" : "chưa xem xong"}` : "chưa xem bản dựng"],
    ["4. Âm thanh", m.mix ? `${vi(m.mix.lufs.toFixed(1))} LUFS, đỉnh ${vi(m.mix.truePeak.toFixed(1))} dBTP — ${m.mix.ok ? "đạt" : "lệch"}` : "chưa đo (chạy với --measure)"],
    ["5. Token và thời gian", `dựng ${steps(m.build)}; sửa ${steps(m.fix)}; bước dựng ${vi(String(m.producingMin))} phút`],
    ["6. Sửa theo góp ý của bạn", m.ownerFix ? `${m.ownerFix.calls} lần, ${m.ownerFix.turns} lượt, ${vi(String(m.ownerFix.minutes))} phút` : "chưa dùng nút Sửa bản dựng"],
    ["7. Bài học đã dùng", m.lessons && (m.lessons.script || m.lessons.build) ? `kịch bản ${m.lessons.script}, dựng ${m.lessons.build}` : "chưa dùng"],
    ["8. Lời đọc", m.script ? `${m.script.words} tiếng${m.filmRate ? `, ${vi(String(m.filmRate))} tiếng/giây` : ""}; chữ khoá ${m.script.withText}/${m.script.scenes} cảnh; ${m.script.longScenes} cảnh quá 2 câu; ${m.script.manyNumbers} câu nhiều số` : "chưa có"],
    ["9. Ảnh", m.photos ? `${m.photos.used} ảnh (+${m.photos.headlines} ảnh tiêu đề)${m.photos.medianShare !== undefined ? `, ${m.photos.shown} ảnh chính, rộng trung vị ${Math.round(m.photos.medianShare * 100)}% bề ngang vùng an toàn` : ""}` : "chưa có"],
  ];
  return [`${m.id.slice(-4)} · ${m.style} · ${m.seconds} giây · ${m.title}`, ...rows.map(([k, v]) => `  ${k}: ${v}`)].join("\n");
}

export const METRIC_TARGETS = [
  "1. Lỗi vị trí chữ ở vòng 1: nhiều nhất 1 lỗi mỗi phim",
  "2. Ghi chú bị bác vì khung chụp lúc đang vẽ dở: 0",
  "3. Vòng sửa: nhiều nhất 1",
  `4. Âm thanh: ${METRIC_MIX.lufs} ±${vi(String(METRIC_MIX.tolerance))} LUFS, đỉnh không quá ${METRIC_MIX.maxTruePeak} dBTP`,
  "5. Số lượt dựng: giảm 15–25% so với phim cùng độ dài trước đây",
  "6. Sửa theo góp ý của bạn: 5–10 phút mỗi lần",
  "7. Lỗi thật ở vòng 1 (Gemini báo, Claude không bác; không tính máy đo) ở phim có bài học dựng: theo dõi, mốc 10/12 là 4,4 mỗi phim (6 phim xem cả phim: 4,3)",
  "8. Lời đọc (phim 1–2 phút): 230–300 tiếng; chữ khoá: số cảnh trừ 2 trở lên; cảnh quá 2 câu: nhiều nhất 2; câu nhiều số: nhiều nhất 1",
  "9. Ảnh: ít nhất 40% số cảnh có ảnh (không tính ảnh tiêu đề); ảnh chính rộng trung vị từ 85% bề ngang vùng an toàn",
];
