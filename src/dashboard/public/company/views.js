// Company page: the flow board, timeline, products and AI-conversation views.
// ---------- workflow view ----------
function teamOfSlot(id) {
  for (const [lead, members] of state.teams ?? []) if (lead === id || members.includes(id)) return lead;
  return null;
}

function renderFlowView() {
  const el = $("#view-flow");
  const cols = Object.fromEntries(PHASES.map((p) => [p, []]));
  const plan = state.plan;
  if (plan && (plan.status === "drafting" || plan.status === "awaiting_approval" || plan.status === "failed")) {
    cols["Mục tiêu"].push(`<div class="flow-card ph-goal"><div class="fc-top"><span class="owner lead">AG-01</span> <span class="qstate ${plan.status === "awaiting_approval" ? "q-waiting_you" : plan.status === "failed" ? "q-error" : "q-running"}">${esc(PLAN_STATUS[plan.status])}</span></div><div class="fc-title">${esc(plan.goal)}</div></div>`);
  }
  const waitingIn = Object.fromEntries(PHASES.map((p) => [p, 0]));
  const related = state.focusSlot ? relatedSlots(state.focusSlot) : null;
  for (const slot of state.slots.values()) {
    if (!matchesFilter(slot)) continue;
    if (state.flowTeam !== "all" && teamOfSlot(slot.id) !== state.flowTeam) continue;
    for (const t of slot.tasks) {
      const phase = STAGE_PHASE[t.stage] ?? "Phân tích";
      const waiting = t.queueState === "queued" || t.queueState === "waiting_deps" || t.activity?.state === "waiting";
      if (waiting) waitingIn[phase]++;
      cols[phase].push(`
        <div class="flow-card ${PHASE_CLASS[phase] ?? ""}${t.queueState === "running" ? " is-running" : ""}${related && !related.has(slot.id) ? " dim" : ""}" data-action="open-drawer" data-task="${esc(t.id)}">
          <div class="fc-top"><span class="owner" data-hover-slot="${esc(slot.id)}">${slot.id}</span> <span class="qstate q-${t.queueState}">${QUEUE_LABEL[t.queueState]}</span>${t.activity ? ` <span class="muted small">${ENGINE_LABEL[t.activity.engine]} ${t.activity.state === "waiting" ? "chờ" : ""}</span>` : ""}${t.architectureRounds ? ` <span class="qstate round-badge" title="Số vòng Claude ↔ Gemini bàn bạc architecture">${ico("repeat")} ${t.architectureRounds}</span>` : ""}${t.reviewRejections ? ` <span class="qstate round-badge" title="Số lần bị từ chối ở review">${ico("x")} ${t.reviewRejections}x</span>` : ""}</div>
          <div class="fc-title">${esc(t.title)}</div>
          <div class="fc-meta"><span class="stage-raw" title="${esc(t.stage)}">${esc(stageVi(t.stage))}</span>${t.queueState === "running" && t.stageStartedAt ? ` · ${ico("clock")} <span class="elapsed" data-since="${esc(t.stageStartedAt)}">${elapsed(t.stageStartedAt)}</span>` : ""}${t.deps.total ? ` · phụ thuộc ${t.deps.ready}/${t.deps.total}` : ""}</div>
          ${t.queueState === "waiting_you" ? `<button class="btn btn-small-inline fc-quick" data-action="inbox-open" data-tab="waiting" data-sel="${esc(t.id)}">Duyệt nhanh</button>` : ""}
          ${!t.waitingForYou && t.lastFeedback ? `<div class="fc-reject" title="${esc(t.lastFeedback)}">${ico("message")} ${esc(truncate(t.lastFeedback, 100))}</div>` : ""}
        </div>`);
    }
  }
  const worst = Object.entries(waitingIn).sort((a, b) => b[1] - a[1])[0];
  // The goal column only matters while a plan is being drafted or approved; empty, it just takes a sixth of the width.
  const shown = cols["Mục tiêu"].length ? PHASES : PHASES.filter((p) => p !== "Mục tiêu");
  const teamBtn = (id, label) => `<button class="seg${state.flowTeam === id ? " active" : ""}" data-action="flow-team" data-team="${esc(id)}">${esc(label)}</button>`;
  const teamBar = state.teams?.size
    ? `<div class="seg-group flow-teams" role="group" aria-label="Lọc theo khối"><span class="bar-label">Khối</span>${teamBtn("all", "Tất cả")}${[...state.teams.keys()].map((lead) => teamBtn(lead, state.slots.get(lead)?.teamName ?? lead)).join("")}</div>`
    : "";
  el.innerHTML = `
    ${teamBar}
    <div class="view-intro">Mỗi task đi từ trái sang phải. Cột có nhiều task <b>đang chờ</b> (chờ lượt engine, chờ đầu vào, chờ trong hàng đợi) là điểm nghẽn.</div>
    <div class="flow-board">${shown.map((p, i) => {
      const bottleneck = worst && worst[0] === p && worst[1] >= 2;
      return `<div class="flow-col${bottleneck ? " bottleneck" : ""}">
        <div class="flow-col-head"><span>${i + 1}. ${p}</span><span class="count">${cols[p].length}</span></div>
        ${bottleneck ? `<div class="bottleneck-tag">${ico("alert")} Điểm nghẽn: ${waitingIn[p]} task đang chờ</div>` : waitingIn[p] ? `<div class="muted small">${waitingIn[p]} đang chờ</div>` : ""}
        <div class="flow-items">${cols[p].join("") || `<div class="muted small empty">—</div>`}</div>
      </div>`;
    }).join("")}</div>`;
}

// ---------- timeline (Gantt) ----------
async function loadTimeline() {
  try {
    state.timeline = await fetch("/api/timeline").then((r) => r.json());
    renderTimeline();
  } catch {
    /* next update retries */
  }
}
const refreshTimeline = debounce(() => state.view === "timeline" && loadTimeline(), 1500);

const TL_STATUS = { running: "Chạy", review: "Chờ duyệt", error: "Lỗi", stopped: "Dừng", done: "Xong" };
const FILTER_STATUSES = { all: ["running", "review", "error", "stopped", "done"], running: ["running"], attention: ["review", "error", "stopped"], done: ["done"] };
const TIER_NAME = { 1: "Sếp", 2: "Trưởng nhóm", 3: "Nhân viên" };

function tlToolbar() {
  const o = state.tl;
  const seg = (action, value, label, active) => `<button class="seg${active ? " active" : ""}" data-action="${action}" data-value="${esc(value)}">${label}</button>`;
  const agents = [...state.slots.values()]
    .map((x) => `<button class="chip-agent${!o.agents || o.agents.has(x.id) ? " on" : ""}" data-action="tl-agent" data-slot="${esc(x.id)}" title="${esc(x.name)}">${x.id}</button>`)
    .join("");
  const agentPicker = details("tl-agent-picker", `Nhân sự: ${o.agents ? `${o.agents.size} đã chọn` : "tất cả"}`, `<div class="tl-agent-pop"><button class="chip-agent${!o.agents ? " on" : ""}" data-action="tl-agents-all">Tất cả</button>${agents}</div>`, "tl-picker");
  return `
    <div class="tl-toolbar">
      <div class="seg-group"><span class="bar-label">Nhóm</span>${seg("tl-group", "agent", "Theo nhân sự", o.group === "agent")}${seg("tl-group", "tier", "Theo vai trò", o.group === "tier")}</div>
      <div class="seg-group"><span class="bar-label">Màu</span>${seg("tl-color", "status", "Trạng thái", o.color === "status")}${seg("tl-color", "phase", "Khâu", o.color === "phase")}</div>
      <div class="seg-group"><span class="bar-label">Khoảng</span>${seg("tl-range", "all", "Tất cả", o.range === "all")}${seg("tl-range", "15", "15 phút", o.range === 15)}${seg("tl-range", "60", "1 giờ", o.range === 60)}</div>
      <div class="seg-group"><span class="bar-label">Trạng thái</span>${Object.entries(TL_STATUS)
        .map(([k, label]) => `<button class="chip-status st-${k}${o.statuses.has(k) ? " on" : ""}" data-action="tl-status" data-value="${esc(k)}">${label}</button>`)
        .join("")}</div>
      <div class="seg-group agents"><button class="chip-status${o.onlyActive ? " on" : ""}" data-action="tl-only-active" aria-pressed="${o.onlyActive}">Chỉ nhân sự có hoạt động</button>${agentPicker}</div>
    </div>`;
}

function renderTimeline() {
  const el = $("#view-timeline");
  const tl = state.timeline;
  const o = state.tl;
  if (!tl || !tl.start) {
    el.innerHTML = tlToolbar() + `<div class="view-intro">Chưa có lượt chạy nào để vẽ timeline.</div>`;
    return;
  }
  const now = Date.now();
  const tStart = new Date(tl.start).getTime();
  const t0 = o.range === "all" ? tStart : Math.max(tStart, now - o.range * 60000);
  const t1 = Math.max(now, new Date(tl.now).getTime(), t0 + 15000);
  const span = t1 - t0;
  const pct = (ms) => ((ms - t0) / span) * 100;
  const endOf = (sp) => (sp.endedAt ? new Date(sp.endedAt).getTime() : now);
  const related = state.focusSlot ? relatedSlots(state.focusSlot) : null;
  const ticks = [];
  const step = niceStep(span / 8);
  for (let x = Math.ceil(t0 / step) * step; x <= t1; x += step) ticks.push(x);

  state.tlSpans = [];
  const counts = Object.fromEntries(Object.keys(TL_STATUS).map((k) => [k, 0]));
  const bar = (sp, slotId) => {
    if (!o.statuses.has(sp.status) || endOf(sp) < t0) return "";
    counts[sp.status]++;
    const left = Math.max(0, pct(new Date(sp.startedAt).getTime()));
    const width = Math.max(0.4, pct(endOf(sp)) - left);
    const dur = endOf(sp) - new Date(sp.startedAt).getTime();
    const waitPct = dur > 0 && !sp.human ? Math.min(100, (sp.waitMs / dur) * 100) : 0;
    const colorCls = o.color === "status" ? `st-${sp.status}` : sp.human ? "ph-review" : PHASE_CLASS[STAGE_PHASE[sp.stage] ?? "Phân tích"];
    const idx = state.tlSpans.push({ ...sp, slotId, dur }) - 1;
    const cls = [colorCls, sp.critical ? "critical" : "", !sp.endedAt ? "live-bar" : "", sp.human ? "human" : ""].join(" ");
    return `<div class="bar ${cls}" style="left:${left}%;width:${width}%" tabindex="0" role="button" data-action="open-drawer" data-task="${esc(sp.taskId)}" data-span="${idx}">${waitPct > 3 ? `<span class="wait" style="width:${waitPct}%"></span>` : ""}</div>`;
  };
  const agentRow = (r) => {
    const last = r.spans.filter((x) => !x.human).at(-1);
    const idleMs = last ? (last.endedAt ? now - new Date(last.endedAt).getTime() : 0) : 0;
    return `<div class="g-row${related && !related.has(r.slotId) ? " dim" : ""}"><div class="g-label" data-hover-slot="${esc(r.slotId)}"><b>${r.slotId}</b> ${esc(r.name.replace(/^AI /, ""))}${idleMs > 5 * 60000 ? `<span class="idle" title="Không chạy gì từ ${fmtDur(idleMs)}">${ico("moon")} ${fmtDur(idleMs)}</span>` : ""}</div><div class="g-track">${r.spans.map((sp) => bar(sp, r.slotId)).join("")}</div></div>`;
  };
  const visible = tl.rows.filter((r) => (!o.agents || o.agents.has(r.slotId)) && (!o.onlyActive || r.spans.length));
  let rowsHtml;
  if (o.group === "tier") {
    rowsHtml = [1, 2, 3]
      .map((tier) => {
        const lane = visible.filter((r) => r.tier === tier);
        if (!lane.length) return "";
        const collapsed = o.collapsed.has(tier);
        const runs = lane.reduce((n, r) => n + r.spans.length, 0);
        const head = `<div class="g-row g-lane" data-action="tl-lane" data-tier="${esc(tier)}"><div class="g-label">${collapsed ? ico("chev-right") : ico("chev-down")} <b>${TIER_NAME[tier]}</b> <span class="muted small">${lane.length} người · ${runs} lượt</span></div><div class="g-track">${
          collapsed ? lane.flatMap((r) => r.spans.map((sp) => bar(sp, r.slotId))).join("") : ""
        }</div></div>`;
        return head + (collapsed ? "" : lane.map(agentRow).join(""));
      })
      .join("");
  } else {
    rowsHtml = visible.map(agentRow).join("");
  }
  const cp = tl.criticalPath;
  const legend =
    o.color === "status"
      ? Object.entries(TL_STATUS).map(([k, label]) => `<span><i class="sw st-${k}"></i>${label}</span>`).join("")
      : Object.entries(PHASE_CLASS).map(([p, c]) => `<span><i class="sw ${c}"></i>${p}</span>`).join("");
  el.innerHTML = `
    ${tlToolbar()}
    <div class="view-intro">
      Mỗi hàng là một nhân sự, mỗi thanh là một lượt chạy hoặc một khoảng <b>chờ bạn duyệt</b>; phần sọc là thời gian <b>chờ engine</b>. Rê chuột để xem chi tiết, bấm để mở task.
      ${cp ? `<div class="critical">${ico("star")} Đường găng (${fmtDur(cp.totalMs)}): ${cp.tasks.map((t) => `<span class="owner" data-hover-slot="${esc(t.slotId)}">${esc(t.slotId)}</span> ${esc(t.title)}`).join(" → ")}</div>` : ""}
    </div>
    <div class="legend">${legend}<span><i class="sw critical-sw"></i>Đường găng</span><span><i class="sw wait-sw"></i>Chờ engine</span><span class="muted">Đang hiện: ${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${n} ${TL_STATUS[k].toLowerCase()}`).join(" · ") || "không có lượt nào khớp bộ lọc"}</span></div>
    <div class="gantt">
      <div class="g-row g-axis"><div class="g-label"></div><div class="g-track">${ticks.map((x) => `<span class="tick" style="left:${pct(x)}%">${new Date(x).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: span < 10 * 60000 ? "2-digit" : undefined })}</span>`).join("")}<span class="now-line" style="left:${pct(now)}%"></span></div></div>
      ${rowsHtml || `<div class="muted small" style="padding:10px">Không có nhân sự nào khớp bộ lọc.</div>`}
    </div>`;
}

function showTip(e) {
  const bar = e.target.closest(".gantt .bar[data-span]");
  const tip = $("#g-tip");
  if (!bar) {
    tip.hidden = true;
    return;
  }
  const sp = state.tlSpans[Number(bar.dataset.span)];
  if (!sp) return;
  // Moving over one bar fires mousemove on every pixel: the text is rebuilt only when the bar changes.
  if (tip.hidden || tip.dataset.span !== bar.dataset.span) {
    tip.dataset.span = bar.dataset.span;
    tip.hidden = false;
    buildTip(tip, sp);
  }
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  const y = e.clientY + 16 + tip.offsetHeight > window.innerHeight ? e.clientY - tip.offsetHeight - 10 : e.clientY + 16;
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${y}px`;
}
function buildTip(tip, sp) {
  const t = (iso) => new Date(iso).toLocaleTimeString("vi-VN");
  const decision = { approve: "đã duyệt", reject: "đã từ chối", revise: "yêu cầu sửa" }[sp.decision] ?? "";
  tip.innerHTML = `
    <div class="tip-title">${esc(sp.title)}</div>
    <div><b>${esc(sp.slotId)}</b> · <span class="stage-raw" title="${esc(sp.stage)}">${esc(stageVi(sp.stage))}</span> · <span class="tip-st st-text-${sp.status}">${TL_STATUS[sp.status]}${decision ? ` (${decision})` : ""}</span></div>
    <div>${t(sp.startedAt)} → ${sp.endedAt ? t(sp.endedAt) : "đang diễn ra"} · <b>${fmtDur(sp.dur)}</b></div>
    ${sp.human ? `<div class="muted">Thời gian chờ bạn quyết định</div>` : `<div>${sp.waitMs > 1000 ? `chờ engine ${fmtDur(sp.waitMs)} · ` : ""}${sp.engines?.length ? sp.engines.map((x) => ENGINE_LABEL[x] ?? x).join(", ") : ""}</div>`}
    ${sp.critical ? `<div class="critical">${ico("star")} nằm trên đường găng</div>` : ""}
    <div class="muted small">Bấm để mở chi tiết task</div>`;
}
document.addEventListener("mousemove", (e) => state.view === "timeline" && showTip(e));

function niceStep(ms) {
  const steps = [5e3, 1e4, 3e4, 6e4, 2 * 6e4, 5 * 6e4, 10 * 6e4, 15 * 6e4, 30 * 6e4, 36e5, 2 * 36e5, 6 * 36e5];
  return steps.find((s) => s >= ms) ?? 12 * 36e5;
}

// ---------- artifacts hub ----------
async function loadArtifacts() {
  try {
    const [list, projects] = await Promise.all([fetch("/api/artifacts").then((r) => r.json()), fetch("/api/projects").then((r) => r.json())]);
    state.artifacts.list = list;
    state.artifacts.projects = projects;
    renderArtifacts();
  } catch {
    /* ignore */
  }
}
const refreshArtifacts = debounce(() => state.view === "artifacts" && loadArtifacts(), 2000);
const KIND_ICON = { brief: "", spec: ico("ruler"), file: ico("file"), verification: ico("flask"), guide: ico("book") };
/** "__none" = tasks given straight to a slot, outside any plan. */
const NO_PROJECT = "__none";

/** The selected project, defaulting to the active one (else the newest). */
function currentProject() {
  const a = state.artifacts;
  const ids = a.projects.map((p) => p.id);
  if (a.project === NO_PROJECT && a.list.some((x) => !x.planId)) return NO_PROJECT;
  if (a.project && ids.includes(a.project)) return a.project;
  return (a.projects.find((p) => p.active) ?? a.projects[0])?.id ?? NO_PROJECT;
}

function projectBar(pid) {
  const a = state.artifacts;
  const chips = a.projects.map((p) => {
    const done = p.tasks.done === p.tasks.total;
    return `<button class="proj-chip${p.id === pid ? " selected" : ""}" data-action="project-select" data-id="${esc(p.id)}" title="${esc(p.goal)}">${p.active ? '<span class="proj-dot" title="Dự án hiện tại"></span>' : ""}<span class="proj-name">${esc(p.title)}</span><span class="proj-count${done ? " done" : ""}">${done ? ico("check") + " " : ""}${p.tasks.done}/${p.tasks.total}</span></button>`;
  });
  if (a.list.some((x) => !x.planId)) chips.push(`<button class="proj-chip${pid === NO_PROJECT ? " selected" : ""}" data-action="project-select" data-id="${NO_PROJECT}"><span class="proj-name">Task lẻ (ngoài kế hoạch)</span></button>`);
  return `<div class="proj-bar">${chips.join("") || `<span class="muted">Chưa có dự án nào.</span>`}</div>`;
}

function projectCard(pid) {
  const p = state.artifacts.projects.find((x) => x.id === pid);
  if (!p) return "";
  const done = Boolean(p.finishedAt);
  const guideSel = state.artifacts.selected?.kind === "guide" && state.artifacts.selected.planId === p.id;
  return `<div class="proj-card">
      <div class="proj-card-main">
        <div class="proj-card-title">${esc(p.title)}${p.active ? ' <span class="pill">Dự án hiện tại</span>' : ""}</div>
        <div class="muted small">${done ? `Hoàn tất ${fmtTime(p.finishedAt)}` : `Đang làm: ${p.tasks.done}/${p.tasks.total} task xong`}${p.dir ? ` · <code>${esc(p.dir)}</code>` : ""}</div>
      </div>
      <div class="proj-card-actions">
        ${p.githubUrl ? `<a class="btn btn-soft" href="${esc(safeUrl(p.githubUrl))}" target="_blank" rel="noopener">GitHub ${ico("external")}</a>` : ""}
        ${
          done
            ? `<button class="btn ${guideSel ? "btn-soft" : "btn-primary"}" data-action="project-guide" data-id="${esc(p.id)}">${ico("book")} Hướng dẫn chạy</button>`
            : `<button class="btn btn-soft" disabled title="Có khi mọi task của dự án đã xong">${ico("book")} Hướng dẫn chạy</button>`
        }
      </div>
    </div>`;
}

/** The body of a JSON reply, or its error text: a failed request must show a message, not throw out of the click handler. */
async function fetchJsonOrError(url) {
  try {
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error ?? `Lỗi ${res.status}` };
  } catch (err) {
    return { error: `Không tải được: ${err.message}` };
  }
}

async function previewGuide(planId) {
  state.artifacts.selected = { id: `guide::${planId}`, kind: "guide", planId, title: "Hướng dẫn chạy" };
  renderArtifacts();
  const data = await fetchJsonOrError(`/api/projects/${encodeURIComponent(planId)}/guide`);
  if (state.artifacts.selected?.id !== `guide::${planId}`) return;
  state.artifacts.selected.content = data.content ?? data.error;
  $("#art-preview")?.replaceChildren(...htmlNodes(artifactPreview()));
}
const htmlNodes = (html) => {
  const t = document.createElement("template");
  t.innerHTML = html;
  return [...t.content.childNodes];
};

function renderArtifacts() {
  const el = $("#view-artifacts");
  const a = state.artifacts;
  const pid = currentProject();
  const inProject = (x) => (pid === NO_PROJECT ? !x.planId : x.planId === pid);
  const list = a.list.filter((x) => inProject(x) && (!a.agent || x.slotId === a.agent) && (!a.q || `${x.title} ${x.taskTitle}`.toLowerCase().includes(a.q.toLowerCase())));
  const groups = new Map();
  for (const x of list) {
    const k = `${x.slotId ?? "?"}|${x.taskId}`;
    if (!groups.has(k)) groups.set(k, { slotId: x.slotId, taskId: x.taskId, title: x.taskTitle, items: [] });
    groups.get(k).items.push(x);
  }
  const agents = [...state.slots.values()].map((s) => `<option value="${s.id}"${a.agent === s.id ? " selected" : ""}>${s.id} ${esc(s.name.replace(/^AI /, ""))}</option>`).join("");
  // The search box is the same element before and after: replacing it would end a Telex/VNI composition and lose the caret.
  const prevSearch = $("#art-search");
  const listScroll = $(".art-list", el)?.scrollTop ?? 0;
  el.innerHTML = `
    ${projectBar(pid)}
    ${projectCard(pid)}
    <div class="art-layout">
      <div class="art-list">
        <div class="art-filters">
          <select id="art-agent"><option value="">Tất cả nhân sự</option>${agents}</select>
          <input id="art-search" placeholder="Tìm file, tài liệu…" value="${esc(a.q)}" />
        </div>
        <div class="muted small">${list.length} sản phẩm từ ${groups.size} task</div>
        ${[...groups.values()]
          .map(
            (g) => `<div class="art-group"><div class="art-group-head"><span class="owner" data-hover-slot="${esc(g.slotId)}">${esc(g.slotId)}</span> ${esc(g.title)}</div>
          ${g.items.map((x) => `<button class="art-item${a.selected?.id === x.id ? " selected" : ""}" data-action="artifact-preview" data-id="${esc(x.id)}">${KIND_ICON[x.kind]} ${esc(x.title)} <span class="muted small">${fmtTok(x.size)} ký tự</span></button>`).join("")}</div>`,
          )
          .join("") || `<div class="muted">Chưa có sản phẩm nào.</div>`}
      </div>
      <div class="art-preview" id="art-preview">${artifactPreview()}</div>
    </div>`;
  if (prevSearch) {
    prevSearch.value = a.q;
    $("#art-search")?.replaceWith(prevSearch);
  }
  const nextList = $(".art-list", el);
  if (nextList) nextList.scrollTop = listScroll;
}

function artifactPreview() {
  const sel = state.artifacts.selected;
  if (!sel) return `<div class="muted">Chọn một sản phẩm bên trái để xem trước, tải về, hoặc gửi cho nhân sự khác làm đầu vào.</div>`;
  if (sel.kind === "guide") {
    return `
    <div class="art-head"><b>${ico("book")}Hướng dẫn chạy</b> <span class="muted small">tự sinh từ kế hoạch, thư mục và README của dự án</span>
      <span class="art-actions"><button class="btn btn-small-inline" data-action="art-copy">${ico("copy")}Sao chép</button><button class="btn btn-small-inline" data-action="art-raw">${state.artRaw ? "Định dạng" : "Xem nguyên văn"}</button><a class="btn btn-small-inline" href="/api/projects/${encodeURIComponent(sel.planId)}/guide?download=1">${ico("download")}Tải về (.md)</a></span>
    </div>
    ${artBody(sel, true)}`;
  }
  const q = `taskId=${encodeURIComponent(sel.taskId)}&kind=${sel.kind}${sel.path ? `&path=${encodeURIComponent(sel.path)}` : ""}`;
  return `
    <div class="art-head"><b>${KIND_ICON[sel.kind]} ${esc(sel.title)}</b> <span class="muted small">từ ${esc(sel.slotId)} · ${esc(sel.taskTitle)}</span>
      <span class="art-actions">
        <button class="btn btn-small-inline" data-action="art-copy">${ico("copy")}Sao chép</button>
        ${isMarkdownArtifact(sel) ? `<button class="btn btn-small-inline" data-action="art-raw">${state.artRaw ? "Định dạng" : "Xem nguyên văn"}</button>` : ""}
        <a class="btn btn-small-inline" href="/api/artifacts/content?${q}&download=1">${ico("download")}Tải về</a>
        <button class="btn btn-small-inline" data-action="artifact-send-open" data-task="${esc(sel.taskId)}" data-kind="${sel.kind}" data-path="${esc(sel.path ?? "")}" data-title="${esc(sel.title)}">${ico("forward")}Gửi cho nhân sự…</button>
        <button class="btn btn-small-inline" data-action="open-drawer" data-task="${esc(sel.taskId)}">Mở task</button>
      </span>
    </div>
    ${artBody(sel, false)}`;
}

const isMarkdownArtifact = (sel) => sel.kind === "guide" || sel.kind === "brief" || sel.kind === "spec" || /\.md$/i.test(sel.path || sel.title || "");
/** Markdown documents read as formatted text by default; "Xem nguyên văn" switches back to the raw characters. */
function artBody(sel, forceMd) {
  const text = sel.content ?? "Đang tải…";
  if ((forceMd || isMarkdownArtifact(sel)) && !state.artRaw && sel.content) return `<div class="art-content md">${miniMarkdown(text)}</div>`;
  return `<pre class="art-content">${esc(text)}</pre>`;
}

async function previewArtifact(id) {
  const item = state.artifacts.list.find((x) => x.id === id) ?? state.drawer.detail?.artifacts.find((x) => x.id === id);
  if (!item) return;
  state.artifacts.selected = { ...item };
  if (state.view === "artifacts") renderArtifacts();
  const q = `taskId=${encodeURIComponent(item.taskId)}&kind=${item.kind}${item.path ? `&path=${encodeURIComponent(item.path)}` : ""}`;
  const data = await fetchJsonOrError(`/api/artifacts/content?${q}`);
  // The CEO may have picked another artifact, or another project, while this one loaded.
  if (state.artifacts.selected?.id !== item.id) return;
  state.artifacts.selected.content = data.content ?? data.error;
  const prev = $("#art-preview");
  if (state.view === "artifacts" && prev) prev.innerHTML = artifactPreview();
  const dprev = $("#drawer-art-preview");
  if (dprev) dprev.innerHTML = artifactPreview();
}

// ---------- AI conversation (every call of a plan, task by task, segment by segment) ----------
let talkSeq = 0;
async function loadTalk() {
  const seq = ++talkSeq;
  const ask = async () => {
    const data = await fetchJsonOrError(`/api/conversation?plan=${encodeURIComponent(state.talk.plan ?? "")}&task=${encodeURIComponent(state.talk.thread ?? "")}`);
    if (data.error) throw new Error(data.error);
    return data;
  };
  try {
    let data = await ask();
    if (seq !== talkSeq) return; // a newer request (another plan or thread) is already on its way
    state.talk.plan = data.planId;
    // First visit, or the thread is gone: open the latest one (full text comes with a second request).
    if (!data.threads.some((t) => t.id === state.talk.thread)) {
      state.talk.thread = data.threads.at(-1)?.id ?? null;
      if (state.talk.thread) data = await ask();
      if (seq !== talkSeq) return;
    }
    state.talk.data = data;
    renderTalk();
  } catch (err) {
    if (seq !== talkSeq) return;
    const el = $("#view-talk");
    if (el && !state.talk.data) el.innerHTML = `<div class="feedback-box is-error">${esc(err.message)}</div>`;
    console.warn("loadTalk:", err);
  }
}
const refreshTalk = debounce(() => state.view === "talk" && loadTalk(), 800);

const talkRunning = (id) => (id.startsWith("plan:") ? state.plan?.id === id.slice(5) && state.plan?.status === "drafting" : findTaskSnapshot(id)?.queueState === "running");
const talkUrl = (extra) => `/api/conversation?download=1&plan=${encodeURIComponent(state.talk.plan ?? "")}${extra}`;

const talkTexts = new Map(); // text behind each "Sao chép" button, by key

/** A very long answer starts clipped with a button to see all of it, so scrolling past many turns stays light. */
function talkOutput(text) {
  const long = text.split("\n").length > 40;
  return `<pre class="out-pre${long ? " clamp-long" : ""}">${esc(text)}</pre>${long ? `<button class="btn btn-small-inline btn-ghost" data-action="talk-expand">Xem toàn bộ</button>` : ""}`;
}

function talkMessage(c, key) {
  const dur = new Date(c.endedAt).getTime() - new Date(c.startedAt).getTime();
  const who = ENGINE_LABEL[c.engine] ?? c.engine;
  talkTexts.set(`${key}:p`, c.prompt);
  talkTexts.set(`${key}:o`, c.output || "");
  const copy = (k) => `<button class="btn btn-small-inline btn-ghost" data-action="talk-copy" data-key="${esc(k)}">Sao chép</button>`;
  return `<div class="talk-msg talk-${esc(c.engine)}${c.error ? " call-err" : ""}" data-talk-key="${esc(key)}">
    <div class="talk-head"><b>${esc(who)}</b> <span class="muted small">${esc(new Date(c.startedAt).toLocaleTimeString("vi-VN"))} · ${fmtDur(dur)}</span>${c.verdict ? ` <span class="qstate ${c.verdict === "approve" ? "q-done" : "q-error"}">${esc(verdictVi(c.verdict))}</span>` : ""}</div>
    ${details(`${key}:p`, `Nội dung gửi ${esc(who)} (${fmtTok(c.prompt.length)} ký tự) ${copy(`${key}:p`)}`, `<pre class="out-pre">${esc(c.prompt)}</pre>`, "small")}
    ${c.error ? `<div class="feedback-box is-error">${esc(c.error)}</div>` : ""}
    <div class="talk-reply"><div class="panel-sub">${esc(who)} trả lời ${copy(`${key}:o`)}</div>${talkOutput(c.output || "(trống)")}</div>
  </div>`;
}

/** The "Hội thoại AI" view. Only what changed is touched: a new message is appended to the open thread, so text the CEO has selected to copy stays selected. */
function renderTalk() {
  const el = $("#view-talk");
  const d = state.talk.data;
  if (!el || !d) return;
  if (!d.planId) return void (el.innerHTML = `<div class="muted">Chưa có kế hoạch nào: hội thoại giữa các AI sẽ hiện ở đây khi Sếp bắt đầu lập kế hoạch.</div>`);
  const thread = d.threads.find((t) => t.id === state.talk.thread);
  const q = (state.talk.q ?? "").trim().toLowerCase();
  const engine = state.talk.engine ?? "all";
  const wanted = (c) => (engine === "all" || c.engine === engine) && (!q || `${c.prompt}\n${c.output}`.toLowerCase().includes(q));

  // --- toolbar and thread list: rebuilt only when their content changes ---
  const toolbar = `<label class="panel-sub">Kế hoạch <select id="talk-plan">${d.projects.map((p) => `<option value="${esc(p.id)}" ${p.id === d.planId ? "selected" : ""}>${esc(p.title)}</option>`).join("")}</select></label>
      <a class="btn btn-small" href="${talkUrl("")}">${ico("download")}Tải toàn bộ hội thoại (.md)</a>
      <label class="check small"><input type="checkbox" id="talk-follow" ${state.talk.follow ? "checked" : ""} /> Tự cuộn tới tin mới</label>
      <span class="seg" role="group" aria-label="Lọc theo AI">${["all", "claude", "gemini", "muse"].map((k) => `<button class="${engine === k ? "active" : ""}" data-action="talk-engine" data-engine="${esc(k)}">${k === "all" ? "Tất cả" : ENGINE_LABEL[k] ?? k}</button>`).join("")}</span>
      <input id="talk-search" type="search" placeholder="Tìm trong hội thoại…" aria-label="Tìm trong hội thoại" value="${esc(state.talk.q ?? "")}" />
      <button class="btn btn-small" data-action="talk-collapse">${state.talk.collapsed ? "Mở tất cả câu trả lời" : "Thu gọn tất cả câu trả lời"}</button>`;
  const list = d.threads
    .map((t) => `<button class="talk-thread${t.id === state.talk.thread ? " active" : ""}" data-action="talk-thread" data-id="${esc(t.id)}">
        <span class="talk-thread-title">${talkRunning(t.id) ? '<i class="talk-live" title="Đang chạy"></i>' : ""}${esc(t.title)}</span>
        <span class="muted small">${t.slotId ? `${esc(t.slotId)} · ` : ""}${t.calls} lượt${t.lastAt ? ` · ${esc(fmtTime(t.lastAt))}` : ""}</span>
      </button>`)
    .join("");
  if (!$(".talk-layout", el)) {
    el.innerHTML = `<div class="talk-toolbar"></div><div class="talk-layout"><aside class="talk-list"></aside><div class="talk-body"></div></div>`;
    state.talk.shown = null;
  }
  const bar = $(".talk-toolbar", el);
  // The search box is the same element across renders (a Vietnamese composition in it must not be cut off).
  const searching = document.activeElement?.id === "talk-search";
  if (state.talk.toolbarSig !== toolbar && !searching) {
    bar.innerHTML = toolbar;
    state.talk.toolbarSig = toolbar;
  }
  if (state.talk.listSig !== list) {
    const listEl = $(".talk-list", el);
    const top = listEl.scrollTop;
    listEl.innerHTML = list;
    listEl.scrollTop = top;
    state.talk.listSig = list;
  }

  // --- body ---
  const body = $(".talk-body", el);
  const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  const prev = state.talk.shown;
  const sameView = prev && prev.thread === state.talk.thread && prev.engine === engine && prev.q === q;
  const head = thread
    ? `<div class="talk-thread-head"><b>${esc(thread.title)}</b>${thread.slotId ? ` <span class="muted">${esc(thread.slotId)}</span>` : ""}${q ? ` <span class="muted small">Khớp ${thread.segments.reduce((n, sg) => n + sg.calls.filter(wanted).length, 0)}/${thread.segments.reduce((n, sg) => n + sg.calls.length, 0)} lượt</span>` : ""}
        <a class="btn btn-small" href="${talkUrl(`&task=${encodeURIComponent(thread.id)}`)}">${ico("download")}Tải task này (.md)</a></div>`
    : `<div class="muted">Chọn một mục bên trái.</div>`;
  const segHtml = (s, si) => {
    const calls = s.calls.map((c, ci) => ({ c, ci })).filter(({ c }) => wanted(c));
    if (!calls.length) return "";
    return `<section class="talk-seg" data-seg="${si}">
          <div class="talk-seg-head"><span class="talk-seg-label">${esc(s.label)}${s.round > 1 ? ` · lần ${s.round}` : ""}</span><span class="muted small">${calls.length} lượt</span>
            <a class="btn btn-small-inline btn-ghost" href="${talkUrl(`&task=${encodeURIComponent(thread.id)}&stage=${encodeURIComponent(s.stage)}&round=${s.round}`)}">${ico("download")}Tải phân đoạn</a></div>
          <div class="talk-seg-calls">${calls.map(({ c, ci }) => talkMessage(c, `talk:${thread.id}:${si}:${ci}`)).join("")}</div>
        </section>`;
  };
  const pending = () => {
    if (!thread || !talkRunning(thread.id)) return "";
    const live = state.live.get(thread.id);
    return `<div class="talk-msg talk-pending"><div class="talk-head"><i class="talk-live"></i> <b>Đang trả lời…</b></div><pre class="live out-pre" data-live="${esc(thread.id)}">${esc(live ?? "")}</pre></div>`;
  };
  if (!thread) {
    body.innerHTML = head;
    state.talk.shown = null;
  } else if (!sameView) {
    body.innerHTML = `${head}<div class="talk-segs">${thread.segments.map(segHtml).join("")}</div><div class="talk-pending-slot">${pending()}</div>`;
    state.talk.shown = { thread: thread.id, engine, q };
    body.scrollTop = state.talk.jump || state.talk.follow ? body.scrollHeight : 0;
  } else {
    // Same thread, same filters: add what is new, leave everything else exactly as it is.
    const segs = $(".talk-segs", body);
    thread.segments.forEach((s, si) => {
      const existing = segs.querySelector(`.talk-seg[data-seg="${si}"]`);
      if (!existing) {
        segs.insertAdjacentHTML("beforeend", segHtml(s, si));
        return;
      }
      const callsEl = existing.querySelector(".talk-seg-calls");
      s.calls.forEach((c, ci) => {
        const key = `talk:${thread.id}:${si}:${ci}`;
        if (wanted(c) && !callsEl.querySelector(`[data-talk-key="${CSS.escape(key)}"]`)) callsEl.insertAdjacentHTML("beforeend", talkMessage(c, key));
      });
    });
    $(".talk-pending-slot", body).innerHTML = pending();
    if (state.talk.follow && atBottom) body.scrollTop = body.scrollHeight;
  }
  state.talk.jump = false;
}
const rerenderTalk = debounce(() => state.view === "talk" && renderTalk(), 600);
