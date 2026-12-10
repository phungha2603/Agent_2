// Company page: delegated click/keyboard handling for every data-action.
// ---------- event handling ----------
document.addEventListener("toggle", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLDetailsElement) || !el.dataset.openId) return;
  if (el.open) state.open.add(el.dataset.openId);
  else state.open.delete(el.dataset.openId);
}, true);

const INTERACTIVE = "input, textarea, select, summary, details, a, label";
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  if (e.target.closest(INTERACTIVE) && !e.target.closest("button[data-action]") && btn.dataset.action === "open-drawer") return;
  if (e.target.closest(INTERACTIVE) && btn.dataset.action === "select") return;
  const ds = btn.dataset;
  const action = ds.action;
  // local, no network
  switch (action) {
    case "select":
      if (e.target.closest("button.mini")) break;
      state.selected.set(ds.slot, ds.task);
      updateCard(state.slots.get(ds.slot));
      return;
    case "open-drawer":
      e.stopPropagation();
      return openDrawer(ds.task);
    case "drawer-close":
      return closeDrawer();
    case "drawer-refresh":
      return loadDrawer();
    case "drawer-tab":
      state.drawer.tab = ds.tab;
      return renderDrawer();
    case "view":
      return setView(ds.view);
    case "focus":
      return setFocus(state.focusSlot === ds.slot ? null : ds.slot);
    case "focus-clear":
      return setFocus(null);
    case "engine-open":
      state.engineModal = ds.engine;
      return renderEngineModal();
    case "out-copy": {
      const text = drawerBlockText(ds.key);
      e.preventDefault();
      if (text) navigator.clipboard?.writeText(text).then(() => toast("Đã sao chép."), () => toast("Không sao chép được."));
      return;
    }
    case "out-raw":
      e.preventDefault();
      if (state.outRaw.has(ds.key)) state.outRaw.delete(ds.key);
      else state.outRaw.add(ds.key);
      return renderDrawer();
    case "inbox-select":
      state.inbox.sel = ds.key;
      state.inbox.sig = "";
      return renderInbox();
    case "qv-tab":
      state.inbox.qv = ds.tab;
      state.inbox.sig = "";
      return renderInbox();
    case "approve-all":
      return approveAll(btn);
    case "models-open":
      return openModelsModal();
    case "telemetry-toggle": {
      const open = $("#telemetry").classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "Thu gọn" : "Chi tiết";
      return;
    }
    case "flow-team":
      state.flowTeam = ds.team;
      return renderFlowView();
    case "tl-only-active":
      state.tl.onlyActive = !state.tl.onlyActive;
      return renderTimeline();
    case "sb-filter":
      state.sb.filter = ds.value;
      return renderRolesView();
    case "sb-sort":
      if (state.sb.sort === ds.key) state.sb.dir = -state.sb.dir;
      else (state.sb.sort = ds.key), (state.sb.dir = -1);
      return renderRolesView();
    case "art-copy": {
      const text = state.artifacts.selected?.content;
      if (text) navigator.clipboard?.writeText(text).then(() => toast("Đã sao chép."), () => toast("Không sao chép được."));
      return;
    }
    case "art-raw":
      state.artRaw = !state.artRaw;
      return renderArtifacts();
    case "talk-collapse":
      state.talk.collapsed = !state.talk.collapsed;
      $("#view-talk").classList.toggle("talk-collapsed", state.talk.collapsed);
      btn.textContent = state.talk.collapsed ? "Mở tất cả câu trả lời" : "Thu gọn tất cả câu trả lời";
      return;
    case "talk-expand":
      btn.previousElementSibling?.classList.toggle("clamp-long");
      btn.textContent = btn.previousElementSibling?.classList.contains("clamp-long") ? "Xem toàn bộ" : "Thu gọn";
      return;
    case "inbox-open":
      if (ds.sel) state.inbox.sel = ds.sel;
      state.inbox.open = true;
      state.inbox.tab = ds.tab;
      state.inbox.sig = "";
      return renderInbox();
    case "inbox-tab":
      state.inbox.tab = ds.tab;
      state.inbox.sig = "";
      return renderInbox();
    case "inbox-close":
      state.inbox.open = false;
      return renderInbox();
    case "snooze":
    case "unsnooze":
      if (action === "snooze") state.snoozed.add(ds.task);
      else state.snoozed.delete(ds.task);
      saveSnoozed();
      state.inbox.sig = "";
      renderInbox();
      return renderReviewBadges();
    case "goto-panel":
      state.inbox.open = false;
      renderInbox();
      if (state.view !== "org") setView("org");
      state.sideTab = ds.target === "plan-panel" ? "plan" : "flow";
      renderSideTabs();
      return $(`#${ds.target}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    case "tl-group":
      state.tl.group = ds.value;
      return renderTimeline();
    case "tl-color":
      state.tl.color = ds.value;
      return renderTimeline();
    case "tl-range":
      state.tl.range = ds.value === "all" ? "all" : Number(ds.value);
      return renderTimeline();
    case "tl-status": {
      const set = state.tl.statuses;
      if (set.has(ds.value) && set.size > 1) set.delete(ds.value);
      else set.add(ds.value);
      return renderTimeline();
    }
    case "tl-agent": {
      // First click isolates one agent; later clicks add/remove.
      if (!state.tl.agents) state.tl.agents = new Set([ds.slot]);
      else if (state.tl.agents.has(ds.slot)) state.tl.agents.delete(ds.slot);
      else state.tl.agents.add(ds.slot);
      if (!state.tl.agents.size) state.tl.agents = null;
      return renderTimeline();
    }
    case "tl-agents-all":
      state.tl.agents = null;
      return renderTimeline();
    case "tl-lane": {
      const tier = Number(ds.tier);
      if (state.tl.collapsed.has(tier)) state.tl.collapsed.delete(tier);
      else state.tl.collapsed.add(tier);
      return renderTimeline();
    }
    case "side-toggle":
      localStorage.setItem("dash-org-side", sideCollapsed() ? "open" : "collapsed");
      return applyOrgSide();
    case "team-toggle": {
      if (state.collapsedTeams.has(ds.team)) state.collapsedTeams.delete(ds.team);
      else state.collapsedTeams.add(ds.team);
      localStorage.setItem("dash-collapsed-teams", JSON.stringify([...state.collapsedTeams]));
      const collapsed = state.collapsedTeams.has(ds.team);
      const teamEl = $(`#org .team[data-team="${CSS.escape(ds.team)}"]`);
      if (teamEl) {
        teamEl.classList.toggle("collapsed", collapsed);
        const count = $$(".team-members .card", teamEl).length;
        const toggle = $(".team-toggle", teamEl);
        toggle.setAttribute("aria-expanded", String(!collapsed));
        toggle.innerHTML = `${ico(collapsed ? "chev-down" : "chev-up")}${esc(state.slots.get(ds.team)?.teamName ?? "")}${collapsed ? ` <span class="muted">(${count} nhân sự)</span>` : ""}`;
        scheduleEdges();
      } else renderOrg();
      return;
    }
    case "filter":
      state.filter = ds.filter;
      state.tl.statuses = new Set(FILTER_STATUSES[ds.filter] ?? FILTER_STATUSES.all);
      if (state.view === "timeline") renderTimeline();
      $$(".filter[data-filter]").forEach((b) => b.classList.toggle("active", b.dataset.filter === ds.filter));
      for (const slot of state.slots.values()) applyFilter($(`#org .card[data-slot="${esc(slot.id)}"]`), slot);
      if (state.view === "flow") renderFlowView();
      return;
    case "toggle-edges":
      state.showAllEdges = !state.showAllEdges;
      btn.classList.toggle("active", state.showAllEdges);
      btn.setAttribute("aria-pressed", String(state.showAllEdges));
      btn.innerHTML = `${ico("arrows")}Đường nối: <b>${state.showAllEdges ? "Bật" : "Tắt"}</b>`;
      if (state.view !== "org") setView("org");
      return drawEdges();
    case "steer-open":
      return steerModal(ds.slot);
    case "artifact-send-open":
      return sendModal(ds);
    case "artifact-preview":
      return previewArtifact(ds.id);
    case "project-select":
      state.artifacts.project = ds.id;
      state.artifacts.selected = null;
      return renderArtifacts();
    case "project-guide":
      return previewGuide(ds.id);
    case "modal-close":
      return closeModal();
    case "confirm-yes": {
      const done = modalResolve;
      modalResolve = null;
      closeModal();
      return done?.(true);
    }
    case "expand":
      e.stopPropagation();
      if (state.open.has(ds.key)) state.open.delete(ds.key);
      else state.open.add(ds.key);
      if (ds.key.startsWith("goal:")) return renderPlanPanel();
      renderCompanyDirectives();
      for (const slot of state.slots.values()) updateCard(slot);
      return scheduleEdges();
    case "composer-open":
      state.composer.manual = true;
      renderComposer();
      return goalInput.focus();
    case "role-open":
      e.stopPropagation();
      return openRole(ds.slot, ds.tab);
    case "role-close":
      return closeRole();
    case "role-tab":
      state.role.tab = ds.tab;
      return renderRoleDrawer();
    case "org-density":
      state.orgDensity = ds.value;
      localStorage.setItem("dash-org-density", ds.value);
      applyOrgDensity();
      return scheduleEdges();
    case "talk-engine":
      state.talk.engine = ds.engine;
      return renderTalk();
    case "talk-copy": {
      e.stopPropagation();
      e.preventDefault(); // inside a <summary>: copying must not also fold the block
      const text = talkTexts.get(ds.key) ?? "";
      return void navigator.clipboard.writeText(text).then(() => toast("Đã sao chép."), () => toast("Không sao chép được."));
    }
    case "talk-thread":
      state.talk.thread = ds.id;
      state.talk.jump = true;
      return loadTalk();
    case "side-tab":
      state.sideTab = ds.tab;
      return renderSideTabs();
    case "banner-dismiss":
      localStorage.setItem("dash-banner-dismissed", ds.plan);
      return renderDoneBanner();
    case "agy-choice":
      if (btn.disabled) return;
      btn.disabled = true;
      return void post("/api/agy-quota/decision", { choice: ds.choice })
        .then((r) => {
          if (!r) return loadAgyQuota();
          state.agyQuota = r;
          renderAgyBanner();
          toast(`Các bước của agy: ${AGY_CHOICE_LABEL[ds.choice]}.`);
        })
        .finally(() => {
          btn.disabled = false;
        });
  }
  btn.disabled = true;
  try {
    if (action === "run") {
      const goal = goalInput.value.trim();
      const failed = state.slots.get(ds.slot)?.tasks.filter((t) => t.queueState === "error").length ?? 0;
      if (!goal && !failed) {
        state.composer.manual = true;
        renderComposer();
        goalInput.focus();
        toast(`Gõ việc cần giao cho ${ds.slot} vào ô mục tiêu rồi bấm lại "Chạy riêng khung này".`);
        return;
      }
      if (await post(`/api/slots/${ds.slot}/run`, { goal })) {
        if (goal) {
          goalInput.value = "";
          fitGoalInput();
        }
        toast(goal ? `Đã giao task mới cho ${ds.slot}.` : `Đã cho ${failed} task lỗi của ${ds.slot} chạy lại.`);
      }
    }
    if (action === "approve" || action === "reject" || action === "revise") {
      const fb = feedbackNear(btn, ds.task);
      if (action === "revise" && !fb.trim()) {
        toast("Ghi rõ cần sửa gì vào ô phản hồi trước khi bấm Yêu cầu sửa.");
        return;
      }
      const warns = action === "approve" ? redAlerts(findTaskSnapshot(ds.task)) : [];
      if (warns.length) {
        // An in-page confirmation (not the browser's confirm()), listing every red warning.
        openModal(`
          <div class="modal-title">${ico("alert")}Kết quả có ${warns.length} cảnh báo đỏ</div>
          <ul class="ship-warn-list">${warns.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
          <div class="muted small">Duyệt nghĩa là ship kết quả này dù có các cảnh báo trên.</div>
          <div class="decision-row"><button class="btn btn-approve" data-action="approve-confirmed" data-task="${esc(ds.task)}">Vẫn duyệt</button><button class="btn btn-ghost" data-action="modal-close">Huỷ</button></div>`);
        return;
      }
      if (await post(`/api/tasks/${encodeURIComponent(ds.task)}/decision`, { action, feedback: fb })) refreshDrawer();
    }
    if (action === "approve-confirmed") {
      const fb = feedbackNear(btn, ds.task);
      if (await post(`/api/tasks/${encodeURIComponent(ds.task)}/decision`, { action: "approve", feedback: fb, confirmWarnings: true })) {
        closeModal();
        refreshDrawer();
      }
    }
    if (action === "retry") (await post(`/api/tasks/${encodeURIComponent(ds.task)}/retry`)) && refreshDrawer();
    if (action === "prioritize") (await post(`/api/tasks/${encodeURIComponent(ds.task)}/move`, { toSlot: ds.slot, position: "top" })) && toast("Đã đưa lên đầu hàng đợi.");
    if (action === "move") {
      const to = $("#drawer-move-to")?.value;
      if (await post(`/api/tasks/${encodeURIComponent(ds.task)}/move`, { toSlot: to })) {
        toast(`Đã gán lại cho ${to}.`);
        refreshDrawer();
      }
    }
    if (action === "gate") await post(`/api/slots/${ds.slot}/gate`, { enabled: ds.enabled === "1" });
    if (action === "directive-remove") (await post(`/api/steer/${encodeURIComponent(ds.id)}/remove`)) && refreshDrawer();
    if (action === "steer-submit") {
      const text = $("#modal-steer").value;
      if (await post("/api/steer", { slotId: ds.slot, text, redo: $("#modal-redo").checked })) {
        closeModal();
        toast(`Đã gửi chỉ thị cho ${ds.slot}.`);
      }
    }
    if (action === "steer-drawer") {
      const text = $("#drawer-steer").value;
      if (await post("/api/steer", { slotId: ds.slot, text, redo: $("#drawer-redo").checked })) {
        $("#drawer-steer").value = "";
        toast(`Đã gửi chỉ thị cho ${ds.slot}.`);
        refreshDrawer();
      }
    }
    if (action === "send-submit") {
      const res = await post("/api/artifacts/send", { taskId: ds.task, kind: ds.kind, path: ds.path || undefined, toSlot: $("#modal-to").value, note: $("#modal-note").value });
      if (res) {
        closeModal();
        toast(res.created ? `Đã tạo task mới cho ${$("#modal-to")?.value ?? "người nhận"} với sản phẩm này làm đầu vào.` : "Đã đính kèm vào task hiện tại của người nhận.");
      }
    }
    if (action === "plan-approve" || action === "plan-reject") {
      const fb = [...document.querySelectorAll(`[data-plan-feedback="${CSS.escape(ds.plan)}"]`)].map((x) => x.value).find((v) => v.trim()) ?? "";
      await post(`/api/plan/${encodeURIComponent(ds.plan)}/decision`, { approved: action === "plan-approve", feedback: fb, ...planProjectInputs(ds.plan) });
    }
    if (action === "plan-project-save") {
      if (await post(`/api/plan/${encodeURIComponent(ds.plan)}/project`, planProjectInputs(ds.plan))) toast("Đã lưu thư mục & lệnh kiểm tra.");
    }
    if (action === "plan-retry") await post(`/api/plan/${encodeURIComponent(ds.plan)}/retry`);
    if (action === "plan-budget") {
      const input = document.querySelector(`[data-plan-budget="${CSS.escape(ds.plan)}"]`);
      if (await post(`/api/plan/${encodeURIComponent(ds.plan)}/budget`, { limit: Number(input?.value) })) toast("Đã nâng hạn mức lượt gọi AI của Goal.");
    }
    if (action === "rebalance") {
      if (await post("/api/rebalance")) {
        toast("Sếp đang xem tải của từng người: đề xuất sẽ hiện ở tab Bàn giao & nghẽn bên phải.");
        if (state.view !== "org") setView("org");
        state.sideTab = "flow";
        renderSideTabs();
      }
    }
    if (action === "rebalance-apply") {
      const indexes = $$("#rebalance-box [data-rb-idx]").filter((c) => c.checked).map((c) => Number(c.dataset.rbIdx));
      if (!indexes.length) return toast("Chưa chọn đề xuất nào.");
      const res = await post(`/api/rebalance/${encodeURIComponent(ds.id)}/apply`, { indexes });
      if (res) toast(`Đã áp dụng ${res.applied} đề xuất${res.skipped ? `, bỏ qua ${res.skipped} (xem ghi chú)` : ""}.`);
    }
    if (action === "rebalance-dismiss") await post("/api/rebalance/dismiss");
    if (action === "lesson-accept" || action === "lesson-dismiss" || action === "lesson-remove") {
      const text = $(`[data-lesson-text="${CSS.escape(ds.id)}"]`)?.value;
      if (await post(`/api/lessons/${encodeURIComponent(ds.id)}/${action.slice(7)}`, { text })) {
        toast(action === "lesson-accept" ? "Đã duyệt bài học: áp dụng cho các task sau của vị trí này." : action === "lesson-dismiss" ? "Đã bỏ qua đề xuất." : "Đã xoá bài học.");
      }
    }
    if (action === "lesson-add") {
      const input = $("#lesson-new");
      if (await post(`/api/roles/${encodeURIComponent(ds.slot)}/lessons`, { text: input?.value ?? "" })) {
        if (input) input.value = "";
        toast("Đã thêm bài học.");
      }
    }
    if (action === "promote") (await post(`/api/engines/${encodeURIComponent(ds.engine)}/promote`, { id: ds.id })) && toast("Đã đưa lượt này lên đầu hàng đợi.");
  } finally {
    btn.disabled = false;
  }
});

// Clicking anywhere on a card (outside its controls) opens the current task.
$("#org").addEventListener("click", (e) => {
  if (e.target.closest("[data-action], " + INTERACTIVE + ", .queue, pre.live")) return;
  const card = e.target.closest(".card");
  if (!card) return;
  const slot = state.slots.get(card.dataset.slot);
  const t = slot && selectedTask(slot);
  if (t) openDrawer(t.id);
});

// Hover a card (or any AG-xx reference) to highlight who it takes input from and hands output to.
document.addEventListener("mouseover", (e) => {
  const el = e.target.closest("[data-hover-slot], #org .card");
  const id = el ? el.dataset.hoverSlot || el.dataset.slot : null;
  if (id === state.hoverSlot) return;
  state.hoverSlot = id;
  if (state.view === "org") scheduleEdges();
});

// Drag a queued task onto another card to reassign it.
document.addEventListener("dragstart", (e) => {
  const row = e.target.closest("[data-drag-task]");
  if (!row) return;
  e.dataTransfer.setData("text/task", row.dataset.dragTask);
  e.dataTransfer.effectAllowed = "move";
  document.body.classList.add("dragging");
});
document.addEventListener("dragend", () => {
  document.body.classList.remove("dragging");
  $$(".card.drop-target").forEach((c) => c.classList.remove("drop-target"));
});
document.addEventListener("dragover", (e) => {
  const card = e.target.closest("#org .card");
  if (!card || !e.dataTransfer.types.includes("text/task")) return;
  e.preventDefault();
  $$(".card.drop-target").forEach((c) => c !== card && c.classList.remove("drop-target"));
  card.classList.add("drop-target");
});
document.addEventListener("drop", async (e) => {
  const card = e.target.closest("#org .card");
  const taskId = e.dataTransfer.getData("text/task");
  if (!card || !taskId) return;
  e.preventDefault();
  card.classList.remove("drop-target");
  if (state.slots.get(card.dataset.slot)?.tasks?.some((x) => x.id === taskId)) return; // dropped on the card it already sits in
  if (await post(`/api/tasks/${encodeURIComponent(taskId)}/move`, { toSlot: card.dataset.slot })) toast(`Đã gán lại cho ${card.dataset.slot}.`);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#modal").hidden) closeModal();
  else if (!$("#role-drawer").hidden) closeRole();
  else if (!$("#drawer").hidden) closeDrawer();
  else if (state.inbox.open) {
    state.inbox.open = false;
    renderInbox();
  } else if (state.focusSlot) setFocus(null);
});
$("#drawer-backdrop").addEventListener("click", closeDrawer);
$("#role-backdrop").addEventListener("click", () => closeRole());
$("#inbox-backdrop").addEventListener("click", () => {
  state.inbox.open = false;
  renderInbox();
});
$("#modal-backdrop").addEventListener("click", closeModal);

document.addEventListener("input", (e) => {
  if (e.target.id === "talk-search" && !e.isComposing) {
    state.talk.q = e.target.value;
    renderTalk();
  }
  if (e.target.id === "org-search" && !e.isComposing) {
    state.orgQuery = e.target.value;
    for (const slot of state.slots.values()) {
      const card = $(`#org .card[data-slot="${esc(slot.id)}"]`);
      if (card) applyFilter(card, slot);
    }
  }
  if (e.target.matches?.("[data-plan-own-cmds]")) e.target.dataset.dirty = "1";
  if (e.target.id === "art-search") {
    state.artifacts.q = e.target.value;
    if (!e.isComposing) renderArtifacts(); // mid-composition the text is provisional; compositionend filters
  }
});
document.addEventListener("compositionend", (e) => {
  if (e.target.id === "talk-search") e.target.dispatchEvent(new Event("input", { bubbles: true }));
  if (e.target.id === "org-search") e.target.dispatchEvent(new Event("input", { bubbles: true }));
  if (e.target.id === "art-search") {
    state.artifacts.q = e.target.value;
    renderArtifacts();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "art-agent") {
    state.artifacts.agent = e.target.value;
    renderArtifacts();
  }
  if (e.target.id === "talk-plan") {
    state.talk.plan = e.target.value;
    state.talk.thread = null;
    loadTalk();
  }
  if (e.target.id === "talk-follow") state.talk.follow = e.target.checked;
});

// The native folder dialog opens on the machine running the dashboard (macOS), so it works only when the CEO sits at it.
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.('[data-action="pick-folder"]');
  if (!btn) return;
  guarded(btn, async () => {
    const r = await post("/api/pick-folder", {});
    const input = document.querySelector(btn.dataset.target);
    if (r?.path && input) input.value = r.path;
  });
});

$("#run-all-btn").addEventListener("click", (e) => guarded(e.currentTarget, runAll));
async function runAll() {
  const goal = goalInput.value.trim();
  if (!goal) return toast("Nhập mục tiêu chung cho cả công ty trước đã.");
  const projectDir = $("#project-dir-input").value.trim();
  if (!projectDir && !state.projectsRoot) return toast("Nhập thư mục dự án (đường dẫn tuyệt đối): nơi code của mục tiêu này được ghi và kiểm tra.");
  const autoApprove = $("#opt-autoapprove").checked;
  const skipClaudeReviewWhenGreen = $("#opt-skipreview").checked;
  const githubRepo = $("#opt-github").checked && !$("#opt-github").disabled;
  const githubExisting = $("#github-existing-input").value.trim();
  if (await post("/api/run-all", { goal, projectDir, autoApprove, skipClaudeReviewWhenGreen, githubRepo, githubExisting })) {
    // Left in the box, the goal would become a new task at the next "Chạy riêng khung này".
    goalInput.value = "";
    $("#github-existing-input").value = "";
    fitGoalInput();
    toast("Đã giao mục tiêu cho Sếp: đang lập cây công việc.");
  }
}
$("#composer-toggle").addEventListener("click", () => {
  const open = !$("#composer").classList.contains("collapsed");
  state.composer.manual = !open;
  renderComposer();
  if (!open) goalInput.focus();
});
$("#theme-btn").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
setTheme(document.documentElement.dataset.theme || "dark");
/** Runs `fn` with the button disabled until it settles, so a double click cannot send the command twice. */
async function guarded(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    btn.disabled = false;
  }
}
$("#pause-btn").addEventListener("click", (e) =>
  guarded(e.currentTarget, () => post(state.control.paused ? "/api/control/resume" : "/api/control/pause")),
);
$("#stop-btn").addEventListener("click", (e) =>
  guarded(e.currentTarget, async () => {
    const yes = await confirmDialog({
      title: "Dừng mọi lượt AI?",
      body: `<div class="muted small">Dừng huỷ ngay mọi lượt AI đang chạy; bước đó chạy lại từ đầu khi bấm Tiếp tục.</div>${impactSummary()}`,
      confirmLabel: "Dừng",
      danger: true,
    });
    if (yes && (await post("/api/control/stop"))) toast("Đã dừng. Bấm Tiếp tục để chạy tiếp.");
  }),
);
$("#reset-btn").addEventListener("click", (e) =>
  guarded(e.currentTarget, async () => {
    const yes = await confirmDialog({
      title: "Đặt lại công ty?",
      body: `<div class="muted small">Bỏ gán toàn bộ task khỏi 16 vị trí, xoá chỉ thị và huỷ kế hoạch đang chờ (không xoá dữ liệu task). Task đang chạy dừng sau bước hiện tại.</div>${impactSummary()}`,
      confirmLabel: "Đặt lại",
      danger: true,
    });
    if (yes && (await post("/api/reset"))) {
      // The old run's live text and open/selected state belong to tasks that no longer sit in any slot.
      state.live.clear();
      state.liveStage.clear();
      state.liveTotal.clear();
      state.open.clear();
      state.selected.clear();
    }
  }),
);
function approveAll(btn) {
  return guarded(btn, async () => {
    const n = btn.dataset.count;
    const yes = await confirmDialog({
      title: `Duyệt cùng lúc ${n} task?`,
      body: `<div class="muted small">Task ở checkpoint cuối sẽ được ship (done). Hãy chắc là bạn đã xem kết quả của chúng. Task có cảnh báo đỏ không được duyệt hàng loạt.</div>${impactSummary()}`,
      confirmLabel: `Duyệt ${n} task`,
    });
    if (!yes) return;
    const res = await post("/api/approve-all", { excludeIds: [...state.snoozed] });
    if (!res) return;
    const left = Number(n) - res.approved;
    toast(`Đã duyệt ${res.approved} task${left > 0 ? `; còn ${left} task có cảnh báo đỏ, cần bạn xem và duyệt riêng` : ""}.`);
  });
}
function setSteerOpen(open) {
  $("#steer-form").hidden = !open;
  $("#steer-open-btn").setAttribute("aria-expanded", String(open));
  if (open) $("#company-steer").focus();
}
$("#steer-open-btn").addEventListener("click", () => setSteerOpen($("#steer-form").hidden));
$("#company-steer-btn").addEventListener("click", (e) =>
  guarded(e.currentTarget, async () => {
    const input = $("#company-steer");
    if (await post("/api/steer", { slotId: null, text: input.value, redo: $("#company-redo").checked })) {
      input.value = "";
      setSteerOpen(false);
      toast("Đã gửi chỉ thị cho cả đội.");
    }
  }),
);
$("#company-steer").addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && $("#company-steer-btn").click());

function setView(view) {
  state.view = view;
  $$(".tab[data-view]").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
    b.setAttribute("aria-selected", String(b.dataset.view === view));
  });
  for (const v of ["org", "flow", "timeline", "roles", "artifacts", "talk"]) $(`#view-${v}`).hidden = v !== view;
  // The timeline has its own status chips; a second filter row above it would contradict them.
  $("#filters").classList.toggle("hidden-filters", view === "artifacts" || view === "roles" || view === "talk" || view === "timeline");
  // The company-wide directive bar only matters where the CEO steers work: the org chart and the flow board.
  $("#steer-bar").hidden = view !== "org" && view !== "flow";
  $("#g-tip").hidden = true;
  if (view === "org") scheduleEdges();
  if (view === "flow") renderFlowView();
  if (view === "timeline") loadTimeline();
  if (view === "artifacts") loadArtifacts();
  if (view === "roles") loadScoreboard();
  if (view === "talk") (state.talk.jump = true), loadTalk();
  scheduleA11y();
}
