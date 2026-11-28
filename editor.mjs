import { mathHTML } from "./notation.mjs?v=4";
import { assignment, variable } from "./solver.mjs?v=4";

const id = (name) => document.getElementById(name);
const list = id("constraint-fields");
const variables = id("variables");
const dialog = id("editor");

function numberField(name, value, placeholder) {
  const input = document.createElement("input");
  input.type = "number";
  input.step = "any";
  input.required = placeholder === undefined;
  input.value = value ?? "";
  input.setAttribute("aria-label", name);
  if (placeholder) input.placeholder = placeholder;
  return input;
}

function addCoefficient(group, i, value) {
  const label = document.createElement("label");
  label.innerHTML = mathHTML(variable(i));
  label.append(numberField(variable(i) + " constraint coefficient", value));
  group.append(label);
}

function addVariable(coefficient = 0, bounds = [0, null]) {
  const i = variables.rows.length,
    name = variable(i);
  const row = variables.insertRow();
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.innerHTML = mathHTML(name);
  row.append(heading);
  const input = numberField(name + " objective coefficient", coefficient);
  row.insertCell().append(input);
  row.insertCell().append(numberField(name + " lower bound", bounds[0], "−∞"));
  row.insertCell().append(numberField(name + " upper bound", bounds[1], "+∞"));
  for (const group of list.querySelectorAll(".coefficients"))
    addCoefficient(group, i, 0);
  id("remove-variable").disabled = variables.rows.length <= 1;
  return input;
}

function removeLastVariable() {
  if (variables.rows.length <= 1) return;
  variables.deleteRow(-1);
  for (const group of list.querySelectorAll(".coefficients"))
    group.lastElementChild.remove();
  id("remove-variable").disabled = variables.rows.length <= 1;
}

function addRow(data) {
  const n = variables.rows.length;
  const row = document.createElement("div");
  row.className = "constraint-row";
  row.innerHTML = `<div class="coefficients"></div><div class="row-end">
    <label>Relation<select><option>≤</option><option>≥</option><option>=</option></select></label>
    <label class="rhs">RHS</label><button type="button" class="remove" aria-label="Remove constraint">×</button></div>`;
  const group = row.querySelector(".coefficients");
  for (let i = 0; i < n; i++) addCoefficient(group, i, data?.[i] ?? 0);
  row
    .querySelector(".rhs")
    .append(numberField("Right-hand side", data?.[n] ?? 0));
  row.querySelector("select").value = data?.[n + 1] ?? "≤";
  row.querySelector("button").onclick = () => {
    row.remove();
    id("add-row").focus();
  };
  list.append(row);
  return group.querySelector("input");
}

function fill(model) {
  id("sense").value = model.sense;
  list.replaceChildren();
  variables.replaceChildren();
  model.objective.forEach((c, i) => addVariable(c, model.bounds[i]));
  model.constraints.forEach(addRow);
  id("editor-error").textContent = "";
}

function readModel() {
  const objective = [],
    bounds = [];
  for (const [i, row] of Array.from(variables.rows).entries()) {
    const [coefficient, lower, upper] = row.querySelectorAll("input");
    const lo = lower.value === "" ? null : lower.valueAsNumber;
    const hi = upper.value === "" ? null : upper.valueAsNumber;
    if (lo !== null && hi !== null && lo > hi) {
      lower.focus();
      throw new Error(
        "The lower bound for " +
          variable(i) +
          " must be at most its upper bound.",
      );
    }
    objective.push(coefficient.valueAsNumber);
    bounds.push([lo, hi]);
  }
  const constraints = Array.from(list.children, (row) => [
    ...Array.from(
      row.querySelectorAll("input"),
      (input) => input.valueAsNumber,
    ),
    row.querySelector("select").value,
  ]);
  return { sense: id("sense").value, objective, bounds, constraints };
}

export function connectEditor(current, pause, apply) {
  id("edit").onclick = () => {
    pause();
    fill(current());
    dialog.showModal();
  };
  id("add-variable").onclick = () => addVariable().focus();
  id("remove-variable").onclick = removeLastVariable;
  id("add-row").onclick = () => addRow().focus();
  id("load-hw").onclick = () => fill(assignment);
  id("cancel-edit").onclick = () => dialog.close();
  id("model-form").onsubmit = (event) => {
    event.preventDefault();
    try {
      apply(readModel());
      dialog.close();
      id("next").focus();
    } catch (error) {
      id("editor-error").innerHTML = mathHTML(error.message);
    }
  };
}
