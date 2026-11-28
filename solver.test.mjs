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
