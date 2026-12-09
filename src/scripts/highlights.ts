import "dotenv/config";
import { createHighlightApi, findHighlights, loadHighlightClubs, HIGHLIGHT_LEAGUES } from "../integrations/video/highlights.js";

/**
 * Checks the club/channel list and tries the highlight search by hand.
 *   npm run video:highlights -- clubs
 *   npm run video:highlights -- find <YYYY-MM-DD> <fixtureId>
 * Prints only; writes nothing.
 */
const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
const footballKey = process.env.API_FOOTBALL_KEY?.trim();
if (!youtubeKey || !footballKey) {
  console.error("Cần YOUTUBE_API_KEY và API_FOOTBALL_KEY trong .env.");
  process.exit(1);
}
const api = createHighlightApi({ youtubeKey, footballKey });
const file = loadHighlightClubs();
const [cmd, a, b] = process.argv.slice(2);

if (cmd === "clubs") {
  const withChannel = [...file.leagues, ...file.clubs].filter((x) => x.channelId);
  const info = new Map((await api.channels(withChannel.map((x) => x.channelId!))).map((c) => [c.id, c]));
  const bad = withChannel.filter((x) => {
    const c = info.get(x.channelId!);
    return !c || c.subscribers < 5000 || c.videos < 100;
  });
  console.log(`Kênh: ${withChannel.length} trong file, ${bad.length} có vấn đề (không còn, dưới 5.000 người đăng ký hoặc dưới 100 video).`);
  for (const x of bad) {
    const c = info.get(x.channelId!);
    console.log(`  ${x.name}: ${c ? `${c.title}, ${c.subscribers} đăng ký, ${c.videos} video` : "không còn tồn tại"}`);
  }
  const inFile = new Set(file.clubs.map((c) => c.id));
  const live = new Set<number>();
  for (const league of HIGHLIGHT_LEAGUES.filter((id) => id !== 2)) {
    const res = await fetch(`https://v3.football.api-sports.io/teams?league=${league}&season=${file.season}`, { headers: { "x-apisports-key": footballKey }, signal: AbortSignal.timeout(15_000) });
    const body: any = await res.json();
    if (!res.ok) throw new Error(`API-Football lỗi ${res.status}`);
    for (const r of body.response ?? []) {
      live.add(r.team.id);
      if (!inFile.has(r.team.id)) console.log(`Thiếu trong file: ${r.team.name} (mã ${r.team.id}, giải ${league})`);
    }
  }
  for (const c of file.clubs) if (!live.has(c.id)) console.log(`Không còn ở 5 giải mùa ${file.season}: ${c.name} (mã ${c.id})`);
  const none = file.clubs.filter((c) => !c.channelId).map((c) => c.name);
  console.log(`Chưa có kênh: ${none.length ? none.join(", ") : "không"}`);
} else if (cmd === "find" && a && b) {
  const fixture = (await api.fixtures(a)).find((f) => f.id === Number(b));
  if (!fixture) {
    console.error(`Không thấy trận ${b} ngày ${a} trong 6 giải.`);
    process.exit(1);
  }
  const hours = ((Date.now() - Date.parse(fixture.kickoff)) / 3_600_000).toFixed(1);
  console.log(`Đo lúc ${new Date().toISOString()}, ${hours} giờ sau giờ bóng lăn: ${fixture.home.name} ${fixture.score ? fixture.score.join("-") : "-"} ${fixture.away.name}`);
  const found = await findHighlights(fixture, file, [], api);
  if (!found.length) console.log("chưa có");
  for (const x of found) console.log(`  [${x.mode}] ${x.channelTitle} ${x.videoId} ${Math.round(x.durationSec / 60)} phút | ${x.title}`);
} else {
  console.error("Dùng: npm run video:highlights -- clubs | find <YYYY-MM-DD> <fixtureId>");
  process.exit(1);
}
