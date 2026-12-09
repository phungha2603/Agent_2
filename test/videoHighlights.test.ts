import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  Highlights, blockedIn, buildPool, createHighlightApi, findHighlights, isoSeconds, loadHighlightClubs, mentions, pickFixture, titleOk, tokens, youtubeId,
  type Fixture, type HighlightApi, type YoutubeVideo,
} from "../src/integrations/video/highlights.js";

const file = loadHighlightClubs();
const clubs = new Map(file.clubs.map((c) => [c.id, c]));
const T = (id: number) => ({ id, name: clubs.get(id)?.name ?? "Sporting CP" });
const fx = (h: number, a: number, score?: [number, number], kickoff = "2026-12-08T20:00:00Z", league = 2): Fixture => ({ id: h * 10000 + a, league, kickoff, home: T(h), away: T(a), ...(score ? { score } : {}) });
const names = (set: Set<number>) => [...set].sort((a, b) => a - b);

describe("highlight club list", () => {
  it("has 96 clubs with unique ids, valid channel ids and no name shared by two clubs", () => {
    expect(file.clubs).toHaveLength(96);
    expect(new Set(file.clubs.map((c) => c.id)).size).toBe(96);
    for (const c of file.clubs) if (c.channelId) expect(c.channelId).toMatch(/^UC[\w-]{22}$/);
    for (const l of file.leagues) if (l.channelId) expect(l.channelId).toMatch(/^UC[\w-]{22}$/);
    const leagues = new Set([39, 140, 135, 78, 61]);
    expect(file.clubs.every((c) => leagues.has(c.league))).toBe(true);
    const seen = new Map<string, number>();
    for (const c of file.clubs) {
      for (const n of new Set([c.name, ...c.aliases].map((x) => tokens(x).map((t) => t.norm).join(" ")))) {
        expect(seen.has(n) && seen.get(n) !== c.id, n).toBe(false);
        seen.set(n, c.id);
      }
    }
  });
});

describe("matching", () => {
  const pool = buildPool(clubs, [fx(497, 228)]);
  it.each([
    ["Real Betis thắng Atletico 6-5", [530, 543]],
    ["Trận đấu trong sương mù ở Leipzig", [173]],
    ["MU hòa Leipzig 1-1", [33, 173]],
    ["Barça hạ Man City", [50, 529]],
    ["Inter Milan gặp Milan", [489, 505]],
    ["PSG cầm hòa Aston Villa", [66, 85]],
    ["Real thắng Barca", [529, 541]],
    ["Roma hòa Sporting", [228, 497]],
    ["INTER-MILAN", [489, 505]],
    ["Paris Saint-Germain thắng Paris FC", [85, 114]],
    ["1. FC Köln gặp M'gladbach", [163, 192]],
    ["Man City-Barcelona", [50, 529]],
  ])("mentions %s", (text, ids) => {
    expect(names(mentions(text, pool))).toEqual(ids);
  });

  it("picks the one fixture a video names, by topic, then by sources", () => {
    const fixtures = [fx(529, 50, [2, 1]), fx(33, 173, [1, 1])];
    const job = (over: object) => ({ topic: "", title: "", sources: "", createdAt: "2026-12-09T02:43:08Z", ...over });
    expect(pickFixture(job({ topic: "Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona" }), fixtures, clubs).fixture?.id).toBe(fixtures[0].id);
    expect(pickFixture(job({ topic: "Toàn cảnh khủng hoảng nội bộ tại Manchester United" }), fixtures, clubs)).toEqual({});
    expect(pickFixture(job({ topic: "Trận cầu đỉnh cao", sources: "Man City thua Barcelona" }), fixtures, clubs).fixture?.id).toBe(fixtures[0].id);
    expect(pickFixture(job({ topic: "Man City và Barcelona" }), [...fixtures, fx(50, 529, [0, 0], "2026-12-07T20:00:00Z")], clubs)).toEqual({ ambiguous: true });
    expect(pickFixture(job({ topic: "Man City và Barcelona" }), [fx(529, 50, [2, 1], "2026-12-09T20:00:00Z")], clubs)).toEqual({});
    expect(pickFixture(job({ topic: "Man City và Barcelona" }), [fx(529, 50, [2, 1], "2026-12-01T20:00:00Z")], clubs)).toEqual({});
  });

  it.each([
    ["SEVILLA FC 6 - 1 MÁLAGA CF | RESUMEN LALIGA EA SPORTS", fx(536, 535, [6, 1]), true],
    ["GABRIEL SCORES EQUALISER IN NORTH LONDON DERBY | HIGHLIGHTS | Tottenham vs Arsenal (1-1) | Premier League", fx(47, 42, [1, 1]), true],
    ["Atlético de Madrid 5-6 Betis | ⚽ Pubill, Giuliano, Baena, J. David & Grimaldo | HIGHLIGHTS", fx(530, 543, [5, 6]), true],
    ["HIGHLIGHTS | Barcelona 2-1 Man City | Haaland scores in defeat", fx(529, 50, [2, 1]), true],
    ["Jashari Infiamma San Siro! | INTER-MILAN | HIGHLIGHTS | Serie A 2026/27", fx(505, 489, [1, 2]), true],
    ["Ulreich Man Of The Match! | FC BAYERN - SC PADERBORN | Highlights | Matchday 12 – Bundesliga", fx(157, 185, [3, 0]), true],
    ["ARSENAL’S GABRIEL SCORES HUGE GOALS! | Spurs, Man City, Liverpool & More!", fx(47, 42, [1, 1]), false],
    ["MATCHDAY LIVE! HAALAND ON TARGET IN CITY DEFEAT | Barcelona 2-1 Man City | UEFA Champions League", fx(529, 50, [2, 1]), false],
    ["Barcelona vs Manchester City ⚔️ | Classic Highlights", fx(529, 50, [2, 1]), false],
    ["Barcelona 1-0 Man City | Highlights", fx(529, 50, [2, 1]), false],
    ["REAL SOCIEDAD 1 - 2 FC BARCELONA | RESUMEN LALIGA EA SPORTS", fx(541, 529, [1, 2]), false],
  ])("titleOk %s", (title, fixture, ok) => {
    expect(titleOk(title, fixture, buildPool(clubs, [fixture]))).toBe(ok);
  });

  it("reads durations and region restrictions", () => {
    expect(isoSeconds("PT2M51S")).toBe(171);
    expect(isoSeconds("PT1H2M")).toBe(3720);
    expect(blockedIn({ allowed: ["DE"] }, "VN")).toBe(true);
    expect(blockedIn({ blocked: ["VN"] }, "VN")).toBe(true);
    expect(blockedIn(undefined, "VN")).toBe(false);
  });
});

const video = (id: string, over: Partial<YoutubeVideo> & { embeddable?: boolean; dur?: string; rr?: YoutubeVideo["contentDetails"]["regionRestriction"]; channel?: string } = {}): YoutubeVideo => ({
  id,
  status: { embeddable: over.embeddable ?? true, privacyStatus: "public" },
  snippet: { channelId: over.channel ?? "UCleague", channelTitle: "Kênh", title: id, liveBroadcastContent: "none" },
  contentDetails: { duration: over.dur ?? "PT3M", regionRestriction: over.rr },
});

describe("findHighlights", () => {
  const sevilla = fx(536, 535, [6, 1], "2026-12-07T20:00:00Z", 140);
  const withChannels = { ...file, leagues: file.leagues.map((l) => (l.id === 140 ? { ...l, channelId: "UCleagueLaLiga0000000000" } : l)), clubs: file.clubs.map((c) => (c.id === 536 ? { ...c, channelId: "UCsevilla00000000000000" } : c)) };
  const title = "SEVILLA FC 6 - 1 MÁLAGA CF | RESUMEN LALIGA EA SPORTS";
  it("puts a frame before a link, drops blocked, early, long and dismissed ones", async () => {
    const uploads: Record<string, { videoId: string; title: string; publishedAt: string }[]> = {
      UCleagueLaLiga0000000000: [
        { videoId: "blockedVN001", title, publishedAt: "2026-12-07T22:10:00Z" },
        { videoId: "embedLeague1", title, publishedAt: "2026-12-07T22:20:00Z" },
        { videoId: "tooEarly0001", title, publishedAt: "2026-12-07T21:00:00Z" },
        { videoId: "tooLong00001", title, publishedAt: "2026-12-07T23:00:00Z" },
        { videoId: "dismissed001", title, publishedAt: "2026-12-07T23:10:00Z" },
      ],
      UCsevilla00000000000000: [{ videoId: "linkOnlyClub", title, publishedAt: "2026-12-07T22:30:00Z" }],
    };
    const infos = [video("blockedVN001", { rr: { allowed: ["DE"] } }), video("embedLeague1"), video("tooLong00001", { dur: "PT28M13S" }), video("dismissed001"), video("linkOnlyClub", { embeddable: false })];
    const api = { uploads: async (id: string) => uploads[id] ?? [], videos: async (ids: string[]) => infos.filter((v) => ids.includes(v.id)) };
    const out = await findHighlights(sevilla, withChannels, ["dismissed001"], api);
    expect(out.map((x) => [x.videoId, x.mode])).toEqual([["embedLeague1", "embed"], ["linkOnlyClub", "link"]]);
  });
});

describe("createHighlightApi", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  it("filters leagues, keeps a score only for finished matches, caches the day and keeps keys out of the URL", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchImpl = (async (url: string, init: any) => {
      calls.push({ url, headers: init.headers });
      return json({ errors: [], response: [
        { fixture: { id: 1, date: "2026-12-08T20:00:00+00:00", status: { short: "FT" } }, league: { id: 2 }, teams: { home: { id: 529, name: "Barcelona" }, away: { id: 50, name: "Manchester City" } }, goals: { home: 2, away: 1 } },
        { fixture: { id: 2, date: "2026-12-08T22:00:00+00:00", status: { short: "NS" } }, league: { id: 39 }, teams: { home: { id: 42, name: "Arsenal" }, away: { id: 47, name: "Tottenham" } }, goals: { home: null, away: null } },
        { fixture: { id: 3, date: "2026-12-08T20:00:00+00:00", status: { short: "FT" } }, league: { id: 99 }, teams: { home: { id: 1, name: "X" }, away: { id: 2, name: "Y" } }, goals: { home: 0, away: 0 } },
      ] });
    }) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "YTKEY", footballKey: "AFKEY", fetchImpl });
    const list = await api.fixtures("2026-12-08");
    expect(list.map((f) => [f.id, f.score])).toEqual([[1, [2, 1]], [2, undefined]]);
    await api.fixtures("2026-12-08");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).not.toContain("AFKEY");
    expect(calls[0].headers["x-apisports-key"]).toBe("AFKEY");
  });

  it("stops paging at the right moment and sends the YouTube key as a header", async () => {
    const pages = [
      { items: [{ contentDetails: { videoId: "a", videoPublishedAt: "2026-12-08T10:00:00Z" }, snippet: { title: "a" } }], nextPageToken: "p2" },
      { items: [{ contentDetails: { videoId: "b", videoPublishedAt: "2026-12-07T10:00:00Z" }, snippet: { title: "b" } }], nextPageToken: "p3" },
      { items: [{ contentDetails: { videoId: "c", videoPublishedAt: "2026-12-06T10:00:00Z" }, snippet: { title: "c" } }] },
    ];
    let n = 0;
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetchImpl = (async (url: string, init: any) => (seen.push({ url, headers: init.headers }), json(pages[n++]))) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "YTKEY", footballKey: "AFKEY", fetchImpl });
    const out = await api.uploads("UCabcdefghijklmnopqrstuv", Date.parse("2026-12-07T12:00:00Z"));
    expect(out.map((x) => x.videoId)).toEqual(["a", "b"]);
    expect(seen).toHaveLength(2);
    expect(seen[0].url).toContain("playlistId=UUabcdefghijklmnopqrstuv");
    expect(seen.every((s) => !s.url.includes("YTKEY") && s.headers["X-Goog-Api-Key"] === "YTKEY")).toBe(true);
  });

  it("refuses a 41st football call in a day and starts again the next day", async () => {
    let now = Date.parse("2026-12-08T10:00:00Z");
    const fetchImpl = (async () => json({ response: [] })) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "k", footballKey: "k", fetchImpl, now: () => now });
    for (let i = 0; i < 40; i++) await api.fixtures(`2026-11-${String(i % 28 + 1).padStart(2, "0")}-${i}`);
    await expect(api.fixtures("2026-11-30")).rejects.toThrow(/hạn mức/);
    now += 24 * 3_600_000;
    await expect(api.fixtures("2026-11-30")).resolves.toEqual([]);
  });

  it("does not leak the URL in an error", async () => {
    const fetchImpl = (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "YTKEY", footballKey: "k", fetchImpl });
    await expect(api.videos(["x"])).rejects.toThrow(/^YouTube API lỗi 403$/);
  });
});

describe("youtubeId", () => {
  it.each([
    ["https://youtu.be/GS6lpBFoaK0", "GS6lpBFoaK0"],
    ["https://www.youtube.com/watch?v=GS6lpBFoaK0&t=3", "GS6lpBFoaK0"],
    ["https://youtube.com/shorts/GS6lpBFoaK0", "GS6lpBFoaK0"],
    ["https://www.youtube.com/embed/GS6lpBFoaK0", "GS6lpBFoaK0"],
    ["https://www.youtube.com/live/GS6lpBFoaK0", "GS6lpBFoaK0"],
    ["GS6lpBFoaK0", "GS6lpBFoaK0"],
    ["https://example.com/watch?v=GS6lpBFoaK0", undefined],
    ["không phải link", undefined],
  ])("%s", (url, id) => {
    expect(youtubeId(url)).toBe(id);
  });
});

describe("Highlights", () => {
  const HAALAND = "vid-haaland";
  const KICK = "2026-12-08T20:00:00Z";
  const barca = fx(529, 50, [2, 1], KICK);
  const league = file.leagues.find((l) => l.id === 2)!;
  const cfg = { ...file, leagues: file.leagues.map((l) => (l.id === league.id ? { ...l, channelId: "UCcl00000000000000000000" } : l)), clubs: file.clubs.map((c) => (c.id === 50 ? { ...c, channelId: "UCcity0000000000000000" } : c)) };
  const TITLE = "HIGHLIGHTS | Barcelona 2-1 Man City | Haaland scores in defeat";

  async function setup(over: { uploads?: Record<string, any[]>; infos?: YoutubeVideo[]; failFixtures?: boolean } = {}) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "hl-"));
    const f = path.join(dir, "highlights.json");
    let now = Date.parse("2026-12-09T03:00:00Z");
    const calls = { fixtures: 0, uploads: 0, videos: 0 };
    const state = { uploads: over.uploads ?? {}, infos: over.infos ?? [], failFixtures: over.failFixtures ?? false };
    const api: HighlightApi = {
      async fixtures() { calls.fixtures++; if (state.failFixtures) throw new Error("API-Football lỗi 500"); return [barca]; },
      async uploads(id) { calls.uploads++; return state.uploads[id] ?? []; },
      async videos(ids) { calls.videos++; return state.infos.filter((v) => ids.includes(v.id)); },
      async channels() { return []; },
    };
    const jobs = new Map<string, any>([[HAALAND, { topic: "Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona", title: "", sources: "", createdAt: "2026-12-09T02:43:08Z" }]]);
    const notified: string[] = [];
    const make = () => new Highlights({ file: f, clubs: cfg, api, job: (id) => jobs.get(id), activeJobs: () => [...jobs.keys()], now: () => now, notify: (_j, item) => notified.push(item.videoId) });
    const hl = make();
    await hl.init();
    return { hl, make, calls, state, jobs, notified, tick: (ms: number) => (now += ms), set: (iso: string) => (now = Date.parse(iso)), f };
  }
  const up = (videoId: string, at = "2026-12-08T22:30:00Z") => ({ videoId, title: TITLE, publishedAt: at });

  it("finds a playable highlight once, notifies once and does not search again", async () => {
    const { hl, calls, notified } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
    const st = await hl.refresh(HAALAND);
    expect(st.status).toBe("found");
    expect(st.items.map((i) => [i.videoId, i.source, i.mode])).toEqual([["embedVideo01", "auto", "embed"]]);
    expect(notified).toEqual(["embedVideo01"]);
    const before = { ...calls };
    await hl.refresh(HAALAND);
    expect(calls).toEqual(before);
    expect(hl.shown(HAALAND)).toHaveLength(1);
  });

  it("keeps searching hourly until 72 hours after kick-off, then ends", async () => {
    const { hl, calls, tick, set } = await setup();
    await hl.tick();
    expect(hl.state(HAALAND)?.status).toBe("searching");
    const base = calls.uploads;
    tick(30 * 60_000);
    await hl.tick();
    expect(calls.uploads).toBe(base);
    tick(31 * 60_000);
    await hl.tick();
    expect(calls.uploads).toBeGreaterThan(base);
    set("2026-12-11T20:01:00Z");
    const after = calls.uploads;
    await hl.tick();
    expect(hl.state(HAALAND)?.status).toBe("ended");
    tick(2 * 3_600_000);
    await hl.tick();
    expect(calls.uploads).toBe(after);
  });

  it("replaces a link-only highlight with one that plays in a frame", async () => {
    const { hl, state, tick } = await setup({ uploads: { UCcity0000000000000000: [up("linkOnly0001")] }, infos: [video("linkOnly0001", { embeddable: false })] });
    let st = await hl.refresh(HAALAND);
    expect(st.status).toBe("searching");
    expect(st.items.map((i) => i.mode)).toEqual(["link"]);
    state.uploads.UCcl00000000000000000000 = [up("embedLater01", "2026-12-09T01:00:00Z")];
    state.infos.push(video("embedLater01"));
    tick(61 * 60_000);
    await hl.tick();
    st = hl.state(HAALAND)!;
    expect(st.status).toBe("found");
    expect(st.items.map((i) => [i.videoId, i.mode])).toEqual([["embedLater01", "embed"]]);
  });

  it("does not attach again a highlight the owner removed", async () => {
    const { hl, state } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
    await hl.refresh(HAALAND);
    const st = await hl.remove(HAALAND, "embedVideo01");
    expect(st.dismissed).toEqual(["embedVideo01"]);
    expect(st.status).toBe("searching");
    await hl.refresh(HAALAND);
    expect(hl.shown(HAALAND)).toEqual([]);
    state.uploads.UCcl00000000000000000000.push(up("embedVideo02", "2026-12-08T23:00:00Z"));
    state.infos.push(video("embedVideo02"));
    await hl.refresh(HAALAND);
    expect(hl.shown(HAALAND).map((i) => i.videoId)).toEqual(["embedVideo02"]);
    await expect(hl.remove(HAALAND, "nope")).rejects.toThrow(/Không tìm thấy highlight/);
  });

  it("attaches a link by hand: asks about a channel outside the list, refuses blocked, third and duplicate", async () => {
    const { hl, state } = await setup();
    state.infos.push(video("manualOne01", { channel: "UCother" }), video("manualTwo01", { channel: "UCcl00000000000000000000" }), video("manualBlk01", { rr: { blocked: ["VN"] } }), video("manualThr01", { channel: "UCcl00000000000000000000" }));
    expect(await hl.attach(HAALAND, "https://youtu.be/manualOne01")).toEqual({ needsConfirm: true, channelTitle: "Kênh" });
    expect(hl.shown(HAALAND)).toEqual([]);
    const st = (await hl.attach(HAALAND, "https://youtu.be/manualOne01", true)) as any;
    expect(st.items[0]).toMatchObject({ videoId: "manualOne01", source: "manual", mode: "embed" });
    await expect(hl.attach(HAALAND, "manualOne01", true)).rejects.toThrow(/đã được gắn/);
    await expect(hl.attach(HAALAND, "manualBlk01")).rejects.toThrow(/chặn ở Việt Nam/);
    await expect(hl.attach(HAALAND, "khong phai link")).rejects.toThrow(/không hợp lệ/);
    await expect(hl.attach(HAALAND, "zzzzzzzzzzz")).rejects.toThrow(/Không tìm thấy video YouTube/);
    await hl.attach(HAALAND, "manualTwo01");
    await expect(hl.attach(HAALAND, "manualThr01")).rejects.toThrow(/tối đa 2/);
  });

  it("only looks at videos with an active share link, and a video without a match is not searched again", async () => {
    const { hl, calls, jobs, make } = await setup();
    jobs.set("vid-other", { topic: "Không liên quan", title: "", sources: "", createdAt: "2026-12-09T02:00:00Z" });
    const hl2 = new Highlights({ file: "/nonexistent/x.json", clubs: cfg, api: { fixtures: async () => (calls.fixtures++, []), uploads: async () => [], videos: async () => [], channels: async () => [] }, job: (id) => jobs.get(id), activeJobs: () => ["vid-other"], now: () => Date.parse("2026-12-09T03:00:00Z") });
    vi.spyOn(hl2 as any, "save").mockResolvedValue(undefined);
    await hl2.tick();
    expect(hl2.state("vid-other")?.status).toBe("no_match");
    expect(hl2.state(HAALAND)).toBeUndefined();
    const n = calls.fixtures;
    await hl2.tick();
    expect(calls.fixtures).toBe(n);
    await hl2.refresh("vid-other", true);
    expect(calls.fixtures).toBeGreaterThan(n);
    expect(hl.on).toBe(true);
    expect(make).toBeTypeOf("function");
  });

  it("remembers states across restarts and drops those of videos that are gone", async () => {
    const { hl, make, jobs } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
    await hl.refresh(HAALAND);
    const again = make();
    await again.init();
    expect(again.shown(HAALAND).map((i) => i.videoId)).toEqual(["embedVideo01"]);
    jobs.delete(HAALAND);
    const third = make();
    await third.init();
    expect(third.state(HAALAND)).toBeUndefined();
  });

  it("records an API error, does not throw from tick, and tries again after an hour", async () => {
    const { hl, state, tick } = await setup({ failFixtures: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(hl.refresh(HAALAND)).rejects.toThrow(/API-Football/);
    expect(hl.state(HAALAND)?.error).toMatch(/API-Football/);
    await expect(hl.tick()).resolves.toBeUndefined();
    state.failFixtures = false;
    tick(61 * 60_000);
    await hl.tick();
    expect(hl.state(HAALAND)?.error).toBeUndefined();
    expect(hl.state(HAALAND)?.fixture?.id).toBe(barca.id);
    warn.mockRestore();
  });

  it("is off without an API", async () => {
    const hl = new Highlights({ file: "/nonexistent/x.json", clubs: cfg, job: () => undefined, activeJobs: () => [] });
    expect(hl.on).toBe(false);
    await expect(hl.refresh("x")).rejects.toThrow(/đang tắt/);
  });
});
