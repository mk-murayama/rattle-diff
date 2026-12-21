#!/usr/bin/env node
"use strict";
const { readFileSync } = require("node:fs");
const { compare, parse, stringify, markdown } = require("./diff.js");

function main(args) {
  const flags = args.filter((a) => a.startsWith("--"));
  const paths = args.filter((a) => !a.startsWith("--"));
  const usage =
    "Usage: node cli.js BEFORE.json AFTER.json [--json | --markdown] [--strict]";
  if (flags.includes("--version")) {
    console.log(require("./package.json").version);
    return 0;
  }
  if (flags.includes("--help")) {
    console.log(usage);
    return 0;
  }
  if (
    paths.length !== 2 ||
    (flags.includes("--json") && flags.includes("--markdown")) ||
    flags.some((f) => !["--json", "--strict", "--markdown"].includes(f))
  )
    throw new Error(usage);
  const changes = compare(...paths.map((p) => parse(readFileSync(p, "utf8"))));
  if (flags.includes("--json")) console.log(stringify(changes, 2));
  else if (flags.includes("--markdown"))
    process.stdout.write(markdown(changes));
  else {
    for (const { level, path, message, from, to, usedBy } of changes) {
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
