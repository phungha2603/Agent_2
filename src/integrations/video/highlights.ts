import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UserError } from "../../orchestrator/scheduler.js";
import { writeFileAtomic } from "../../store/atomicWrite.js";

export interface HighlightClub { id: number; name: string; league: number; aliases: string[]; channelId?: string; channelTitle?: string }
export interface HighlightLeague { id: number; name: string; channelId?: string; channelTitle?: string }
export interface HighlightClubs { season: number; leagues: HighlightLeague[]; clubs: HighlightClub[] }

/** Reads highlightClubs.json next to this file. */
export function loadHighlightClubs(): HighlightClubs {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "highlightClubs.json");
  return JSON.parse(readFileSync(file, "utf8")) as HighlightClubs;
}

export interface Fixture { id: number; league: number; kickoff: string; home: { id: number; name: string }; away: { id: number; name: string }; score?: [number, number] }
/** What the matcher reads of a job; from VideoService.highlightSource. */
export interface HighlightJob { topic: string; title: string; sources: string; createdAt: string }
export interface HighlightItem { videoId: string; title: string; channelId: string; channelTitle: string; publishedAt: string; durationSec: number; mode: "embed" | "link"; source: "auto" | "manual"; addedAt: string }
export type HighlightStatus = "no_match" | "ambiguous" | "searching" | "found" | "ended";
export interface HighlightState { status: HighlightStatus; fixture?: Fixture; items: HighlightItem[]; dismissed: string[]; checkedAt?: string; error?: string }

export interface YoutubeVideo {
  id: string;
  status: { embeddable?: boolean; privacyStatus?: string };
  snippet: { channelId: string; channelTitle: string; title: string; liveBroadcastContent?: string };
  contentDetails: { duration: string; regionRestriction?: { allowed?: string[]; blocked?: string[] } };
}
export interface HighlightApi {
  /** Fixtures of the six leagues on one UTC day. */
  fixtures(date: string): Promise<Fixture[]>;
  /** A channel's uploads, newest first, back to `fromMs`. */
  uploads(channelId: string, fromMs: number): Promise<{ videoId: string; title: string; publishedAt: string }[]>;
  videos(ids: string[]): Promise<YoutubeVideo[]>;
  channels(ids: string[]): Promise<{ id: string; title: string; subscribers: number; videos: number }[]>;
}

const DAY = 86_400_000;
const REGION = "VN";
export const HIGHLIGHT_LEAGUES = [39, 140, 135, 78, 61, 2];
const SEARCH_HOURS = 72;
const RECHECK_MIN = 60;
const MAX_ITEMS = 2;
const YT_DAILY = 1500;
const AF_DAILY = 40;

type Pool = { id: number; names: string[] }[];
type ClubMap = Map<number, HighlightClub>;

const normWord = (w: string): string => w.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Words of a text. `joined`: only spaces, apostrophes or dots lie between this word and the one before ("Man City", "M'gladbach", "1. FC"), so the two may belong to one name; a hyphen or any other sign separates names ("INTER-MILAN"). */
export const tokens = (text: string): { raw: string; norm: string; joined: boolean }[] => {
  const out: { raw: string; norm: string; joined: boolean }[] = [];
  let end = 0;
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    out.push({ raw: m[0], norm: normWord(m[0]), joined: /^[\s'’.]*$/.test(text.slice(end, m.index)) });
    end = (m.index ?? 0) + m[0].length;
  }
  return out;
};
const STOP = new Set(["fc", "cf", "afc", "ac", "as", "sc", "sv", "ss", "ssc", "us", "kv", "cp", "sk", "fk", "bk", "if", "club", "de", "the"]);

/** Names a team may be written as: the file's name and aliases, or names derived from the API name for a team outside the file. */
export function teamNames(team: { id: number; name: string }, clubs: ClubMap): string[] {
  const club = clubs.get(team.id);
  if (club) return [team.name, club.name, ...club.aliases];
  const t = tokens(team.name);
  const kept = t.filter((x) => !STOP.has(x.norm));
  const out = [team.name];
  if (kept.length && kept.length < t.length) out.push(kept.map((x) => x.raw).join(" "));
  const longest = kept.filter((x) => x.norm.length >= 5).sort((a, b) => b.norm.length - a.norm.length)[0];
  if (longest) out.push(longest.raw);
  for (const x of kept) if (/^\p{Lu}{2,4}$/u.test(x.raw)) out.push(x.raw);
  return out;
}

/** Every club of the file plus the fixtures' teams that are not in it. */
export function buildPool(clubs: ClubMap, fixtures: Fixture[]): Pool {
  const pool = new Map<number, string[]>();
  for (const c of clubs.values()) pool.set(c.id, [c.name, ...c.aliases]);
  for (const f of fixtures) for (const t of [f.home, f.away]) pool.set(t.id, [...new Set([...(pool.get(t.id) ?? []), ...teamNames(t, clubs)])]);
  return [...pool].map(([id, names]) => ({ id, names }));
}

/** Team ids named in a text. Longer names claim their words first ("Real Betis" is not "Real"); a name of 3 letters or fewer counts only in capitals ("MU", not "mù"). */
export function mentions(text: string, pool: Pool): Set<number> {
  const toks = tokens(text);
  const used: boolean[] = new Array(toks.length).fill(false);
  const entries: { id: number; a: string[]; short: boolean }[] = [];
  for (const p of pool) for (const n of new Set(p.names)) {
    const a = tokens(n).map((t) => t.norm);
    if (a.length) entries.push({ id: p.id, a, short: a.length === 1 && a[0].length <= 3 });
  }
  entries.sort((x, y) => y.a.length - x.a.length || y.a.join(" ").length - x.a.join(" ").length);
  const found = new Set<number>();
  for (const e of entries) {
    for (let i = 0; i + e.a.length <= toks.length; i++) {
      if (e.a.some((w, k) => used[i + k] || toks[i + k].norm !== w || (k > 0 && !toks[i + k].joined))) continue;
      if (e.short && !/^[\p{Lu}\p{N}]+$/u.test(toks[i].raw)) continue;
      for (let k = 0; k < e.a.length; k++) used[i + k] = true;
      found.add(e.id);
    }
  }
  return found;
}

/** The one fixture whose two teams the video names: its topic and title first, then its sources too. */
export function pickFixture(job: HighlightJob, fixtures: Fixture[], clubs: ClubMap): { fixture?: Fixture; ambiguous?: boolean } {
  const created = Date.parse(job.createdAt);
  const cands = fixtures.filter((f) => Date.parse(f.kickoff) <= created && Date.parse(f.kickoff) >= created - 4 * DAY);
  const pool = buildPool(clubs, cands);
  for (const text of [`${job.topic}\n${job.title}`, `${job.topic}\n${job.title}\n${job.sources}`]) {
    const m = mentions(text, pool);
    const hit = cands.filter((f) => m.has(f.home.id) && m.has(f.away.id));
    if (hit.length === 1) return { fixture: hit[0] };
    if (hit.length > 1) return { ambiguous: true };
  }
  return {};
}

const KEYWORD = /\b(highlights?|resumen|resume|zusammenfassung|sintesi|all goals|tom tat)\b/;
const REJECT = /\b(live|preview|classic|press conference|reaction|training|shorts|more)\b/;
/** A match highlight of this fixture, judged by its title alone. */
export function titleOk(title: string, fixture: Fixture, pool: Pool): boolean {
  const flat = tokens(title).map((t) => t.norm).join(" ");
  if (!KEYWORD.test(flat) || REJECT.test(flat)) return false;
  const m = mentions(title, pool);
  if (!m.has(fixture.home.id) || !m.has(fixture.away.id)) return false;
  if (fixture.score) {
    const [h, w] = fixture.score;
    const pairs = [...title.matchAll(/(?<![\d\-–:])(\d)\s*[-–:]\s*(\d)(?![\d\-–:])/g)].map((x) => [Number(x[1]), Number(x[2])]);
    if (pairs.length && !pairs.some(([a, b]) => (a === h && b === w) || (a === w && b === h))) return false;
  }
  return true;
}

export const isoSeconds = (iso: string): number => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso) ?? [];
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
};
export const blockedIn = (rr: { allowed?: string[]; blocked?: string[] } | undefined, region: string): boolean =>
  !rr ? false : rr.blocked ? rr.blocked.includes(region) : rr.allowed ? !rr.allowed.includes(region) : false;

type Candidate = Omit<HighlightItem, "source" | "addedAt">;

/** Candidates for a fixture, best first: playable in a frame before link-only, then league channel, home club, away club, then the earliest. */
export async function findHighlights(fixture: Fixture, file: HighlightClubs, dismissed: string[], api: Pick<HighlightApi, "uploads" | "videos">): Promise<Candidate[]> {
  const clubs: ClubMap = new Map(file.clubs.map((c) => [c.id, c]));
  const pool = buildPool(clubs, [fixture]);
  const kick = Date.parse(fixture.kickoff);
  const from = kick + 105 * 60_000;
  const to = kick + 96 * 3_600_000;
  const order = [...new Set([file.leagues.find((l) => l.id === fixture.league)?.channelId, clubs.get(fixture.home.id)?.channelId, clubs.get(fixture.away.id)?.channelId].filter((x): x is string => Boolean(x)))];
  const cands: { videoId: string; title: string; publishedAt: string; rank: number }[] = [];
  for (const [rank, channelId] of order.entries()) {
    for (const u of await api.uploads(channelId, from)) {
      const at = Date.parse(u.publishedAt);
      if (at >= from && at <= to && !dismissed.includes(u.videoId) && titleOk(u.title, fixture, pool)) cands.push({ ...u, rank });
    }
  }
  if (!cands.length) return [];
  const info = new Map((await api.videos(cands.slice(0, 50).map((c) => c.videoId))).map((v) => [v.id, v]));
  const out: (Candidate & { rank: number })[] = [];
  for (const c of cands) {
    const v = info.get(c.videoId);
    if (!v || v.status.privacyStatus !== "public" || v.snippet.liveBroadcastContent !== "none") continue;
    const durationSec = isoSeconds(v.contentDetails.duration);
    if (durationSec < 60 || durationSec > 1200 || blockedIn(v.contentDetails.regionRestriction, REGION)) continue;
    out.push({ videoId: c.videoId, title: c.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle, publishedAt: c.publishedAt, durationSec, mode: v.status.embeddable ? "embed" : "link", rank: c.rank });
  }
  out.sort((a, b) => (a.mode === b.mode ? a.rank - b.rank || Date.parse(a.publishedAt) - Date.parse(b.publishedAt) : a.mode === "embed" ? -1 : 1));
  return out.map(({ rank: _rank, ...rest }) => rest);
}

// ---------------- the two APIs ----------------

export function createHighlightApi(o: { youtubeKey: string; footballKey: string; fetchImpl?: typeof fetch; now?: () => number }): HighlightApi {
  const f = o.fetchImpl ?? fetch;
  const now = o.now ?? Date.now;
  let day = "";
  let yt = 0;
  let af = 0;
  const count = (kind: "yt" | "af") => {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      yt = 0;
      af = 0;
    }
    if ((kind === "yt" ? yt : af) >= (kind === "yt" ? YT_DAILY : AF_DAILY)) throw new UserError("Hôm nay đã dùng hết hạn mức tự đặt cho việc tìm highlight. Thử lại ngày mai.");
    kind === "yt" ? yt++ : af++;
  };
  async function youtube(pathAndQuery: string): Promise<any> {
    count("yt");
    const res = await f(`https://www.googleapis.com/youtube/v3/${pathAndQuery}`, { headers: { "X-Goog-Api-Key": o.youtubeKey }, signal: AbortSignal.timeout(15_000) });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok || body.error) throw new Error(`YouTube API lỗi ${res.status}`);
    return body;
  }
  const fixtureCache = new Map<string, { at: number; list: Fixture[] }>();
  const chunks = <T>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / 50) }, (_, i) => xs.slice(i * 50, i * 50 + 50));
  return {
    async fixtures(date) {
      const hit = fixtureCache.get(date);
      if (hit && now() - hit.at < 6 * 3_600_000) return hit.list;
      count("af");
      const res = await f(`https://v3.football.api-sports.io/fixtures?date=${encodeURIComponent(date)}`, { headers: { "x-apisports-key": o.footballKey }, signal: AbortSignal.timeout(15_000) });
      const body: any = await res.json().catch(() => ({}));
      const errs = body.errors;
      if (!res.ok || (errs && (Array.isArray(errs) ? errs.length : Object.keys(errs).length))) throw new Error(`API-Football lỗi ${res.status}`);
      const list: Fixture[] = (body.response ?? [])
        .filter((x: any) => HIGHLIGHT_LEAGUES.includes(x.league?.id))
        .map((x: any): Fixture => {
          const done = ["FT", "AET", "PEN"].includes(x.fixture?.status?.short) && x.goals?.home != null && x.goals?.away != null;
          return { id: x.fixture.id, league: x.league.id, kickoff: x.fixture.date, home: { id: x.teams.home.id, name: x.teams.home.name }, away: { id: x.teams.away.id, name: x.teams.away.name }, ...(done ? { score: [x.goals.home, x.goals.away] as [number, number] } : {}) };
        });
      fixtureCache.set(date, { at: now(), list });
      return list;
    },
    async uploads(channelId, fromMs) {
      const out: { videoId: string; title: string; publishedAt: string }[] = [];
      let token: string | undefined;
      for (let i = 0; i < 3; i++) {
        const j = await youtube(`playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=UU${encodeURIComponent(channelId.slice(2))}${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
        for (const x of j.items ?? []) out.push({ videoId: x.contentDetails.videoId, title: x.snippet.title, publishedAt: x.contentDetails.videoPublishedAt ?? x.snippet.publishedAt });
        token = j.nextPageToken;
        if (!token || !out.length || Date.parse(out[out.length - 1].publishedAt) < fromMs) break;
      }
      return out;
    },
    async videos(ids) {
      const out: YoutubeVideo[] = [];
      for (const part of chunks(ids)) out.push(...((await youtube(`videos?part=status,contentDetails,snippet&id=${part.map(encodeURIComponent).join(",")}`)).items ?? []));
      return out;
    },
    async channels(ids) {
      const out: { id: string; title: string; subscribers: number; videos: number }[] = [];
      for (const part of chunks(ids)) {
        const j = await youtube(`channels?part=snippet,statistics&maxResults=50&id=${part.map(encodeURIComponent).join(",")}`);
        for (const c of j.items ?? []) out.push({ id: c.id, title: c.snippet.title, subscribers: Number(c.statistics?.subscriberCount ?? 0), videos: Number(c.statistics?.videoCount ?? 0) });
      }
      return out;
    },
  };
}

// ---------------- state and the search loop ----------------

const VIDEO_ID = /^[\w-]{11}$/;
/** The video id in a YouTube link or a bare id; undefined when it is neither. */
export function youtubeId(url: string): string | undefined {
  const v = url.trim();
  if (VIDEO_ID.test(v)) return v;
  try {
    const u = new URL(v);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | undefined;
    if (host === "youtu.be") id = u.pathname.split("/")[1];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
    return id && VIDEO_ID.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export class Highlights {
  private states = new Map<string, HighlightState>();
  private running = new Map<string, Promise<HighlightState>>();
  private chain: Promise<unknown> = Promise.resolve();
  private timers: NodeJS.Timeout[] = [];
  private warned = new Set<string>();
  private readonly now: () => number;

  constructor(
    private readonly deps: {
      file: string;
      clubs: HighlightClubs;
      api?: HighlightApi;
      job: (id: string) => HighlightJob | undefined;
      activeJobs: () => string[];
      now?: () => number;
      notify?: (jobId: string, item: HighlightItem) => void;
    },
  ) {
    this.now = deps.now ?? Date.now;
  }

  get on(): boolean {
    return Boolean(this.deps.api);
  }

  private get api(): HighlightApi {
    if (!this.deps.api) throw new UserError("Tìm highlight đang tắt: cần YOUTUBE_API_KEY và API_FOOTBALL_KEY trong .env.");
    return this.deps.api;
  }

  async init(): Promise<void> {
    try {
      const data = JSON.parse(await readFile(this.deps.file, "utf8")) as { jobs?: Record<string, HighlightState> };
      for (const [id, st] of Object.entries(data.jobs ?? {})) if (this.deps.job(id)) this.states.set(id, st);
    } catch {
      /* no file yet */
    }
    if (!this.on) return;
    const first = setTimeout(() => void this.tick(), 60_000);
    const every = setInterval(() => void this.tick(), 15 * 60_000);
    first.unref();
    every.unref();
    this.timers.push(first, every);
  }

  close(): void {
    for (const t of this.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    this.timers = [];
  }

  private save(): Promise<void> {
    const jobs = Object.fromEntries(this.states);
    const run = this.chain.then(() => writeFileAtomic(this.deps.file, JSON.stringify({ jobs }, null, 2)));
    this.chain = run.catch(() => undefined);
    return run;
  }

  state(jobId: string): HighlightState | undefined {
    return this.states.get(jobId);
  }

  /** What the share page shows; reads memory only. */
  shown(jobId: string): HighlightItem[] {
    return (this.states.get(jobId)?.items ?? []).slice(0, MAX_ITEMS);
  }

  private deadline(st: HighlightState): number | undefined {
    return st.fixture ? Date.parse(st.fixture.kickoff) + SEARCH_HOURS * 3_600_000 : undefined;
  }

  private settle(st: HighlightState): void {
    if (!st.fixture) return;
    if (st.items.some((i) => i.mode === "embed")) st.status = "found";
    else st.status = this.now() > (this.deadline(st) ?? 0) ? "ended" : "searching";
  }

  refresh(jobId: string, force = false): Promise<HighlightState> {
    const running = this.running.get(jobId);
    if (running) return running;
    const p = this.doRefresh(jobId, force).finally(() => this.running.delete(jobId));
    this.running.set(jobId, p);
    return p;
  }

  private async doRefresh(jobId: string, force: boolean): Promise<HighlightState> {
    const api = this.api;
    const job = this.deps.job(jobId);
    if (!job) throw new UserError("Không tìm thấy video.");
    const st: HighlightState = this.states.get(jobId) ?? { status: "searching", items: [], dismissed: [] };
    this.states.set(jobId, st);
    try {
      if (!st.fixture && (force || !st.checkedAt || st.error)) {
        const created = Date.parse(job.createdAt);
        const fixtures: Fixture[] = [];
        for (let d = 3; d >= 0; d--) fixtures.push(...(await api.fixtures(new Date(created - d * DAY).toISOString().slice(0, 10))));
        const clubs: ClubMap = new Map(this.deps.clubs.clubs.map((c) => [c.id, c]));
        const pick = pickFixture(job, [...new Map(fixtures.map((x) => [x.id, x])).values()], clubs);
        if (pick.fixture) st.fixture = pick.fixture;
        else st.status = pick.ambiguous ? "ambiguous" : "no_match";
      }
      if (st.fixture && !st.items.some((i) => i.mode === "embed")) {
        const best = (await findHighlights(st.fixture, this.deps.clubs, st.dismissed, api))[0];
        if (best) {
          const item: HighlightItem = { ...best, source: "auto", addedAt: new Date(this.now()).toISOString() };
          if (best.mode === "embed") {
            st.items = st.items.filter((i) => !(i.source === "auto" && i.mode === "link"));
            if (st.items.length < MAX_ITEMS) {
              st.items.push(item);
              this.deps.notify?.(jobId, item);
            }
          } else if (!st.items.some((i) => i.source === "auto") && st.items.length < MAX_ITEMS) {
            st.items.push(item);
            this.deps.notify?.(jobId, item);
          }
        }
      }
      this.settle(st);
      st.checkedAt = new Date(this.now()).toISOString();
      delete st.error;
      await this.save();
      return st;
    } catch (e) {
      st.error = e instanceof Error ? e.message : String(e);
      st.checkedAt = new Date(this.now()).toISOString();
      await this.save().catch(() => undefined);
      throw e;
    }
  }

  async attach(jobId: string, url: string, confirmed = false): Promise<HighlightState | { needsConfirm: true; channelTitle: string }> {
    const api = this.api;
    if (!this.deps.job(jobId)) throw new UserError("Không tìm thấy video.");
    const id = youtubeId(url);
    if (!id) throw new UserError("Link YouTube không hợp lệ.");
    const st: HighlightState = this.states.get(jobId) ?? { status: "searching", items: [], dismissed: [] };
    if (st.items.length >= MAX_ITEMS) throw new UserError("Trang chia sẻ hiện tối đa 2 highlight: bỏ bớt một cái trước.");
    if (st.items.some((i) => i.videoId === id)) throw new UserError("Video này đã được gắn.");
    const v = (await api.videos([id]))[0];
    if (!v || v.status.privacyStatus !== "public") throw new UserError("Không tìm thấy video YouTube này.");
    if (blockedIn(v.contentDetails.regionRestriction, REGION)) throw new UserError("Video này bị chặn ở Việt Nam.");
    const known = new Set([...this.deps.clubs.leagues, ...this.deps.clubs.clubs].map((c) => c.channelId).filter(Boolean));
    if (!known.has(v.snippet.channelId) && confirmed !== true) return { needsConfirm: true, channelTitle: v.snippet.channelTitle };
    st.items.push({ videoId: id, title: v.snippet.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle, publishedAt: new Date(this.now()).toISOString(), durationSec: isoSeconds(v.contentDetails.duration), mode: v.status.embeddable ? "embed" : "link", source: "manual", addedAt: new Date(this.now()).toISOString() });
    st.dismissed = st.dismissed.filter((x) => x !== id);
    this.states.set(jobId, st);
    if (st.fixture) this.settle(st);
    else if (st.items.some((i) => i.mode === "embed")) st.status = "found";
    await this.save();
    return st;
  }

  async remove(jobId: string, videoId: string): Promise<HighlightState> {
    const st = this.states.get(jobId);
    const item = st?.items.find((i) => i.videoId === videoId);
    if (!st || !item) throw new UserError("Không tìm thấy highlight này.");
    st.items = st.items.filter((i) => i !== item);
    if (item.source === "auto") st.dismissed.push(videoId);
    this.settle(st);
    await this.save();
    return st;
  }

  async tick(): Promise<void> {
    if (!this.on) return;
    for (const jobId of this.deps.activeJobs()) {
      try {
        const st = this.states.get(jobId);
        if (!st) {
          await this.refresh(jobId);
        } else if (st.status === "searching") {
          if (st.fixture && this.now() > (this.deadline(st) ?? 0)) {
            st.status = "ended";
            await this.save();
          } else if (!st.checkedAt || this.now() - Date.parse(st.checkedAt) >= RECHECK_MIN * 60_000) {
            await this.refresh(jobId);
          }
        } else if (st.error && st.status !== "found") {
          if (!st.checkedAt || this.now() - Date.parse(st.checkedAt) >= RECHECK_MIN * 60_000) await this.refresh(jobId);
        }
      } catch (e) {
        if (!this.warned.has(jobId)) {
          this.warned.add(jobId);
          console.warn(`Highlight của video ${jobId}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
}
