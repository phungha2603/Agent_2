// Company page: SVG lines between cards (reporting tree and hand-offs).
// ---------- edges (dependency / handoff arrows) ----------
function slotEdges() {
  const edges = [];
  for (const slot of state.slots.values()) {
    const seen = new Map();
    for (const t of slot.tasks) {
      const running = t.queueState === "running";
      for (const i of t.inputsFrom) {
        if (i.slotId === slot.id) continue;
        const prev = seen.get(i.slotId);
        // Lights up (regardless of the hover/toggle filters below) while a
        // task that actually took this input is running right now: a
        // visible trace of where the live flow is, not just the static map.
        const active = Boolean(prev?.active) || (running && i.handedOff);
        seen.set(i.slotId, { from: i.slotId, to: slot.id, kind: prev?.kind === "pending" || !i.handedOff ? "pending" : "done", active });
      }
    }
    edges.push(...seen.values());
    const assignedRunning = slot.tasks.some((t) => t.assignedBy?.startsWith("AG-01") && t.queueState === "running");
    if (slot.tasks.some((t) => t.assignedBy?.startsWith("AG-01")) && !slot.isBoss) edges.push({ from: "AG-01", to: slot.id, kind: "assign", active: assignedRunning });
  }
  return edges;
}

const scheduleEdges = debounce(drawEdges, 60);
function drawEdges() {
  const svg = $("#edges");
  const org = $("#org");
  if (!svg || state.view !== "org") return;
  const box = org.getBoundingClientRect();
  // The reporting tree lives in its own svg under the cards (z-index 0); only hand-offs are drawn over them.
  let treeSvg = $("#edges-tree");
  if (!treeSvg) {
    treeSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    treeSvg.id = "edges-tree";
    treeSvg.setAttribute("class", "edges edges-tree");
    treeSvg.setAttribute("aria-hidden", "true");
    org.insertBefore(treeSvg, org.firstChild);
  }
  // A wide row (or a column scrolled sideways) is wider than the box: draw to the content width, not the visible one.
  const width = Math.max(box.width, org.scrollWidth);
  for (const s of [svg, treeSvg]) {
    s.setAttribute("width", width);
    s.setAttribute("height", org.scrollHeight);
    s.setAttribute("viewBox", `0 0 ${width} ${org.scrollHeight}`);
  }
  $$("path.edge, text.edge-label, circle.edge-dot", svg).forEach((p) => p.remove());
  $$("path.tree-line", treeSvg).forEach((p) => p.remove());
  $$(".card.related-in, .card.related-out, .card.related-self", org).forEach((c) => c.classList.remove("related-in", "related-out", "related-self"));
  const focus = state.hoverSlot ?? state.focusSlot;
  org.classList.toggle("focusing", Boolean(focus));
  $$(".card.pinned", org).forEach((c) => c.classList.remove("pinned"));
  if (state.focusSlot) $(`#org .card[data-slot="${esc(state.focusSlot)}"]`)?.classList.add("pinned");
  const all = slotEdges();
  const shown = all.filter((e) => e.active || (focus ? e.from === focus || e.to === focus : state.showAllEdges && e.kind !== "assign"));
  if (focus) {
    $(`#org .card[data-slot="${esc(focus)}"]`)?.classList.add("related-self");
    for (const e of shown) {
      if (e.to === focus) $(`#org .card[data-slot="${esc(e.from)}"]`)?.classList.add("related-in");
      if (e.from === focus) $(`#org .card[data-slot="${esc(e.to)}"]`)?.classList.add("related-out");
    }
  }
  const rect = (id) => {
    const el = $(`#org .card[data-slot="${esc(id)}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
  };
  const NS = "http://www.w3.org/2000/svg";
  const addPath = (d, cls) => {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", cls);
    (cls.startsWith("tree-line") ? treeSvg : svg).appendChild(path);
    return path;
  };
  // reporting lines: boss → each lead (elbow), lead → members (a spine in the team's left gutter)
  const bossEl = $("#row-1 .card");
  const boss = bossEl ? rect(bossEl.dataset.slot) : null;
  const ceoEl = $("#ceo-node");
  if (ceoEl && boss) {
    const r = ceoEl.getBoundingClientRect();
    const cx = r.left - box.left + r.width / 2;
    addPath(`M${cx},${r.bottom - box.top} V${boss.y}`, "tree-line tree-ceo");
  }
  for (const team of $$("#row-2 .team")) {
    const lead = rect(team.dataset.team);
    if (!lead) continue;
    if (boss) {
      const x1 = boss.x + boss.w / 2;
      const y1 = boss.y + boss.h;
      const x2 = lead.x + lead.w / 2;
      const my = y1 + (lead.y - y1) / 2;
      const r = Math.min(10, Math.abs(x2 - x1) / 2, (lead.y - y1) / 4);
      const dir = Math.sign(x2 - x1);
      addPath(dir ? `M${x1},${y1} V${my - r} Q${x1},${my} ${x1 + dir * r},${my} H${x2 - dir * r} Q${x2},${my} ${x2},${my + r} V${lead.y}` : `M${x1},${y1} V${lead.y}`, "tree-line");
    }
    const members = $$(".team-members .card", team).map((c) => rect(c.dataset.slot)).filter(Boolean);
    if (!members.length) continue;
    const sx = lead.x + 12;
    const last = members.at(-1);
    let d = `M${sx},${lead.y + lead.h} V${last.y + 22 - 8} Q${sx},${last.y + 22} ${sx + 8},${last.y + 22} H${last.x}`;
    for (const m of members.slice(0, -1)) d += ` M${sx},${m.y + 22} H${m.x}`;
    addPath(d, "tree-line");
  }
  for (const e of shown) {
    const a = rect(e.from);
    const b = rect(e.to);
    if (!a || !b) continue;
    let x1, y1, x2, y2, d;
    if (Math.abs(a.y - b.y) < 20) {
      // same row: arc over the top
      x1 = a.x + a.w / 2;
      x2 = b.x + b.w / 2;
      y1 = y2 = a.y + 6;
      const lift = Math.min(60, 20 + Math.abs(x2 - x1) / 8);
      d = `M${x1},${y1} C${x1},${y1 - lift} ${x2},${y2 - lift} ${x2},${y2}`;
    } else {
      const down = b.y > a.y;
      x1 = a.x + a.w / 2;
      y1 = down ? a.y + a.h : a.y;
      x2 = b.x + b.w / 2;
      y2 = down ? b.y : b.y + b.h;
      const my = (y1 + y2) / 2;
      d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
    }
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    path.setAttribute("class", `edge e-${e.kind}${e.active ? " edge-active" : ""}`);
    path.setAttribute("marker-end", `url(#arrow-${e.kind})`);
    svg.appendChild(path);
    if (e.active) {
      // work travelling along a live hand-off
      for (const begin of ["0s", "0.8s"]) {
        const dot = document.createElementNS(NS, "circle");
        dot.setAttribute("r", "3.5");
        dot.setAttribute("class", "edge-dot");
        const move = document.createElementNS(NS, "animateMotion");
        move.setAttribute("dur", "1.6s");
        move.setAttribute("begin", begin);
        move.setAttribute("repeatCount", "indefinite");
        move.setAttribute("path", d);
        dot.appendChild(move);
        svg.appendChild(dot);
      }
    }
  }
}
