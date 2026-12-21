"use strict";
const { parse, stringify, compare, levels, format, markdown } = RattleDiff;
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

async function refresh() {
  const current = ++generation;
  el("filters").replaceChildren();
  el("rows").replaceChildren();
  changes = [];
  el("search").value = "";
  for (const id of ["md", "save", "swap", "search"]) el(id).disabled = true;
  const status = el("status");
  status.className = "";
  const files = [el("old").files[0], el("new").files[0]];
  const example = files.every((f) => !f);
  ["oldName", "newName"].forEach((id, i) => {
    el(id).textContent =
      files[i]?.name ??
      (example
        ? ["before.json", "after.json"][reversed ? 1 - i : i]
        : "Select a file");
  });
  if (!example && !files.every(Boolean)) {
    status.textContent = "Choose the other file to compare.";
    return;
  }
  try {
    if (files.some((f) => f?.size > 2 ** 21))
      throw new Error("Choose files up to 2 MiB.");
    status.textContent = "Reading files…";
    const pair = example
      ? reversed
        ? [sample[1], sample[0]]
        : sample
      : await Promise.all(files.map(async (f) => parse(await f.text())));
    if (generation !== current) return;
    changes = compare(...pair);
    status.textContent = example
      ? "Meter example · Rattle"
      : "Local files · " + format(pair[0]);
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
    for (const id of ["md", "save", "swap", "search"]) el(id).disabled = false;
  } catch (error) {
    if (generation !== current) return;
    status.className = "error";
    status.textContent = error.message;
  }
}
el("old").onchange = el("new").onchange = refresh;
el("search").oninput = () => show(active);
el("swap").onclick = () => {
  const a = el("old"),
    b = el("new");
  if (!a.files.length) reversed = !reversed;
  else {
    const oldList = a.files;
    a.files = b.files;
    b.files = oldList;
  }
  refresh();
};
el("reset").onclick = () => {
  reversed = false;
  el("old").value = el("new").value = "";
  refresh();
};
function download(md) {
  const link = document.createElement("a");
  link.download = md ? "rattle-diff.md" : "rattle-diff.json";
  link.href = URL.createObjectURL(
    new Blob([md ? markdown(changes) : stringify(changes, 2)], {
      type: md ? "text/markdown" : "application/json",
    }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
el("save").onclick = () => download(false);
el("md").onclick = () => download(true);
refresh();
