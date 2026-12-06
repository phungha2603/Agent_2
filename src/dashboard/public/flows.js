/* The business-flow page: Archify diagrams (standalone HTML in flow-diagrams/), one at a time — the AI company, then Auto Video by build style. */
const FLOWS = ["cong-ty-ai", "auto-video-kich-ban", "auto-video-dung-dang", "auto-video-sua-lo-ai", "lemo-opuscar-kich-ban", "lemo-opuscar-dung-dang", "trend-radar"];

function showFlow(name) {
  const flow = FLOWS.includes(name) ? name : FLOWS[0];
  const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  const src = `flow-diagrams/${flow}.html?theme=${theme}`;
  const frame = $("#flows-frame");
  if (frame.getAttribute("src") !== src) frame.setAttribute("src", src);
  $("#flows-open").href = src;
  for (const b of $$(".flows-tab")) {
    const on = b.dataset.flow === flow;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
  if (location.hash.slice(1) !== flow) history.replaceState(null, "", `#${flow}`);
}

$(".flows-tabs").addEventListener("click", (e) => {
  const b = e.target.closest(".flows-tab");
  if (b) showFlow(b.dataset.flow);
});
// Arrow keys move between tabs, as a tab list should.
$(".flows-tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const tabs = $$(".flows-tab");
  const at = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const next = tabs[(at + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  showFlow(next.dataset.flow);
  next.focus();
});
$("#theme-btn").addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
  showFlow(location.hash.slice(1));
});
showFlow(location.hash.slice(1));
