import { mathSVG } from "./notation.mjs?v=4";
import { EPS, rowsFor, feasible } from "./solver.mjs?v=4";

function vertices(rows, boundaries = rows) {
  const points = [];
  for (const [i, [a, b, c]] of boundaries.entries()) {
    for (const [d, e, f] of boundaries.slice(i + 1)) {
      const det = a * e - b * d;
      if (det === 0) continue;
      const point = [(c * e - b * f) / det, (a * f - c * d) / det];
      if (!point.every(Number.isFinite))
        throw new Error("Numerical overflow in LP intersection.");
      if (
        feasible(point, rows) &&
        !points.some((p) => p.every((v, j) => Math.abs(v - point[j]) <= EPS))
      )
        points.push(point);
    }
  }
  return points;
}

// Intersect with the coordinate axes to obtain representatives for feasible sets
// without corners (a line, strip, half-plane, or the entire plane). These axes
// generate candidates only; they never constrain the problem.
const candidates = (rows) => vertices(rows, [...rows, [1, 0, 0], [0, 1, 0]]);

// A display window only. Its four boundaries never enter a node's relaxation.
function axis(values) {
  const low = Math.min(...values),
    high = Math.max(...values);
  const padding = Math.max((high - low) * 0.12, 1);
  const rough = (high - low + 2 * padding) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((n) => n * magnitude >= rough) * magnitude;
  const range = {
    min: Math.floor((low - padding) / step) * step,
    max: Math.ceil((high + padding) / step) * step,
    step,
  };
  if (
    !Number.isFinite(range.max - range.min) ||
    range.max <= range.min ||
    !Number.isFinite(step)
  ) {
    throw new Error("Plot scale exceeds floating-point precision.");
  }
  return range;
}

const tickLabel = (value) =>
  Math.abs(value) >= 1e5
    ? value.toExponential(0)
    : Number(value.toPrecision(5));
export function drawPlot(model) {
  const plot = document.getElementById("plot");
  const caption = document.querySelector(".formulation figcaption");
  const rows = rowsFor(model);
  const anchors = candidates(rows);
  if (!anchors.length) {
    plot.innerHTML =
      '<text x="135" y="90" text-anchor="middle" fill="white">Empty feasible region</text>';
    caption.textContent = "The LP constraints are infeasible.";
    return;
  }
  const x = axis(anchors.map((p) => p[0])),
    y = axis(anchors.map((p) => p[1]));
  const X = (v) => 38 + (200 * (v - x.min)) / (x.max - x.min);
  const Y = (v) => 143 - (125 * (v - y.min)) / (y.max - y.min);
  const box = [
    [1, 0, x.max],
    [-1, 0, -x.min],
    [0, 1, y.max],
    [0, -1, -y.min],
  ];
  const polygon = vertices([...rows, ...box]);
  const center = polygon.reduce(
    (c, p) => c.map((v, i) => v + p[i] / polygon.length),
    [0, 0],
  );
  polygon.sort(
    (a, b) =>
      Math.atan2(a[1] - center[1], a[0] - center[0]) -
      Math.atan2(b[1] - center[1], b[0] - center[0]),
  );
  let svg = "";
  function line(x1, y1, x2, y2, color, width = 1) {
    svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${width}"/>`;
  }
  function text(x, y, value, anchor = "middle") {
    svg += `<text x="${x}" y="${y}" fill="#e1eedb" text-anchor="${anchor}" font-family="sans-serif" font-size="10">${mathSVG(value)}</text>`;
  }
  for (let i = 0; i <= Math.round((x.max - x.min) / x.step); i++) {
    const v = x.min + i * x.step;
    line(X(v), 18, X(v), 143, "#395b49");
    text(X(v), 157, tickLabel(v));
  }
  for (let i = 0; i <= Math.round((y.max - y.min) / y.step); i++) {
    const v = y.min + i * y.step;
    line(38, Y(v), 238, Y(v), "#395b49");
    text(34, Y(v) + 3, tickLabel(v), "end");
  }
  if (polygon.length)
    svg +=
      '<polygon fill="#64865b" fill-opacity=".78" points="' +
      polygon.map(([a, b]) => X(a) + "," + Y(b)).join(" ") +
      '"/>';
  if (x.min <= 0 && x.max >= 0) line(X(0), 18, X(0), 143, "#aec4a9");
  if (y.min <= 0 && y.max >= 0) line(38, Y(0), 238, Y(0), "#aec4a9");
  rows.forEach(([a, b, c], i) => {
    if (a === 0 && b === 0) return;
    const endpoints = vertices(box, [[a, b, c], ...box]).filter(
      (p) => Math.abs(a * p[0] + b * p[1] - c) < 1e-7,
    );
    if (endpoints.length >= 2)
      line(
        X(endpoints[0][0]),
        Y(endpoints[0][1]),
        X(endpoints[1][0]),
        Y(endpoints[1][1]),
        ["#d9efb2", "#efbd77"][i % 2],
        1.6,
      );
  });
  if (polygon.length === 2) {
    const [p, q] = polygon;
    line(X(p[0]), Y(p[1]), X(q[0]), Y(q[1]), "#badb91", 4);
  } else if (polygon.length === 1) {
    const [p] = polygon;
    svg += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="3.5" fill="#badb91"/>`;
  }
  const stride = Math.max(
    1,
    Math.ceil(Math.max(x.max - x.min, y.max - y.min) / 22),
  );
  const startX = Math.ceil(x.min / stride),
    startY = Math.ceil(y.min / stride);
  // Bounded index loops also terminate when coordinates exceed integer precision.
  for (let i = 0; i <= 22; i++)
    for (let j = 0; j <= 22; j++) {
      const a = (startX + i) * stride,
        b = (startY + j) * stride;
      if (a <= x.max && b <= y.max && feasible([a, b], rows))
        svg += `<circle cx="${X(a)}" cy="${Y(b)}" r="2" fill="#e6f2c9"/>`;
    }
  text(253, 145, "x₁");
  text(35, 11, "x₂");
  plot.innerHTML = svg;
  caption.innerHTML =
    '<span class="swatch"></span>Feasible region <span class="point"></span>' +
    (stride === 1 ? "Integer point" : "Sampled integer points");
}
