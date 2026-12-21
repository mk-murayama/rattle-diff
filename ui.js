"use strict";
const { parse, stringify, compare, levels, format, markdown, guidance } =
  RattleDiff;
const el = (id) => document.getElementById(id);
const create = (type, text) => {
  const node = document.createElement(type);
  node.textContent = text;
  return node;
};
let changes = [],
  generation = 0,
  active = "all",
  reversed = false;

function show(filter) {
  active = filter;
  const search = el("search").value.toLowerCase().trim();
  for (const button of el("filters").children)
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.level === filter),
    );
  const rows = el("rows");
  rows.replaceChildren();
  for (const item of changes) {
    if (filter !== "all" && filter !== item.level) continue;
    if (search && !stringify(item).toLowerCase().includes(search)) continue;
    const row = document.createElement("article");
    const badge = create("span", item.level.toUpperCase());
    badge.className = "badge " + item.level;
    const title = document.createElement("div");
    title.append(create("code", item.path), create("span", item.message));
    if (item.usedBy)
      title.append(create("span", "Used by " + item.usedBy.join(", ")));
    const display = (v) => (v === null ? "—" : stringify(v));
    row.append(
      badge,
      title,
      create("code", display(item.from) + " → " + display(item.to)),
    );
    const details = document.createElement("details");
    const summary = create("summary", "What to check");
    summary.setAttribute("aria-label", "What to check for " + item.path);
    details.append(summary, create("p", guidance(item)));
    row.append(details);
    rows.append(row);
  }
  if (!rows.children.length)
    rows.append(
      create(
        "p",
        changes.length
          ? "No matching changes."
          : "No interface changes detected.",
      ),
    );
}

const inputs = [el("old"), el("new")];
const sides = ["Before", "After"];
let sources = [null, null];
let demo = "anchor";
let pasteSide = 0;
const maximum = 2 ** 21;

function choose(i, file) {
  demo = null;
  sources[i] = file;
  refresh();
}

async function read(file, i) {
  try {
    if (file.size > maximum) throw new Error("Choose a file up to 2 MiB.");
    return parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      ),
    );
  } catch (error) {
    throw new Error(sides[i] + " file — " + error.message);
  }
}

async function refresh() {
  const current = ++generation;
  el("filters").replaceChildren();
  el("rows").replaceChildren();
  changes = [];
  el("search").value = "";
  for (const id of ["md", "save", "search"]) el(id).disabled = true;
  el("swap").disabled = !demo && !sources.some(Boolean);
  const status = el("status");
  status.className = "";
  for (const button of document.querySelectorAll("[data-demo]")) {
    button.setAttribute("aria-pressed", String(button.dataset.demo === demo));
  }
  const extension = demo === "rattle" ? "" : "." + demo;
  ["oldName", "newName"].forEach((id, i) => {
    const name = demo
      ? ["before", "after"][reversed ? 1 - i : i] + extension + ".json"
      : (sources[i]?.name ?? "Select an IDL");
    el(id).textContent = name;
    el(id).title = name;
  });
  if (!demo && !sources.every(Boolean)) {
    status.textContent =
      "Choose or paste the " + (sources[0] ? "after" : "before") + " IDL.";
    return;
  }
  try {
    status.textContent = "Reading files…";
    const pair = demo
      ? reversed
        ? [...sample[demo]].reverse()
        : sample[demo]
      : await Promise.all(sources.map(read));
    if (generation !== current) return;
    changes = compare(...pair);
    status.textContent =
      (demo ? "Meter example" : "Local comparison") + " · " + format(pair[0]);
    for (const level of ["all", ...levels]) {
      const count = changes.filter(
        (c) => level === "all" || c.level === level,
      ).length;
      const button = create(
        "button",
        level[0].toUpperCase() + level.slice(1) + "  " + count,
      );
      button.dataset.level = level;
      button.onclick = () => show(level);
      el("filters").append(button);
    }
    show("all");
    for (const id of ["md", "save", "search"]) el(id).disabled = false;
  } catch (error) {
    if (generation !== current) return;
    status.className = "error";
    status.textContent = error.message;
  }
}
inputs.forEach((input, i) => {
  input.onchange = () => {
    const file = input.files[0];
    if (file) choose(i, file);
    input.value = "";
  };
});
el("search").oninput = () => show(active);
el("swap").onclick = () => {
  if (demo) reversed = !reversed;
  else sources.reverse();
  refresh();
};
for (const button of document.querySelectorAll("[data-demo]")) {
  button.onclick = () => {
    demo = button.dataset.demo;
    sources = [null, null];
    reversed = false;
    refresh();
  };
}
for (const button of document.querySelectorAll("[data-paste]")) {
  button.onclick = () => {
    pasteSide = Number(button.dataset.paste);
    el("pasteTitle").textContent =
      "Paste " + sides[pasteSide].toLowerCase() + " IDL";
    el("pasteError").textContent = "";
    el("paste").showModal();
    el("source").focus();
  };
}
el("paste").onclose = () => {
  el("source").value = "";
  el("pasteError").textContent = "";
};
el("cancel").onclick = () => el("paste").close();
el("apply").onclick = () => {
  const text = el("source").value;
  const file = new File([text], "Pasted JSON", { type: "application/json" });
  try {
    if (file.size > maximum) throw new Error("Maximum input size is 2 MiB.");
    format(parse(text));
    choose(pasteSide, file);
    el("paste").close();
  } catch (error) {
    el("pasteError").textContent = error.message;
  }
};
function download(md) {
  const link = document.createElement("a");
  link.download = md ? "rattle-diff.md" : "rattle-diff.json";
  link.href = URL.createObjectURL(
    new Blob(
      [md ? markdown(changes, { explain: true }) : stringify(changes, 2)],
      {
        type: md ? "text/markdown" : "application/json",
      },
    ),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
el("save").onclick = () => download(false);
el("md").onclick = () => download(true);
refresh();
