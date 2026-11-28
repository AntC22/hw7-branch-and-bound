export const EPS = 1e-8;
export const assignment = {
  sense: "max",
  bounds: [
    [0, null],
    [0, null],
  ],
  objective: [8, 11],
  constraints: [
    [5, 7, 40],
    [4, 2, 24],
  ],
};

export const number = (value) => Number(value.toFixed(4)).toString();
export const variable = (index) => ["x₁", "x₂"][index];
export const pair = (point) => "(" + point.map(number).join(", ") + ")";
export const branchText = (cut) =>
  variable(cut.index) + " " + cut.op + " " + cut.value;
const dot = ([a, b], [x, y]) => a * x + b * y;
export const feasible = (point, rows) =>
  rows.every((row) => dot(row, point) <= row[2] + EPS);
export const fractional = (point) =>
  point
    .map((value, i) => i)
    .filter((i) => Math.abs(point[i] - Math.round(point[i])) > EPS);

export const boundLabel = (model) =>
  model.sense === "min" ? "Lower bound" : "Upper bound";
const orientation = (model) => (model.sense === "min" ? -1 : 1);

// A three-entry row is the original ≤ form. An optional fourth entry preserves
// the user's relation for display. All geometry below uses a·x ≤ b.
export function rowsFor(model, cuts = []) {
  const rows = [];
  for (const [a, b, rhs, op = "≤"] of model.constraints) {
    if (op !== "≥") rows.push([a, b, rhs]);
    if (op !== "≤") rows.push([-a, -b, -rhs]);
  }
  const bounds = model.bounds ?? assignment.bounds;
  bounds.forEach(([lower, upper], i) => {
    if (lower !== null) rows.push([i === 0 ? -1 : 0, i === 1 ? -1 : 0, -lower]);
    if (upper !== null) rows.push([i === 0 ? 1 : 0, i === 1 ? 1 : 0, upper]);
  });
  for (const cut of cuts) {
    const sign = cut.op === "≤" ? 1 : -1;
    rows.push([
      cut.index === 0 ? sign : 0,
      cut.index === 1 ? sign : 0,
      sign * cut.value,
    ]);
  }
  return rows.map(([a, b, c]) => {
    const scale = Math.max(Math.abs(a), Math.abs(b)) || 1;
    return [a / scale, b / scale, c / scale];
  });
}

export function vertices(rows, boundaries = rows) {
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
export const candidates = (rows) =>
  vertices(rows, [...rows, [1, 0, 0], [0, 1, 0]]);

export function relaxation(model, cuts = []) {
  const rows = rowsFor(model, cuts);
  if (
    model.objective.length !== 2 ||
    !model.objective.every(Number.isFinite) ||
    rows.some((row) => !row.every(Number.isFinite))
  )
    throw new Error("Expected finite coefficients for a two-variable model.");
  const points = candidates(rows);
  if (!points.length) return { status: "infeasible" };

  // In 2D an improving direction lies on a cone boundary, or along the
  // improving objective direction itself (including a half-plane or full plane).
  const sign = orientation(model);
  const rays = [model.objective.map((c) => sign * c)];
  for (const [a, b] of rows) rays.push([b, -a], [-b, a]);
  const positiveDot = (a, b, p) => {
    const u = a * p[0],
      v = b * p[1];
    return u + v > 8 * Number.EPSILON * (Math.abs(u) + Math.abs(v));
  };
  for (const ray of rays) {
    const scale = Math.max(...ray.map(Math.abs));
    if (scale === 0) continue;
    const dir = ray.map((v) => v / scale);
    if (
      positiveDot(sign * model.objective[0], sign * model.objective[1], dir) &&
      rows.every(([a, b]) => !positiveDot(a, b, dir))
    )
      return { status: "unbounded" };
  }
  const point = points.reduce((best, p) =>
    sign * dot(model.objective, p) > sign * dot(model.objective, best)
      ? p
      : best,
  );
  const bound = dot(model.objective, point);
  if (!Number.isFinite(bound))
    throw new Error("Numerical overflow in objective.");
  return { status: "optimal", point, bound };
}

function pending(id, parent, cuts) {
  return {
    id,
    parent,
    cuts,
    status: "pending",
    lp: null,
    children: [],
    reason:
      parent === null
        ? "The root contains the original constraints. Start the solver to find its LP bound."
        : "Waiting for its turn in the breadth-first queue.",
  };
}

export class Search {
  constructor(model = assignment, solve = relaxation) {
    this.model = model;
    this.solve = solve;
    this.nodes = [pending(0, null, [])];
    this.queue = [0];
    this.active = null;
    this.incumbent = null;
    this.solved = 0;
    this.phase = "ready";
    this.history = [];
  }

  record(node, title, message) {
    this.history.push({ node: node?.id ?? null, title, message });
    if (node) node.reason = message;
  }

  step() {
    if (this.phase === "complete" || this.phase === "stopped") return;
    this.phase = "running";
    if (this.active !== null) {
      this.decide(this.nodes[this.active]);
      this.active = null;
      return;
    }
    if (!this.queue.length) {
      this.phase = "complete";
      this.record(
        null,
        this.incumbent ? "Optimality proved" : "Integer infeasibility proved",
        this.incumbent
          ? "Every branch has closed. No remaining node can improve the incumbent."
          : "Every branch closed without an integer-feasible solution.",
      );
      return;
    }
    const node = this.nodes[this.queue.shift()];
    this.active = node.id;
    node.status = "active";
    try {
      node.lp = this.solve(this.model, node.cuts);
      if (!["optimal", "unbounded", "infeasible"].includes(node.lp?.status))
        throw new Error("Unsupported LP solver result.");
      if (
        node.lp.status === "optimal" &&
        (!Number.isFinite(node.lp.bound) ||
          node.lp.point?.length !== 2 ||
          !node.lp.point.every(Number.isFinite))
      )
        throw new Error("Invalid LP solution.");
      this.solved++;
      if (node.lp.status === "unbounded") {
        this.stop(
          node,
          "The LP objective is unbounded. Integer optimality and integer unboundedness are unresolved.",
        );
      } else if (node.lp.status === "infeasible") {
        this.record(
          node,
          "Solve relaxation",
          "The constraints have no common feasible point. This branch can be closed.",
        );
      } else {
        const f = fractional(node.lp.point);
        this.record(
          node,
          "Solve relaxation",
          "The LP reaches " +
            pair(node.lp.point) +
            " with " +
            boundLabel(this.model).toLowerCase() +
            " " +
            number(node.lp.bound) +
            ". " +
            (f.length
              ? "Fractional variables: " + f.map(variable).join(", ") + "."
              : "Both coordinates are integers."),
        );
      }
    } catch (error) {
      this.stop(
        node,
        "LP solver failure. " +
          error.message +
          " The integer search is unresolved.",
      );
    }
  }

  stop(node, message) {
    this.phase = "stopped";
    node.status = "unresolved";
    this.record(node, "Search stopped", message);
  }

  decide(node) {
    const lp = node.lp;
    if (lp.status === "infeasible") {
      node.status = "infeasible";
      this.record(
        node,
        "Prune infeasible node",
        "The LP is infeasible, so this branch contains no integer-feasible point.",
      );
      return;
    }
    if (
      this.incumbent &&
      orientation(this.model) * (lp.bound - this.incumbent.value) <= EPS
    ) {
      node.status = "bound";
      this.record(
        node,
        "Prune by bound",
        "The LP " +
          boundLabel(this.model).toLowerCase() +
          " " +
          number(lp.bound) +
          " cannot improve the incumbent of " +
          number(this.incumbent.value) +
          " within tolerance.",
      );
      return;
    }
    const [index] = fractional(lp.point);
    if (index === undefined) {
      const point = lp.point.map(Math.round);
      const value = dot(this.model.objective, point);
      if (
        !feasible(point, rowsFor(this.model, node.cuts)) ||
        Math.abs(value - lp.bound) > EPS
      ) {
        this.stop(
          node,
          "The rounded candidate failed its numerical checks. The search is unresolved.",
        );
        return;
      }
      this.incumbent = { point, value, node: node.id };
      node.status = "integer";
      this.record(
        node,
        "Update incumbent",
        pair(point) +
          " is integer-feasible and attains the LP bound. The new incumbent is " +
          number(value) +
          ".",
      );
      return;
    }
    if (this.nodes.length + 2 > 2001) {
      this.stop(
        node,
        "The interactive tree reached its 2,001-node limit. The integer result is unresolved.",
      );
      return;
    }
    const value = lp.point[index];
    const cuts = [
      { index, op: "≤", value: Math.floor(value) },
      { index, op: "≥", value: Math.ceil(value) },
    ];
    for (const cut of cuts) {
      const child = pending(this.nodes.length, node.id, [...node.cuts, cut]);
      this.nodes.push(child);
      node.children.push(child.id);
      this.queue.push(child.id);
    }
    node.status = "branched";
    this.record(
      node,
      "Branch on " + variable(index),
      variable(index) +
        " = " +
        number(value) +
        " is fractional. Split into " +
        cuts.map(branchText).join(" and ") +
        " to cover every possible integer value.",
    );
  }
}
