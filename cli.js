#!/usr/bin/env node
"use strict";
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { compare, parse, stringify, markdown, guidance } = require("./diff.js");

const help = `Usage
  rattle-diff BEFORE.json AFTER.json [--strict] [--json | --markdown] [--explain]
  rattle-diff --demo[=anchor|legacy|rattle]

Use - for either file to read JSON from stdin.
  --strict     Fail on review findings as well as breaking changes
  --explain    Add checks for reviewers to text or Markdown
  --json       Emit machine-readable changes
  --markdown   Print a Markdown review table
  --demo       Compare two bundled Anchor IDLs (intentionally exits 1)

Exit codes   0 pass    1 policy failure    2 invalid input`;

function load(path, side) {
  try {
    const data = readFileSync(path === "-" ? 0 : path);
    return parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  } catch (error) {
    throw new Error(side + " input — " + error.message);
  }
}

function main(args) {
  const flags = args.filter((a) => a.startsWith("--"));
  const paths = args.filter((a) => !a.startsWith("--"));
  if (flags.includes("--version")) {
    console.log(require("./package.json").version);
    return 0;
  }
  if (flags.includes("--help")) {
    console.log(help);
    return 0;
  }
  const demos = flags.filter((f) =>
    /^--demo(=(anchor|legacy|rattle))?$/.test(f),
  );
  const json = flags.includes("--json"),
    md = flags.includes("--markdown"),
    explain = flags.includes("--explain");
  if (demos.length === 1 && paths.length === 0) {
    const ext =
      demos[0] === "--demo=rattle"
        ? ""
        : demos[0] === "--demo=legacy"
          ? ".legacy"
          : ".anchor";
    for (const version of ["before", "after"])
      paths.push(join(__dirname, "examples", version + ext + ".json"));
  } else if (demos.length)
    throw new Error("Pass a demo or two files. Run --help for usage.");
  if (
    paths.length !== 2 ||
    paths.every((p) => p === "-") ||
    (json && (md || explain)) ||
    flags.some(
      (f) =>
        !["--json", "--strict", "--markdown", "--explain", ...demos].includes(
          f,
        ),
    )
  )
    throw new Error("Invalid arguments. Run --help for usage.");

  const changes = compare(load(paths[0], "Before"), load(paths[1], "After"));
  if (json) console.log(stringify(changes, 2));
  else if (md) process.stdout.write(markdown(changes, { explain }));
  else {
    for (const change of changes) {
      const { level, path, message, from, to, usedBy } = change;
      console.log(
        level.toUpperCase().padEnd(9),
        stringify(path).slice(1, -1),
        "—",
        message,
      );
      if (usedBy)
        console.log(
          "          Used by " + stringify(usedBy.join(", ")).slice(1, -1),
        );
      console.log("          " + stringify(from) + " → " + stringify(to));
      if (explain) console.log("          " + guidance(change));
    }
    if (!changes.length) console.log("No interface changes detected.");
  }
  return changes.some(
    (c) =>
      c.level === "breaking" ||
      (flags.includes("--strict") && c.level === "review"),
  )
    ? 1
    : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(stringify(error.message).slice(1, -1));
  process.exitCode = 2;
}
