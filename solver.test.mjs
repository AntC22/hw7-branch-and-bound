import test from "node:test";
import assert from "node:assert/strict";
import {
  Search,
  assignment,
  EPS,
  feasible,
  rowsFor,
  relaxation,
  fractional,
} from "./solver.mjs";

function run(model = assignment, solve = relaxation) {
  const s = new Search(model, solve);
  while (!["complete", "stopped"].includes(s.phase)) {
    assert.ok(s.history.length < 1000);
    s.step();
    if (s.phase === "complete") {
      assert.equal(s.queue.length, 0);
      assert.equal(s.active, null);
    } else
      assert.ok(
        s.history.every((event) => event.title !== "Optimality proved"),
      );
  }
  return s;
}

test("root LP agrees with an independent primal and dual certificate", () => {
  const lp = relaxation(assignment);
  // Multiplying the two inequalities by 14/9 and 1/18 gives the objective.
  const weights = [14 / 9, 1 / 18];
  for (const j of [0, 1])
    assert.ok(
      Math.abs(
        weights[0] * assignment.constraints[0][j] +
          weights[1] * assignment.constraints[1][j] -
          assignment.objective[j],
      ) < EPS,
    );
  assert.ok(Math.abs(lp.bound - (40 * weights[0] + 24 * weights[1])) < EPS);
  assert.ok(
    Math.abs(lp.point[0] - 44 / 9) < EPS &&
      Math.abs(lp.point[1] - 20 / 9) < EPS,
  );
});

test("independent exhaustive integer enumeration matches the completed search", () => {
  const candidates = [];
  for (let x = 0; x <= Math.floor(24 / 4); x++)
    for (let y = 0; y <= Math.floor(40 / 7); y++)
      if (5 * x + 7 * y <= 40 && 4 * x + 2 * y <= 24)
        candidates.push({ point: [x, y], value: 8 * x + 11 * y });
  candidates.sort((a, b) => b.value - a.value);
  assert.ok(candidates[0].value > candidates[1].value);
  const s = run();
  assert.deepEqual(s.incumbent.point, candidates[0].point);
  assert.equal(s.incumbent.value, candidates[0].value);
  assert.equal(s.solved, 13);
  assert.equal(s.nodes.length, s.solved);
  assert.deepEqual(
    s.nodes.filter((n) => n.status === "integer").map((n) => n.lp.bound),
    [62, 63],
  );
  assert.equal(s.nodes.filter((n) => n.status === "infeasible").length, 2);
  assert.equal(s.nodes.filter((n) => n.status === "bound").length, 3);
});

test("each child inherits all cuts and uses floor or ceiling of the chosen variable", () => {
  const s = run();
  for (const n of s.nodes) {
    if (n.lp.point)
      assert.ok(feasible(n.lp.point, rowsFor(assignment, n.cuts)));
    if (n.status !== "branched") continue;
    const [index] = fractional(n.lp.point);
    for (const [side, id] of n.children.entries()) {
      const child = s.nodes[id];
      assert.equal(child.parent, n.id);
      assert.deepEqual(child.cuts, [
        ...n.cuts,
        {
          index,
          op: side ? "≥" : "≤",
          value: (side ? Math.ceil : Math.floor)(n.lp.point[index]),
        },
      ]);
      if (child.lp.point) assert.ok(child.lp.bound <= n.lp.bound + EPS);
    }
  }
});

test("integer root and infeasible root close with the appropriate proof", () => {
  const s = run({
    objective: [1, 1],
    constraints: [
      [1, 0, 3],
      [0, 1, 2],
    ],
  });
  assert.deepEqual(s.incumbent.point, [3, 2]);
  assert.equal(s.nodes.length, 1);
  const f = run({ objective: [1, 1], constraints: [[1, 0, -1]] });
  assert.equal(f.phase, "complete");
  assert.equal(f.incumbent, null);
  assert.equal(f.history.at(-1).title, "Integer infeasibility proved");
});

test("unbounded or failed LP stops the search without a false integer conclusion", () => {
  const unbounded = run({ objective: [1, 0], constraints: [[0, 1, 2]] });
  assert.equal(unbounded.phase, "stopped");
  assert.equal(unbounded.nodes[0].lp.status, "unbounded");
  for (const solver of [
    () => {
      throw new Error("test failure");
    },
    () => ({ status: "unknown" }),
    () => ({ status: "optimal", point: [NaN, 1], bound: 9 }),
  ]) {
    const failure = run(assignment, solver);
    assert.equal(failure.phase, "stopped");
    assert.equal(failure.solved, 0);
    assert.equal(failure.nodes[0].status, "unresolved");
  }
});

test("an unbounded feasible set can have a finite maximum", () => {
  const lp = relaxation({ objective: [0, 1], constraints: [[0, 1, 2]] });
  assert.equal(lp.status, "optimal");
  assert.equal(lp.bound, 2);
});

test("minimization uses a lower bound, updates incumbents downward and prunes correctly", () => {
  const model = { ...assignment, sense: "min", objective: [-8, -11] };
  const s = run(model);
  assert.equal(s.phase, "complete");
  assert.deepEqual(s.incumbent.point, [1, 5]);
  assert.deepEqual(
    s.nodes.filter((n) => n.status === "integer").map((n) => n.lp.bound),
    [-62, -63],
  );
  assert.ok(s.nodes.some((n) => n.status === "bound"));
  assert.ok(s.nodes[0].lp.bound < -63);
  assert.ok(s.history.some((e) => e.message.includes("lower bound")));
});

test("negative bounds, equality, ≥ rows, free coordinates and fractional endpoints", () => {
  const model = {
    sense: "min",
    objective: [1, 2],
    bounds: [
      [-5.5, 3.5],
      [null, null],
    ],
    constraints: [
      [1, 1, -2, "="],
      [0, 1, -1.5, "≥"],
    ],
  };
  const s = run(model);
  assert.deepEqual(s.incumbent.point, [-1, -1]);
  assert.equal(s.incumbent.value, -3);
  assert.equal(
    run({
      ...model,
      bounds: [
        [0.2, 0.8],
        [null, null],
      ],
    }).incumbent,
    null,
  );
  assert.equal(
    relaxation({
      sense: "min",
      objective: [1, 0],
      bounds: [
        [null, null],
        [null, null],
      ],
      constraints: [],
    }).status,
    "unbounded",
  );
  assert.equal(
    relaxation({
      sense: "min",
      objective: [1, 0],
      bounds: [
        [null, null],
        [null, null],
      ],
      constraints: [[1, 0, -5, "≥"]],
    }).bound,
    -5,
  );
  assert.equal(
    relaxation({
      sense: "max",
      objective: [0, 0],
      bounds: [
        [null, null],
        [null, null],
      ],
      constraints: [],
    }).bound,
    0,
  );
});

test("custom models match exhaustive enumeration across both senses and all relations", () => {
  let seed = 4837;
  function integer(lo, hi) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return lo + (seed % (hi - lo + 1));
  }
  for (let n = 0; n < 150; n++) {
    const model = {
      sense: n % 2 ? "min" : "max",
      bounds: [
        [-3.5, 4],
        [-4, 3.5],
      ],
      objective: [integer(-3, 3), integer(-4, 4)],
      constraints: Array.from({ length: integer(0, 4) }, () => [
        integer(-3, 3),
        integer(-3, 3),
        integer(-7, 7),
        ["≤", "≥", "="][integer(0, 2)],
      ]),
    };
    const values = [];
    for (let x = -3; x <= 4; x++)
      for (let y = -4; y <= 3; y++)
        if (
          model.constraints.every(([a, b, c, op]) => {
            const lhs = a * x + b * y;
            return op === "≤" ? lhs <= c : op === "≥" ? lhs >= c : lhs === c;
          })
        )
          values.push(model.objective[0] * x + model.objective[1] * y);
    const s = run(model);
    assert.equal(s.phase, "complete", JSON.stringify(model));
    assert.ok(
      (s.incumbent?.value ?? null) ===
        (values.length
          ? (model.sense === "min" ? Math.min : Math.max)(...values)
          : null),
      JSON.stringify(model),
    );
  }
});

test("third-variable branching preserves earlier coordinates and proves the optimum", () => {
  const model = {
    sense: "max",
    objective: [1, 2, 5],
    bounds: [
      [1, 1],
      [2, 2],
      [null, null],
    ],
    constraints: [[0, 0, 2, 3, "≤"]],
  };
  const s = run(model);
  assert.deepEqual(s.nodes[0].lp.point, [1, 2, 1.5]);
  assert.deepEqual(s.nodes[1].cuts, [{ index: 2, op: "≤", value: 1 }]);
  assert.deepEqual(s.nodes[2].cuts, [{ index: 2, op: "≥", value: 2 }]);
  assert.deepEqual(s.incumbent.point, [1, 2, 1]);
  assert.equal(s.incumbent.value, 10);
  assert.equal(s.nodes[2].status, "infeasible");
});

test("three-variable integer models agree with enumeration for both objective senses", () => {
  let state = 783;
  function random(lo, hi) {
    state = (1664525 * state + 1013904223) >>> 0;
    return lo + (state % (hi - lo + 1));
  }
  for (let sample = 0; sample < 100; sample++) {
    const objective = Array.from({ length: 3 }, () => random(-3, 3));
    const constraints = Array.from({ length: 3 }, () => [
      random(-3, 3),
      random(-3, 3),
      random(-3, 3),
      random(-5, 6),
      ["≤", "≥", "="][random(0, 2)],
    ]);
    const model = {
      sense: sample % 2 ? "max" : "min",
      objective,
      constraints,
      bounds: [
        [-2.5, 2],
        [-2, 2.5],
        [-2, 2],
      ],
    };
    const values = [];
    for (let x = -2; x <= 2; x++)
      for (let y = -2; y <= 2; y++)
        for (let z = -2; z <= 2; z++) {
          if (
            constraints.every(([a, b, c, rhs, op]) => {
              const v = a * x + b * y + c * z;
              return op === "=" ? v === rhs : op === "≤" ? v <= rhs : v >= rhs;
            })
          )
            values.push(objective[0] * x + objective[1] * y + objective[2] * z);
        }
    const s = run(model);
    assert.equal(s.phase, "complete");
    assert.ok(
      (s.incumbent?.value ?? null) ===
        (values.length
          ? (model.sense === "min" ? Math.min : Math.max)(...values)
          : null),
      JSON.stringify(model),
    );
  }
});

test("one and twelve dimensions, signed free variables and unbounded later coordinates", () => {
  assert.equal(
    run({
      objective: [-1],
      constraints: [[1, -3.5, "≥"]],
      bounds: [[null, null]],
    }).incumbent.value,
    3,
  );
  const objective = Array(12).fill(1);
  const model = {
    sense: "min",
    objective,
    constraints: [],
    bounds: objective.map(() => [-2, 2]),
  };
  assert.deepEqual(run(model).incumbent.point, Array(12).fill(-2));
  model.bounds[11] = [null, 0];
  assert.equal(relaxation(model).status, "unbounded");
});
