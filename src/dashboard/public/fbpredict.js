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

const state = { data: null, league: "", open: "", sig: "", ...JSON.parse(localStorage.getItem(FILTER_KEY) || "{}") };

const pct = (x, digits = 1) => (x == null ? "—" : `${(x * 100).toFixed(digits).replace(".", ",")}%`);
const signedPct = (x) => (x == null ? "—" : `${x > 0 ? "+" : ""}${pct(x)}`);
const price = (x) => (x == null ? "—" : x.toFixed(2));
const dec = (x, digits = 4) => (x == null ? "—" : x.toFixed(digits).replace(".", ","));
const lineText = (line, side) => {
  if (side === "home" || side === "away") {
    const v = side === "home" ? line : -line;
    return `${v > 0 ? "+" : ""}${v}`;
  }
  return String(line);
};
const dayText = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" });
const kickoff = (m) => (m.kickoffUtc ? new Date(m.kickoffUtc).toLocaleString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : dayText(m.date));
const signed = (x, digits = 2) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(digits)}`);
const stamp = (iso) => (iso ? new Date(iso).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
/** Expected value of one unit at `odds`, from the tool's five settlement probabilities. */
const expectedValue = (s, odds) => (s.win + s.halfWin / 2) * (odds - 1) - s.halfLoss / 2 - s.loss;

async function loadFb() {
  state.data = await (await fetch("/api/fbpredict")).json();
  render();
}

function render() {
  const el = $("#view-fb");
  const d = state.data;
  if (!d) {
    el.innerHTML = `<div class="view-intro">Chưa cấu hình. Thêm <code>FBPREDICT_DIR=/đường/dẫn/tới/footpredict-maxwell</code> vào <code>.env</code> của dashboard rồi khởi động lại.</div>`;
    return;
  }
  if (!$("#fb-list")) {
    el.innerHTML = `
      <div id="fb-status" class="fb-status"></div>
      <div id="fb-notes"></div>
      <div id="fb-filters" class="fb-chips" role="group" aria-label="Lọc theo giải"></div>
      <ol id="fb-list" class="fb-list"></ol>
      <details id="fb-backtest-box" class="fb-box" open><summary>Độ tin cậy của mô hình (backtest)</summary><div id="fb-backtest"></div></details>
      <details id="fb-ledger-box" class="fb-box"><summary id="fb-ledger-sum"></summary><div id="fb-ledger"></div></details>
      <details class="fb-box"><summary>Các lượt chạy gần đây</summary><div id="fb-runs"></div></details>`;
    el.addEventListener("click", onClick);
    el.addEventListener("submit", onSubmit);
    el.addEventListener("input", onInput);
  }
  renderStatus();
  renderNotes();
  renderFilters();
  const q = d.ledger.quotes;
  const sig = `${d.predictions?.generatedAt}|${d.sample}|${q.length}|${q.filter((x) => x.status !== "open").length}|${state.league}|${state.open}`;
  if (sig !== state.sig) {
    state.sig = sig;
    renderList();
    renderLedger();
  }
  renderBacktest();
  renderRuns();
}

function renderStatus() {
  const d = state.data;
  const run = d.current;
  const through = d.predictions?.dataThrough ?? {};
  const stats = Object.entries(LEAGUES).map(([k, name]) => `<span class="fb-stat">${esc(name)} tới <b>${through[k] ? esc(dayText(through[k])) : "—"}</b></span>`).join("");
  const steps = run
    ? `<ol class="fb-stepper">${(run.kind === "backtest" ? ["backtest"] : run.kind === "lineup" ? ["api", "predict"] : d.api ? ["update", "api", "settle", "predict"] : ["update", "settle", "predict"]).map((s) => `<li class="${s === run.step ? "is-active" : ""}">${ico(s === run.step ? "dot" : "circle")}${STEPS[s]}</li>`).join("")}</ol>`
    : `<span class="fb-stat">Dự đoán lúc <b>${stamp(d.predictions?.generatedAt)}</b></span><span class="fb-stat">Lượt kế tiếp <b>${d.nextRunAt ? stamp(d.nextRunAt) : d.ready ? "chỉ chạy tay" : "—"}</b></span>${d.nextLineupAt ? `<span class="fb-stat">Lấy đội hình lúc <b>${stamp(d.nextLineupAt)}</b></span>` : ""}`;
  const off = d.ready ? "" : " disabled";
  $("#fb-status").innerHTML = `${stats}${steps}
    <div class="fb-actions-bar">
      ${run ? `<button class="btn btn-ghost" data-action="fb-stop">${ico("stop")}Dừng</button>` : `<button class="btn btn-primary" data-action="fb-run"${off}>${ico("refresh")}Cập nhật ngay</button><button class="btn btn-ghost" data-action="fb-backtest"${off}>${ico("flask")}Chạy backtest</button>`}
      <button class="btn btn-ghost" data-action="fb-check">${ico("check")}Kiểm tra cấu hình</button>
    </div>`;
}

function renderNotes() {
  const d = state.data;
  const notes = [];
  if (d.sample) notes.push(`${ico("info")}Đang hiện <b>dữ liệu mẫu</b> của hợp đồng (ngày 04/12/2026): công cụ chưa có dòng lệnh. Trang tự chuyển sang dữ liệu thật sau khi Công ty AI viết xong Goal 5 và có lượt chạy đầu tiên.`);
  if (d.check && !d.check.ok && d.ready) notes.push(`${ico("alert")}<span class="fb-bad">Công cụ chưa sẵn sàng:</span> ${d.check.problems.map(esc).join("; ")}`);
  const last = d.runs[0];
  if (last && last.ok === false && !last.userStopped) notes.push(`${ico("alert")}<span class="fb-bad">Lượt chạy gần nhất lỗi:</span> ${esc(last.error ?? "")}`);
  if (last?.failedFiles?.length) notes.push(`${ico("alert")}Nguồn không trả ${last.failedFiles.length} file (${last.failedFiles.slice(0, 4).map(esc).join(", ")}); dự đoán dùng dữ liệu đã có.`);
  if (last?.api?.error) notes.push(`${ico("alert")}Bước API-Football lỗi (${esc(last.api.error)}); dự đoán dùng dữ liệu đã có.`);
  notes.push(`${ico("scale")}Trên 7 mùa 2019/20–2025/26, mô hình <b>chưa tốt hơn kèo thị trường</b> ở ô nào có kèo để so (bảng bên dưới). Ô đề xuất của từng kèo chỉ ghi "Nên đánh" khi sổ kèo hoặc backtest của ô đó lãi có ý nghĩa thống kê; "Cân nhắc" nghĩa là mô hình thấy lợi thế nhưng chưa có bằng chứng lãi.`);
  $("#fb-notes").innerHTML = notes.map((n) => `<p class="fb-note">${n.replace("</svg>", "</svg><span>")}</span></p>`).join("");
}

function renderFilters() {
  const matches = state.data.predictions?.matches ?? [];
  const chip = (key, label, n) => `<button class="fb-chip${state.league === key ? " on" : ""}" data-action="fb-league" data-league="${key}" aria-pressed="${state.league === key}">${esc(label)} <span class="fb-num">${n}</span></button>`;
  $("#fb-filters").innerHTML = chip("", "Tất cả", matches.length) + Object.entries(LEAGUES).map(([k, name]) => chip(k, name, matches.filter((m) => m.league === k).length)).join("");
}

const cellKey = (m, market, period) => `${m.id}|${market}|${period}`;
const quotesOf = (m, market, period) => state.data.ledger.quotes.filter((q) => q.matchId === m.id && q.market === market && q.period === period && q.status !== "void");

/** The price the advice of a cell is shown for: the newest bookmaker quote, else the market average of the source. */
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
  return `<span class="fb-advice fb-advice-${a.verdict}"><b>${ADVICE[a.verdict]}${side}</b><span class="fb-num">EV ${signedPct(a.ev)}</span><span class="fb-advice-why">${esc(why)}${from ? ` · ${esc(from)}` : ""}</span></span>`;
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
  if (c.status === "unavailable") return `<td class="fb-cell is-off"><span class="fb-dim">Chưa có dự đoán</span></td>`;
  const line = c.market?.line ?? c.mainLine;
  const row = c.lines.find((l) => l.line === line);
  const quotes = quotesOf(m, market, period).length;
  const priced = pricedOf(c);
  const sides = SIDES_OF[market]
    .map((side) => {
      const s = (c.market?.sides ?? []).find((x) => x.side === side) ?? row?.sides.find((x) => x.side === side);
      const odds = c.market?.prices[side];
      return `<span class="fb-side"><span class="fb-side-name">${SIDES[side]} ${esc(lineText(line, side))}</span><b class="fb-num">${price(s?.fair)}</b>${odds ? `<span class="fb-dim fb-num">thị trường ${price(odds)} · ${signedPct(s?.ev)}</span>` : ""}</span>`;
    })
    .join("");
  return `<td class="fb-cell${state.open === key ? " is-open" : ""}">
    <button class="fb-cell-btn" data-action="fb-open" data-key="${esc(key)}" aria-expanded="${state.open === key}">
      ${sides}
      ${shiftHtml(c, market)}
      ${priced ? adviceHtml(priced.block, market, priced.from) : ""}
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

function renderList() {
  const matches = (state.data.predictions?.matches ?? []).filter((m) => !state.league || m.league === state.league);
  if (!matches.length) {
    $("#fb-list").innerHTML = `<li class="fb-empty">Chưa có trận sắp đá nào${state.league ? " của giải này" : ""}.</li>`;
    return;
  }
  $("#fb-list").innerHTML = matches
    .map((m) => {
      const [, openMarket, openPeriod] = state.open.startsWith(`${m.id}|`) ? state.open.split("|") : [];
      const warnings = m.warnings.map((w) => {
        const [code, who] = w.split(":");
        return `<span class="fb-tag fb-warn">${esc(WARNING[code] ?? code)}${who && code === "new_team" ? `: ${esc(who)}` : ""}</span>`;
      });
      const absent = (team, t) => (t.missing.length ? `${esc(team)}: ${t.missing.slice(0, 4).map((p) => `${esc(p.name)} (${pct(p.share, 0)})`).join(", ")}` : "");
      const news = m.lineups
        ? `<p class="fb-news">${ico("info")}<span>Tin ${BASIS[m.lineups.basis]} lúc ${stamp(m.lineups.fetchedAt)}. ${[absent(m.home, m.lineups.home), absent(m.away, m.lineups.away)].filter(Boolean).join(" · ") || "Không cầu thủ thường đá nào vắng."} <span class="fb-dim">(% = phần số phút đã đá trong 10 trận gần nhất)</span></span></p>`
        : "";
      const rows = Object.keys(MARKETS)
        .map((market) => `<tr><th scope="row">${MARKETS[market]}</th>${cellHtml(m, market, "ht")}${cellHtml(m, market, "ft")}</tr>${openMarket === market ? detailHtml(m, market, openPeriod) : ""}`)
        .join("");
      return `<li class="fb-match">
        <div class="fb-match-head"><h2 class="fb-title">${esc(m.home)} – ${esc(m.away)}</h2><span class="fb-dim">${esc(LEAGUES[m.league] ?? m.league)} · ${esc(kickoff(m))}</span>${warnings.join("")}</div>
        ${news}
        <div class="fb-scroll"><table class="fb-grid"><thead><tr><th class="fb-grid-label"></th><th>Hiệp 1</th><th>Cả trận</th></tr></thead><tbody>${rows}</tbody></table></div>
      </li>`;
    })
    .join("");
}

function renderBacktest() {
  const b = state.data.backtest;
  if (!b || !b.cells.length) {
    $("#fb-backtest").innerHTML = `<p class="fb-dim">Chưa có backtest. Bấm "Chạy backtest" (khoảng 1–2 phút).</p>`;
    return;
  }
  const rows = b.cells
    .map((c) => {
      const ll = c.pmfLogLoss;
      const vm = c.vsMarket;
      const ec = c.economics;
      const good = c.verdict === "better_than_baseline1";
      return `<tr><td>${esc(LEAGUES[c.league])}</td><td>${MARKETS[c.market]}</td><td>${PERIODS[c.period]}</td><td class="num">${c.n || "—"}</td>
        <td class="num">${dec(ll?.model)}</td><td class="num">${dec(ll?.baseline1)}</td><td class="num">${dec(ll?.baseline0)}</td>
        <td class="num">${vm ? `${dec(vm.model)} / ${dec(vm.market)}` : "—"}</td>
        <td class="num">${ec && ec.roi != null ? `${signedPct(ec.roi)} <span class="fb-dim">[${pct(ec.roiLow)}; ${pct(ec.roiHigh)}] · ${ec.bets} kèo</span>` : "—"}</td>
        <td><span class="${good ? "fb-good" : "fb-dim"}">${esc(VERDICT[c.verdict] ?? c.verdict)}</span>${vm ? `<br /><span class="${vm.model > vm.market ? "fb-bad" : "fb-dim"}">${vm.model > vm.market ? "Kém thị trường" : "Không kém thị trường"}</span>` : ""}</td></tr>`;
    })
    .join("");
  $("#fb-backtest").innerHTML = `<p class="fb-dim">Walk-forward mùa ${esc(b.evalSeasons[0] ?? "")}–${esc(b.evalSeasons[b.evalSeasons.length - 1] ?? "")}, tính lúc ${stamp(b.generatedAt)}. Log-loss càng thấp càng tốt. Baseline 0 = tần suất của giải; Baseline 1 = sức mạnh đội thuần, không cơ chế nào. ROI = đặt 1 đơn vị vào cửa có EV ≥ ngưỡng ở giá trung bình thị trường, kèm khoảng tin cậy 95%.</p>
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại cược</th><th>Hiệp</th><th class="num">Số trận</th><th class="num">Mô hình</th><th class="num">Baseline 1</th><th class="num">Baseline 0</th><th class="num">Theo mốc: mô hình / thị trường</th><th class="num">ROI theo "giá trị"</th><th>Kết luận</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderLedger() {
  const { quotes, summary } = state.data.ledger;
  const live = quotes.filter((q) => q.status !== "void");
  $("#fb-ledger-sum").textContent = `Sổ kèo đã nhập (${live.length} kèo, ${live.filter((q) => q.status === "settled").length} đã kết toán)`;
  if (!quotes.length) {
    $("#fb-ledger").innerHTML = `<p class="fb-dim">Chưa có kèo nào. Mở một ô của một trận, nhập mốc và giá nhà cái rồi bấm "Lưu vào sổ kèo": công cụ ghi lại đánh giá của mô hình tại lúc đó và kết toán khi trận có kết quả. Đây là cách duy nhất để kiểm các ô không có kèo lịch sử (Hiệp 1, phạt góc).</p>`;
    return;
  }
  const sum = summary
    .map((r) => `<tr><td>${esc(LEAGUES[r.league])}</td><td>${MARKETS[r.market]}</td><td>${PERIODS[r.period]}</td><td class="num">${r.quotes}</td><td class="num">${r.settled}</td><td class="num">${r.picks}</td><td class="num">${dec(r.profit, 2)}</td><td class="num">${r.roi == null ? "—" : `${signedPct(r.roi)}${r.roiLow == null ? "" : ` <span class="fb-dim">[${pct(r.roiLow)}; ${pct(r.roiHigh)}]</span>`}`}</td><td class="num">${pct(r.margin)}</td><td class="num">${r.logLoss ? `${dec(r.logLoss.model)} / ${dec(r.logLoss.market)} <span class="fb-dim">(${r.logLoss.n})</span>` : "—"}</td></tr>`)
    .join("");
  const rows = quotes
    .slice(0, 200)
    .map((q) => {
      const [a] = SIDES_OF[q.market];
      const prices = SIDES_OF[q.market].filter((s) => q.prices[s]).map((s) => `${SIDES[s]} ${price(q.prices[s])}`).join(" · ");
      const ev = (q.evaluation?.sides ?? []).map((s) => `${SIDES[s.side]} ${signedPct(s.ev)}`).join(" · ");
      const result = q.settlement ? q.settlement.sides.map((s) => `${SIDES[s.side]}: ${STATE[s.state] ?? esc(s.state)} (${s.profit > 0 ? "+" : ""}${dec(s.profit, 2)})`).join(" · ") : "";
      return `<tr class="${q.status === "void" ? "is-void" : ""}"><td>${esc(dayText(q.date))}</td><td>${esc(q.home)} – ${esc(q.away)}</td><td>${MARKETS[q.market]} · ${PERIODS[q.period]}</td><td class="num">${esc(lineText(q.line, a))}</td><td>${prices} <span class="fb-dim">${esc(q.book)}</span></td><td>${ev || "—"}${q.evaluation?.pick ? ` <span class="fb-dim">→ ${SIDES[q.evaluation.pick]}</span>` : ""}</td><td>${QUOTE_STATUS[q.status]}${result ? `<br /><span class="fb-dim">${result}</span>` : ""}</td><td>${q.status === "open" && !state.data.sample ? `<button class="btn btn-ghost btn-small" data-action="fb-void" data-id="${esc(q.id)}" aria-label="Huỷ kèo này">${ico("x")}Huỷ</button>` : ""}</td></tr>`;
    })
    .join("");
  $("#fb-ledger").innerHTML = `
    ${sum ? `<div class="fb-scroll"><table class="fb-table"><thead><tr><th>Giải</th><th>Loại cược</th><th>Hiệp</th><th class="num">Kèo</th><th class="num">Đã kết toán</th><th class="num">Cửa mô hình chọn</th><th class="num">Lãi (đơn vị)</th><th class="num">ROI</th><th class="num">Biên nhà cái</th><th class="num">Log-loss: mô hình / nhà cái</th></tr></thead><tbody>${sum}</tbody></table></div>` : ""}
    <div class="fb-scroll"><table class="fb-table"><thead><tr><th>Ngày</th><th>Trận</th><th>Ô</th><th class="num">Mốc</th><th>Giá</th><th>EV lúc nhập</th><th>Trạng thái</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderRuns() {
  const runs = state.data.runs;
  $("#fb-runs").innerHTML = runs.length
    ? `<table class="fb-table"><thead><tr><th>Bắt đầu</th><th>Loại</th><th>Kết quả</th><th class="num">Thời gian</th><th class="num">Số trận</th></tr></thead><tbody>${runs
        .map((r) => `<tr><td>${stamp(r.startedAt)}</td><td>${r.kind === "backtest" ? "Backtest" : r.kind === "lineup" ? "Đội hình trước trận" : "Cập nhật"} · ${r.trigger === "timer" ? "hẹn giờ" : "bấm tay"}</td><td>${r.ok ? "Xong" : `<span class="${r.userStopped ? "fb-dim" : "fb-bad"}">${esc(r.error ?? "")}</span>`}</td><td class="num">${r.endedAt ? fmtDur(new Date(r.endedAt) - new Date(r.startedAt)) : "—"}</td><td class="num">${r.matches ?? "—"}</td></tr>`)
        .join("")}</tbody></table>`
    : `<p class="fb-dim">Chưa có lượt chạy nào.</p>`;
}

function findCell(key) {
  const [id, market, period] = key.split("|");
  const m = state.data.predictions?.matches.find((x) => x.id === id);
  return m ? { m, market, period, cell: m.markets[market][period] } : null;
}

async function onClick(e) {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === "fb-league") {
    state.league = btn.dataset.league;
    localStorage.setItem(FILTER_KEY, JSON.stringify({ league: state.league }));
    render();
  } else if (action === "fb-open") {
    state.open = state.open === btn.dataset.key ? "" : btn.dataset.key;
    render();
  } else if (action === "fb-run") await post("/api/fbpredict/run");
  else if (action === "fb-backtest") await post("/api/fbpredict/run", { kind: "backtest" });
  else if (action === "fb-stop") await post("/api/fbpredict/stop");
  else if (action === "fb-check") {
    const r = await post("/api/fbpredict/check");
    if (r?.check) toast(r.check.ok ? "Cấu hình và dữ liệu của công cụ ổn." : `Chưa sẵn sàng: ${r.check.problems[0] ?? ""}`);
  } else if (action === "fb-void") {
    btn.disabled = true;
    if (await post("/api/fbpredict/quotes/void", { id: btn.dataset.id })) toast("Đã huỷ kèo.");
  }
}

/** While a price is typed: the expected value at that price, when the line is one the tool already priced. */
function onInput(e) {
  const form = e.target.closest(".fb-form");
  if (!form) return;
  const found = findCell(form.dataset.key);
  const out = $(".fb-live", form);
  if (!found) return;
  const line = Number(form.elements.line.value);
  const row = found.cell.lines.find((l) => l.line === line);
  const [a, b] = SIDES_OF[found.market];
  const parts = [[a, form.elements.a.value], [b, form.elements.b.value]]
    .filter(([, v]) => Number(v) > 1)
    .map(([side, v]) => (row ? `${SIDES[side]}: EV ${signedPct(expectedValue(row.sides.find((s) => s.side === side), Number(v)))}` : null));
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
  submit.disabled = true;
  const r = await post("/api/fbpredict/quotes", { matchId: found.m.id, market: found.market, period: found.period, line: Number(form.elements.line.value), prices, book: form.elements.book.value });
  submit.disabled = false;
  if (r?.quote) toast("Đã lưu kèo vào sổ.");
}

$("#theme-btn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
liveEvents("fbpredict", { fbpredict: (snapshot) => ((state.data = snapshot), render()) }, loadFb);
loadFb();
