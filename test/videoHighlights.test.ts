import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  Highlights, blockedIn, buildPool, clubMentioned, createHighlightApi, findHighlights, isoSeconds, loadHighlightClubs, mentions, pickFixture, titleKind, titleOk, tokens, youtubeId,
  type Fixture, type HighlightApi, type HighlightCut, type YoutubeVideo,
} from "../src/integrations/video/highlights.js";

const file = loadHighlightClubs();
const clubs = new Map(file.clubs.map((c) => [c.id, c]));
const T = (id: number) => ({ id, name: clubs.get(id)?.name ?? "Sporting CP" });
const fx = (h: number, a: number, score?: [number, number], kickoff = "2026-12-08T20:00:00Z", league = 140): Fixture => ({ id: h * 10000 + a, league, kickoff, home: T(h), away: T(a), ...(score ? { score } : {}) });
const names = (set: Set<number>) => [...set].sort((a, b) => a - b);

describe("highlight club list", () => {
  it("has 78 clubs with unique ids, valid channel ids and no name shared by two clubs", () => {
    expect(file.clubs).toHaveLength(78);
    expect(new Set(file.clubs.map((c) => c.id)).size).toBe(78);
    for (const c of file.clubs) if (c.channelId) expect(c.channelId).toMatch(/^UC[\w-]{22}$/);
    for (const l of file.leagues) if (l.channelId) expect(l.channelId).toMatch(/^UC[\w-]{22}$/);
    for (const l of file.leagues) for (const b of l.broadcasters ?? []) expect(b.channelId).toMatch(/^UC[\w-]{22}$/);
    expect(file.leagues.filter((l) => l.broadcasters).map((l) => l.id)).toEqual([39]);
    const leagues = new Set([39, 140, 135, 78]);
    expect(file.leagues.map((l) => l.id).sort((a, b) => a - b)).toEqual([39, 78, 135, 140]);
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
  // PSG and Paris FC are Ligue 1 clubs: not in the file any more, so they come in through the fixtures like any team outside it.
  const outside: Fixture = { id: 85114, league: 61, kickoff: "2026-12-08T20:00:00Z", home: { id: 85, name: "Paris Saint-Germain" }, away: { id: 114, name: "Paris FC" } };
  const pool = buildPool(clubs, [fx(497, 228), outside]);
  it.each([
    ["Real Betis thắng Atletico 6-5", [530, 543]],
    ["Trận đấu trong sương mù ở Leipzig", [173]],
    ["MU hòa Leipzig 1-1", [33, 173]],
    ["Barça hạ Man City", [50, 529]],
    ["Inter Milan gặp Milan", [489, 505]],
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

  const slavia: Fixture = { id: 1, league: 2, kickoff: "2026-12-08T20:00:00Z", home: { id: 157, name: "Bayern" }, away: { id: 560, name: "Slavia Praha" }, score: [3, 5] };
  const kinds: [string, Fixture, string | undefined][] = [
    ["FC BARCELONA 4 vs 1 CELTA DE VIGO | LALIGA 2026/27 MD15", fx(529, 538, [4, 1]), "plain"],
    ["Tottenham Hotspur 1-1 Arsenal | Premier League", fx(47, 42, [1, 1]), "plain"],
    ["Every angle of Mohammed Kudus' acrobatic STUNNING goal! | Tottenham 1-1 Arsenal", fx(47, 42, [1, 1]), "plain"],
    ["Defeat at the Allianz Arena | FC Bayern vs. Slavia Praha 3-5 | Champions League Match Recap", slavia, "keyword"],
    ["Newcastle 2-1 Man Utd | Extended", fx(34, 33, [2, 1]), "keyword"],
    ["HIGHLIGHTS: MAN UNITED - COVENTRY CITY | NHÀ HÁT MỞ HỘI, CƠN LỐC ĐỎ TRỞ LẠI", fx(33, 1346, [3, 1]), "keyword"],
    ["FC BARCELONA 2 vs 1 MANCHESTER CITY | VLOG | Un Dia De Partit", fx(529, 50, [2, 1]), undefined],
    ["🔴 BARÇA LIVE | FC Barcelona vs Manchester City | UEFA Champions League 26/27 ⚽", fx(529, 50, [2, 1]), undefined],
    ["Press Conference: Arsenal vs Real Madrid | Champions League | UCL", fx(42, 541), undefined],
    ["🎙️ SIMEONE | Rueda de prensa tras el Atlético de Madrid-Real Betis | LALIGA J15", fx(530, 543, [5, 6]), undefined],
    ["Pressekonferenz nach FC Bayern 3-5 Slavia Praha | Champions League", slavia, undefined],
    ["🔥MATCH PREVIEW: FC BARCELONA vs MANCHESTER CITY 🔥| UEFA CHAMPIONS LEAGUE 26/27", fx(529, 50, [2, 1]), undefined],
    ["EMEGHA & ALONSO react post-Liverpool | Chelsea 3-0 Liverpool", fx(49, 40, [3, 0]), undefined],
    ['"A top result" | Dominic Calvert-Lewin reacts to goals | Leeds United 2-1 Ipswich Town', fx(63, 57, [2, 1]), undefined],
    ["Tottenham Hotspur 2-1 Arsenal | Premier League", fx(47, 42, [1, 1]), undefined],
    ["TOTTENHAM - ARSENAL | SIÊU PHẨM ĐỈNH CAO, PHÁO THỦ CHOÁNG VÁNG | HIỆP 1", fx(47, 42, [1, 1]), undefined],
    ["HIGHLIGHTS: TOTTENHAM - ARSENAL | SIÊU PHẨM ĐỈNH CAO | HIỆP 1", fx(47, 42, [1, 1]), undefined],
  ];
  it.each(kinds)("titleKind %s", (title, fixture, kind) => {
    expect(titleKind(title, fixture, buildPool(clubs, [fixture]))).toBe(kind);
  });
  it.each(["rueda de prensa", "pressekonferenz", "pk nach", "conferenza stampa", "conference de presse", "comparecencia", "interview", "interviews", "intervista", "entrevista", "react", "reacts", "nach abpfiff", "vlog", "watchalong", "best of", "top 5", "top 10", "entrenamiento", "allenamento", "hiep 1", "hiep 2", "diem nhan hiep"])("rejects a title with %s", (word) => {
    const f = fx(47, 42, [1, 1]);
    expect(titleKind(`Tottenham 1-1 Arsenal | ${word} | Highlights`, f, buildPool(clubs, [f]))).toBeUndefined();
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

  it("keeps a plain title behind a highlight title of the same kind of playback", async () => {
    const plain = "Sevilla FC 6-1 Málaga CF | LaLiga";
    const uploads: Record<string, { videoId: string; title: string; publishedAt: string }[]> = {
      UCsevilla00000000000000: [{ videoId: "plainClub001", title: plain, publishedAt: "2026-12-07T22:20:00Z" }],
      UCleagueLaLiga0000000000: [{ videoId: "keywordLeag1", title, publishedAt: "2026-12-07T23:00:00Z" }],
    };
    const infos = [video("plainClub001"), video("keywordLeag1")];
    const api = { uploads: async (id: string) => uploads[id] ?? [], videos: async (ids: string[]) => infos.filter((v) => ids.includes(v.id)) };
    const out = await findHighlights(sevilla, withChannels, [], api);
    expect(out.map((x) => [x.videoId, x.kind])).toEqual([["keywordLeag1", "keyword"], ["plainClub001", "plain"]]);
  });

  it("tries the league's broadcaster after the club channels", async () => {
    const tottenham = fx(47, 42, [1, 1], "2026-12-06T16:30:00Z", 39);
    const fpt = file.leagues.find((l) => l.id === 39)!.broadcasters![0];
    const spurs = { ...file, clubs: file.clubs.map((c) => (c.id === 47 ? { ...c, channelId: "UCspurs0000000000000000" } : c)) };
    const fptTitle = "HIGHLIGHTS: TOTTENHAM - ARSENAL | SIÊU PHẨM MÙA GIẢI, KỊCH TÍNH PHÚT CUỐI";
    const clubTitle = "Tottenham Hotspur 1-1 Arsenal | HIGHLIGHTS";
    const asked: string[] = [];
    const run = async (uploads: Record<string, { videoId: string; title: string; publishedAt: string }[]>) => {
      asked.length = 0;
      const api = { uploads: async (id: string) => (asked.push(id), uploads[id] ?? []), videos: async (ids: string[]) => ids.map((i) => video(i, { channel: i === "fptVideo0001" ? fpt.channelId : "UCspurs0000000000000000" })) };
      return findHighlights(tottenham, spurs, [], api);
    };
    const both = await run({ UCspurs0000000000000000: [{ videoId: "clubVideo001", title: clubTitle, publishedAt: "2026-12-06T22:00:00Z" }], [fpt.channelId]: [{ videoId: "fptVideo0001", title: fptTitle, publishedAt: "2026-12-07T01:00:00Z" }] });
    expect(both.map((x) => x.videoId)).toEqual(["clubVideo001", "fptVideo0001"]);
    expect(asked[asked.length - 1]).toBe(fpt.channelId);
    const only = await run({ [fpt.channelId]: [{ videoId: "fptVideo0001", title: fptTitle, publishedAt: "2026-12-07T01:00:00Z" }] });
    expect(only.map((x) => x.videoId)).toEqual(["fptVideo0001"]);
    const half = await run({ [fpt.channelId]: [{ videoId: "fptHalf00001", title: "TOTTENHAM - ARSENAL | SIÊU PHẨM ĐỈNH CAO | HIỆP 1", publishedAt: "2026-12-06T22:30:00Z" }] });
    expect(half).toEqual([]);
  });
});

describe("createHighlightApi", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  it("filters leagues, keeps a score only for finished matches, caches the day and keeps keys out of the URL", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const fetchImpl = (async (url: string, init: any) => {
      calls.push({ url, headers: init.headers });
      return json({ errors: [], response: [
        { fixture: { id: 1, date: "2026-12-08T20:00:00+00:00", status: { short: "FT" } }, league: { id: 140 }, teams: { home: { id: 529, name: "Barcelona" }, away: { id: 50, name: "Manchester City" } }, goals: { home: 2, away: 1 } },
        { fixture: { id: 2, date: "2026-12-08T22:00:00+00:00", status: { short: "NS" } }, league: { id: 39 }, teams: { home: { id: 42, name: "Arsenal" }, away: { id: 47, name: "Tottenham" } }, goals: { home: null, away: null } },
        { fixture: { id: 4, date: "2026-12-08T20:00:00+00:00", status: { short: "FT" } }, league: { id: 61 }, teams: { home: { id: 85, name: "Paris Saint Germain" }, away: { id: 79, name: "Lille" } }, goals: { home: 1, away: 0 } },
        { fixture: { id: 5, date: "2026-12-08T20:00:00+00:00", status: { short: "FT" } }, league: { id: 2 }, teams: { home: { id: 529, name: "Barcelona" }, away: { id: 50, name: "Manchester City" } }, goals: { home: 2, away: 1 } },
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

  it("lists the goals of a match in order, drops a missed penalty and counts as one football call", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => (calls.push(url), json({ errors: [], response: [
      { time: { elapsed: 74, extra: null }, team: { name: "Arsenal" }, player: { name: "Gabriel" }, type: "Goal", detail: "Normal Goal" },
      { time: { elapsed: 28, extra: null }, team: { name: "Tottenham" }, player: { name: "James Maddison" }, type: "Card", detail: "Yellow Card" },
      { time: { elapsed: 60, extra: null }, team: { name: "Arsenal" }, player: { name: "Saka" }, type: "Goal", detail: "Missed Penalty" },
      { time: { elapsed: 37, extra: null }, team: { name: "Tottenham" }, player: { name: "M. Kudus" }, type: "Goal", detail: "Normal Goal" },
    ] }))) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "k", footballKey: "AFKEY", fetchImpl });
    const goals = await api.events(1557506);
    expect(goals).toEqual([
      { minute: 37, extra: null, team: "Tottenham", player: "M. Kudus", detail: "Normal Goal" },
      { minute: 74, extra: null, team: "Arsenal", player: "Gabriel", detail: "Normal Goal" },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("fixtures/events?fixture=1557506");
    expect(calls[0]).not.toContain("AFKEY");
  });

  it("does not leak the URL in an error", async () => {
    const fetchImpl = (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch;
    const api = createHighlightApi({ youtubeKey: "YTKEY", footballKey: "k", fetchImpl });
    await expect(api.videos(["x"])).rejects.toThrow(/^YouTube API lỗi 403$/);
  });
});

describe("clubMentioned", () => {
  it("is true when a club of the list is named and false otherwise", () => {
    expect(clubMentioned("Barca hạ Man City 2-1: Ứng viên vô địch", file)).toBe(true);
    expect(clubMentioned("Khủng hoảng giá vàng thế giới", file)).toBe(false);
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
  const league = file.leagues.find((l) => l.id === 140)!;
  const cfg = { ...file, leagues: file.leagues.map((l) => (l.id === league.id ? { ...l, channelId: "UCcl00000000000000000000" } : l)), clubs: file.clubs.map((c) => (c.id === 50 ? { ...c, channelId: "UCcity0000000000000000" } : c)) };
  const TITLE = "HIGHLIGHTS | Barcelona 2-1 Man City | Haaland scores in defeat";

  async function setup(over: { uploads?: Record<string, any[]>; infos?: YoutubeVideo[]; failFixtures?: boolean; verify?: (id: string) => void } = {}) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "hl-"));
    const f = path.join(dir, "highlights.json");
    let now = Date.parse("2026-12-09T03:00:00Z");
    const calls = { fixtures: 0, uploads: 0, videos: 0 };
    const state = { uploads: over.uploads ?? {}, infos: over.infos ?? [], failFixtures: over.failFixtures ?? false };
    const api: HighlightApi = {
      async fixtures() { calls.fixtures++; if (state.failFixtures) throw new Error("API-Football lỗi 500"); return [barca]; },
      async uploads(id) { calls.uploads++; return state.uploads[id] ?? []; },
      async videos(ids) { calls.videos++; return state.infos.filter((v) => ids.includes(v.id)); },
      async events() { return []; },
      async channels() { return []; },
    };
    const jobs = new Map<string, any>([[HAALAND, { topic: "Haaland ghi bàn, Man City vẫn gục ngã trước Barcelona", title: "", sources: "", createdAt: "2026-12-09T02:43:08Z" }]]);
    const notified: string[] = [];
    const started: string[] = [];
    const make = () => new Highlights({ file: f, clubs: cfg, api, job: (id) => jobs.get(id), activeJobs: () => [...jobs.keys()], now: () => now, notify: (_j, item) => notified.push(item.videoId), onItem: (id) => started.push(id), verify: over.verify });
    const hl = make();
    await hl.init();
    return { hl, make, calls, state, jobs, notified, started, tick: (ms: number) => (now += ms), set: (iso: string) => (now = Date.parse(iso)), f };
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

  describe("cut", () => {
    const cut = (over: Partial<HighlightCut> = {}): HighlightCut => ({ status: "ready", videoId: "embedVideo01", channelTitle: "Kênh", from: "film-a.mp4", file: "film-hl-1.mp4", goals: [], skipped: [], at: "2026-12-09T05:00:00Z", ...over });

    it("starts the cut when a highlight is found or attached, and not when the job already has one", async () => {
      const { hl, started, state } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01"), video("manualTwo01", { channel: "UCcl00000000000000000000" })] });
      await hl.refresh(HAALAND);
      expect(started).toEqual([HAALAND]);
      await hl.setCut(HAALAND, cut({ status: "making" }));
      await hl.attach(HAALAND, "manualTwo01");
      expect(started).toEqual([HAALAND]);
      await hl.setCut(HAALAND, undefined);
      state.infos.push(video("manualThr01", { channel: "UCcl00000000000000000000" }));
      await expect(hl.attach(HAALAND, "manualThr01")).rejects.toThrow(/tối đa 2/);
    });

    it("gives the cut file only when ready, built from the current film and chosen for that use", async () => {
      const { hl } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
      expect(hl.cutFile(HAALAND, "share", "film-a.mp4")).toBeUndefined();
      await hl.refresh(HAALAND);
      await hl.setCut(HAALAND, cut({ status: "making" }));
      expect(hl.cutFile(HAALAND, "share", "film-a.mp4")).toBeUndefined();
      await hl.setCut(HAALAND, cut());
      expect(hl.cutFile(HAALAND, "share", "film-a.mp4")).toBeUndefined();
      await hl.setCut(HAALAND, cut({ useFor: "share" }));
      expect(hl.cutFile(HAALAND, "share", "film-a.mp4")).toBe("film-hl-1.mp4");
      expect(hl.cutFile(HAALAND, "all", "film-a.mp4")).toBeUndefined();
      expect(hl.cutFile(HAALAND, "share", "film-b.mp4")).toBeUndefined();
      await hl.setCut(HAALAND, cut({ useFor: "all" }));
      expect(hl.cutFile(HAALAND, "all", "film-a.mp4")).toBe("film-hl-1.mp4");
      expect(hl.cutFile(HAALAND, "share", "film-a.mp4")).toBe("film-hl-1.mp4");
    });

    it("dismisses the cut when its own highlight is removed, and keeps it for another one", async () => {
      const { hl } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01"), video("manualTwo01", { channel: "UCcl00000000000000000000" })] });
      await hl.refresh(HAALAND);
      await hl.attach(HAALAND, "manualTwo01");
      await hl.setCut(HAALAND, cut({ useFor: "all" }));
      await hl.remove(HAALAND, "manualTwo01");
      expect(hl.cut(HAALAND)?.status).toBe("ready");
      await hl.remove(HAALAND, "embedVideo01");
      expect(hl.cut(HAALAND)).toMatchObject({ status: "dismissed" });
      expect(hl.cut(HAALAND)?.useFor).toBeUndefined();
    });

    it("shows a cut that was being made when the dashboard stopped as failed", async () => {
      const { hl, make } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
      await hl.refresh(HAALAND);
      await hl.setCut(HAALAND, cut({ status: "making", file: undefined }));
      const again = make();
      await again.init();
      expect(again.cut(HAALAND)).toMatchObject({ status: "failed", error: expect.stringMatching(/khởi động lại/) });
    });

    it("does nothing for a job with no state and survives a restart", async () => {
      const { hl, make } = await setup({ uploads: { UCcl00000000000000000000: [up("embedVideo01")] }, infos: [video("embedVideo01")] });
      await hl.setCut(HAALAND, cut());
      expect(hl.cut(HAALAND)).toBeUndefined();
      await hl.refresh(HAALAND);
      await hl.setCut(HAALAND, cut({ useFor: "share" }));
      const again = make();
      await again.init();
      expect(again.cut(HAALAND)).toMatchObject({ status: "ready", useFor: "share", file: "film-hl-1.mp4" });
    });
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
    const hl2 = new Highlights({ file: "/nonexistent/x.json", clubs: cfg, api: { fixtures: async () => (calls.fixtures++, []), uploads: async () => [], videos: async () => [], events: async () => [], channels: async () => [] }, job: (id) => jobs.get(id), activeJobs: () => ["vid-other"], now: () => Date.parse("2026-12-09T03:00:00Z") });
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

  describe("titles that do not say highlight", () => {
    const PLAIN = "Barcelona 2-1 Man City | LaLiga";
    const plainUp = (videoId: string, at = "2026-12-08T22:30:00Z") => ({ videoId, title: PLAIN, publishedAt: at });
    const withVerify = async (over: Parameters<typeof setup>[0] = {}) => {
      const asked: string[] = [];
      const ctx = await setup({ ...over, verify: (id) => asked.push(id) });
      return { ...ctx, asked };
    };

    it("waits for a look at the picture before showing a plain title, then shows it and starts the cut", async () => {
      const { hl, asked, notified, started } = await withVerify({ uploads: { UCcl00000000000000000000: [plainUp("plainVideo01")] }, infos: [video("plainVideo01")] });
      const st = await hl.refresh(HAALAND);
      expect(st.pending?.map((c) => [c.videoId, c.kind])).toEqual([["plainVideo01", "plain"]]);
      expect(asked).toEqual([HAALAND]);
      expect(hl.shown(HAALAND)).toEqual([]);
      expect(notified).toEqual([]);
      const goals = [{ minute: 34, extra: null, team: "Barcelona", player: "Fermin", detail: "Normal Goal", start: 12, end: 17 }];
      await hl.verified(HAALAND, "plainVideo01", { ok: true, goals });
      const after = hl.state(HAALAND)!;
      expect(after.pending).toBeUndefined();
      expect(after.status).toBe("found");
      expect(after.checked?.map((c) => [c.videoId, c.ok])).toEqual([["plainVideo01", true]]);
      expect(hl.shown(HAALAND).map((i) => [i.videoId, i.source, i.kind, i.verified?.goals])).toEqual([["plainVideo01", "auto", "plain", goals]]);
      expect(notified).toEqual(["plainVideo01"]);
      expect(started).toEqual([HAALAND]);
    });

    it("remembers a video without goals and keeps the next candidate waiting", async () => {
      const { hl } = await withVerify({ uploads: { UCcl00000000000000000000: [plainUp("plainVideo01"), plainUp("plainVideo02", "2026-12-08T23:00:00Z")] }, infos: [video("plainVideo01"), video("plainVideo02")] });
      await hl.refresh(HAALAND);
      expect(hl.state(HAALAND)?.pending?.map((c) => c.videoId)).toEqual(["plainVideo01", "plainVideo02"]);
      await hl.verified(HAALAND, "plainVideo01", { ok: false, reason: "Gemini không thấy bàn thắng nào trong video" });
      const st = hl.state(HAALAND)!;
      expect(st.checked).toMatchObject([{ videoId: "plainVideo01", ok: false, reason: "Gemini không thấy bàn thắng nào trong video" }]);
      expect(st.pending?.map((c) => c.videoId)).toEqual(["plainVideo02"]);
      expect(hl.shown(HAALAND)).toEqual([]);
      await hl.verified(HAALAND, "notPending001", { ok: true });
      expect(hl.shown(HAALAND)).toEqual([]);
    });

    it("looks at four videos at most per job and never twice at the same one", async () => {
      const ids = ["plainVideo01", "plainVideo02", "plainVideo03", "plainVideo04", "plainVideo05"];
      const { hl } = await withVerify({ uploads: { UCcl00000000000000000000: ids.map((id, i) => plainUp(id, `2026-12-08T22:${30 + i}:00Z`)) }, infos: ids.map((id) => video(id)) });
      await hl.refresh(HAALAND);
      expect(hl.state(HAALAND)?.pending).toHaveLength(3);
      for (const id of ids.slice(0, 3)) await hl.verified(HAALAND, id, { ok: false, reason: "x" });
      await hl.refresh(HAALAND, true);
      expect(hl.state(HAALAND)?.pending?.map((c) => c.videoId)).toEqual(["plainVideo04"]);
      await hl.verified(HAALAND, "plainVideo04", { ok: false, reason: "x" });
      await hl.refresh(HAALAND, true);
      expect(hl.state(HAALAND)?.checked).toHaveLength(4);
      expect(hl.state(HAALAND)?.pending).toBeUndefined();
    });

    it("attaches a highlight title at once without asking, and drops the waiting list", async () => {
      const { hl, asked, notified } = await withVerify({ uploads: { UCcl00000000000000000000: [plainUp("plainVideo01"), up("embedVideo01", "2026-12-08T23:00:00Z")] }, infos: [video("plainVideo01"), video("embedVideo01")] });
      const st = await hl.refresh(HAALAND);
      expect(st.items.map((i) => [i.videoId, i.kind])).toEqual([["embedVideo01", "keyword"]]);
      expect(st.pending).toBeUndefined();
      expect(asked).toEqual([]);
      expect(notified).toEqual(["embedVideo01"]);
    });

    it("never uses a plain title when nobody can look at the picture", async () => {
      const { hl } = await setup({ uploads: { UCcl00000000000000000000: [plainUp("plainVideo01")] }, infos: [video("plainVideo01")] });
      const st = await hl.refresh(HAALAND);
      expect(st.pending).toBeUndefined();
      expect(st.items).toEqual([]);
    });

    it("keeps the waiting list over a restart and asks again from tick", async () => {
      const { hl, make, asked } = await withVerify({ uploads: { UCcl00000000000000000000: [plainUp("plainVideo01")] }, infos: [video("plainVideo01")] });
      await hl.refresh(HAALAND);
      asked.length = 0;
      const again = make();
      await again.init();
      expect(again.state(HAALAND)?.pending?.map((c) => c.videoId)).toEqual(["plainVideo01"]);
      const seen: string[] = [];
      const third = new Highlights({ file: (again as any).deps.file, clubs: cfg, api: (again as any).deps.api, job: (id) => (id === HAALAND ? { topic: "Barcelona Man City", title: "", sources: "", createdAt: "2026-12-09T02:43:08Z" } : undefined), activeJobs: () => [HAALAND], verify: (id) => seen.push(id) });
      await third.init();
      await third.tick();
      expect(seen).toEqual([HAALAND]);
    });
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
