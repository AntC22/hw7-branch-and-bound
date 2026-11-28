import { phase1 } from "./vendor/yalps-simplex.mjs";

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
export const variable = (index) =>
  "x" + String(index + 1).replace(/\d/g, (digit) => "₀₁₂₃₄₅₆₇₈₉"[digit]);
export const pair = (point) => "(" + point.map(number).join(", ") + ")";
export const branchText = (cut) =>
  variable(cut.index) + " " + cut.op + " " + cut.value;
const dot = (row, point) => point.reduce((sum, x, i) => sum + row[i] * x, 0);
export const feasible = (point, rows) =>
  rows.every((row) => dot(row, point) <= row[point.length] + EPS);
export const fractional = (point) =>
  point
    .map((value, i) => i)
    .filter((i) => Math.abs(point[i] - Math.round(point[i])) > EPS);

export const boundLabel = (model) =>
  model.sense === "min" ? "Lower bound" : "Upper bound";
const orientation = (model) => (model.sense === "min" ? -1 : 1);

// Rows store one coefficient per variable, the RHS, and an optional relation.
export function rowsFor(model, cuts = []) {
  const n = model.objective.length;
  const rows = [];
  function axisBound(index, sign, endpoint) {
    const coefficients = Array(n).fill(0);
    coefficients[index] = sign;
    rows.push([...coefficients, sign * endpoint]);
  }
  for (const constraint of model.constraints) {
    const row = constraint.slice(0, n + 1);
    const op = constraint[n + 1] ?? "≤";
    if (row.length !== n + 1 || !["≤", "≥", "="].includes(op))
      throw new Error("Every constraint must match the number of variables.");
    if (op !== "≥") rows.push(row);
    if (op !== "≤") rows.push(row.map((value) => -value));
  }
  const bounds = model.bounds ?? model.objective.map(() => [0, null]);
  if (bounds.length !== n) throw new Error("Missing variable bounds.");
  bounds.forEach(([lo, hi], i) => {
    if (lo !== null) axisBound(i, -1, lo);
    if (hi !== null) axisBound(i, 1, hi);
  });
  for (const cut of cuts)
    axisBound(cut.index, cut.op === "≤" ? 1 : -1, cut.value);
  return rows.map((row) => {
    const scale = Math.max(...row.slice(0, n).map(Math.abs)) || 1;
    return row.map((value) => value / scale);
  });
}

export function relaxation(model, cuts = []) {
  const rows = rowsFor(model, cuts);
  const n = model.objective.length;
  if (
    !n ||
    !model.objective.every(Number.isFinite) ||
    rows.some((row) => !row.every(Number.isFinite))
  )
    throw new Error("The LP requires finite coefficients.");
  // Simplex columns represent nonnegative variables. For a variable that
  // can be negative, add a second column so xᵢ = positiveᵢ − negativeᵢ.
  const columns = [];
  model.objective.forEach((_, i) => {
    columns.push({ i, sign: 1 });
    if (
      model.bounds &&
      !(model.bounds[i][0] !== null && model.bounds[i][0] >= 0)
    )
      columns.push({ i, sign: -1 });
  });
  const width = columns.length + 1,
    height = rows.length + 1;
  const matrix = new Float64Array(width * height);
  const variableAtPosition = Int32Array.from(
    { length: width + height },
    (_, i) => i,
  );
  const tableau = {
    width,
    height,
    matrix,
    variableAtPosition,
    positionOfVariable: variableAtPosition.slice(),
  };
  const objectiveScale = Math.max(...model.objective.map(Math.abs)) || 1;
  columns.forEach(({ i, sign }, j) => {
    matrix[j + 1] =
      (orientation(model) * sign * model.objective[i]) / objectiveScale;
  });
  rows.forEach((row, r) => {
    const offset = (r + 1) * width;
    matrix[offset] = row[n];
    columns.forEach(
      ({ i, sign }, j) => (matrix[offset + j + 1] = sign * row[i]),
    );
  });
  const [status] = phase1(tableau, {
    precision: 1e-12,
    maxPivots: 8192,
    checkCycles: false,
  });
  if (status === "infeasible" || status === "unbounded") return { status };
  if (status !== "optimal") throw new Error("Simplex reached its pivot limit.");
  const point = Array(n).fill(0);
  columns.forEach(({ i, sign }, j) => {
    const row = tableau.positionOfVariable[j + 1] - width;
    if (row >= 0) point[i] += sign * matrix[row * width];
  });
  const bound = dot(model.objective, point);
  if (!Number.isFinite(bound) || !feasible(point, rows))
    throw new Error("The relaxation failed its numerical checks.");
  return { status, point, bound };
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
          node.lp.point?.length !== this.model.objective.length ||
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
              : "All variable values are integers."),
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
