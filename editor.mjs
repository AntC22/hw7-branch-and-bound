import { assignment, variable } from "./solver.mjs?v=2";

const id = (name) => document.getElementById(name);
const list = id("constraint-fields");
const dialog = id("editor");

function addRow([a = 1, b = 1, rhs = 0, op = "≤"] = []) {
  const row = document.createElement("div");
  row.className = "constraint-row";
  row.innerHTML = `<label>x₁<input type="number" step="any" required></label>
    <label>x₂<input type="number" step="any" required></label>
    <label>Relation<select><option>≤</option><option>≥</option><option>=</option></select></label>
    <label>RHS<input type="number" step="any" required></label>
    <button type="button" class="remove" aria-label="Remove constraint">×</button>`;
  const [first, second, right] = row.querySelectorAll("input");
  first.value = a;
  second.value = b;
  right.value = rhs;
  row.querySelector("select").value = op;
  row.querySelector("button").onclick = () => {
    row.remove();
    id("add-row").focus();
  };
  list.append(row);
  return first;
}

function fill(model) {
  id("sense").value = model.sense;
  model.objective.forEach((c, i) => (id("c" + (i + 1)).value = c));
  list.replaceChildren();
  model.constraints.forEach(addRow);
  model.bounds.forEach(([lo, hi], i) => {
    id("lo" + (i + 1)).value = lo ?? "";
    id("hi" + (i + 1)).value = hi ?? "";
  });
  id("editor-error").textContent = "";
}

function readModel() {
  const bounds = [1, 2].map((i) =>
    ["lo", "hi"].map((prefix) => {
      const input = id(prefix + i);
      return input.value === "" ? null : input.valueAsNumber;
    }),
  );
  for (const [i, [lo, hi]] of bounds.entries()) {
    if (lo !== null && hi !== null && lo > hi) {
      id("lo" + (i + 1)).focus();
      throw new Error(
        "The lower bound for " +
          variable(i) +
          " must be at most its upper bound.",
      );
    }
  }
  const constraints = Array.from(list.children, (row) => {
    const values = Array.from(
      row.querySelectorAll("input"),
      (input) => input.valueAsNumber,
    );
    return [...values, row.querySelector("select").value];
  });
  return {
    sense: id("sense").value,
    objective: [id("c1").valueAsNumber, id("c2").valueAsNumber],
    constraints,
    bounds,
  };
}

export function connectEditor(current, pause, apply) {
  id("edit").onclick = () => {
    pause();
    fill(current());
    dialog.showModal();
  };
  id("add-row").onclick = () => addRow().focus();
  id("load-hw").onclick = () => fill(assignment);
  id("cancel-edit").onclick = () => dialog.close();
  id("model-form").onsubmit = (event) => {
    event.preventDefault();
    try {
      const model = readModel();
      apply(model);
      dialog.close();
      id("next").focus();
    } catch (error) {
      id("editor-error").textContent = error.message;
    }
  };
}
