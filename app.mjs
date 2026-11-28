import {
  Search,
  assignment,
  rowsFor,
  vertices,
  feasible,
  fractional,
  pair,
  number,
  variable,
  branchText,
} from "./solver.mjs";

const byId = (id) => document.getElementById(id);
const drawings = {
  external: '<path d="M13 4h7v7m0-7L10 14M10 5H5v14h14v-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  book: '<path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1Zm9 1v14"/>',
  tree: '<rect x="9" y="2" width="6" height="5" rx="1"/><path d="M12 7v4M5 16v-5h14v5"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/>',
  inspect:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m3-11h6m-6 5h4"/>',
  log: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1"/>',
  play: '<path d="m7 4 12 8-12 8Z"/>',
  next: '<path d="m5 5 10 7-10 7Zm14 0v14"/>',
  auto: '<path d="m2 6 8 6-8 6Zm10 0 8 6-8 6Z"/>',
  pause: '<path d="M8 5v14m8-14v14"/>',
  reset: '<path d="M3 5v6h6M4 10a8 8 0 1 1 1 8"/>',
  pending: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 2"/>',
  active:
    '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  branched: '<path d="M6 20V4m0 11c10 0 12-3 12-11m-3 3 3-3 3 3"/>',
  integer: '<path d="m4 12 5 5L20 6"/>',
  infeasible: '<path d="m5 5 14 14m0-14L5 19"/>',
  bound: '<path d="M4 8h16M7 13h10m-7 5h4"/>',
  unresolved: '<path d="m12 3 10 18H2Zm0 6v5m0 2v1"/>',
};
const icon = (name) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">' +
  drawings[name] +
  "</svg>";
for (const slot of document.querySelectorAll("[data-icon]"))
  slot.innerHTML = icon(slot.dataset.icon);
const labels = {
  pending: "Pending",
  active: "Active",
  branched: "Branched",
  integer: "Integer-feasible",
  infeasible: "Infeasible",
  bound: "Bound-pruned",
  unresolved: "Unresolved",
};
const badge = (status) =>
  '<span class="status ' +
  status +
  '">' +
  icon(status) +
  labels[status] +
  "</span>";
byId("legend").innerHTML = Object.keys(labels)
  .filter((k) => k !== "unresolved")
  .map(badge)
  .join("");

function drawPlot() {
  const rows = rowsFor(assignment, []);
  const corners = vertices(rows);
  const center = corners.reduce(
    (c, p) => c.map((v, i) => v + p[i] / corners.length),
    [0, 0],
  );
  corners.sort(
    (a, b) =>
      Math.atan2(a[1] - center[1], a[0] - center[0]) -
      Math.atan2(b[1] - center[1], b[0] - center[0]),
  );
  const X = (x) => 30 + 30 * x,
    Y = (y) => 145 - 20 * y;
  let svg =
    '<defs><clipPath id="axes"><rect x="30" y="15" width="217" height="130"/></clipPath></defs>';
  for (let i = 0; i <= 7; i++)
    svg += '<path d="M' + X(i) + ' 15V145" stroke="#395b49"/>';
  for (let i = 0; i <= 6; i++)
    svg += '<path d="M30 ' + Y(i) + 'H247" stroke="#395b49"/>';
  svg +=
    '<polygon fill="#64865b" fill-opacity=".78" points="' +
    corners.map(([x, y]) => X(x) + "," + Y(y)).join(" ") +
    '"/>';
  for (const [i, [a, b, c]] of assignment.constraints.entries()) {
    svg +=
      '<line clip-path="url(#axes)" x1="30" y1="' +
      Y(c / b) +
      '" x2="' +
      X(8) +
      '" y2="' +
      Y((c - 8 * a) / b) +
      '" stroke="' +
      ["#d9efb2", "#efbd77"][i] +
      '" stroke-width="2"/>';
  }
  for (let x = 0; x <= 7; x++)
    for (let y = 0; y <= 6; y++)
      if (feasible([x, y], rows))
        svg +=
          '<circle cx="' +
          X(x) +
          '" cy="' +
          Y(y) +
          '" r="2.15" fill="#e6f2c9"/>';
  svg +=
    '<path d="M30 13v132h220" stroke="#b6cbb1" fill="none"/><g fill="#d9e9d5" font-family="sans-serif" font-size="11">';
  for (const i of [2, 4, 6])
    svg +=
      '<text text-anchor="middle" x="' +
      X(i) +
      '" y="161">' +
      i +
      '</text><text text-anchor="end" x="22" y="' +
      (Y(i) + 4) +
      '">' +
      i +
      "</text>";
  byId("plot").innerHTML =
    svg +
    '<text x="18" y="158">0</text></g><g fill="#e5efdc" font-style="italic" font-size="15"><text x="251" y="150">x₁</text><text x="12" y="17">x₂</text></g>';
}
drawPlot();

let search = new Search(),
  selected = 0,
  zoom = 1,
  timer = null,
  paused = false;
let positions = [];
function drawTree(follow = false) {
  const focusNode =
    document.activeElement?.closest("[data-node]")?.dataset.node;
  let leaves = 0,
    deepest = 0;
  positions = [];
  function place(id, depth) {
    const node = search.nodes[id];
    const children = node.children.map((child) => place(child, depth + 1));
    const x = children.length
      ? (children[0] + children[1]) / 2
      : 100 + 190 * leaves++;
    deepest = Math.max(deepest, depth);
    positions[id] = { x, y: 40 + 165 * depth };
    return x;
  }
  place(0, 0);
  const view = byId("viewport");
  const w = Math.max(leaves * 190 + 10, view.clientWidth / zoom),
    h = Math.max(200, deepest * 165 + 172);
  const offset = (w - (leaves * 190 + 10)) / 2;
  positions.forEach((p) => (p.x += offset));
  byId("sizer").style.cssText =
    "width:" + w * zoom + "px;height:" + h * zoom + "px";
  byId("canvas").style.cssText =
    "width:" + w + "px;height:" + h + "px;transform:scale(" + zoom + ")";
  const edges = search.nodes.slice(1).map((node) => {
    const p = positions[node.parent],
      c = positions[node.id],
      mid = p.y + 118;
    return (
      '<path d="M' +
      p.x +
      " " +
      (p.y + 94) +
      "V" +
      mid +
      "H" +
      c.x +
      "V" +
      c.y +
      '" fill="none" stroke="#7b927b" stroke-width="1.5"/><rect x="' +
      (c.x - 38) +
      '" y="' +
      (c.y - 24) +
      '" width="76" height="20" rx="4" fill="#f5f7ef"/><text x="' +
      c.x +
      '" y="' +
      (c.y - 9) +
      '" text-anchor="middle" font-size="14" fill="#2d4b34">' +
      branchText(node.cuts.at(-1)) +
      "</text>"
    );
  });
  const nodes = search.nodes.map((node) => {
    const p = positions[node.id],
      lp = node.lp;
    const lpLine = lp?.point
      ? "LP " + pair(lp.point)
      : lp
        ? "LP " + lp.status
        : "LP pending";
    return (
      '<button class="node" data-node="' +
      node.id +
      '" aria-pressed="' +
      (selected === node.id) +
      '" style="left:' +
      (p.x - 82.5) +
      "px;top:" +
      p.y +
      'px"><b>Node ' +
      node.id +
      (node.id === 0 ? " · Root" : "") +
      "</b>" +
      badge(node.status) +
      "<small>" +
      lpLine +
      "</small><small>Upper bound " +
      (lp?.point ? number(lp.bound) : "—") +
      "</small></button>"
    );
  });
  byId("canvas").innerHTML =
    '<svg width="' +
    w +
    '" height="' +
    h +
    '" aria-hidden="true">' +
    edges.join("") +
    "</svg>" +
    nodes.join("");
  if (focusNode !== undefined)
    byId("canvas")
      .querySelector('[data-node="' + focusNode + '"]')
      ?.focus({ preventScroll: true });
  if (follow) {
    const p = positions[selected];
    const left = (p.x - 82.5) * zoom,
      top = p.y * zoom;
    if (
      left < view.scrollLeft ||
      left + 165 * zoom > view.scrollLeft + view.clientWidth
    )
      view.scrollLeft = p.x * zoom - view.clientWidth / 2;
    if (
      top < view.scrollTop ||
      top + 96 * zoom > view.scrollTop + view.clientHeight
    )
      view.scrollTop = top - view.clientHeight * 0.35;
  }
  byId("zoom").textContent = Math.round(zoom * 100) + "%";
  byId("less").disabled = zoom <= 0.6;
  byId("more").disabled = zoom >= 1.6;
}

function drawDetail() {
  const n = search.nodes[selected],
    lp = n.lp;
  const rows = [
    [
      "LP solution",
      lp?.point ? pair(lp.point) : (lp?.status ?? "Awaiting solve"),
    ],
    ["Upper bound", lp?.point ? number(lp.bound) : "—"],
    [
      "Fractional variables",
      lp?.point ? fractional(lp.point).map(variable).join(", ") || "None" : "—",
    ],
  ];
  byId("detail").innerHTML =
    '<div class="detail-head"><b>Node ' +
    n.id +
    "</b>" +
    badge(n.status) +
    "</div><dl>" +
    rows
      .map(
        ([key, value]) =>
          "<div><dt>" + key + "</dt><dd>" + value + "</dd></div>",
      )
      .join("") +
    "</dl><p>" +
    n.reason +
    "</p>" +
    '<div class="constraints"><b>Inherited branch constraints</b><p>' +
    (n.cuts.map(branchText).join(" · ") || "None at the root.") +
    "</p></div>";
}

function render(follow = false) {
  const ready = search.phase === "ready",
    ended = ["complete", "stopped"].includes(search.phase);
  byId("next").innerHTML =
    icon(ready ? "play" : "next") + (ready ? "Start solver" : "Next Step");
  byId("next").disabled = ended || timer !== null;
  byId("auto").disabled = ended || timer !== null;
  byId("pause").disabled = timer === null;
  byId("reset").disabled = ready;
  byId("phase").textContent = ready
    ? "Ready to start"
    : ended
      ? search.phase === "complete"
        ? "Complete"
        : "Stopped"
      : timer !== null
        ? "Auto-running"
        : paused
          ? "Paused"
          : "Manual stepping";
  byId("generated").textContent = search.nodes.length;
  byId("solved").textContent = search.solved;
  const inc = search.incumbent;
  byId("incumbent").textContent = inc
    ? "z = " + number(inc.value) + " at " + pair(inc.point)
    : "None yet";
  drawTree(follow);
  drawDetail();
  byId("steps").textContent =
    search.history.length + (search.history.length === 1 ? " step" : " steps");
  byId("log").innerHTML = search.history.length
    ? search.history
        .map(
          (e, i) =>
            "<li><span>" +
            String(i + 1).padStart(2, "0") +
            "</span><div><b>" +
            e.title +
            (e.node === null ? "" : " · Node " + e.node) +
            "</b><p>" +
            e.message +
            "</p></div></li>",
        )
        .reverse()
        .join("")
    : "<li><span>—</span><div>Start the solver to inspect the root relaxation.</div></li>";
  byId("result").hidden = !ended;
  if (ended) {
    const last = search.history.at(-1);
    byId("result").innerHTML =
      "<strong>" +
      (search.phase === "complete" && inc
        ? "Optimal integer solution " +
          pair(inc.point) +
          " · z = " +
          number(inc.value)
        : last.title) +
      "</strong><p>" +
      last.message +
      " Explored nodes (completed LP solves): " +
      search.solved +
      ".</p>";
  }
}

function stopTimer() {
  clearInterval(timer);
  timer = null;
}
function advance() {
  search.step();
  const event = search.history.at(-1);
  selected = event?.node ?? search.incumbent?.node ?? selected;
  if (["complete", "stopped"].includes(search.phase)) stopTimer();
  render(true);
  byId("canvas").querySelector("[aria-pressed=true]")?.classList.add("fresh");
  byId("announce").textContent = event.title + ". " + event.message;
}
byId("next").onclick = () => {
  paused = false;
  advance();
};
byId("auto").onclick = () => {
  if (timer !== null) return;
  paused = false;
  timer = setInterval(advance, 1000);
  advance();
};
byId("pause").onclick = () => {
  stopTimer();
  paused = true;
  render();
};
byId("reset").onclick = () => {
  stopTimer();
  search = new Search();
  selected = 0;
  paused = false;
  zoom = 1;
  render(true);
  byId("announce").textContent = "Search reset.";
  byId("next").focus();
};
byId("canvas").onclick = (event) => {
  const node = event.target.closest("[data-node]");
  if (!node) return;
  selected = Number(node.dataset.node);
  for (const button of byId("canvas").querySelectorAll("[data-node]"))
    button.setAttribute("aria-pressed", String(button === node));
  drawDetail();
};
for (const [id, delta] of [
  ["less", -0.2],
  ["more", 0.2],
])
  byId(id).onclick = () => {
    zoom = Number((zoom + delta).toFixed(1));
    drawTree(true);
  };
new ResizeObserver(() => drawTree()).observe(byId("viewport"));
render();
