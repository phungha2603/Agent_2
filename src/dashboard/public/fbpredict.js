/* FbPredict (/fbpredict): shows what the FootPredict Maxwell tool wrote. Every probability and fair price is the tool's; this page only formats, and multiplies four numbers for the expected value of a price being typed. */
const LEAGUES = { E0: "Premier League", D1: "Bundesliga", I1: "Serie A" };
const MARKETS = { ah: "Kèo chấp", ou_goals: "Tài/Xỉu bàn thắng", ou_corners: "Tài/Xỉu phạt góc" };
const PERIODS = { ht: "Hiệp 1", ft: "Cả trận" };
const SIDES = { home: "Chủ", away: "Khách", over: "Tài", under: "Xỉu" };
const SIDES_OF = { ah: ["home", "away"], ou_goals: ["over", "under"], ou_corners: ["over", "under"] };
const EVIDENCE = { market: "Có kèo lịch sử để đối chứng", baseline: "Chỉ so được với baseline", derived: "Suy ra, chưa kiểm chứng" };
const VERDICT = { better_than_baseline1: "Hơn Baseline 1", not_better_than_baseline1: "Chưa hơn Baseline 1", unverified: "Chưa kiểm chứng" };
const STEPS = { update: "Tải dữ liệu", api: "API-Football", settle: "Kết toán kèo", predict: "Dự đoán", backtest: "Backtest" };
const ADVICE = { bet: "Nên đánh", consider: "Cân nhắc", skip: "Bỏ" };
const REASON = {
  no_edge: "giá này không đủ lợi thế",
  lineup_against: "tin đội hình làm mất lợi thế",
  new_team: "đội mới, mô hình ít dữ liệu",
  stale_data: "dữ liệu của giải đã cũ",
  degraded_cell: "ô này dùng tỷ lệ giả định",
  ledger_negative: "sổ kèo của ô này đang lỗ rõ",
  backtest_negative: "backtest của ô này lỗ rõ",
  ledger_positive: "sổ kèo của ô này lãi có ý nghĩa thống kê",
  backtest_positive: "backtest của ô này lãi có ý nghĩa thống kê",
  unproven: "mô hình thấy lợi thế, nhưng ô này chưa chứng minh được là có lãi",
};
const BASIS = { lineups: "đội hình chính thức", injuries: "danh sách vắng mặt" };
const QUOTE_STATUS = { open: "Đang mở", settled: "Đã kết toán", no_result: "Không có kết quả", void: "Đã huỷ" };
const STATE = { win: "Thắng", halfWin: "Thắng nửa", push: "Hoà tiền", halfLoss: "Thua nửa", loss: "Thua" };
const WARNING = { new_team: "Đội mới, ít trận", stale_data: "Dữ liệu cũ", no_kickoff_time: "Chưa có giờ đá", no_data: "Chưa có dữ liệu" };
const FILTER_KEY = "fb-filter";
const EXPANDED_KEY = "fb-expanded";

const TABS = { matches: "Trận sắp đá", ledger: "Sổ kèo", backtest: "Độ tin cậy", runs: "Lượt chạy" };
const state = { data: null, league: "", open: "", tab: "matches", advice: [], onlyNews: false, ledgerStatus: "all", ledgerLeague: "", btLeague: "", ledgerPicked: false, onlySettledCells: false, ledgerShown: 50, keys: {}, listStale: false, loading: false, again: false, expanded: {}, startedOpen: false, nextAt: null, clock: "", nextHtml: null };

// ---------- remembered choices ----------
function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function loadPrefs() {
  const p = readJson(FILTER_KEY, {});
  const league = (v) => typeof v === "string" && (v === "" || v in LEAGUES);
  if (league(p.league)) state.league = p.league;
  if (Array.isArray(p.advice)) state.advice = ["bet", "consider"].filter((v) => p.advice.includes(v));
  if (typeof p.onlyNews === "boolean") state.onlyNews = p.onlyNews;
  if (p.tab in TABS) state.tab = p.tab;
  if (["all", "open", "settled", "no_result", "void"].includes(p.ledgerStatus)) state.ledgerStatus = p.ledgerStatus;
  if (league(p.ledgerLeague)) state.ledgerLeague = p.ledgerLeague;
  if (league(p.btLeague)) state.btLeague = p.btLeague;
  for (const k of ["ledgerPicked", "onlySettledCells"]) if (typeof p[k] === "boolean") state[k] = p[k];
  const e = readJson(EXPANDED_KEY, {});
  if (e && typeof e === "object") for (const [id, v] of Object.entries(e)) if (typeof v === "boolean") state.expanded[id] = v;
}
/** Keeps the opened and folded cards of the matches still listed; the others have left the fixture list. */
function saveExpanded() {
  const ids = new Set((state.data?.predictions?.matches ?? []).map((m) => m.id));
  state.expanded = Object.fromEntries(Object.entries(state.expanded).filter(([id]) => ids.has(id)));
  localStorage.setItem(EXPANDED_KEY, JSON.stringify(state.expanded));
}
function savePrefs() {
  const { league, advice, onlyNews, tab, ledgerStatus, ledgerLeague, btLeague, ledgerPicked, onlySettledCells } = state;
  localStorage.setItem(FILTER_KEY, JSON.stringify({ league, advice, onlyNews, tab, ledgerStatus, ledgerLeague, btLeague, ledgerPicked, onlySettledCells }));
}
loadPrefs();

const pct = (x, digits = 1) => (x == null ? "—" : `${(x * 100).toFixed(digits).replace(".", ",")}%`);
const signedPct = (x) => (x == null ? "—" : `${x > 0 ? "+" : ""}${pct(x)}`);
const price = (x) => (x == null ? "—" : x.toFixed(2));
const dec = (x, digits = 4) => (x == null ? "—" : x.toFixed(digits).replace(".", ","));
const lineText = (line, side) => {
  if (line == null) return "—";
  if (side === "home" || side === "away") {
    const v = side === "home" ? line : -line;
    return `${v > 0 ? "+" : ""}${v}`;
  }
  return String(line);
};
const seasonText = (s) => `20${s.slice(0, 2)}/${s.slice(2)}`;
const dayText = (iso, weekday = "short") => new Date(`${iso}T12:00:00Z`).toLocaleDateString("vi-VN", { weekday, day: "2-digit", month: "2-digit" });
const vnTime = (iso) => new Date(iso).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
// Every day, hour and "next" of the match list is Vietnam time (UTC+7, no summer time), whatever the browser's zone.
const VN_OFFSET = 7 * 3600e3;
const DAY_MS = 864e5;
const vnDay = (ms) => new Date(ms + VN_OFFSET).toISOString().slice(0, 10);
const startMs = (m) => (m.kickoffUtc ? Date.parse(m.kickoffUtc) : null);
const dayOf = (m) => (m.kickoffUtc ? vnDay(Date.parse(m.kickoffUtc)) : m.date);
const hasStarted = (m, now) => (m.kickoffUtc ? Date.parse(m.kickoffUtc) <= now : m.date < vnDay(now));
const byKickoff = (a, b) => dayOf(a).localeCompare(dayOf(b)) || (startMs(a) ?? Number.MAX_SAFE_INTEGER) - (startMs(b) ?? Number.MAX_SAFE_INTEGER);
const dayLabel = (date, now) => `${date === vnDay(now) ? "Hôm nay · " : date === vnDay(now + DAY_MS) ? "Ngày mai · " : ""}${dayText(date, "long")}`;
function whenWords(ms, now) {
  const h = new Date(ms + VN_OFFSET).getUTCHours();
  const part = h < 5 ? "rạng sáng" : h < 11 ? "sáng" : h < 13 ? "trưa" : h < 18 ? "chiều" : "tối";
  const day = vnDay(ms);
  return `${part} ${day === vnDay(now) ? "nay" : day === vnDay(now + DAY_MS) ? "mai" : dayText(day, "long")}`;
}
function countdown(ms, now) {
  const min = Math.max(1, Math.round((ms - now) / 60000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  return `còn ${d ? `${d} ngày ${h} giờ` : h ? `${h} giờ ${min % 60} phút` : `${min} phút`}`;
}
const signed = (x, digits = 2) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(digits)}`);
const stamp = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
/** Expected value of one unit at `odds`, from the tool's five settlement probabilities. */
const expectedValue = (s, odds) => (s.win + s.halfWin / 2) * (odds - 1) - s.halfLoss / 2 - s.loss;

async function loadFb() {
  if (state.loading) {
    state.again = true;
    return;
  }
  state.loading = true;
  try {
    state.data = await (await fetch("/api/fbpredict")).json();
    render();
  } finally {
    state.loading = false;
    if (state.again) {
      state.again = false;
      loadFb();
    }
  }
}

/** Runs a button's action with the button off meanwhile; the table may have been redrawn, so it is only turned back on if it is still there. */
async function act(btn, fn) {
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    if (btn.isConnected) btn.disabled = false;
  }
}

function render() {
  const el = $("#view-fb");
  const d = state.data;
  if (!d) {
    el.innerHTML = `<div class="view-intro">Chưa cấu hình. Thêm <code>FBPREDICT_DIR=/đường/dẫn/tới/footpredict-maxwell</code> vào <code>.env</code> của dashboard rồi khởi động lại.</div>`;
    return;
  }
  if (!$("#fb-tabs")) {
    const tabs = Object.entries(TABS).map(([k, label]) => `<button class="tab" id="fb-tab-${k}" role="tab" aria-controls="fb-pane-${k}" aria-selected="false" tabindex="-1" data-action="fb-tab" data-tab="${k}">${label}<span class="fb-tab-n"></span></button>`).join("");
    const pane = (k, inner) => `<section id="fb-pane-${k}" class="fb-pane" role="tabpanel" aria-labelledby="fb-tab-${k}" hidden>${inner}</section>`;
    el.innerHTML = `
      <div id="fb-status" class="fb-status"></div>
      <div id="fb-notes"></div>
      <div id="fb-tabs" class="tabs fb-tabs" role="tablist" aria-label="Các phần của trang">${tabs}</div>
      ${pane("matches", `<div id="fb-next" class="fb-next" aria-label="Trận kế tiếp"></div><div id="fb-filters" class="fb-chips" role="group" aria-label="Lọc trận"></div><div id="fb-list" class="fb-days"></div>`)}
      ${pane("ledger", `<p id="fb-ledger-head" class="fb-note-line"></p><div id="fb-ledger-filters" class="fb-chips" role="group" aria-label="Lọc sổ kèo"></div><div id="fb-summary"></div><div id="fb-ledger"></div>`)}
      ${pane("backtest", `<div id="fb-backtest"></div>`)}
      ${pane("runs", `<div id="fb-check-card" class="fb-note-line"></div><div id="fb-runs"></div>`)}`;
    el.addEventListener("click", onClick);
    el.addEventListener("submit", onSubmit);
    el.addEventListener("input", onInput);
    el.addEventListener("keydown", onKeydown);
    el.addEventListener("focusout", (e) => {
      // A redraw was held back while a price was being typed; do it once the cursor has left the list.
      if (state.listStale && !$("#fb-list").contains(e.relatedTarget)) {
        state.keys.list = "";
        render();
      }
    });
  }
  const q = d.ledger.quotes;
  const dk = `${d.rev ?? ""}|${d.predictions?.generatedAt}|${d.sample}|${q.length}|${q.filter((x) => x.status !== "open").length}`;
  renderStatus();
  renderNotes();
  renderTabs();
  renderCheckCard();
  renderRuns();
  const fk = `${dk}|${state.league}|${state.advice.join()}|${state.onlyNews}`;
  if (fk !== state.keys.filters) {
    state.keys.filters = fk;
    renderFilters();
  }
  state.clock = clockKey();
  const mk = `${fk}|${state.clock}|${state.startedOpen}`;
  if (mk !== state.keys.list && renderList()) state.keys.list = mk;
  renderNext();
  const lk = `${dk}|${state.ledgerStatus}|${state.ledgerLeague}|${state.ledgerPicked}|${state.onlySettledCells}|${state.ledgerShown}`;
  if (lk !== state.keys.ledger) {
    state.keys.ledger = lk;
    renderLedger();
  }
  const bk = `${dk}|${state.btLeague}`;
  if (bk !== state.keys.backtest) {
    state.keys.backtest = bk;
    renderBacktest();
  }
}

function renderTabs() {
  const d = state.data;
  const n = { matches: d.predictions?.matches.length, ledger: d.ledger.quotes.filter((q) => q.status !== "void").length, backtest: d.backtest?.cells.length, runs: null };
  for (const k of Object.keys(TABS)) {
    const t = $(`#fb-tab-${k}`);
    const on = state.tab === k;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(".fb-tab-n", t).textContent = n[k] == null ? "" : ` (${n[k]})`;
    $(`#fb-pane-${k}`).hidden = !on;
  }
}

let ticker = null;
function tickElapsed() {
  const run = state.data?.current;
  const el = $("#fb-elapsed");
  if (!run || !el) {
    clearInterval(ticker);
    ticker = null;
    return;
  }
  el.textContent = elapsed(run.startedAt);
}

function renderStatus() {
  const d = state.data;
  const run = d.current;
  const through = d.predictions?.dataThrough ?? {};
  const stats = Object.entries(LEAGUES).map(([k, name]) => `<span class="fb-stat">${esc(name)} tới <b>${through[k] ? esc(dayText(through[k])) : "—"}</b></span>`).join("");
  const list = !run ? [] : run.kind === "backtest" ? ["backtest"] : run.kind === "lineup" ? ["api", "predict"] : ["update", ...(d.api ? ["api"] : []), "settle", "predict", ...(run.step === "backtest" ? ["backtest"] : [])];
  const at = run ? list.indexOf(run.step) : -1;
  const steps = run
    ? `<ol class="fb-stepper" aria-label="Các bước của lượt chạy">${list.map((s, i) => `<li class="${i < at ? "is-done" : i === at ? "is-active" : ""}"${i === at ? ' aria-current="step"' : ""}>${ico(i < at ? "check" : i === at ? "dot" : "circle")}${STEPS[s]}</li>`).join("")}</ol><span class="fb-stat">Đã chạy <b id="fb-elapsed">${esc(elapsed(run.startedAt))}</b></span>`
    : `<span class="fb-stat">Dự đoán lúc <b>${stamp(d.predictions?.generatedAt)}</b></span><span class="fb-stat">Lượt kế tiếp <b>${d.nextRunAt ? stamp(d.nextRunAt) : d.ready ? "chỉ chạy tay" : "—"}</b></span>${d.nextLineupAt ? `<span class="fb-stat">Lấy đội hình lúc <b>${stamp(d.nextLineupAt)}</b></span>` : ""}`;
  if (run && !ticker) ticker = setInterval(tickElapsed, 1000);
  const off = d.ready ? "" : " disabled";
  $("#fb-status").innerHTML = `${stats}${steps}
    <div class="fb-actions-bar">
      ${run ? `<button class="btn btn-ghost" data-action="fb-stop">${ico("stop")}Dừng</button>` : `<button class="btn btn-primary" data-action="fb-run"${off}>${ico("refresh")}Cập nhật ngay</button>`}
      <button class="btn btn-ghost" data-action="fb-check">${ico("check")}Kiểm tra cấu hình</button>
    </div>`;
}

function note(icon, html) {
  return `<p class="fb-note">${ico(icon)}<span>${html}</span></p>`;
}

function backtestSentence(b) {
  const withMarket = b?.cells.filter((c) => c.vsMarket) ?? [];
  if (!b || !withMarket.length || !b.evalSeasons.length) return "";
  const better = withMarket.filter((c) => c.vsMarket.model < c.vsMarket.market).length;
  const span = `Trên ${b.evalSeasons.length} mùa ${seasonText(b.evalSeasons[0])}–${seasonText(b.evalSeasons[b.evalSeasons.length - 1])}`;
  return `${span}, log-loss của mô hình ${better ? `<b>thấp hơn</b> kèo thị trường ở ${better}/${withMarket.length} ô có kèo để so` : `<b>chưa thấp hơn</b> kèo thị trường ở ô nào trong ${withMarket.length} ô có kèo để so`} (bảng bên dưới). `;
}

function renderNotes() {
  const d = state.data;
  const notes = [];
  if (d.sample) notes.push(note("info", `Đang hiện <b>dữ liệu mẫu</b> của hợp đồng (ngày 04/12/2026): công cụ chưa có dòng lệnh. Trang tự chuyển sang dữ liệu thật sau khi Công ty AI viết xong Goal 5 và có lượt chạy đầu tiên.`));
  if (d.check && !d.check.ok && d.ready) notes.push(note("alert", `<span class="fb-bad">Công cụ chưa sẵn sàng:</span> ${d.check.problems.map(esc).join("; ")}`));
  const last = d.runs[0];
  const daily = d.runs.find((r) => r.kind === "daily");
  const apiRun = d.runs.find((r) => r.api && !r.api.error);
  if (last && last.ok === false && !last.userStopped) notes.push(note("alert", `<span class="fb-bad">Lượt chạy gần nhất lỗi:</span> ${esc(last.error ?? "")}`));
  if (daily?.failedFiles?.length) notes.push(note("alert", `Nguồn không trả ${daily.failedFiles.length} file (${daily.failedFiles.slice(0, 4).map(esc).join(", ")}); dự đoán dùng dữ liệu đã có.`));
  if (last?.api?.error) notes.push(note("alert", `Bước API-Football lỗi (${esc(last.api.error)}); dự đoán dùng dữ liệu đã có.`));
  if (apiRun?.api.budgetExhausted) notes.push(note("alert", `Lượt ${apiRun.kind === "lineup" ? "đội hình" : "cập nhật"} lúc ${stamp(apiRun.startedAt)} hết hạn mức API-Football, các chặng sau bị bỏ.`));
  const unmapped = apiRun?.api.unmapped ?? [];
  if (unmapped.length) notes.push(note("alert", `Có ${unmapped.length} đội từ API-Football chưa có trong <code>config/teams.json</code> của công cụ: ${unmapped.slice(0, 5).map((u) => esc(u.split(":").slice(2).join(":") || u)).join(", ")}.`));
  notes.push(note("scale", `${backtestSentence(d.backtest)}Ô đề xuất của từng kèo chỉ ghi "Nên đánh" khi sổ kèo hoặc backtest của ô đó lãi có ý nghĩa thống kê; "Cân nhắc" nghĩa là mô hình thấy lợi thế nhưng chưa có bằng chứng lãi.`));
  $("#fb-notes").innerHTML = notes.join("");
}

const chip = (action, label, on, data = "", n = null) => `<button class="fb-chip${on ? " on" : ""}" data-action="${action}" ${data} aria-pressed="${on}">${esc(label)}${n == null ? "" : ` <span class="fb-num">${n}</span>`}</button>`;
const verdictOf = (c) => pricedOf(c)?.block.advice?.verdict;
const cellsOf = (m) => Object.keys(MARKETS).flatMap((market) => Object.keys(PERIODS).map((period) => m.markets[market][period])).filter((c) => c.status !== "unavailable");
const isDefaultFilter = () => !state.league && !state.advice.length && !state.onlyNews;

/** The matches the chips leave in: league, team news, and at least one cell with a chosen verdict. */
function filterMatches() {
  return (state.data.predictions?.matches ?? []).filter(
    (m) => (!state.league || m.league === state.league) && (!state.onlyNews || m.lineups) && (!state.advice.length || cellsOf(m).some((c) => state.advice.includes(verdictOf(c)))),
  );
}

function renderFilters() {
  const all = state.data.predictions?.matches ?? [];
  const inLeague = all.filter((m) => !state.league || m.league === state.league);
  const verdicts = inLeague.flatMap((m) => cellsOf(m).map(verdictOf));
  const league = (key, label, n) => chip("fb-league", label, state.league === key, `data-league="${key}"`, n);
  $("#fb-filters").innerHTML =
    league("", "Tất cả", all.length) +
    Object.entries(LEAGUES).map(([k, name]) => league(k, name, all.filter((m) => m.league === k).length)).join("") +
    chip("fb-advice", "Nên đánh · ô", state.advice.includes("bet"), 'data-advice="bet"', verdicts.filter((v) => v === "bet").length) +
    chip("fb-advice", "Cân nhắc · ô", state.advice.includes("consider"), 'data-advice="consider"', verdicts.filter((v) => v === "consider").length) +
    chip("fb-news", "Có tin đội hình · trận", state.onlyNews, "", inLeague.filter((m) => m.lineups).length) +
    `<span class="fb-count fb-dim">Đang hiện ${filterMatches().length}/${all.length} trận</span>` +
    `<button class="btn btn-ghost fb-reset" data-action="fb-all" data-open="1">Mở tất cả</button><button class="btn btn-ghost fb-reset" data-action="fb-all" data-open="">Gập tất cả</button>` +
    (isDefaultFilter() ? "" : `<button class="btn btn-ghost fb-reset" data-action="fb-reset" aria-label="Đặt lại bộ lọc">${ico("x")}Đặt lại</button>`);
}

const cellKey = (m, market, period) => `${m.id}|${market}|${period}`;
const quotesOf = (m, market, period) => state.data.ledger.quotes.filter((q) => q.matchId === m.id && q.market === market && q.period === period && q.status !== "void");

function pricedOf(c) {
  const quote = [...(c.quotes ?? [])].sort((x, y) => (x.takenAt < y.takenAt ? 1 : -1))[0];
  if (quote) return { block: quote, from: quote.book };
  return c.market ? { block: c.market, from: "giá trung bình thị trường" } : null;
}

function adviceHtml(block, market, from) {
  const a = block?.advice;
  if (!a) return "";
  const side = a.side ? ` ${SIDES[a.side]} ${esc(lineText(block.line, a.side))} @${price(block.prices[a.side])}` : "";
  const why = a.reasons.map((r) => REASON[r] ?? r).join("; ");
  return `<span class="fb-advice fb-advice-${a.verdict}"><b>${ADVICE[a.verdict]}${side}</b><span class="fb-num">EV ${signedPct(a.ev)}${block.sides?.some((x) => x.evLineup != null) ? ` <span class="fb-dim">(đã tính tin đội hình)</span>` : ""}</span><span class="fb-advice-why">${esc(why)}${from ? ` · ${esc(from)}` : ""}</span></span>`;
}

/** Where the team news moves the cell: fair prices at the cell's balanced line, and that line itself. */
function shiftHtml(c, market) {
  const l = c.lineup;
  if (!l) return "";
  const main = c.lines.find((x) => x.line === c.mainLine);
  const moved = l.sides
    .map((s) => {
      const before = main?.sides.find((x) => x.side === s.side)?.fair;
      return `${SIDES[s.side]} ${esc(lineText(c.mainLine, s.side))} ${price(before)}→<b>${price(s.fair)}</b>`;
    })
    .join(" · ");
  const line = l.mainLine != null && l.mainLine !== c.mainLine ? ` · mốc cân bằng ${esc(lineText(c.mainLine, SIDES_OF[market][0]))}→<b>${esc(lineText(l.mainLine, SIDES_OF[market][0]))}</b>` : "";
  const still = l.sides.every((s) => !s.fairShift) && !line;
  return `<span class="fb-shift fb-num">Đội hình: ${still ? "không đổi giá" : `${moved}${line}`}</span>`;
}

function cellHtml(m, market, period) {
  const c = m.markets[market][period];
  const key = cellKey(m, market, period);
  if (c.status === "unavailable") return `<td class="fb-cell is-off" data-period="${PERIODS[period]}"><span class="fb-dim">Chưa có dự đoán</span></td>`;
  const line = c.market?.line ?? c.mainLine;
  const row = c.lines.find((l) => l.line === line);
  const quotes = quotesOf(m, market, period).length;
  const priced = pricedOf(c);
  const pb = priced?.block;
  const quoteLine = pb?.book ? `<span class="fb-quote-line fb-num">${esc(pb.book)}: ${SIDES_OF[market].filter((x) => pb.prices?.[x]).map((x) => `${SIDES[x]} ${esc(lineText(pb.line, x))} ${price(pb.prices[x])}`).join(" · ")}</span>` : "";
  const shown = new Set((c.quotes ?? []).map((x) => x.id));
  const fresh = quotesOf(m, market, period).filter((x) => !shown.has(x.id)).sort((x, y) => (x.takenAt < y.takenAt ? 1 : -1))[0];
  const freshLine = fresh ? `<span class="fb-dim">Kèo ${esc(fresh.book)} mốc ${esc(lineText(fresh.line, SIDES_OF[market][0]))} vừa lưu: đề xuất có sau lượt Dự đoán kế tiếp</span>` : "";
  const sides = SIDES_OF[market]
    .map((side) => {
      const s = (c.market?.sides ?? []).find((x) => x.side === side) ?? row?.sides.find((x) => x.side === side);
      const odds = c.market?.prices[side];
      return `<span class="fb-side"><span class="fb-side-name">${SIDES[side]} ${esc(lineText(line, side))}</span><b class="fb-num">${price(s?.fair)}</b>${odds ? `<span class="fb-dim fb-num">thị trường ${price(odds)} · ${signedPct(s?.ev)}</span>` : ""}</span>`;
    })
    .join("");
  const faded = state.advice.length && !state.advice.includes(verdictOf(c)) ? " is-faded" : "";
  return `<td class="fb-cell${state.open === key ? " is-open" : ""}${faded}" data-period="${PERIODS[period]}">
    <button class="fb-cell-btn" data-action="fb-open" data-key="${esc(key)}" aria-expanded="${state.open === key}">
      ${sides}
      ${shiftHtml(c, market)}
      ${quoteLine}
      ${priced ? adviceHtml(priced.block, market, priced.from) : ""}
      ${freshLine}
      <span class="fb-tags"><span class="fb-tag fb-ev-${c.evidence}" title="${EVIDENCE[c.evidence]}">${EVIDENCE[c.evidence]}</span>${quotes ? `<span class="fb-tag fb-has-quote">${quotes} kèo đã nhập</span>` : ""}</span>
    </button></td>`;
}

function detailHtml(m, market, period) {
  const c = m.markets[market][period];
  const [a, b] = SIDES_OF[market];
  const probs = (s) => `<td class="num">${pct(s.win)}</td><td class="num">${pct(s.halfWin)}</td><td class="num">${pct(s.push)}</td><td class="num">${pct(s.halfLoss)}</td><td class="num">${pct(s.loss)}</td><td class="num"><b>${price(s.fair)}</b></td>`;
  const rows = c.lines
    .map((l) => {
      const sa = l.sides.find((s) => s.side === a);
      const sb = l.sides.find((s) => s.side === b);
      return `<tr class="${l.line === c.mainLine ? "is-main" : ""}"><td class="num">${esc(lineText(l.line, a))}</td>${probs(sa)}<td class="num"><b>${price(sb.fair)}</b></td></tr>`;
    })
    .join("");
  const quotes = quotesOf(m, market, period)
    .map((q) => {
      const now = (c.quotes ?? []).find((x) => x.id === q.id);
      const sides = (q.evaluation?.sides ?? [])
        .map((s) => {
          const after = now?.sides.find((x) => x.side === s.side)?.evLineup;
          return `${SIDES[s.side]} ${price(q.prices[s.side])} → EV <b class="${s.ev > 0 ? "fb-good" : ""}">${signedPct(s.ev)}</b>${after == null ? "" : ` <span class="fb-dim">(sau tin đội hình ${signedPct(after)})</span>`}`;
        })
        .join(" · ");
      return `<li>${esc(q.book)} · mốc ${esc(lineText(q.line, a))} · ${sides || "chưa đánh giá"} <span class="fb-dim">(${stamp(q.takenAt)}${q.evaluation?.late ? ", nhập muộn" : ""})</span>${now ? adviceHtml(now, market, "") : ""}</li>`;
    })
    .join("");
  const news = m.lineups;
  const shift = c.lineup && news
    ? `<p class="fb-detail-title fb-num">Sau tin đội hình (${BASIS[news.basis]}, lấy lúc ${stamp(news.fetchedAt)}): kỳ vọng ${dec(c.expected, 2)} → <b>${dec(c.lineup.expected, 2)}</b> (${signed(c.lineup.shift)})${c.lineup.mainLine != null && c.lineup.mainLine !== c.mainLine ? ` · mốc cân bằng ${esc(lineText(c.mainLine, a))} → <b>${esc(lineText(c.lineup.mainLine, a))}</b>` : ""}. Bảng bên dưới và giá hợp lý của ô chưa tính phần này.</p>`
    : "";
  const key = cellKey(m, market, period);
  return `<tr class="fb-detail-row"><td colspan="3"><div class="fb-detail">
    <p class="fb-detail-title"><b>${MARKETS[market]} · ${PERIODS[period]}</b> — kỳ vọng ${market === "ah" ? "hiệu số" : "tổng"} <span class="fb-num">${dec(c.expected, 2)}</span>${c.reason === "no_half_time_corner_labels" ? ` · <span class="fb-bad">góc Hiệp 1 lấy bằng 45% góc cả trận, chưa có nhãn thật để kiểm</span>` : ""}</p>
    ${shift}
    ${c.market?.advice ? `<p class="fb-detail-title">Theo giá trung bình thị trường (mốc ${esc(lineText(c.market.line, a))}): ${adviceHtml(c.market, market, "")}</p>` : ""}
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th class="num">Mốc (${SIDES[a]})</th><th class="num">Thắng</th><th class="num">Thắng nửa</th><th class="num">Hoà tiền</th><th class="num">Thua nửa</th><th class="num">Thua</th><th class="num">Giá hợp lý ${SIDES[a]}</th><th class="num">Giá hợp lý ${SIDES[b]}</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${quotes ? `<ul class="fb-quotes">${quotes}</ul>` : ""}
    <form class="fb-form" data-key="${esc(key)}">
      <span class="fb-form-label">Kèo nhà cái</span>
      <label>Mốc (${SIDES[a]})<input name="line" type="number" step="0.25" required value="${c.mainLine ?? ""}" /></label>
      <label>Giá ${SIDES[a]}<input name="a" type="number" step="0.001" min="1.001" placeholder="1.92" /></label>
      <label>Giá ${SIDES[b]}<input name="b" type="number" step="0.001" min="1.001" placeholder="1.96" /></label>
      <label>Nhà cái<input name="book" type="text" value="1xbet" maxlength="32" /></label>
      <button class="btn btn-primary" type="submit"${state.data.sample ? " disabled" : ""}>${ico("plus")}Lưu vào sổ kèo</button>
      <span class="fb-live fb-num" aria-live="polite"></span>
    </form>
  </div></td></tr>`;
}

function matchHtml(m) {
  const [, openMarket, openPeriod] = state.open.startsWith(`${m.id}|`) ? state.open.split("|") : [];
  const warnings = m.warnings.map((w) => {
    const [code, who] = w.split(":");
    return `<span class="fb-tag fb-warn">${esc(WARNING[code] ?? code)}${who && code === "new_team" ? `: ${esc(who)}` : ""}</span>`;
  });
  const started = hasStarted(m, Date.now());
  const open = isOpen(m);
  const verdicts = cellsOf(m).map(verdictOf);
  const sum = [["bet", "Nên đánh"], ["consider", "Cân nhắc"]].map(([v, label]) => [v, label, verdicts.filter((x) => x === v).length]).filter(([, , n]) => n).map(([v, label, n]) => `<span class="fb-tag fb-sum-${v}">${label} ${n}</span>`);
  if (m.lineups) sum.push(`<span class="fb-tag">Có tin đội hình</span>`);
  const absent = (team, t) => (t.missing.length ? `${esc(team)}: ${t.missing.slice(0, 4).map((p) => `${esc(p.name)} (${pct(p.share, 0)})`).join(", ")}` : "");
  const news = m.lineups
    ? `<p class="fb-news">${ico("info")}<span>Tin ${BASIS[m.lineups.basis]} lúc ${stamp(m.lineups.fetchedAt)}. ${[absent(m.home, m.lineups.home), absent(m.away, m.lineups.away)].filter(Boolean).join(" · ") || "Không cầu thủ thường đá nào vắng."} <span class="fb-dim">(% = phần số phút đã đá trong 10 trận gần nhất)</span></span></p>`
    : "";
  const rows = Object.keys(MARKETS)
    .map((market) => `<tr><th scope="row">${MARKETS[market]}</th>${cellHtml(m, market, "ht")}${cellHtml(m, market, "ft")}</tr>${openMarket === market ? detailHtml(m, market, openPeriod) : ""}`)
    .join("");
  return `<li class="fb-match${open ? " is-open" : ""}" data-id="${esc(m.id)}">
    <h4 class="fb-match-h"><button class="fb-match-head" data-action="fb-toggle" data-id="${esc(m.id)}" aria-expanded="${open}">
      <span class="fb-time fb-num">${m.kickoffUtc ? esc(vnTime(m.kickoffUtc)) : "—"}</span>
      <span class="fb-title">${esc(m.home)} – ${esc(m.away)}</span>
      <span class="fb-dim">${esc(LEAGUES[m.league] ?? m.league)}${started ? ` · ${esc(dayText(dayOf(m)))}` : ""}</span>
      <span class="fb-tags">${sum.join("")}${warnings.join("")}</span>
      ${ico(open ? "chev-up" : "chev-down")}
    </button></h4>
    ${open ? `<div class="fb-match-body">${news}<div class="fb-scroll"><table class="fb-grid"><thead><tr><th class="fb-grid-label"></th><th>Hiệp 1</th><th>Cả trận</th></tr></thead><tbody>${rows}</tbody></table></div></div>` : ""}
  </li>`;
}

/** The filtered matches by the clock: those to come in kick-off order, those under way or over with the latest first. */
function splitMatches(now) {
  const all = filterMatches();
  return { upcoming: all.filter((m) => !hasStarted(m, now)).sort(byKickoff), started: all.filter((m) => hasStarted(m, now)).sort((a, b) => byKickoff(b, a)) };
}
/** The coming kick-off times in order, each with its matches. */
function slotsOf(upcoming) {
  const slots = new Map();
  for (const m of upcoming.filter((x) => x.kickoffUtc).sort((a, b) => startMs(a) - startMs(b))) slots.set(startMs(m), [...(slots.get(startMs(m)) ?? []), m]);
  return [...slots].map(([at, matches]) => ({ at, matches }));
}
/** A card is open when the user opened it, when a cell of it is open, or, untouched, when it is in the next kick-off. */
const isOpen = (m) => state.open.startsWith(`${m.id}|`) || (state.expanded[m.id] ?? (m.kickoffUtc != null && startMs(m) === state.nextAt));
const clockKey = (now = Date.now()) => `${vnDay(now)}|${(state.data?.predictions?.matches ?? []).filter((m) => hasStarted(m, now)).length}`;

/** The line above the list: the next kick-off with its countdown, and the one after it. */
function renderNext() {
  const now = Date.now();
  const slots = slotsOf(splitMatches(now).upcoming);
  const btn = (m) => `<button class="fb-next-match" data-action="fb-goto" data-id="${esc(m.id)}">${esc(m.home)} – ${esc(m.away)}<span class="fb-dim">${esc(LEAGUES[m.league] ?? m.league)}</span></button>`;
  const row = (s, label, first) =>
    `<div class="fb-next-row${first ? " is-first" : ""}"><span class="fb-next-label">${label}</span><b class="fb-next-time fb-num">${esc(vnTime(s.at))}</b><span class="fb-next-when">${esc(whenWords(s.at, now))}${first ? ` · <b>${countdown(s.at, now)}</b>` : ""}${s.matches.length > 1 ? ` · ${s.matches.length} trận` : ""}</span><span class="fb-next-matches">${s.matches.map(btn).join("")}</span></div>`;
  const filtered = isDefaultFilter() ? "" : " (theo bộ lọc)";
  const html = !state.data.predictions?.matches.length
    ? ""
    : slots.length
      ? row(slots[0], `Kế tiếp${filtered}`, true) + (slots[1] ? row(slots[1], "Sau đó", false) : "")
      : `<p class="fb-note-line">${filtered ? "Không còn trận sắp đá nào khớp bộ lọc." : "Lịch đã tải không còn trận nào sắp đá. Bấm Cập nhật ngay để lấy lịch mới."}</p>`;
  if (html === state.nextHtml) return;
  state.nextHtml = html;
  $("#fb-next").innerHTML = html;
}

/** Draws the match list; returns false when it held the redraw back because a price is being typed in it. */
function renderList() {
  const box = $("#fb-list");
  if (document.activeElement?.matches?.("input") && box.contains(document.activeElement)) {
    state.listStale = true;
    return false;
  }
  state.listStale = false;
  const now = Date.now();
  const { upcoming, started } = splitMatches(now);
  state.nextAt = slotsOf(upcoming)[0]?.at ?? null;
  if (!upcoming.length && !started.length) {
    box.innerHTML = `<p class="fb-empty">Chưa có trận nào khớp bộ lọc.</p>`;
    return true;
  }
  const group = (list, keyOf) => {
    const groups = new Map();
    for (const m of list) groups.set(keyOf(m), [...(groups.get(keyOf(m)) ?? []), m]);
    return [...groups];
  };
  const slots = (ms) =>
    group(ms, (m) => m.kickoffUtc ?? "")
      .map(([at, list]) => `<h3 class="fb-slot fb-num">${at ? esc(vnTime(at)) : "Chưa có giờ đá"} · ${list.length} trận</h3><ol class="fb-list">${list.map(matchHtml).join("")}</ol>`)
      .join("");
  const days = group(upcoming, dayOf)
    .map(([date, ms]) => `<section class="fb-day"><h2 class="fb-day-head">${esc(dayLabel(date, now))} · ${ms.length} trận</h2>${slots(ms)}</section>`)
    .join("");
  const past = started.length
    ? `<section class="fb-day fb-started"><h2 class="fb-day-head"><button class="fb-started-btn" data-action="fb-started" aria-expanded="${state.startedOpen}">Đã/đang đá · ${started.length} trận${ico(state.startedOpen ? "chev-up" : "chev-down")}</button></h2>${state.startedOpen ? `<ol class="fb-list">${started.map(matchHtml).join("")}</ol>` : ""}</section>`
    : "";
  box.innerHTML = (days || `<p class="fb-empty">Không còn trận sắp đá nào khớp bộ lọc.</p>`) + past;
  return true;
}

function closeOpen() {
  state.open = "";
  for (const b of $("#fb-list").querySelectorAll('.fb-cell-btn[aria-expanded="true"]')) {
    b.setAttribute("aria-expanded", "false");
    b.closest("td").classList.remove("is-open");
  }
  for (const r of $("#fb-list").querySelectorAll(".fb-detail-row")) r.remove();
}

function openCell(btn) {
  const found = findCell(btn.dataset.key);
  if (!found) return;
  btn.closest("tr").insertAdjacentHTML("afterend", detailHtml(found.m, found.market, found.period));
  btn.setAttribute("aria-expanded", "true");
  btn.closest("td").classList.add("is-open");
  state.open = btn.dataset.key;
}
function renderBacktest() {
  const d = state.data;
  const b = d.backtest;
  const off = d.ready && !d.current ? "" : " disabled";
  const button = `<button class="btn btn-ghost" data-action="fb-backtest"${off}>${ico("flask")}Chạy backtest</button>`;
  if (!b || !b.cells.length) {
    $("#fb-backtest").innerHTML = `<p class="fb-dim">Chưa có backtest. Bấm "Chạy backtest" (khoảng 1–2 phút).</p><div>${button}</div>`;
    return;
  }
  const span = (list) => (list.length ? `${esc(seasonText(list[0]))}–${esc(seasonText(list[list.length - 1]))}` : "—");
  const cells = b.cells.filter((c) => !state.btLeague || c.league === state.btLeague);
  const rows = cells
    .map((c) => {
      const ll = c.pmfLogLoss;
      const vm = c.vsMarket;
      const ec = c.economics;
      const lt = c.pmfLogLossTest;
      const good = c.verdict === "better_than_baseline1";
      return `<tr><td>${esc(LEAGUES[c.league])}</td><td>${MARKETS[c.market]}</td><td>${PERIODS[c.period]}</td><td class="num">${c.n || "—"}</td>
        <td class="num">${dec(ll?.model)}</td><td class="num">${dec(ll?.baseline1)}</td><td class="num">${dec(ll?.baseline0)}</td>
        <td class="num">${lt ? `${dec(lt.model)} / ${dec(lt.baseline1)} <span class="fb-dim">(${lt.n})</span>` : "—"}</td><td class="num">${dec(c.ece)}</td>
        <td class="num">${vm ? `${dec(vm.model)} / ${dec(vm.market)}` : "—"}</td>
        <td class="num">${ec && ec.roi != null ? `${signedPct(ec.roi)} <span class="fb-dim">[${pct(ec.roiLow)}; ${pct(ec.roiHigh)}] · ${ec.bets} kèo</span>` : "—"}</td>
        <td><span class="${good ? "fb-good" : "fb-dim"}">${esc(VERDICT[c.verdict] ?? c.verdict)}</span>${vm ? `<br /><span class="${vm.model > vm.market ? "fb-bad" : "fb-dim"}">${vm.model > vm.market ? "Kém thị trường" : "Không kém thị trường"}</span>` : ""}</td></tr>`;
    })
    .join("");
  const chips = chip("fb-bleague", "Tất cả", !state.btLeague, 'data-league=""') + Object.entries(LEAGUES).map(([k, name]) => chip("fb-bleague", name, state.btLeague === k, `data-league="${k}"`)).join("");
  $("#fb-backtest").innerHTML = `<p class="fb-note-line fb-num">${b.evalSeasons.length} mùa đánh giá ${span(b.evalSeasons)} · ${b.testSeasons.length} mùa test ${span(b.testSeasons)} · tính lúc ${stamp(b.generatedAt)}</p>
    <div class="fb-actions-bar">${button}</div>
    <p class="fb-dim">Log-loss càng thấp càng tốt. Baseline 0 = tần suất của giải; Baseline 1 = sức mạnh đội thuần, không cơ chế nào. ROI = đặt 1 đơn vị vào cửa có EV ≥ ngưỡng ở giá trung bình thị trường, kèm khoảng tin cậy 95%.</p>
    <div class="fb-chips" role="group" aria-label="Lọc theo giải">${chips}</div>
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại cược</th><th>Hiệp</th><th class="num">Số trận</th><th class="num">Mô hình</th><th class="num">Baseline 1</th><th class="num">Baseline 0</th><th class="num">Mùa test: mô hình / Baseline 1</th><th class="num">ECE</th><th class="num">Theo mốc: mô hình / thị trường</th><th class="num">ROI theo "giá trị"</th><th>Kết luận</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderLedger() {
  const { quotes, summary } = state.data.ledger;
  const live = quotes.filter((q) => q.status !== "void");
  const profit = summary.reduce((t, r) => t + r.profit, 0);
  $("#fb-ledger-head").textContent = `${live.length} kèo · ${live.filter((q) => q.status === "settled").length} đã kết toán · lãi ${dec(profit, 2)} đơn vị`;
  if (!quotes.length) {
    $("#fb-ledger-filters").innerHTML = "";
    $("#fb-summary").innerHTML = "";
    $("#fb-ledger").innerHTML = `<p class="fb-dim">Chưa có kèo nào. Mở một ô của một trận, nhập mốc và giá nhà cái rồi bấm "Lưu vào sổ kèo": công cụ ghi lại đánh giá của mô hình tại lúc đó và kết toán khi trận có kết quả. Đây là cách duy nhất để kiểm các ô không có kèo lịch sử (Hiệp 1, phạt góc).</p>`;
    return;
  }
  const status = Object.entries({ all: "Tất cả", ...QUOTE_STATUS }).map(([k, label]) => chip("fb-lstatus", label, state.ledgerStatus === k, `data-status="${k}"`)).join("");
  const leagues = chip("fb-lleague", "Mọi giải", !state.ledgerLeague, 'data-league=""') + Object.entries(LEAGUES).map(([k, name]) => chip("fb-lleague", name, state.ledgerLeague === k, `data-league="${k}"`)).join("");
  $("#fb-ledger-filters").innerHTML = status + leagues + chip("fb-lpicked", "Chỉ kèo mô hình chọn", state.ledgerPicked) + chip("fb-lsettled", "Chỉ ô đã có kết toán", state.onlySettledCells);
  const better = (r) => (r.logLoss && r.logLoss.model < r.logLoss.market ? "fb-good" : "");
  const sign = (x) => (x > 0 ? "fb-good" : x < 0 ? "fb-bad" : "");
  const sum = summary
    .filter((r) => !state.onlySettledCells || r.settled > 0)
    .map((r) => `<tr><td>${esc(LEAGUES[r.league])}</td><td>${MARKETS[r.market]}</td><td>${PERIODS[r.period]}</td><td class="num">${r.quotes}</td><td class="num">${r.settled}</td><td class="num">${r.picks}</td><td class="num ${sign(r.profit)}">${dec(r.profit, 2)}</td><td class="num ${sign(r.roi)}">${r.roi == null ? "—" : `${signedPct(r.roi)}${r.roiLow == null ? "" : ` <span class="fb-dim">[${pct(r.roiLow)}; ${pct(r.roiHigh)}]</span>`}`}</td><td class="num">${pct(r.margin)}</td><td class="num ${better(r)}">${r.logLoss ? `${dec(r.logLoss.model)} / ${dec(r.logLoss.market)} <span class="fb-dim">(${r.logLoss.n})</span>` : "—"}</td></tr>`)
    .join("");
  $("#fb-summary").innerHTML = sum ? `<div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại cược</th><th>Hiệp</th><th class="num">Kèo</th><th class="num">Đã kết toán</th><th class="num">Cửa mô hình chọn</th><th class="num">Lãi (đơn vị)</th><th class="num">ROI</th><th class="num">Biên nhà cái</th><th class="num">Log-loss: mô hình / nhà cái</th></tr></thead><tbody>${sum}</tbody></table></div>` : "";
  const picked = quotes.filter((q) => (state.ledgerStatus === "all" || q.status === state.ledgerStatus) && (!state.ledgerLeague || q.league === state.ledgerLeague) && (!state.ledgerPicked || q.evaluation?.pick));
  const rows = picked
    .slice(0, state.ledgerShown)
    .map((q) => {
      const [a] = SIDES_OF[q.market];
      const prices = SIDES_OF[q.market].filter((s) => q.prices[s]).map((s) => `${SIDES[s]} ${price(q.prices[s])}`).join(" · ");
      const ev = (q.evaluation?.sides ?? []).map((s) => `${SIDES[s.side]} ${signedPct(s.ev)}`).join(" · ");
      const result = q.settlement ? q.settlement.sides.map((s) => `${SIDES[s.side]}: ${STATE[s.state] ?? esc(s.state)} (${s.profit > 0 ? "+" : ""}${dec(s.profit, 2)})`).join(" · ") : "";
      return `<tr class="${q.status === "void" ? "is-void" : ""}"><td>${esc(dayText(q.date))}</td><td>${esc(q.home)} – ${esc(q.away)}</td><td>${MARKETS[q.market]} · ${PERIODS[q.period]}</td><td class="num">${esc(lineText(q.line, a))}</td><td>${prices} <span class="fb-dim">${esc(q.book)}</span></td><td>${ev || "—"}${q.evaluation?.pick ? ` <span class="fb-dim">→ ${SIDES[q.evaluation.pick]}</span>` : ""}</td><td>${QUOTE_STATUS[q.status]}${result ? `<br /><span class="fb-dim">${result}</span>` : ""}</td><td>${q.status === "open" && !state.data.sample ? `<button class="btn btn-ghost btn-small" data-action="fb-void" data-id="${esc(q.id)}" aria-label="Huỷ kèo này">${ico("x")}Huỷ</button>` : ""}</td></tr>`;
    })
    .join("");
  $("#fb-ledger").innerHTML = `
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th>Ngày</th><th>Trận</th><th>Ô</th><th class="num">Mốc</th><th>Giá</th><th>EV lúc nhập</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="fb-more"><span class="fb-dim">Đang hiện ${Math.min(state.ledgerShown, picked.length)}/${picked.length} kèo</span>${picked.length > state.ledgerShown ? `<button class="btn btn-ghost" data-action="fb-more">Xem thêm ${Math.min(50, picked.length - state.ledgerShown)} kèo</button>` : ""}</div>`;
}

function renderCheckCard() {
  const d = state.data;
  const c = d.check;
  const checked = c ? `${c.ok ? '<span class="fb-good">OK</span>' : '<span class="fb-bad">lỗi</span>'} lúc ${stamp(c.checkedAt)}` : "chưa kiểm tra";
  $("#fb-check-card").innerHTML = `Kiểm tra cấu hình: ${checked} · thư mục <code>${esc(d.dir)}</code> · lịch ${d.slots.length ? esc(d.slots.join(", ")) : "tắt"} · API-Football ${d.api ? "bật" : "tắt"}${c && !c.ok ? `<br /><span class="fb-bad">${c.problems.map(esc).join("; ")}</span>` : ""}`;
}
function apiCell(r) {
  const a = r.api;
  if (!a) return "—";
  if (a.error) return `<span class="fb-bad">${esc(a.error)}</span>`;
  const warn = [a.failed > 0 ? `${a.failed} yêu cầu lỗi` : "", a.budgetExhausted ? "hết hạn mức" : "", a.unmapped?.length ? `${a.unmapped.length} đội chưa ánh xạ` : ""].filter(Boolean);
  return `${a.requests} lần gọi · +${a.quotes} kèo${typeof a.lineups === "number" ? ` · ${a.lineups} file đội hình` : ""}${warn.length ? ` <span class="fb-bad">${warn.join(" · ")}</span>` : ""}`;
}

function renderRuns() {
  const runs = state.data.runs;
  $("#fb-runs").innerHTML = runs.length
    ? `<table class="fb-table"><thead><tr><th>Bắt đầu</th><th>Loại</th><th>Kết quả</th><th>API-Football</th><th class="num">Thời gian</th><th class="num">Số trận</th><th>Ghi chú</th></tr></thead><tbody>${runs
        .map((r) => `<tr><td>${stamp(r.startedAt)}</td><td>${r.kind === "backtest" ? "Backtest" : r.kind === "lineup" ? "Đội hình trước trận" : "Cập nhật"} · ${r.trigger === "timer" ? "hẹn giờ" : "bấm tay"}${r.kickoffs?.length ? ` <span class="fb-dim">(trận ${r.kickoffs.map(vnTime).join(", ")})</span>` : ""}</td><td>${r.ok ? "Xong" : `<span class="${r.userStopped ? "fb-dim" : "fb-bad"}">${esc(r.error ?? "")}</span>`}</td><td>${apiCell(r)}</td><td class="num">${r.endedAt ? fmtDur(new Date(r.endedAt) - new Date(r.startedAt)) : "—"}</td><td class="num">${r.matches ?? "—"}</td><td>${esc((r.failedFiles ?? []).join(", "))}</td></tr>`)
        .join("")}</tbody></table>`
    : `<p class="fb-dim">Chưa có lượt chạy nào.</p>`;
}

function findCell(key) {
  const [id, market, period] = key.split("|");
  const m = state.data.predictions?.matches.find((x) => x.id === id);
  return m ? { m, market, period, cell: m.markets[market][period] } : null;
}

const matchHead = (id) => $(`#fb-list .fb-match-head[data-id="${CSS.escape(id)}"]`);

const TAB_KEYS = Object.keys(TABS);
function showTab(k) {
  state.tab = k;
  savePrefs();
  render();
}

function onKeydown(e) {
  if (e.key === "Escape" && state.open && e.target.closest?.(".fb-detail-row")) {
    const key = state.open;
    closeOpen();
    $(`.fb-cell-btn[data-key="${CSS.escape(key)}"]`)?.focus();
    return;
  }
  if (!e.target.closest?.(".fb-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
  const at = TAB_KEYS.indexOf(state.tab);
  const next = TAB_KEYS[(at + (e.key === "ArrowRight" ? 1 : TAB_KEYS.length - 1)) % TAB_KEYS.length];
  showTab(next);
  $(`#fb-tab-${next}`).focus();
}

async function onClick(e) {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const set = (patch) => {
    Object.assign(state, patch);
    state.ledgerShown = 50;
    savePrefs();
    render();
  };
  if (action === "fb-tab") showTab(btn.dataset.tab);
  else if (action === "fb-league") set({ league: btn.dataset.league });
  else if (action === "fb-advice") set({ advice: state.advice.includes(btn.dataset.advice) ? state.advice.filter((v) => v !== btn.dataset.advice) : [...state.advice, btn.dataset.advice] });
  else if (action === "fb-news") set({ onlyNews: !state.onlyNews });
  else if (action === "fb-reset") set({ league: "", advice: [], onlyNews: false });
  else if (action === "fb-lstatus") set({ ledgerStatus: btn.dataset.status });
  else if (action === "fb-lleague") set({ ledgerLeague: btn.dataset.league });
  else if (action === "fb-lpicked") set({ ledgerPicked: !state.ledgerPicked });
  else if (action === "fb-lsettled") set({ onlySettledCells: !state.onlySettledCells });
  else if (action === "fb-bleague") set({ btLeague: btn.dataset.league });
  else if (action === "fb-toggle") {
    const m = state.data.predictions?.matches.find((x) => x.id === btn.dataset.id);
    if (!m) return;
    const open = !isOpen(m);
    if (!open && state.open.startsWith(`${m.id}|`)) state.open = "";
    state.expanded[m.id] = open;
    saveExpanded();
    btn.closest(".fb-match").outerHTML = matchHtml(m);
    matchHead(m.id)?.focus();
  } else if (action === "fb-all") {
    const open = Boolean(btn.dataset.open);
    if (!open) state.open = "";
    for (const m of filterMatches()) state.expanded[m.id] = open;
    saveExpanded();
    state.keys.list = "";
    render();
  } else if (action === "fb-started") {
    state.startedOpen = !state.startedOpen;
    render();
    $(".fb-started-btn")?.focus();
  } else if (action === "fb-goto") {
    state.expanded[btn.dataset.id] = true;
    saveExpanded();
    state.keys.list = "";
    render();
    const head = matchHead(btn.dataset.id);
    head?.closest(".fb-match").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    head?.focus({ preventScroll: true });
  } else if (action === "fb-open") {
    const was = state.open;
    closeOpen();
    if (was !== btn.dataset.key) openCell(btn);
  } else if (action === "fb-more") {
    state.ledgerShown += 50;
    render();
  } else if (action === "fb-run") await act(btn, () => post("/api/fbpredict/run"));
  else if (action === "fb-backtest") await act(btn, () => post("/api/fbpredict/run", { kind: "backtest" }));
  else if (action === "fb-stop") await act(btn, () => post("/api/fbpredict/stop"));
  else if (action === "fb-check") {
    const r = await act(btn, () => post("/api/fbpredict/check"));
    if (r?.check) toast(r.check.ok ? "Cấu hình và dữ liệu của công cụ ổn." : `Chưa sẵn sàng: ${r.check.problems[0] ?? ""}`);
  } else if (action === "fb-void") {
    const q = state.data.ledger.quotes.find((x) => x.id === btn.dataset.id);
    const [a] = q ? SIDES_OF[q.market] : [];
    if (q && !confirm(`Huỷ kèo ${q.home} – ${q.away} · ${MARKETS[q.market]} · ${PERIODS[q.period]} · mốc ${lineText(q.line, a)}? Không hoàn tác được.`)) return;
    if (await act(btn, () => post("/api/fbpredict/quotes/void", { id: btn.dataset.id }))) toast("Đã huỷ kèo.");
  }
}
function onInput(e) {
  const form = e.target.closest(".fb-form");
  if (!form) return;
  const found = findCell(form.dataset.key);
  const out = $(".fb-live", form);
  if (!found) return;
  if (form.elements.line.value.trim() === "") {
    out.textContent = "";
    return;
  }
  const line = Number(form.elements.line.value);
  const row = found.cell.lines.find((l) => l.line === line);
  const [a, b] = SIDES_OF[found.market];
  const parts = [[a, form.elements.a.value], [b, form.elements.b.value]]
    .filter(([, v]) => Number(v) > 1)
    .map(([side, v]) => {
      const cellSide = row?.sides.find((s) => s.side === side);
      return row ? `${SIDES[side]}: EV ${signedPct(expectedValue(cellSide, Number(v)))} (giá hợp lý ${price(cellSide.fair)})` : null;
    });
  out.textContent = !parts.length ? "" : row ? parts.join(" · ") : "Mốc này nằm ngoài thang đã tính: bấm Lưu để công cụ tính EV.";
}

async function onSubmit(e) {
  const form = e.target.closest(".fb-form");
  if (!form) return;
  e.preventDefault();
  const found = findCell(form.dataset.key);
  if (!found) return;
  const [a, b] = SIDES_OF[found.market];
  const prices = {};
  if (form.elements.a.value) prices[a] = Number(form.elements.a.value);
  if (form.elements.b.value) prices[b] = Number(form.elements.b.value);
  const submit = $("button[type=submit]", form);
  const r = await act(submit, () => post("/api/fbpredict/quotes", { matchId: found.m.id, market: found.market, period: found.period, line: Number(form.elements.line.value), prices, book: form.elements.book.value }));
  if (r?.quote) toast("Đã lưu kèo vào sổ.");
}

// The countdown moves by the minute; a kick-off or midnight passing moves matches between groups, which is a redraw.
setInterval(() => {
  if (!state.data || !$("#fb-next")) return;
  if (clockKey() !== state.clock) render();
  else renderNext();
}, 30000);

$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
liveEvents(
  "fbpredict",
  {
    fbpredict: (s) => {
      // The stream carries only the status; the data files are fetched when `rev` says they changed.
      if (!state.data || s.rev !== state.data.rev) return loadFb();
      Object.assign(state.data, s);
      render();
    },
  },
  loadFb,
);
