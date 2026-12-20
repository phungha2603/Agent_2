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
const LEDGER_STATUSES = ["all", "open", "settled", "win", "push", "loss", "no_result", "void"];
const FILTER_KEY = "fb-filter";
const EXPANDED_KEY = "fb-expanded";

const TABS = { matches: "Trận sắp đá", ledger: "Sổ kèo", backtest: "Độ tin cậy", runs: "Lượt chạy" };
const state = { data: undefined, league: "", open: "", tab: "matches", advice: [], onlyNews: false, ledgerStatus: "all", ledgerLeague: "", btLeague: "", onlySettledCells: false, ledgerShown: 50, search: "", ledgerSearch: "", onlyOfficialLineup: false, ledgerMarket: "", ledgerPeriod: "", ledgerView: "by_day", ledgerAll: false, ledgerDay: "", ledgerDays: 14, ledgerOpen: new Set(), keys: {}, listStale: false, loading: false, again: false, expanded: {}, startedOpen: false, nextAt: null, clock: "", nextHtml: null };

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
  if (LEDGER_STATUSES.includes(p.ledgerStatus)) state.ledgerStatus = p.ledgerStatus;
  if (league(p.ledgerLeague)) state.ledgerLeague = p.ledgerLeague;
  if (league(p.btLeague)) state.btLeague = p.btLeague;
  if (p.ledgerMarket === "" || p.ledgerMarket in MARKETS) state.ledgerMarket = p.ledgerMarket ?? state.ledgerMarket;
  if (p.ledgerPeriod === "" || p.ledgerPeriod in PERIODS) state.ledgerPeriod = p.ledgerPeriod ?? state.ledgerPeriod;
  if (["by_day", "by_league", "by_market", "cells"].includes(p.ledgerView)) state.ledgerView = p.ledgerView;
  for (const k of ["onlySettledCells", "onlyOfficialLineup", "ledgerAll"]) if (typeof p[k] === "boolean") state[k] = p[k];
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
  const { league, advice, onlyNews, tab, ledgerStatus, ledgerLeague, btLeague, onlySettledCells, onlyOfficialLineup, ledgerMarket, ledgerPeriod, ledgerView, ledgerAll } = state;
  localStorage.setItem(FILTER_KEY, JSON.stringify({ league, advice, onlyNews, tab, ledgerStatus, ledgerLeague, btLeague, onlySettledCells, onlyOfficialLineup, ledgerMarket, ledgerPeriod, ledgerView, ledgerAll }));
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
const LEAGUE_SHORT = { E0: "EPL", D1: "BUN", I1: "SA" };
const MARKET_SHORT = { ah: "Chấp", ou_goals: "T/X bàn", ou_corners: "T/X góc" };
const PERIOD_SHORT = { ht: "H1", ft: "FT" };
const REASON_SHORT = {
  no_edge: "EV chưa đủ ngưỡng", lineup_against: "đội hình làm mất EV", new_team: "đội mới ít dữ liệu",
  stale_data: "dữ liệu giải cũ", degraded_cell: "tỷ lệ giả định", ledger_negative: "sổ kèo đang lỗ",
  backtest_negative: "backtest lỗ", ledger_positive: "sổ kèo lãi rõ", backtest_positive: "backtest lãi rõ",
  unproven: "chưa đủ mẫu chứng minh",
};
const leagueBadge = (k) => `<span class="fb-league" title="${esc(LEAGUES[k] ?? k)}">${esc(LEAGUE_SHORT[k] ?? k)}</span>`;
/** A profit in units with a sign and a comma; tiny sums print as 0,00, never -0,00. */
const units = (x) => (x == null ? "—" : Math.abs(x) < 0.005 ? "0,00" : `${x > 0 ? "+" : ""}${dec(x, 2)}`);
const signClass = (x) => (x > 0.005 ? "fb-good" : x < -0.005 ? "fb-bad" : "");
/** The settled result of the side the model picked, or null. */
const pickResult = (q) => (q.status === "settled" && q.evaluation?.pick ? q.settlement?.sides.find((s) => s.side === q.evaluation.pick) ?? null : null);
const isPicked = (q) => q.status !== "void" && Boolean(q.evaluation?.pick);
/** Lower case without Vietnamese marks, so "munchen" finds "München" and "da" finds "Đà". */
const fold = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLocaleLowerCase("vi");
/** True when the search box is empty or the home or away name contains it. */
const teamMatch = (x, query) => !query || fold(x.home).includes(fold(query)) || fold(x.away).includes(fold(query));
/** Wires a search box once: waits out Vietnamese composition, then stores the text in state[key] and redraws. */
function bindSearch(input, key) {
  const apply = debounce(() => {
    state[key] = input.value.trim();
    render();
  }, 150);
  input.addEventListener("input", (e) => { if (!e.isComposing) apply(); });
  input.addEventListener("compositionend", apply);
}
/** Counts and sums the picked quotes the tool settled; it only adds what the tool wrote. */
function tally(quotes) {
  const t = { n: quotes.length, settled: 0, open: 0, noResult: 0, win: 0, halfWin: 0, push: 0, halfLoss: 0, loss: 0, profit: 0, winRate: null, roi: null, margin: null };
  const margins = [];
  for (const q of quotes) {
    if (q.status === "open") t.open++;
    else if (q.status === "no_result") t.noResult++;
    if (q.margin != null) margins.push(q.margin);
    const r = pickResult(q);
    if (!r) continue;
    t.settled++;
    t[r.state]++;
    t.profit += r.profit;
  }
  const won = 2 * t.win + t.halfWin;
  const lost = 2 * t.loss + t.halfLoss;
  t.winRate = won + lost > 0 ? won / (won + lost) : null;
  t.roi = t.settled > 0 ? t.profit / t.settled : null;
  t.margin = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null;
  return t;
}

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
    state.data = (await (await fetch("/api/fbpredict")).json()) ?? null;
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

function dataKey() {
  const d = state.data;
  const q = d.ledger.quotes;
  return `${d.rev ?? ""}|${d.predictions?.generatedAt}|${d.sample}|${q.length}|${q.filter((x) => x.status !== "open").length}`;
}
const ledgerKey = () => `${dataKey()}|${state.ledgerStatus}|${state.ledgerLeague}|${state.onlySettledCells}|${state.ledgerShown}|${state.ledgerSearch}|${state.ledgerMarket}|${state.ledgerPeriod}|${state.ledgerView}|${state.ledgerAll}|${state.ledgerDay}|${state.ledgerDays}|${[...state.ledgerOpen].join()}`;

function render() {
  const el = $("#view-fb");
  const d = state.data;
  if (d === undefined) {
    el.innerHTML = `<p class="fb-empty">Đang tải dữ liệu FbPredict…</p>`;
    return;
  }
  if (d === null) {
    el.innerHTML = `<div class="view-intro">Chưa cấu hình. Thêm <code>FBPREDICT_DIR=/đường/dẫn/tới/footpredict-maxwell</code> vào <code>.env</code> của dashboard rồi khởi động lại.</div>`;
    return;
  }
  if (!$("#fb-tabs")) {
    // First draw after the loading line: build the page frame once.
    const tabs = Object.entries(TABS).map(([k, label]) => `<button class="tab" id="fb-tab-${k}" role="tab" aria-controls="fb-pane-${k}" aria-selected="false" tabindex="-1" data-action="fb-tab" data-tab="${k}">${label}<span class="fb-tab-n"></span></button>`).join("");
    const pane = (k, inner) => `<section id="fb-pane-${k}" class="fb-pane" role="tabpanel" aria-labelledby="fb-tab-${k}" hidden>${inner}</section>`;
    el.innerHTML = `
      <div id="fb-status" class="fb-status"></div>
      <div id="fb-notes"></div>
      <div id="fb-tabs" class="tabs fb-tabs" role="tablist" aria-label="Các phần của trang">${tabs}</div>
      ${pane("matches", `<div id="fb-next" class="fb-next" aria-label="Trận kế tiếp"></div><div class="fb-filter-bar"><div class="fb-filter-row"><div id="fb-filters-league" class="fb-chips" role="group" aria-label="Lọc theo giải"></div><input id="fb-search" class="fb-search" type="search" placeholder="Tìm đội bóng…" aria-label="Tìm đội bóng" autocomplete="off" /></div><div id="fb-filters" class="fb-chips" role="group" aria-label="Lọc trận"></div><details class="fb-legend"><summary>Quy tắc đề xuất và đối chứng backtest</summary><div id="fb-legend"></div></details></div><div id="fb-list" class="fb-days"></div>`)}
      ${pane("ledger", `<div class="fb-filter-row"><div id="fb-ledger-filters" class="fb-filter-bar" role="group" aria-label="Lọc sổ kèo"></div><input id="fb-lsearch" class="fb-search" type="search" placeholder="Tìm đội bóng…" aria-label="Tìm đội bóng trong sổ kèo" autocomplete="off" /></div><p id="fb-ledger-head" class="fb-note-line"></p><div id="fb-kpis" class="fb-kpis"></div><div id="fb-subtabs" class="fb-chips" role="group" aria-label="Cách xem hiệu quả"></div><div id="fb-breakdown"></div><div id="fb-summary"></div><div id="fb-ledger-list-filters" class="fb-chips" role="group" aria-label="Lọc danh sách kèo"></div><div id="fb-ledger"></div>`)}
      ${pane("backtest", `<div id="fb-backtest"></div>`)}
      ${pane("runs", `<div id="fb-check-card"></div><div id="fb-runs"></div>`)}`;
    bindSearch($("#fb-lsearch"), "ledgerSearch");
    bindSearch($("#fb-search"), "search");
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
  const dk = dataKey();
  renderStatus();
  renderNotes();
  renderTabs();
  renderCheckCard();
  renderRuns();
  const fk = `${dk}|${state.league}|${state.advice.join()}|${state.onlyNews}|${state.search}|${state.onlyOfficialLineup}`;
  if (fk !== state.keys.filters) {
    state.keys.filters = fk;
    renderFilters();
  }
  state.clock = clockKey();
  const mk = `${fk}|${state.clock}|${state.startedOpen}`;
  if (mk !== state.keys.list && renderList()) state.keys.list = mk;
  renderNext();
  const lk = ledgerKey();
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
  const today = d.predictions?.today || vnDay(Date.now());
  const stats = Object.keys(LEAGUES)
    .map((k) => {
      const age = through[k] ? Math.round((Date.parse(today) - Date.parse(through[k])) / DAY_MS) : null;
      const old = age != null && age > 8;
      return `<span class="fb-stat${old ? " fb-bad" : ""}"${old ? ` title="Dữ liệu cũ ${age} ngày"` : ""}>${leagueBadge(k)} tới <b>${through[k] ? esc(dayText(through[k])) : "—"}</b></span>`;
    })
    .join("");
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
  $("#fb-notes").innerHTML = notes.join("");
}

const chip = (action, label, on, data = "", n = null, icon = "") => `<button class="fb-chip${on ? " on" : ""}" data-action="${action}" ${data} aria-pressed="${on}">${esc(label)}${n == null ? "" : ` <span class="fb-num">${n}</span>`}${icon ? ico(icon) : ""}</button>`;
const verdictOf = (c) => pricedOf(c)?.block.advice?.verdict;
const cellsOf = (m) => Object.keys(MARKETS).flatMap((market) => Object.keys(PERIODS).map((period) => m.markets[market][period])).filter((c) => c.status !== "unavailable");
const isDefaultFilter = () => !state.league && !state.advice.length && !state.onlyNews && !state.search && !state.onlyOfficialLineup;

/** The matches the chips leave in: league, team news, and at least one cell with a chosen verdict. */
function filterMatches() {
  return (state.data.predictions?.matches ?? []).filter(
    (m) => (!state.league || m.league === state.league) && (!state.onlyNews || m.lineups) && (!state.onlyOfficialLineup || m.lineups?.basis === "lineups") && teamMatch(m, state.search) && (!state.advice.length || cellsOf(m).some((c) => state.advice.includes(verdictOf(c)))),
  );
}

function renderFilters() {
  const all = state.data.predictions?.matches ?? [];
  const inLeague = all.filter((m) => !state.league || m.league === state.league);
  const verdicts = inLeague.flatMap((m) => cellsOf(m).map(verdictOf));
  const league = (key, label, n) => chip("fb-league", label, state.league === key, `data-league="${key}"`, n);
  $("#fb-filters-league").innerHTML = league("", "Tất cả", all.length) + Object.entries(LEAGUES).map(([k, name]) => league(k, name, all.filter((m) => m.league === k).length)).join("");
  $("#fb-filters").innerHTML =
    chip("fb-advice", "Nên đánh · ô", state.advice.includes("bet"), 'data-advice="bet"', verdicts.filter((v) => v === "bet").length) +
    chip("fb-advice", "Cân nhắc · ô", state.advice.includes("consider"), 'data-advice="consider"', verdicts.filter((v) => v === "consider").length) +
    chip("fb-official", "Đội hình chính thức · trận", state.onlyOfficialLineup, "", inLeague.filter((m) => m.lineups?.basis === "lineups").length) +
    chip("fb-news", "Có tin lực lượng · trận", state.onlyNews, "", inLeague.filter((m) => m.lineups).length) +
    `<span class="fb-count fb-dim">Đang hiện ${filterMatches().length}/${all.length} trận</span>` +
    `<button class="btn btn-ghost fb-reset" data-action="fb-all" data-open="1">Mở tất cả</button><button class="btn btn-ghost fb-reset" data-action="fb-all" data-open="">Gập tất cả</button>` +
    (isDefaultFilter() ? "" : `<button class="btn btn-ghost fb-reset" data-action="fb-reset" aria-label="Đặt lại bộ lọc">${ico("x")}Đặt lại</button>`);
  $("#fb-legend").innerHTML = note("scale", `${backtestSentence(state.data.backtest)}Ô đề xuất của từng kèo chỉ ghi "Nên đánh" khi sổ kèo hoặc backtest của ô đó lãi có ý nghĩa thống kê; "Cân nhắc" nghĩa là mô hình thấy lợi thế nhưng chưa có bằng chứng lãi.`);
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

/** Where the team news moves the cell, short: the expected value before and after, or that prices stay. */
function shiftShort(c, market) {
  const l = c.lineup;
  if (!l) return "";
  const lineMoved = l.mainLine != null && l.mainLine !== c.mainLine;
  const still = l.sides.every((s) => !s.fairShift) && !lineMoved;
  return `<span class="fb-shift fb-num">Đội hình: ${still ? "không đổi giá" : `kỳ vọng ${dec(c.expected, 2)} → <b>${dec(l.expected, 2)}</b>`}</span>`;
}
/** The same shift with each side's fair price at the cell's balanced line, for the opened cell. */
function shiftDetail(c, market) {
  const l = c.lineup;
  if (!l) return "";
  const main = c.lines.find((x) => x.line === c.mainLine);
  const moved = l.sides.map((s) => `${SIDES[s.side]} ${esc(lineText(c.mainLine, s.side))} ${price(main?.sides.find((x) => x.side === s.side)?.fair)}→<b>${price(s.fair)}</b>`).join(" · ");
  const line = l.mainLine != null && l.mainLine !== c.mainLine ? ` · mốc cân bằng ${esc(lineText(c.mainLine, SIDES_OF[market][0]))}→<b>${esc(lineText(l.mainLine, SIDES_OF[market][0]))}</b>` : "";
  return `<span class="fb-shift fb-num">Giá hợp lý trước → sau tin đội hình: ${moved}${line}</span>`;
}

function cellHtml(m, market, period) {
  const c = m.markets[market][period];
  const key = cellKey(m, market, period);
  if (c.status === "unavailable") return `<td class="fb-cell is-off" data-period="${PERIODS[period]}"><span class="fb-dim">Chưa có dự đoán</span></td>`;
  const priced = pricedOf(c);
  const pb = priced?.block;
  // one reference for the whole price row: the quoted line when there is one, else the balanced line
  const displayLine = pb ? pb.line : c.mainLine;
  const rowSides = pb ? pb.sides : c.lines.find((l) => l.line === c.mainLine)?.sides;
  const colName = pb ? pb.book || "TT" : "Giá";
  const nq = quotesOf(m, market, period).length;
  const minEdge = state.data.predictions?.minEdge ?? 0;
  const a = pb?.advice;
  const tagText = { market: "Có kèo LS", baseline: "Baseline", derived: "Suy ra" };
  const source = pb ? (pb.book ? esc(pb.book) : "Thị trường") : "Chỉ mô hình";
  const head = `<span class="fb-odds-h">Cửa</span><span class="fb-odds-h fb-r">Hợp lý</span><span class="fb-odds-h fb-r">${esc(colName)}</span><span class="fb-odds-h fb-r">EV</span>`;
  const odds = SIDES_OF[market]
    .map((side) => {
      const s = rowSides?.find((x) => x.side === side);
      const ev = pb ? s?.evLineup ?? s?.ev : null;
      const evClass = ev == null ? "" : ev >= minEdge ? "fb-good" : ev < 0 ? "fb-dim" : "";
      return `<span class="${a?.side === side ? "is-pick" : ""}">${SIDES[side]} ${esc(lineText(displayLine, side))}</span><span class="fb-num fb-r">${price(s?.fair)}</span><span class="fb-num fb-r">${pb ? price(pb.prices?.[side]) : "—"}</span><span class="fb-num fb-r ${evClass}">${signedPct(ev)}</span>`;
    })
    .join("");
  const adviceLine = a
    ? `<span class="fb-advice fb-advice-${a.verdict}" title="${esc(a.reasons.map((r) => REASON[r] ?? r).join("; "))}"><b>${ADVICE[a.verdict]}${a.verdict !== "skip" && a.side ? ` ${SIDES[a.side]} ${esc(lineText(pb.line, a.side))} @${price(pb.prices[a.side])}` : ""}</b><span class="fb-num">${signedPct(a.ev)}</span>${pb.sides?.some((x) => x.evLineup != null) ? '<span class="fb-dim">(đội hình)</span>' : ""}${a.verdict === "skip" && a.reasons[0] ? `<span class="fb-dim">${esc(REASON_SHORT[a.reasons[0]] ?? a.reasons[0])}</span>` : ""}</span>`
    : "";
  const mainNote = pb && c.mainLine != null && c.mainLine !== displayLine ? `<span class="fb-dim">Mốc cân ${esc(lineText(c.mainLine, SIDES_OF[market][0]))}</span>` : "";
  const shown = new Set((c.quotes ?? []).map((x) => x.id));
  const fresh = quotesOf(m, market, period).filter((x) => !shown.has(x.id)).sort((x, y) => (x.takenAt < y.takenAt ? 1 : -1))[0];
  const freshLine = fresh ? `<span class="fb-dim">Kèo ${esc(fresh.book)} mốc ${esc(lineText(fresh.line, SIDES_OF[market][0]))} vừa lưu: đề xuất có sau lượt Dự đoán kế tiếp</span>` : "";
  const verdict = a?.verdict;
  const faded = state.advice.length && !state.advice.includes(verdict) ? " is-faded" : "";
  return `<td class="fb-cell${state.open === key ? " is-open" : ""}${faded}${verdict ? ` is-${verdict}` : ""}" data-period="${PERIODS[period]}">
    <button class="fb-cell-btn" data-action="fb-open" data-key="${esc(key)}" aria-expanded="${state.open === key}">
      <span class="fb-cell-top"><span>${source}${nq ? ` · ${nq} kèo` : ""}</span><span class="fb-tag fb-ev-${c.evidence}" title="${EVIDENCE[c.evidence]}">${tagText[c.evidence]}</span></span>
      <span class="fb-odds">${head}${odds}</span>
      ${adviceLine}${mainNote}${shiftShort(c, market)}${freshLine}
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
      const quoted = l.line === pricedOf(c)?.block.line;
      const marks = `${l.line === c.mainLine ? '<span class="fb-line-mark">cân</span>' : ""}${quoted ? `<span class="fb-line-mark">${esc(pricedOf(c).block.book || "TT")}</span>` : ""}`;
      return `<tr class="${l.line === c.mainLine ? "is-main" : ""}${quoted ? " is-quoted" : ""}"><td class="num"><button type="button" class="fb-line-btn fb-num" data-action="fb-pick-line" data-line="${l.line}" title="Điền mốc này vào biểu mẫu">${esc(lineText(l.line, a))}</button>${marks}</td>${probs(sa)}<td class="num"><b>${price(sb.fair)}</b></td></tr>`;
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
  const priced0 = pricedOf(c);
  return `<tr class="fb-detail-row"><td colspan="3"><div class="fb-detail">
    <p class="fb-detail-title"><b>${MARKETS[market]} · ${PERIODS[period]}</b> — kỳ vọng ${market === "ah" ? "hiệu số" : "tổng"} <span class="fb-num">${dec(c.expected, 2)}</span>${c.reason === "no_half_time_corner_labels" ? ` · <span class="fb-bad">góc Hiệp 1 lấy bằng 45% góc cả trận, chưa có nhãn thật để kiểm</span>` : ""}</p>
    ${priced0?.block.advice ? `<p class="fb-detail-title">${adviceHtml(priced0.block, market, priced0.from)}</p>` : ""}
    ${c.lineup ? `<p class="fb-detail-title">${shiftDetail(c, market)}</p>` : ""}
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

/** The cells of a match the tool advises on, best first, for the folded card. */
function matchHighlights(m) {
  const out = [];
  for (const market of Object.keys(MARKETS)) {
    for (const period of Object.keys(PERIODS)) {
      const c = m.markets[market][period];
      if (c.status === "unavailable") continue;
      const priced = pricedOf(c);
      const a = priced?.block.advice;
      if (a && (a.verdict === "bet" || a.verdict === "consider") && a.side) out.push({ market, period, verdict: a.verdict, side: a.side, line: priced.block.line, odds: priced.block.prices[a.side], ev: a.ev });
    }
  }
  return out.sort((x, y) => (x.verdict === y.verdict ? (y.ev ?? 0) - (x.ev ?? 0) : x.verdict === "bet" ? -1 : 1));
}
function previewHtml(m) {
  const h = matchHighlights(m);
  if (!h.length) return "";
  const picks = h.slice(0, 3).map((x) => `<span class="fb-pick is-${x.verdict}">${MARKET_SHORT[x.market]} ${PERIOD_SHORT[x.period]}: <b>${SIDES[x.side]} ${esc(lineText(x.line, x.side))}</b> @${price(x.odds)} <span class="fb-num">${signedPct(x.ev)}</span></span>`).join("");
  return `<span class="fb-match-preview">${picks}${h.length > 3 ? `<span class="fb-dim">+${h.length - 3} khác</span>` : ""}</span>`;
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
  if (m.lineups) sum.push(m.lineups.basis === "lineups" ? `<span class="fb-tag fb-tag-lineup">Đội hình chính thức</span>` : `<span class="fb-tag">Tin vắng mặt</span>`);
  const absent = (team, t) => (t.missing.length ? `${esc(team)}: ${t.missing.slice(0, 4).map((p) => `${esc(p.name)} (${pct(p.share, 0)})`).join(", ")}` : "");
  const news = m.lineups
    ? `<p class="fb-news">${ico("info")}<span>${m.lineups.basis === "lineups" ? "Đội hình chính thức" : "Danh sách vắng mặt"} lúc ${stamp(m.lineups.fetchedAt)}. ${[absent(m.home, m.lineups.home), absent(m.away, m.lineups.away)].filter(Boolean).join(" · ") || "Không cầu thủ thường đá nào vắng."} <span class="fb-dim">(% = phần số phút đã đá trong 10 trận gần nhất)</span></span></p>`
    : "";
  const rows = Object.keys(MARKETS)
    .map((market) => `<tr><th scope="row">${MARKETS[market]}</th>${cellHtml(m, market, "ht")}${cellHtml(m, market, "ft")}</tr>${openMarket === market ? detailHtml(m, market, openPeriod) : ""}`)
    .join("");
  return `<li class="fb-match${open ? " is-open" : ""}" data-id="${esc(m.id)}">
    <h4 class="fb-match-h"><button class="fb-match-head" data-action="fb-toggle" data-id="${esc(m.id)}" aria-expanded="${open}">
      <span class="fb-time fb-num">${m.kickoffUtc ? esc(vnTime(m.kickoffUtc)) : "—"}</span>
      <span class="fb-title">${esc(m.home)} – ${esc(m.away)}</span>
      <span class="fb-dim">${leagueBadge(m.league)}${started ? ` · ${esc(dayText(dayOf(m)))}` : ""}</span>
      <span class="fb-tags">${sum.join("")}${warnings.join("")}</span>
      ${open ? "" : previewHtml(m)}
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
  const btn = (m) => {
    const v = cellsOf(m).map(verdictOf);
    const bet = v.filter((x) => x === "bet").length;
    const consider = v.filter((x) => x === "consider").length;
    return `<button class="fb-next-match" data-action="fb-goto" data-id="${esc(m.id)}">${esc(m.home)} – ${esc(m.away)}${leagueBadge(m.league)}${bet ? `<span class="fb-good">· ${bet} nên đánh</span>` : ""}${consider ? `<span class="fb-yellow">· ${consider} cân nhắc</span>` : ""}${m.lineups?.basis === "lineups" ? '<span class="fb-tag-lineup">· Đội hình CT</span>' : ""}</button>`;
  };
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
  const inLeague = b.cells.filter((c) => !state.btLeague || c.league === state.btLeague);
  const withMarket = b.cells.filter((c) => c.vsMarket);
  const beatsB1 = b.cells.filter((c) => c.verdict === "better_than_baseline1").length;
  const beatsMarket = withMarket.filter((c) => c.vsMarket.model < c.vsMarket.market).length;
  const kpi = (label, num, sub) => `<div class="fb-kpi"><span class="fb-kpi-label">${label}</span><b class="fb-kpi-num fb-num">${num}</b><span class="fb-kpi-sub">${sub}</span></div>`;
  const kpis = `<div class="fb-kpis fb-kpis-3">${kpi("Hơn Baseline 1", `${beatsB1}/${b.cells.length}`, "ô")}${kpi("Log-loss thấp hơn thị trường", `${beatsMarket}/${withMarket.length}`, `Mùa đánh giá ${span(b.evalSeasons)} · test ${span(b.testSeasons)}`)}${kpi("Tính lúc", stamp(b.generatedAt), button)}</div>`;
  const ci = (ec) => {
    const clamp = (x) => Math.max(-0.5, Math.min(0.5, x));
    const at = (x) => ((clamp(x) + 0.5) * 100).toFixed(1);
    const lo = ec.roiLow != null ? at(ec.roiLow) : at(ec.roi);
    const hi = ec.roiHigh != null ? at(ec.roiHigh) : at(ec.roi);
    return `<span class="fb-ci" title="[${pct(ec.roiLow)}; ${pct(ec.roiHigh)}]"><span class="fb-ci-bar"><span class="fb-ci-zero"></span><span class="fb-ci-range" style="left:${lo}%;width:${(hi - lo).toFixed(1)}%"></span><span class="fb-ci-dot ${signClass(ec.roi)}" style="left:${at(ec.roi)}%"></span></span><span class="fb-num ${signClass(ec.roi)}">${signedPct(ec.roi)}</span><span class="fb-dim">${ec.bets} kèo</span></span>`;
  };
  const rows = inLeague
    .map((c) => {
      const ll = c.pmfLogLoss;
      const vm = c.vsMarket;
      const ec = c.economics;
      const lt = c.pmfLogLossTest;
      const good = c.verdict === "better_than_baseline1";
      const diff = ll?.model != null && ll?.baseline1 != null ? ll.model - ll.baseline1 : null;
      const ltClass = lt ? (lt.model < lt.baseline1 ? "fb-good" : lt.model > lt.baseline1 ? "fb-bad" : "") : "";
      return `<tr><td>${leagueBadge(c.league)}</td><td>${MARKET_SHORT[c.market]} · ${PERIOD_SHORT[c.period]}</td><td class="num">${c.n || "—"}</td>
        <td class="num" title="Baseline 0: ${dec(ll?.baseline0)}"><b>${dec(ll?.model)}</b><br /><span class="fb-sub">B1 ${dec(ll?.baseline1)}${diff == null ? "" : ` <span class="${diff < 0 ? "fb-good" : "fb-bad"}">${diff > 0 ? "+" : ""}${dec(diff)}</span>`}</span></td>
        <td class="num ${ltClass}">${lt ? `${dec(lt.model)} / ${dec(lt.baseline1)} <span class="fb-dim">(${lt.n})</span>` : "—"}</td><td class="num">${dec(c.ece)}</td>
        <td class="num ${vm ? (vm.model < vm.market ? "fb-good" : vm.model > vm.market ? "fb-bad" : "") : ""}">${vm ? `${dec(vm.model)} / ${dec(vm.market)}` : "—"}</td>
        <td>${ec && ec.roi != null ? ci(ec) : "—"}</td>
        <td><span class="${good ? "fb-good" : "fb-dim"}">${esc(VERDICT[c.verdict] ?? c.verdict)}</span>${vm ? `<br /><span class="${vm.model > vm.market ? "fb-bad" : "fb-dim"}">${vm.model > vm.market ? "Kém thị trường" : "Không kém thị trường"}</span>` : ""}</td></tr>`;
    })
    .join("");
  const count = (k) => b.cells.filter((c) => !k || c.league === k).length;
  const chips = chip("fb-bleague", "Tất cả", !state.btLeague, 'data-league=""', count("")) + Object.entries(LEAGUES).map(([k, name]) => chip("fb-bleague", name, state.btLeague === k, `data-league="${k}"`, count(k))).join("");
  $("#fb-backtest").innerHTML = `${kpis}
    <details class="fb-box"><summary>Giải thích các cột (log-loss, Baseline 0/1, ECE, ROI)</summary><div><p>Log-loss càng thấp càng tốt. Baseline 0 = tần suất của giải; Baseline 1 = sức mạnh đội thuần, không cơ chế nào. ROI = đặt 1 đơn vị vào cửa có EV ≥ ngưỡng ở giá trung bình thị trường, kèm khoảng tin cậy 95%.</p></div></details>
    <div class="fb-chips" role="group" aria-label="Lọc theo giải">${chips}</div>
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại &amp; hiệp</th><th class="num">Số trận</th><th class="num">Log-loss</th><th class="num">Mùa test: mô hình / B1</th><th class="num">ECE</th><th class="num">So thị trường</th><th>ROI 95%</th><th>Kết luận</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
/** The ledger quotes the chips and the team search leave in (not yet by day, status or mode). */
function ledgerScope() {
  const s = state;
  return s.data.ledger.quotes.filter((q) => (!s.ledgerLeague || q.league === s.ledgerLeague) && (!s.ledgerMarket || q.market === s.ledgerMarket) && (!s.ledgerPeriod || q.period === s.ledgerPeriod) && teamMatch(q, s.ledgerSearch));
}
const STATE_CLASS = { win: "fb-good", halfWin: "fb-good", push: "fb-dim", halfLoss: "fb-bad", loss: "fb-bad" };
const STATE_VAR = { win: "var(--green)", halfWin: "var(--green)", push: "var(--gray)", halfLoss: "var(--red-soft)", loss: "var(--red-soft)" };
const STATE_FADE = { halfWin: 1, halfLoss: 1 };
const thb = (t) => `<span title="${Object.keys(STATE).map((k) => `${STATE[k]}: ${t[k]}`).join(" · ")}">${t.win + t.halfWin} – ${t.push} – ${t.halfLoss + t.loss}</span>`;

function distBar(t) {
  const segs = Object.keys(STATE).filter((k) => t[k] > 0).map((k) => `<i title="${STATE[k]}: ${t[k]}" style="flex-grow:${t[k]};background:${STATE_VAR[k]}${STATE_FADE[k] ? ";opacity:.55" : ""}"></i>`).join("");
  return `<span class="fb-dist">${segs}</span>`;
}

function kpisHtml(picked) {
  if (!picked.length) return `<p class="fb-empty">Không có kèo đề xuất nào khớp bộ lọc</p>`;
  const t = tally(picked);
  const formula = "Tính theo nửa kèo: (2×Thắng + Thắng nửa) / (2×Thắng + Thắng nửa + Thua nửa + 2×Thua); hoà tiền không tính";
  const recent = picked.filter((q) => pickResult(q)).sort((a, b) => (a.date + a.takenAt < b.date + b.takenAt ? -1 : 1)).slice(-20);
  const dots = recent
    .map((q) => {
      const r = pickResult(q);
      const text = `${dayText(q.date)} · ${q.home} – ${q.away} · ${MARKET_SHORT[q.market]} ${PERIOD_SHORT[q.period]} · ${SIDES[q.evaluation.pick]} ${lineText(q.line, q.evaluation.pick)} @${price(q.prices[q.evaluation.pick])} · ${STATE[r.state]} (${units(r.profit)})`;
      return `<button type="button" class="fb-form-dot" data-action="fb-lday" data-set="1" data-day="${esc(q.date)}" style="background:${STATE_VAR[r.state]}${STATE_FADE[r.state] ? ";opacity:.55" : ""}" title="${esc(text)}" aria-label="${esc(text)}"></button>`;
    })
    .join("");
  const last10 = recent.slice(-10).reduce((a, q) => a + pickResult(q).profit, 0);
  const kpi = (label, num, sub, title = "") => `<div class="fb-kpi"><span class="fb-kpi-label">${label}</span><b class="fb-kpi-num fb-num"${title ? ` title="${esc(title)}"` : ""}>${num}</b><span class="fb-kpi-sub">${sub}</span></div>`;
  return (
    kpi("Kèo đã đề xuất", t.n, `${t.settled} đã kết toán · ${t.open} đang mở${t.noResult ? ` · ${t.noResult} không có kết quả` : ""}`) +
    kpi("Tỷ lệ thắng", pct(t.winRate), `${distBar(t)}<span>${t.win + t.halfWin} thắng · ${t.push} hoà · ${t.halfLoss + t.loss} thua</span>`, formula) +
    kpi("Lãi / lỗ", `<span class="${signClass(t.profit)}">${units(t.profit)} đv</span>`, `ROI ${signedPct(t.roi)} · biên nhà cái TB ${pct(t.margin)}`) +
    kpi("Phong độ gần đây", recent.length ? `<span class="fb-form-strip">${dots}</span>` : "—", recent.length ? `${recent.length} kèo kết toán gần nhất · 10 kèo gần nhất: ${units(last10)} đv` : "Chưa có kèo kết toán")
  );
}

function profitBar(x, maxAbs) {
  if (x == null) return "";
  const w = maxAbs > 0 ? (Math.abs(x) / maxAbs) * 100 : 0;
  return `<span class="fb-bar" title="${units(x)} đv"><span class="fb-bar-neg"><i style="width:${x < 0 ? w : 0}%"></i></span><span class="fb-bar-pos"><i style="width:${x > 0 ? w : 0}%"></i></span></span>`;
}

/** Weighted mean of the tool's log-loss rows that fall in a group; "—" while a team search is on, as the tool counts per cell. */
function logLossOf(test) {
  if (state.ledgerSearch) return "—";
  const rows = state.data.ledger.summary.filter((r) => r.logLoss && (!state.ledgerLeague || r.league === state.ledgerLeague) && (!state.ledgerMarket || r.market === state.ledgerMarket) && (!state.ledgerPeriod || r.period === state.ledgerPeriod) && test(r));
  const n = rows.reduce((a, r) => a + r.logLoss.n, 0);
  if (!n) return "—";
  const model = rows.reduce((a, r) => a + r.logLoss.n * r.logLoss.model, 0) / n;
  const market = rows.reduce((a, r) => a + r.logLoss.n * r.logLoss.market, 0) / n;
  return `<span class="${model < market ? "fb-good" : ""}">${dec(model)} / ${dec(market)}</span> <span class="fb-dim">(${n})</span>`;
}

function breakdownHtml(picked) {
  if (!picked.length) return "";
  const group = (keyOf) => {
    const g = new Map();
    for (const q of picked) g.set(keyOf(q), [...(g.get(keyOf(q)) ?? []), q]);
    return g;
  };
  const wide = (rows, first, withLl) => {
    const tallies = rows.map((r) => ({ ...r, t: tally(r.quotes) }));
    const maxAbs = Math.max(0, ...tallies.map((r) => Math.abs(r.t.profit)));
    const total = { label: "Tổng", t: tally(picked), ll: withLl.total };
    const line = (r, bold) => `<tr${bold ? ' class="fb-total"' : ""}><td>${r.label}</td><td class="num">${r.t.settled}/${r.t.n}</td><td class="num">${thb(r.t)}</td><td class="num">${pct(r.t.winRate)}</td><td>${bold ? "" : profitBar(r.t.profit, maxAbs)}</td><td class="num ${signClass(r.t.profit)}">${units(r.t.profit)}</td><td class="num ${signClass(r.t.roi)}">${signedPct(r.t.roi)}</td><td class="num">${r.ll}</td></tr>`;
    return `<div class="fb-scroll"><table class="fb-table"><thead><tr><th>${first}</th><th class="num">Đề xuất</th><th class="num">T – H – B</th><th class="num">Tỷ lệ thắng</th><th>Lãi/lỗ</th><th class="num">Lãi (đv)</th><th class="num">ROI</th><th class="num" title="Trung bình theo số kèo n mà công cụ dùng để tính">Log-loss mô hình / nhà cái</th></tr></thead><tbody>${tallies.map((r) => line(r, false)).join("")}${line(total, true)}</tbody></table></div>`;
  };
  if (state.ledgerView === "by_day") {
    const days = [...group((q) => q.date)].sort((a, b) => b[0].localeCompare(a[0]));
    const shown = days.slice(0, state.ledgerDays);
    const tallies = shown.map(([date, quotes]) => ({ date, t: tally(quotes) }));
    const maxAbs = Math.max(0, ...tallies.map((r) => Math.abs(r.t.profit)));
    const rows = tallies
      .map(({ date, t }) => {
        const on = state.ledgerDay === date;
        return `<tr class="${on ? "is-on" : ""}"><td><button type="button" class="fb-row-btn" data-action="fb-lday" data-day="${esc(date)}" aria-pressed="${on}">${esc(dayText(date, "long"))}</button></td><td class="num">${t.settled}/${t.n}</td><td class="num">${thb(t)}</td><td>${profitBar(t.profit, maxAbs)}</td><td class="num ${signClass(t.profit)}">${units(t.profit)}</td><td class="num ${signClass(t.roi)}">${signedPct(t.roi)}</td></tr>`;
      })
      .join("");
    const more = days.length > shown.length ? `<div class="fb-more"><button class="btn btn-ghost" data-action="fb-lmoredays">Xem thêm ngày</button><span class="fb-dim">Đang hiện ${shown.length}/${days.length} ngày</span></div>` : "";
    return `<div class="fb-scroll"><table class="fb-table"><thead><tr><th>Ngày</th><th class="num">Đề xuất</th><th class="num">T – H – B</th><th>Lãi/lỗ</th><th class="num">Lãi (đv)</th><th class="num">ROI</th></tr></thead><tbody>${rows}</tbody></table></div>${more}`;
  }
  if (state.ledgerView === "by_league") {
    const g = group((q) => q.league);
    const rows = Object.keys(LEAGUES).filter((k) => g.has(k)).map((k) => ({ label: leagueBadge(k) + " " + esc(LEAGUES[k]), quotes: g.get(k), ll: logLossOf((r) => r.league === k) }));
    return wide(rows, "Giải", { total: logLossOf(() => true) });
  }
  const g = group((q) => `${q.market}|${q.period}`);
  const rows = [];
  for (const m of Object.keys(MARKETS)) for (const p of Object.keys(PERIODS)) if (g.has(`${m}|${p}`)) rows.push({ label: `${esc(MARKETS[m])} · ${esc(PERIODS[p])}`, quotes: g.get(`${m}|${p}`), ll: logLossOf((r) => r.market === m && r.period === p) });
  return wide(rows, "Loại & hiệp", { total: logLossOf(() => true) });
}

function cellsHtml() {
  const better = (r) => (r.logLoss ? (r.logLoss.model < r.logLoss.market ? "fb-good" : r.logLoss.model > r.logLoss.market ? "fb-bad" : "") : "");
  const rows = state.data.ledger.summary.filter((r) => (!state.ledgerLeague || r.league === state.ledgerLeague) && (!state.ledgerMarket || r.market === state.ledgerMarket) && (!state.ledgerPeriod || r.period === state.ledgerPeriod) && (!state.onlySettledCells || r.settled > 0));
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const body = rows
    .map((r) => `<tr><td>${leagueBadge(r.league)}</td><td>${esc(MARKETS[r.market])}</td><td>${esc(PERIODS[r.period])}</td><td class="num">${r.quotes}</td><td class="num">${r.settled}</td><td class="num">${r.picks}</td><td class="num ${signClass(r.profit)}">${units(r.profit)}</td><td class="num ${signClass(r.roi)}">${r.roi == null ? "—" : `${signedPct(r.roi)}${r.roiLow == null ? "" : ` <span class="fb-dim">[${pct(r.roiLow)}; ${pct(r.roiHigh)}]</span>`}`}</td><td class="num">${pct(r.margin)}</td><td class="num ${better(r)}">${r.logLoss ? `${dec(r.logLoss.model)} / ${dec(r.logLoss.market)} <span class="fb-dim">(${r.logLoss.n})</span>` : "—"}</td></tr>`)
    .join("");
  const profit = sum("profit");
  const total = rows.length ? `<tr class="fb-total"><td colspan="3">Tổng</td><td class="num">${sum("quotes")}</td><td class="num">${sum("settled")}</td><td class="num">${sum("picks")}</td><td class="num ${signClass(profit)}">${units(profit)}</td><td class="num">${sum("picks") > 0 ? signedPct(profit / sum("picks")) : "—"}</td><td class="num">—</td><td class="num">—</td></tr>` : "";
  const settledChip = `<div class="fb-chips">${chip("fb-lsettled", "Chỉ ô đã có kết toán", state.onlySettledCells)}</div>`;
  const note = state.ledgerSearch ? `<p class="fb-dim">Bảng này là số của công cụ cho cả ô, không lọc theo đội.</p>` : "";
  return `${settledChip}${note}<div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại cược</th><th>Hiệp</th><th class="num">Kèo</th><th class="num">Đã kết toán</th><th class="num">Cửa mô hình chọn</th><th class="num">Lãi (đơn vị)</th><th class="num">ROI</th><th class="num">Biên nhà cái</th><th class="num">Log-loss: mô hình / nhà cái</th></tr></thead><tbody>${body}${total}</tbody></table></div>`;
}

function matchResult(q) {
  const v = q.settlement?.value;
  if (v == null) return "—";
  if (q.market === "ah") return `${v > 0 ? `Chủ hơn ${v}` : v < 0 ? `Khách hơn ${-v}` : "Hoà"} ${PERIOD_SHORT[q.period]}`;
  return `${v} ${q.market === "ou_goals" ? "bàn" : "góc"}`;
}

function quoteRowHtml(q, hideDay) {
  const pick = q.evaluation?.pick;
  const ev = (s) => q.evaluation?.sides.find((x) => x.side === s);
  let offer;
  if (pick) {
    const e = ev(pick);
    offer = `<b>${SIDES[pick]} ${esc(lineText(q.line, pick))} @${price(q.prices[pick])}</b> <span class="fb-dim">${esc(q.book)}</span><br /><span class="fb-sub fb-num">Hợp lý ${price(e?.fair)} · EV <span class="${e?.ev > 0 ? "fb-good" : ""}">${signedPct(e?.ev)}</span></span>`;
  } else {
    const max = Math.max(...(q.evaluation?.sides ?? []).map((s) => s.ev).filter((x) => x != null));
    offer = `${SIDES_OF[q.market].filter((s) => q.prices[s]).map((s) => `${SIDES[s].toLowerCase()} ${esc(lineText(q.line, s))} ${price(q.prices[s])}`).join(" · ")} <span class="fb-dim">${esc(q.book)}</span><br /><span class="fb-sub fb-num">${q.evaluation && Number.isFinite(max) ? `Không chọn cửa · EV cao nhất ${signedPct(max)}` : "Chưa được đánh giá"}</span>`;
  }
  const r = pickResult(q);
  let settle;
  if (r) settle = `<span class="fb-res fb-res-${r.state}">${STATE[r.state]}</span> <b class="fb-num ${signClass(r.profit)}">${units(r.profit)}</b>`;
  else if (q.settlement) settle = q.settlement.sides.map((s) => `<span class="fb-sub fb-num">${SIDES[s.side]} ${STATE[s.state] ?? esc(s.state)} ${units(s.profit)}</span>`).join("<br />");
  else settle = `<span class="fb-dim">${QUOTE_STATUS[q.status]}</span>`;
  const open = state.ledgerOpen.has(q.id);
  const [a] = SIDES_OF[q.market];
  return `<tr class="${q.status === "void" ? "is-void" : ""}" data-qid="${esc(q.id)}">${hideDay ? "" : `<td>${esc(dayText(q.date))}</td>`}<td>${esc(q.home)} – ${esc(q.away)} ${leagueBadge(q.league)}</td><td>${MARKET_SHORT[q.market]} · ${PERIOD_SHORT[q.period]}</td><td>${offer}</td><td class="fb-num">${esc(matchResult(q))}</td><td>${settle}</td><td class="fb-acts"><button type="button" class="btn btn-ghost btn-small" data-action="fb-qopen" data-id="${esc(q.id)}" aria-expanded="${open}" aria-label="Xem chi tiết kèo">${ico(open ? "chev-up" : "chev-down")}</button>${q.status === "open" && !state.data.sample ? `<button class="btn btn-ghost btn-small" data-action="fb-void" data-id="${esc(q.id)}" aria-label="Huỷ kèo này">${ico("x")}Huỷ</button>` : ""}</td></tr>${open ? quoteDetailHtml(q, hideDay ? 6 : 7) : ""}`;
}

function quoteDetailHtml(q, cols) {
  const ev = q.evaluation;
  const table = ev
    ? `<div class="fb-scroll"><table class="fb-table"><thead><tr><th>Cửa</th><th class="num">Giá</th><th class="num">Thắng</th><th class="num">Thắng nửa</th><th class="num">Hoà tiền</th><th class="num">Thua nửa</th><th class="num">Thua</th><th class="num">Hợp lý</th><th class="num">EV</th><th>Kết toán</th></tr></thead><tbody>${ev.sides
        .map((s) => {
          const r = q.settlement?.sides.find((x) => x.side === s.side);
          return `<tr><td>${SIDES[s.side]} ${esc(lineText(q.line, s.side))}${ev.pick === s.side ? " <b>(chọn)</b>" : ""}</td><td class="num">${price(q.prices[s.side])}</td><td class="num">${pct(s.win)}</td><td class="num">${pct(s.halfWin)}</td><td class="num">${pct(s.push)}</td><td class="num">${pct(s.halfLoss)}</td><td class="num">${pct(s.loss)}</td><td class="num">${price(s.fair)}</td><td class="num ${s.ev > 0 ? "fb-good" : ""}">${signedPct(s.ev)}</td><td>${r ? `${STATE[r.state] ?? esc(r.state)} ${units(r.profit)}` : "—"}</td></tr>`;
        })
        .join("")}</tbody></table></div>`
    : `<p class="fb-dim">Chưa được đánh giá</p>`;
  const foot = `Biên ${pct(q.margin)}${ev ? ` · dữ liệu tới ${dayText(ev.dataThrough)}` : ""} · vào sổ ${stamp(q.takenAt)} · kết toán ${stamp(q.settlement?.settledAt)}${ev?.late ? " · nhập muộn" : ""}`;
  return `<tr class="fb-quote-detail"><td colspan="${cols}"><div class="fb-detail">${table}<p class="fb-sub">${foot}</p></div></td></tr>`;
}

function renderLedger() {
  const { quotes } = state.data.ledger;
  const s = state;
  const empty = !quotes.length;
  const sync = (id, html) => ($(id).innerHTML = html);
  if (empty) {
    for (const id of ["#fb-ledger-filters", "#fb-kpis", "#fb-subtabs", "#fb-breakdown", "#fb-summary", "#fb-ledger-list-filters", "#fb-ledger-head"]) sync(id, "");
    sync("#fb-ledger", `<p class="fb-dim">Chưa có kèo nào. Mở một ô của một trận, nhập mốc và giá nhà cái rồi bấm "Lưu vào sổ kèo": công cụ ghi lại đánh giá của mô hình tại lúc đó và kết toán khi trận có kết quả. Đây là cách duy nhất để kiểm các ô không có kèo lịch sử (Hiệp 1, phạt góc).</p>`);
    return;
  }
  // league counts follow the market and period chips only
  const forCount = quotes.filter((q) => (!s.ledgerMarket || q.market === s.ledgerMarket) && (!s.ledgerPeriod || q.period === s.ledgerPeriod) && isPicked(q));
  const leagues = chip("fb-lleague", "Mọi giải", !s.ledgerLeague, 'data-league=""', forCount.length) + Object.entries(LEAGUES).map(([k, name]) => chip("fb-lleague", name, s.ledgerLeague === k, `data-league="${k}"`, forCount.filter((q) => q.league === k).length)).join("");
  const markets = chip("fb-lmarket", "Cả 3 loại", !s.ledgerMarket, 'data-market=""') + Object.entries(MARKETS).map(([k, name]) => chip("fb-lmarket", name, s.ledgerMarket === k, `data-market="${k}"`)).join("");
  const periods = chip("fb-lperiod", "Cả 2 hiệp", !s.ledgerPeriod, 'data-period=""') + Object.entries(PERIODS).map(([k, name]) => chip("fb-lperiod", name, s.ledgerPeriod === k, `data-period="${k}"`)).join("");
  const dirty = s.ledgerLeague || s.ledgerMarket || s.ledgerPeriod || s.ledgerDay || s.ledgerSearch;
  sync("#fb-ledger-filters", `<span class="fb-chips">${leagues}</span><span class="fb-chips">${markets}</span><span class="fb-chips">${periods}</span>${dirty ? `<button class="btn btn-ghost fb-reset" data-action="fb-lreset" aria-label="Đặt lại bộ lọc">${ico("x")}Đặt lại</button>` : ""}`);
  const minEdge = s.data.predictions?.minEdge;
  $("#fb-ledger-head").textContent = `Thống kê kèo trong sổ có cửa được mô hình chọn${minEdge != null ? ` (EV lúc vào sổ ≥ ${pct(minEdge, 0)})` : ""}; mỗi kèo tính 1 đơn vị theo kết toán của công cụ.${s.ledgerSearch ? ` · đội khớp "${s.ledgerSearch}"` : ""}`;
  const scope = ledgerScope();
  const picked = scope.filter(isPicked);
  sync("#fb-kpis", kpisHtml(picked));
  $("#fb-kpis").classList.toggle("is-empty", !picked.length);
  const views = { by_day: "Theo ngày", by_league: "Theo giải", by_market: "Theo loại & hiệp", cells: "18 ô chi tiết" };
  sync("#fb-subtabs", Object.entries(views).map(([k, label]) => chip("fb-lview", label, s.ledgerView === k, `data-view="${k}"`)).join(""));
  sync("#fb-breakdown", s.ledgerView === "cells" ? "" : breakdownHtml(picked));
  sync("#fb-summary", s.ledgerView === "cells" ? cellsHtml() : "");

  // the list: day, then mode, then status; each status chip counts what the filters before it leave
  const byDay = s.ledgerDay ? scope.filter((q) => q.date === s.ledgerDay) : scope;
  const modeN = (all) => (all ? byDay.length : byDay.filter(isPicked).length);
  const base = s.ledgerAll ? byDay : byDay.filter(isPicked);
  const resultIn = (q, ...states) => states.includes(pickResult(q)?.state);
  const tests = {
    all: () => true,
    open: (q) => q.status === "open",
    settled: (q) => q.status === "settled",
    win: (q) => resultIn(q, "win", "halfWin"),
    push: (q) => resultIn(q, "push"),
    loss: (q) => resultIn(q, "halfLoss", "loss"),
    no_result: (q) => q.status === "no_result",
    void: (q) => q.status === "void",
  };
  const labels = { all: "Tất cả", open: "Đang mở", settled: "Đã kết toán", win: "Thắng", push: "Hoà tiền", loss: "Thua", no_result: "Không có kết quả", void: "Đã huỷ" };
  const statusChips = Object.keys(tests).filter((k) => s.ledgerAll || k !== "void").map((k) => chip("fb-lstatus", labels[k], s.ledgerStatus === k, `data-status="${k}"`, base.filter(tests[k]).length)).join("");
  const modeChips = chip("fb-lall", "Kèo đề xuất", !s.ledgerAll, 'data-all=""', modeN(false)) + chip("fb-lall", "Toàn bộ sổ", s.ledgerAll, 'data-all="1"', modeN(true));
  const dayChip = s.ledgerDay ? chip("fb-lday", `Ngày ${dayText(s.ledgerDay)}`, true, `data-day="${esc(s.ledgerDay)}"`, null, "x") : "";
  sync("#fb-ledger-list-filters", `<span class="fb-chips">${modeChips}</span><span class="fb-chips">${statusChips}${dayChip}</span>`);
  const list = base.filter(tests[s.ledgerStatus in tests ? s.ledgerStatus : "all"]).sort((a, b) => (a.date + a.takenAt < b.date + b.takenAt ? 1 : -1));
  const hideDay = Boolean(s.ledgerDay);
  const rows = list.slice(0, s.ledgerShown).map((q) => quoteRowHtml(q, hideDay)).join("");
  sync(
    "#fb-ledger",
    `<div class="fb-scroll"><table class="fb-table fb-ledger-table"><thead><tr>${hideDay ? "" : "<th>Ngày</th>"}<th>Trận</th><th>Loại</th><th>Đề xuất &amp; giá</th><th>KQ trận</th><th>Kết toán</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="fb-more"><span class="fb-dim">Đang hiện ${Math.min(s.ledgerShown, list.length)}/${list.length} kèo</span>${list.length > s.ledgerShown ? `<button class="btn btn-ghost" data-action="fb-more">Xem thêm ${Math.min(50, list.length - s.ledgerShown)} kèo</button>` : ""}</div>`,
  );
}

function renderCheckCard() {
  const d = state.data;
  const c = d.check;
  const cell = (label, html) => `<div class="fb-kpi"><span class="fb-kpi-label">${label}</span><b class="fb-kpi-num fb-num">${html}</b></div>`;
  const checked = c ? `${c.ok ? '<span class="fb-good">OK</span>' : '<span class="fb-bad">Lỗi</span>'} <span class="fb-sub">${stamp(c.checkedAt)}</span>` : "Chưa kiểm tra";
  $("#fb-check-card").innerHTML = `<div class="fb-check-grid">${cell("Kiểm tra cấu hình", checked)}${cell("Lịch tự động", d.slots.length ? esc(d.slots.join(", ")) : "Tắt")}${cell("API-Football", d.api ? "Bật" : "Tắt")}${cell("Thư mục công cụ", `<code>${esc(d.dir)}</code>`)}</div>${c && !c.ok ? `<p class="fb-bad fb-note-line">${c.problems.map(esc).join("; ")}</p>` : ""}`;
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
        .map((r) => `<tr><td>${stamp(r.startedAt)}</td><td><span class="fb-tag">${r.kind === "backtest" ? "Backtest" : r.kind === "lineup" ? "Đội hình" : "Cập nhật"}</span> <span class="fb-dim">${r.trigger === "timer" ? "hẹn giờ" : "bấm tay"}</span>${r.kickoffs?.length ? ` <span class="fb-dim">(trận ${r.kickoffs.map(vnTime).join(", ")})</span>` : ""}</td><td>${r.ok ? '<span class="fb-res fb-res-win">Xong</span>' : `<span class="fb-res ${r.userStopped ? "fb-res-push" : "fb-res-loss"}">${r.userStopped ? "Đã dừng" : "Lỗi"}</span>${r.error ? `<br /><span class="fb-sub">${esc(r.error)}</span>` : ""}`}</td><td>${apiCell(r)}</td><td class="num">${r.endedAt ? fmtDur(new Date(r.endedAt) - new Date(r.startedAt)) : "—"}</td><td class="num">${r.matches ?? "—"}</td><td>${esc((r.failedFiles ?? []).join(", "))}</td></tr>`)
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
  else if (action === "fb-official") set({ onlyOfficialLineup: !state.onlyOfficialLineup });
  else if (action === "fb-reset") {
    const box = $("#fb-search");
    if (box) box.value = "";
    set({ league: "", advice: [], onlyNews: false, search: "", onlyOfficialLineup: false });
  } else if (action === "fb-pick-line") {
    const form = btn.closest(".fb-detail")?.querySelector(".fb-form");
    if (!form) return;
    form.elements.line.value = btn.dataset.line;
    onInput({ target: form.elements.line });
    form.elements.a.focus();
  }
  else if (action === "fb-lstatus") set({ ledgerStatus: btn.dataset.status });
  else if (action === "fb-lleague") set({ ledgerLeague: btn.dataset.league });
  else if (action === "fb-lmarket") set({ ledgerMarket: btn.dataset.market });
  else if (action === "fb-lperiod") set({ ledgerPeriod: btn.dataset.period });
  else if (action === "fb-lview") set({ ledgerView: btn.dataset.view });
  else if (action === "fb-lall") set({ ledgerAll: Boolean(btn.dataset.all) });
  else if (action === "fb-lday") set({ ledgerDay: state.ledgerDay === btn.dataset.day && !btn.dataset.set ? "" : btn.dataset.day });
  else if (action === "fb-lmoredays") set({ ledgerDays: state.ledgerDays + 14 });
  else if (action === "fb-lreset") {
    const box = $("#fb-lsearch");
    if (box) box.value = "";
    set({ ledgerLeague: "", ledgerMarket: "", ledgerPeriod: "", ledgerDay: "", ledgerSearch: "" });
  } else if (action === "fb-qopen") {
    const id = btn.dataset.id;
    const row = btn.closest("tr");
    if (state.ledgerOpen.delete(id)) {
      if (row.nextElementSibling?.classList.contains("fb-quote-detail")) row.nextElementSibling.remove();
    } else {
      const q = state.data.ledger.quotes.find((x) => x.id === id);
      if (!q) return;
      state.ledgerOpen.add(id);
      row.insertAdjacentHTML("afterend", quoteDetailHtml(q, row.children.length));
    }
    btn.setAttribute("aria-expanded", String(state.ledgerOpen.has(id)));
    btn.innerHTML = ico(state.ledgerOpen.has(id) ? "chev-up" : "chev-down");
    state.keys.ledger = ledgerKey();
  }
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

render();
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
