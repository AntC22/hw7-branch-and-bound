# HW 7 · Branch & Bound

[Open the interactive solver](https://antc22.github.io/hw7-branch-and-bound/)

Maximize **8x₁ + 11x₂** subject to **5x₁ + 7x₂ ≤ 40**, **4x₁ + 2x₂ ≤ 24**, and **x₁, x₂ ∈ ℤ, x₁, x₂ ≥ 0**.

## Run locally

From the repository root, run `python3 -m http.server 8000` and open [localhost:8000](http://localhost:8000/). GitHub Pages serves the same files from the root of `main`. The app has no build step, external dependencies, or WASM assets.

## Follow a run

Select **Start solver** to see the root LP solution. **Next Step** alternates between solving a node and making its branching or pruning decision. **Auto Run** advances once per second. **Pause** holds the current state and **Reset** restores the pending root. Select any node to inspect its LP result and inherited constraints. Use the zoom buttons and scroll the tree to inspect distant branches.

## Implementation

- `solver.mjs` implements both the LP relaxation and the branch-and-bound state machine. The LP routine is written specifically for two nonnegative variables and uses no LP or MIP library. It intersects pairs of constraint boundaries, keeps feasible vertices, and maximizes over those vertices. Nonnegativity ensures every nonempty feasible region has a vertex. A separate recession-direction test checks whether the objective can increase indefinitely.
- Each node keeps all original constraints and all cuts on its path. The search visits nodes breadth-first. At a fractional LP solution it branches on the first fractional coordinate in x₁, x₂ order, adding its floor branch before its ceiling branch.
- An infeasible relaxation closes the node. A bound at most the incumbent plus the absolute tolerance of 10⁻⁸ closes the node by bound. An improving integer LP solution becomes the incumbent. Feasibility and integrality checks use the same tolerance. Display rounding never feeds back into the algorithm.
- An LP failure or unbounded relaxation stops the search with an unresolved integer result. An empty queue establishes optimality when an incumbent exists and proves integer infeasibility otherwise.
- `app.mjs` handles playback, the feasible-region diagram, tree layout, and node inspection. The generated-node count includes pending nodes. The LP count includes completed solves, including infeasible relaxations. Each explored node in this assignment has one completed solve.

## Verification

Run `node --test solver.test.mjs` with Node.js 20 or later. The tests check the LP bound using a dual certificate, independently enumerate integer points, verify every branch and inherited constraint, and exercise pruning, incumbent updates, integer and infeasible roots, unbounded relaxations, and solver failures.

The root LP reaches **572/9** at **(44/9, 20/9)**. The unique integer optimum is **63 at (1, 5)**. The stated search rules generate and explore **13 nodes**.
