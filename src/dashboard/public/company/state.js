// Company page: shared constants, state and small helpers. Classic scripts (see index.html for the load order) share one global scope.
/* AI Agent Company dashboard: one page, patched in place from Server-Sent Events. */

const goalInput = $("#goal-input");
const fitGoalInput = () => {
  goalInput.style.height = "auto";
  goalInput.style.height = `${goalInput.scrollHeight + 2}px`;
};
goalInput.addEventListener("input", fitGoalInput);
const LIVE_CHARS = 1500;

const QUEUE_LABEL = {
  running: "Đang chạy",
  waiting_you: "Chờ bạn duyệt",
  error: "Lỗi: tạm dừng",
  rejected: "Bị từ chối",
  blocked: "Bị chặn",
  waiting_deps: "Chờ đầu vào",
  queued: "Trong hàng đợi",
  done: "Xong",
};
const ENGINE_LABEL = { claude: "Claude", gemini: "Gemini", muse: "Muse", workspace: "Thư mục dự án" };
const PLAN_STATUS = {
  drafting: "Đang lập kế hoạch",
  awaiting_approval: "Chờ bạn duyệt kế hoạch",
  approved: "Đã duyệt: đang triển khai",
  failed: "Lập kế hoạch thất bại",
  discarded: "Đã huỷ",
};
const PHASES = ["Mục tiêu", "Phân tích", "Kỹ thuật", "Kiểm thử", "Chờ duyệt", "Xuất bản"];
const STAGE_PHASE = {
  ideation: "Phân tích",
  checkpoint_idea: "Phân tích",
  architecture: "Phân tích",
  architecture_review: "Phân tích",
  implementation: "Kỹ thuật",
  verification: "Kiểm thử",
  review_gemini: "Kiểm thử",
  review_claude: "Kiểm thử",
  checkpoint_final: "Chờ duyệt",
  done: "Xuất bản",
  rejected: "Kiểm thử",
};
const PHASE_CLASS = { "Phân tích": "ph-analysis", "Kỹ thuật": "ph-build", "Kiểm thử": "ph-test", "Chờ duyệt": "ph-review", "Xuất bản": "ph-ship" };
const TRACE_LABEL = {
  assign: "Giao việc",
  reassign: "Gán lại",
  priority: "Ưu tiên",
  directive: "Chỉ thị",
  gate: "Cổng duyệt",
  revise: "Yêu cầu sửa",
  recovery: "Tự phục hồi",
  input: "Nhận đầu vào",
  note: "Ghi chú",
};

const state = {
  orgQuery: "",
  outSeen: new Set(),
  collapsedTeams: new Set(JSON.parse(localStorage.getItem("dash-collapsed-teams") || "[]")),
  slots: new Map(),
  plan: null,
  engines: null,
  telemetry: null,
  insights: null,
  control: { paused: false, directives: [], gates: {} },
  view: "org",
  filter: "all",
  showAllEdges: false,
  hoverSlot: null,
  /** Agent pinned with 🎯: unrelated cards stay dimmed until cleared. */
  focusSlot: null,
  flowTeam: "all",
  engineModal: null,
  outRaw: new Set(),
  inbox: { open: false, tab: "waiting", sig: "", sel: null, cur: 0, qv: "summary", detail: new Map() },
  /** Waiting items the CEO chose to look at later ("Bỏ qua"). */
  // "Để sau" survives a reload: the CEO set these aside on purpose.
  snoozed: new Set(JSON.parse(localStorage.getItem("dash-snoozed") || "[]")),
  tl: { group: "agent", color: "status", range: "all", statuses: new Set(["running", "review", "error", "stopped", "done"]), agents: null, collapsed: new Set(), onlyActive: true },
  tlSpans: [],
  /** slotId -> taskId chosen in that card's queue */
  selected: new Map(),
  live: new Map(),
  liveStage: new Map(),
  liveTotal: new Map(),
  /** ids of <details> the user opened, so re-renders keep them open */
  open: new Set(),
  drawer: { taskId: null, tab: "overview", detail: null, sig: "" },
  artifacts: { list: [], projects: [], project: null, selected: null, agent: "", q: "" },
  timeline: null,
  rebalance: null,
  /** Composer ("Dự án mới") open state: null = follow the plan automatically, true/false = the user's choice until the plan changes. */
  composer: { manual: null, sig: "" },
  /** Org chart: "compact" node cards or the full "detailed" cards. */
  orgDensity: localStorage.getItem("dash-org-density") === "detailed" ? "detailed" : "compact",
  /** Which tab the org view's side column shows: the plan tree or hand-offs & bottlenecks. */
  sideTab: "plan",
  /** leadId -> staff ids (see computeTeams). */
  teams: new Map(),
  /** The company's teams as the server defines them: { id, name, leadId, mission }. */
  teamsDef: [],
  /** Lesson counts per role: { pending: {slotId: n}, accepted: {slotId: n} }. */
  lessons: { pending: {}, accepted: {} },
  /** The role panel (playbook + lessons): which role, which tab, what the server sent. */
  role: { slotId: null, tab: "playbook", detail: null },
  scoreboard: null,
  sb: { filter: "all", sort: null, dir: -1 },
  artRaw: false,
  /** "Hội thoại AI": the plan shown, the thread picked, what the server sent, follow new messages. */
  talk: { collapsed: false, plan: null, thread: null, data: null, follow: true, engine: "all", q: "" },
};

// ---------- utils ----------
function findTaskSnapshot(taskId) {
  for (const slot of state.slots.values()) {
    const t = slot.tasks?.find((x) => x.id === taskId);
    if (t) return t;
  }
  return state.drawer.detail?.snapshot?.id === taskId ? state.drawer.detail.snapshot : null;
}

/** Which plan a task belongs to: tasks of different plans can share a title ("E3.S1"). */
function planTag(ref) {
  if (!ref?.planId) return "";
  return ` <span class="plan-tag" title="Kế hoạch ${esc(ref.planId)}">KH·${esc(ref.planId.slice(-4))}</span>`;
}

/** Items the CEO set aside with "Để sau": still waiting, so the count shows them next to the main number. */
function snoozedCount() {
  try {
    return inboxData().snoozed.length;
  } catch {
    return 0;
  }
}

function redAlerts(t) {
  return t && t.stage === "checkpoint_final" ? (t.alerts ?? []).filter((a) => a.level === "warn").map((a) => a.text) : [];
}

/** The feedback box next to the button that was clicked, before any other box for the same task elsewhere on the page (drawer, inbox and card can all hold one). */
function feedbackNear(btn, taskId) {
  const sel = `[data-feedback-for="${CSS.escape(taskId)}"]`;
  const scope = btn?.closest(".rv-item, .drawer-section, .card, #drawer, #inbox, #modal");
  const near = scope ? [...scope.querySelectorAll(sel)].map((x) => x.value).find((v) => v.trim()) : undefined;
  return near ?? [...document.querySelectorAll(sel)].map((x) => x.value).find((v) => v.trim()) ?? "";
}

/** The warnings gathered during this task's run: red ones block a one-click ship. */
function alertsBlock(t) {
  const alerts = t?.alerts ?? [];
  if (!alerts.length) return "";
  return alerts
    .map((a) => `<div class="feedback-box ${a.level === "warn" ? "is-error" : "alert-info"}">${a.level === "warn" ? ico("alert") : ico("info")} ${esc(a.text)}</div>`)
    .join("");
}

function shipWarningNote(t) {
  const n = redAlerts(t).length;
  return n ? `<div class="gate-note ship-warn">${ico("alert")} Có ${n} cảnh báo đỏ: bấm Duyệt sẽ phải xác nhận thêm một lần.</div>` : "";
}

/** Commands the planner gave one epic/subtask: the CEO can edit or empty them before approving (they run through /bin/sh). */
/** Only http(s) links are put in an href: a javascript: address from stored data must not become a clickable link. */
function safeUrl(u) {
  return /^https?:\/\//i.test(String(u ?? "")) ? u : "#";
}

function ownCmdsBox(plan, item) {
  const cmds = item.verifyCommands ?? [];
  if (plan.status !== "awaiting_approval") {
    return cmds.length ? `<div class="why">${ico("flask")} Lệnh kiểm tra riêng: ${cmds.map((c) => `<code>${esc(c)}</code>`).join(" → ")}</div>` : "";
  }
  return `<div class="why">${ico("flask")} Lệnh kiểm tra riêng (mỗi dòng một lệnh; để trống để bỏ):</div>
    <textarea class="feedback-input" rows="${Math.max(2, cmds.length)}" data-plan-own-cmds="${esc(plan.id)}" data-cmds-for="${esc(item.id)}">${esc(cmds.join("\n"))}</textarea>`;
}

/** Where the plan's code goes and how it's verified: editable in the plan panel, a summary in the inbox. */
function planProjectBlock(plan, editable) {
  const p = plan.project ?? { dir: "", verifyCommands: [], warnings: [] };
  const warnings = [...(p.warnings ?? []), ...(p.commandWarnings ?? [])].map((w) => `<div class="feedback-box is-error">${ico("alert")} ${esc(w)}</div>`).join("");
  const missing = !p.verifyCommands?.length ? `<div class="feedback-box is-error">${ico("alert")} Chưa có lệnh kiểm tra: không duyệt được cho tới khi điền.</div>` : "";
  if (!editable) {
    return `<div class="plan-project small"><div>${ico("folder")} <code>${esc(p.dir || "(chưa chọn)")}</code>${p.autoApprove ? ` · <span class="why">${ico("zap")} tự duyệt khi xanh</span>` : ""}${p.skipClaudeReviewWhenGreen ? ` · <span class="why">bỏ Claude review khi xanh</span>` : ""}${p.githubUrl ? ` · <a href="${esc(safeUrl(p.githubUrl))}" target="_blank" rel="noopener">GitHub</a>` : p.githubExisting ? ` · <span class="why">sẽ kết nối repo <code>${esc(p.githubExisting)}</code></span>` : p.githubRepo ? ` · <span class="why">sẽ tạo repo GitHub</span>` : ""}</div><div>${ico("flask")} ${p.verifyCommands?.length ? p.verifyCommands.map((c) => `<code>${esc(c)}</code>`).join(" → ") : "<em>chưa có lệnh</em>"}</div>${warnings}${missing}</div>`;
  }
  return `<div class="plan-project">
    <label class="panel-sub">Thư mục dự án (Muse ghi code vào đây, lệnh kiểm tra chạy ở đây)</label>
    <div class="row-inline"><input class="feedback-input" data-plan-dir="${esc(plan.id)}" value="${esc(p.dir)}" placeholder="/đường/dẫn/tuyệt/đối" />
    <button type="button" class="btn btn-small-inline" data-action="pick-folder" data-target="[data-plan-dir='${esc(plan.id)}']">Chọn thư mục…</button></div>
    <label class="panel-sub">Repo GitHub có sẵn (tuỳ chọn): owner/tên hoặc URL. Thư mục trống thì clone vào, thư mục có code thì đặt làm origin</label>
    <input class="feedback-input" data-plan-ghexisting="${esc(plan.id)}" value="${esc(p.githubExisting ?? "")}" placeholder="owner/tên" />
    <label class="panel-sub">Lệnh kiểm tra nền (mọi task đều chạy): mỗi dòng một lệnh${p.commandsByCeo ? "" : ", Claude đề xuất"}. Lệnh riêng của từng task xem trong cây việc.</label>
    <textarea class="feedback-input" rows="3" data-plan-cmds="${esc(plan.id)}" placeholder="ví dụ: swift build&#10;swift test">${esc((p.verifyCommands ?? []).join("\n"))}</textarea>
    ${warnings}${missing}${confirmBlock(plan, p)}
    <label class="panel-sub">Khi nào task sau được bắt đầu</label>
    <select class="feedback-input" data-plan-handoff="${esc(plan.id)}">
      <option value="done"${p.handoffOn === "done" ? " selected" : ""}>Chỉ sau khi tôi duyệt task trước (an toàn: nên dùng khi sửa dự án có sẵn)</option>
      <option value="checkpoint_final"${p.handoffOn === "checkpoint_final" ? " selected" : ""}>Ngay khi task trước chờ duyệt (nhanh hơn)</option>
    </select>
    <label class="check"><input type="checkbox" data-plan-autoapprove="${esc(plan.id)}"${p.autoApprove ? " checked" : ""} /> Tự duyệt task khi mọi thứ xanh (qua kiểm tra, Gemini & Claude đều duyệt, không cảnh báo đỏ): task có cảnh báo vẫn chờ bạn; dự án có git thì mỗi task là một commit, hoàn tác được</label>
    <label class="check"><input type="checkbox" data-plan-github="${esc(plan.id)}"${p.githubRepo ? " checked" : ""} /> Tạo repo GitHub riêng tư cho dự án và push mỗi task được duyệt${p.githubUrl ? `: <a href="${esc(safeUrl(p.githubUrl))}" target="_blank" rel="noopener">${esc(p.githubUrl)}</a>` : ""}</label>
    <label class="check"><input type="checkbox" data-plan-skipreview="${esc(plan.id)}"${p.skipClaudeReviewWhenGreen ? " checked" : ""} /> Bỏ Claude review khi Gemini đã duyệt và không có cảnh báo đỏ (task nghiệm thu và yêu cầu sửa của bạn luôn qua Claude)</label>
    <div class="row-inline"><button class="btn btn-small-inline" data-action="plan-project-save" data-plan="${esc(plan.id)}">Lưu thư mục & lệnh</button></div>
  </div>`;
}

/** Inputs only the CEO can supply and a dirty git tree: approval stops on both until fixed, or confirmed on purpose. */
function confirmBlock(plan, p) {
  const inputs = plan.requiredInputs ?? [];
  const dirty = (p.warnings ?? []).some((w) => w.includes("git của thư mục"));
  const list = inputs.length
    ? `<div class="feedback-box">${ico("alert")} Kế hoạch cần bạn cung cấp (kiểm tra thật trên đĩa khi bấm Duyệt):<ul>${inputs.map((r) => `<li><code>${esc(r.path)}</code>${r.reason ? ` — ${esc(r.reason)}` : ""}</li>`).join("")}</ul></div>
       <label class="check"><input type="checkbox" data-plan-allow-inputs="${esc(plan.id)}" /> Vẫn duyệt dù còn thiếu các đầu vào trên (AI có thể phải tự đoán)</label>`
    : "";
  const gitBox = dirty ? `<label class="check"><input type="checkbox" data-plan-allow-dirty="${esc(plan.id)}" /> Vẫn duyệt dù git đang có file sửa dở (không khuyến nghị: commit hoặc dọn trước)</label>` : "";
  return list + gitBox;
}

function planProjectInputs(planId) {
  // The inbox can show the same editable block as the plan panel: read the one the CEO is looking at.
  const root = state.inbox.open && $(`#inbox [data-plan-dir="${CSS.escape(planId)}"]`) ? $("#inbox") : document;
  const q = (sel) => root.querySelector(sel);
  const dir = q(`[data-plan-dir="${CSS.escape(planId)}"]`);
  const cmds = q(`[data-plan-cmds="${CSS.escape(planId)}"]`);
  const out = {};
  if (dir) out.projectDir = dir.value.trim();
  if (cmds) out.verifyCommands = cmds.value;
  const own = document.querySelectorAll(`[data-plan-own-cmds="${CSS.escape(planId)}"]`);
  if (own.length) out.taskCommands = Object.fromEntries([...own].map((el) => [el.dataset.cmdsFor, el.value]));
  const handoff = q(`[data-plan-handoff="${CSS.escape(planId)}"]`);
  if (handoff) out.handoffOn = handoff.value;
  const auto = q(`[data-plan-autoapprove="${CSS.escape(planId)}"]`);
  if (auto) out.autoApprove = auto.checked;
  const skip = q(`[data-plan-skipreview="${CSS.escape(planId)}"]`);
  if (skip) out.skipClaudeReviewWhenGreen = skip.checked;
  const ghBox = q(`[data-plan-github="${CSS.escape(planId)}"]`);
  if (ghBox) out.githubRepo = ghBox.checked;
  const ghExisting = q(`[data-plan-ghexisting="${CSS.escape(planId)}"]`);
  if (ghExisting) out.githubExisting = ghExisting.value.trim();
  const allowInputs = q(`[data-plan-allow-inputs="${CSS.escape(planId)}"]`);
  if (allowInputs?.checked) out.allowMissingInputs = true;
  const allowDirty = q(`[data-plan-allow-dirty="${CSS.escape(planId)}"]`);
  if (allowDirty?.checked) out.allowDirtyTree = true;
  return out;
}

function details(id, summary, inner, cls = "") {
  return `<details class="${cls}" data-open-id="${esc(id)}"${state.open.has(id) ? " open" : ""}><summary>${summary}</summary>${inner}</details>`;
}
const slotName = (id) => state.slots.get(id)?.name.replace(/^AI /, "") ?? id;
const ownerChip = (id, lead = false) => `<span class="owner${lead ? " lead" : ""}" data-hover-slot="${esc(id)}">${esc(id)} ${esc(slotName(id))}</span>`;

// ---------- live text ----------
function liveText(id, stage, serverTail, serverTotal) {
  if (state.liveStage.get(id) !== stage) {
    state.live.set(id, serverTail || "");
    state.liveStage.set(id, stage);
    state.liveTotal.set(id, serverTotal || 0);
  }
  return state.live.get(id);
}
function appendLive(id, stage, start, text) {
  if (state.liveStage.get(id) !== stage) {
    state.live.set(id, "");
    state.liveStage.set(id, stage);
    state.liveTotal.set(id, start);
  }
  const known = state.liveTotal.get(id) ?? 0;
  const fresh = known > start ? text.slice(known - start) : text;
  if (!fresh) return state.live.get(id);
  const next = ((state.live.get(id) ?? "") + fresh).slice(-LIVE_CHARS);
  state.live.set(id, next);
  state.liveTotal.set(id, Math.max(known, start + text.length));
  return next;
}
