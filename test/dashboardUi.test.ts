// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { loadDashboard, type DashboardPage } from "./helpers/dashboardDom.js";

let page: DashboardPage | undefined;
afterEach(async () => page?.close());
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

describe("dashboard page", () => {
  it("loads index.html and the company scripts without a script error", async () => {
    page = await loadDashboard();
    expect(page.run("typeof state")).toBe("object");
    expect(page.run("typeof confirmDialog")).toBe("function");
  });

  it("only turns http(s) addresses into links", async () => {
    page = await loadDashboard();
    expect(page.run('safeUrl("https://github.com/a/b")')).toBe("https://github.com/a/b");
    expect(page.run('safeUrl("javascript:alert(1)")')).toBe("#");
    expect(page.run("safeUrl(undefined)")).toBe("#");
  });

  it("shows stages and verdicts in Vietnamese and leaves unknown ones as they are", async () => {
    page = await loadDashboard();
    expect(page.run('stageVi("checkpoint_final")')).toBe("Chờ duyệt cuối");
    expect(page.run('stageVi("something_new")')).toBe("something_new");
    expect(page.run('verdictVi("reject")')).toBe("Trả về");
  });
});

describe("confirmation dialog and focus trap", () => {
  it("resolves true on confirm, false on cancel or Escape, and gives focus back", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    const opener = w.document.querySelector("#pause-btn") as HTMLElement;
    opener.focus();
    const yes = page.run("confirmDialog({ title: 'Dừng?', body: '<p>x</p>', confirmLabel: 'Dừng' })") as Promise<boolean>;
    expect(w.document.querySelector("#modal").hidden).toBe(false);
    expect(w.document.querySelector("#modal").getAttribute("aria-modal")).toBe("true");
    (w.document.querySelector('#modal [data-action="confirm-yes"]') as HTMLElement).click();
    expect(await yes).toBe(true);
    expect(w.document.querySelector("#modal").hidden).toBe(true);

    const no = page.run("confirmDialog({ title: 'Dừng?', body: '', confirmLabel: 'Dừng' })") as Promise<boolean>;
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(await no).toBe(false);
  });

  it("keeps Tab inside an open modal", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    page.run("openModal('<div class=\"modal-title\">t</div><button id=\"a\">a</button><button id=\"b\">b</button>')");
    await tick(30);
    const a = w.document.querySelector("#a") as HTMLElement;
    const b = w.document.querySelector("#b") as HTMLElement;
    // jsdom has no layout, so every element reports offsetParent null: stand in for a visible page.
    for (const el of [a, b]) Object.defineProperty(el, "offsetParent", { get: () => w.document.body });
    b.focus();
    const ev = new w.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    w.document.querySelector("#modal").dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(w.document.activeElement).toBe(a);
  });
});

describe("double click protection", () => {
  it("sends a command once when its button is clicked twice quickly", async () => {
    page = await loadDashboard({ "/api/control/pause": { ok: true } });
    const { window: w } = page;
    const btn = w.document.querySelector("#pause-btn") as HTMLElement;
    btn.click();
    btn.click();
    await tick(30);
    expect(page.fetchCalls.filter((c) => c.url === "/api/control/pause")).toHaveLength(1);
    expect((btn as HTMLButtonElement).disabled).toBe(false); // released afterwards
  });
});

describe("Vietnamese input is not interrupted", () => {
  it("keeps the same artifact search box element across re-renders", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    page.run('state.view = "artifacts"; renderArtifacts();');
    const before = w.document.querySelector("#art-search");
    expect(before).toBeTruthy();
    before.value = "thiết kế";
    page.run('state.artifacts.q = "thiết kế"; renderArtifacts();');
    const after = w.document.querySelector("#art-search");
    expect(after).toBe(before);
    expect(after.value).toBe("thiết kế");
  });

  it("does not filter while a composition is in progress, and does once it ends", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    page.run('state.view = "artifacts"; renderArtifacts();');
    const input = w.document.querySelector("#art-search");
    input.value = "th";
    input.dispatchEvent(new w.InputEvent("input", { bubbles: true, isComposing: true }));
    expect(page.run("state.artifacts.q")).toBe("th"); // recorded, but not re-rendered
    input.value = "thiết";
    input.dispatchEvent(new w.Event("compositionend", { bubbles: true }));
    expect(page.run("state.artifacts.q")).toBe("thiết");
  });
});

describe("AI conversation view", () => {
  const call = (n: number) => ({ engine: "claude", startedAt: "2026-12-04T10:00:0" + n + "Z", endedAt: "2026-12-04T10:00:0" + n + "Z", waitMs: 0, prompt: "hỏi " + n, output: "đáp " + n, stage: "architecture" });
  const data = (calls: unknown[]) => ({
    planId: "p1",
    title: "t",
    projects: [{ id: "p1", title: "t" }],
    threads: [{ id: "task-1", title: "Task 1", calls: calls.length, segments: [{ stage: "architecture", label: "Thiết kế", round: 1, calls }] }],
  });

  it("appends a new message without touching the ones already shown, and filters by AI", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    page.run(`state.view = "talk"; state.talk.thread = "task-1"; state.talk.data = ${JSON.stringify(data([call(1)]))}; renderTalk();`);
    const first = w.document.querySelector(".talk-msg");
    expect(first).toBeTruthy();
    page.run(`state.talk.data = ${JSON.stringify(data([call(1), { ...call(2), engine: "gemini" }]))}; renderTalk();`);
    const msgs = w.document.querySelectorAll(".talk-msg:not(.talk-pending)");
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toBe(first); // same node: a text selection inside it survives
    page.run('state.talk.engine = "gemini"; renderTalk();');
    expect(w.document.querySelectorAll(".talk-msg:not(.talk-pending)")).toHaveLength(1);
  });

  it("finds text in the conversation and copies a prompt", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    let copied = "";
    Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t: string) => void (copied = t) }, configurable: true });
    page.run(`state.view = "talk"; state.talk.thread = "task-1"; state.talk.data = ${JSON.stringify(data([call(1), call(2)]))}; state.talk.q = "đáp 2"; renderTalk();`);
    expect(w.document.querySelectorAll(".talk-msg:not(.talk-pending)")).toHaveLength(1);
    (w.document.querySelector('[data-action="talk-copy"]') as HTMLElement).click();
    await tick();
    expect(copied).toBe("hỏi 2");
  });
});

describe("org chart filters and approvals", () => {
  it("keeps the boss card visible under 'needs attention' while the plan waits for approval", async () => {
    page = await loadDashboard();
    page.run('state.plan = { id: "p", status: "awaiting_approval" }; state.filter = "attention";');
    const boss = { id: "AG-01", name: "AI Sếp", isBoss: true, tasks: [], counts: { running: 0, queued: 0, waitingYou: 0, done: 0, problems: 0, total: 0 }, state: { kind: "idle" } };
    expect(page.run(`matchesFilter(${JSON.stringify(boss)})`)).toBe(true);
    page.run('state.plan = { id: "p", status: "approved" };');
    expect(page.run(`matchesFilter(${JSON.stringify({ ...boss, state: { kind: "idle" } })})`)).toBe(false);
  });

  it("searches staff by code, name or task title", async () => {
    page = await loadDashboard();
    const slot = { id: "AG-05", name: "AI Kỹ thuật", tasks: [{ title: "Viết engine thẻ nhớ" }] };
    page.run('state.orgQuery = "thẻ nhớ";');
    expect(page.run(`matchesSearch(${JSON.stringify(slot)})`)).toBe(true);
    page.run('state.orgQuery = "ag-09";');
    expect(page.run(`matchesSearch(${JSON.stringify(slot)})`)).toBe(false);
  });

  it("remembers tasks set aside ('Để sau') across a reload", async () => {
    page = await loadDashboard();
    page.run('state.snoozed.add("t-1"); saveSnoozed();');
    expect(JSON.parse(page.window.localStorage.getItem("dash-snoozed"))).toEqual(["t-1"]);
  });

  it("takes feedback from the box next to the button that was clicked", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    const doc = w.document;
    doc.body.insertAdjacentHTML(
      "beforeend",
      `<div id="drawer"><textarea data-feedback-for="t1"></textarea><button id="b1">Từ chối</button></div>
       <div class="card"><textarea data-feedback-for="t1"></textarea></div>`,
    );
    (doc.querySelector("#drawer textarea") as HTMLTextAreaElement).value = "ở drawer";
    (doc.querySelector(".card textarea") as HTMLTextAreaElement).value = "ở thẻ";
    expect(page.run('feedbackNear(document.querySelector("#b1"), "t1")')).toBe("ở drawer");
  });
});

describe("accessibility helpers", () => {
  it("makes clickable cards reachable by keyboard and names icon-only buttons", async () => {
    page = await loadDashboard();
    const { window: w } = page;
    w.document.body.insertAdjacentHTML("beforeend", '<div id="c" data-action="open-drawer" data-task="t"></div><button id="i" title="Đóng"></button>');
    page.run("enhanceA11y(document)");
    const c = w.document.querySelector("#c");
    expect(c.getAttribute("tabindex")).toBe("0");
    expect(c.getAttribute("role")).toBe("button");
    expect(w.document.querySelector("#i").getAttribute("aria-label")).toBe("Đóng");
  });

  it("marks dialogs as modal and the toast as a polite status", async () => {
    page = await loadDashboard();
    const d = page.window.document;
    for (const id of ["drawer", "role-drawer", "inbox", "modal"]) expect(d.getElementById(id)?.getAttribute("aria-modal")).toBe("true");
    expect(d.getElementById("toast")?.getAttribute("aria-live")).toBe("polite");
  });
});
