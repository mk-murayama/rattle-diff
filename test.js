"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { compare, parse, stringify } = require("./diff.js");
const before = require("./examples/before.json");
const after = require("./examples/after.json");

function changed(edit, source = before) {
  const target = structuredClone(source);
  edit(target);
  return compare(source, target);
}

test("compiled Meter program", () => {
  const result = compare(before, after);
  assert.deepEqual(
    result.map((c) => c.level),
    ["breaking", "breaking", "breaking", "breaking", "added"],
  );
  assert.deepEqual(
    result.map((c) => c.path),
    [
      "instructions.read.accounts[0].viewer.signer",
      "instructions.read.args[0].scale.type",
      "accounts.Meter.size",
      "accounts.Meter.fields",
      "instructions.epoch",
    ],
  );
});

test("top-level order, program name and JSON key order have no effect", () => {
  assert.deepEqual(
    changed((x) => {
      x.name = "new";
      x.errors.reverse();
      x.instructions.reverse();
      x.instructions[1].args[0] = { type: "u32", name: "scale" };
    }, after),
    [],
  );
});

test("positional account changes and relaxed flags", () => {
  assert.equal(
    changed((x) => x.instructions[0].accounts.reverse())[0].level,
    "breaking",
  );
  assert.equal(
    changed((x) => (x.instructions[0].accounts[0].signer = false), after)[0]
      .level,
    "review",
  );
  assert.equal(
    changed((x) => (x.instructions[0].accounts[1].writable = true))[0].level,
    "breaking",
  );
  assert.equal(
    changed((x) => (x.instructions[0].accounts[1].seeds = [{ const: "v1" }]))[0]
      .level,
    "breaking",
  );
});

test("u64 discriminator values retain the low bits", () => {
  const a = structuredClone(before);
  a.instructions[0].accounts[1].discriminator = parse("18446744073709551614");
  const changes = changed(
    (x) =>
      (x.instructions[0].accounts[1].discriminator = parse(
        "18446744073709551615",
      )),
    a,
  );
  assert.equal(changes.length, 1);
  assert.match(stringify(changes), /18446744073709551615/);
});

test("nested declarations and generated errors", () => {
  for (const section of ["events", "layouts", "types"]) {
    const source = structuredClone(before);
    source[section] = [
      {
        name: "Pair",
        discriminator: [1, 2, 3, 4, 5, 6, 7, 8],
        fields: [
          { name: "a", type: "u8" },
          { name: "b", type: "u8" },
        ],
      },
    ];
    assert.equal(
      changed((x) => x[section][0].fields.reverse(), source)[0].level,
      "breaking",
    );
  }
  assert.equal(changed((x) => (x.errors[0].code = 4000))[0].level, "breaking");
  assert.equal(
    changed((x) => (x.errors[0].msg = "Updated"))[0].level,
    "review",
  );
  assert.equal(
    changed((x) => (x.accounts[0].fields[0].offset = 8))[0].level,
    "breaking",
  );
});

test("detect new attributes, removals, same-position renames and tag changes", () => {
  assert.equal(
    changed((x) => (x.instructions[0].accounts[0].futureRule = true))[0].level,
    "review",
  );
  assert.equal(changed((x) => x.instructions.pop())[0].level, "breaking");
  assert.equal(
    changed((x) => (x.instructions[0].args[0].name = "precision"))[0].level,
    "review",
  );
  assert.equal(
    changed((x) => (x.instructions[0].discriminator = 0))[0].level,
    "breaking",
  );
});

test("reject malformed and duplicate declarations", () => {
  for (const edit of [
    (x) => delete x.idl,
    (x) => delete x.instructions,
    (x) => (x.accounts = null),
    (x) => x.instructions.push({ ...x.instructions[0], name: "duplicate" }),
    (x) => (x.instructions[0].discriminator = 256),
    (x) => x.errors.push(x.errors[0]),
    (x) => delete x.instructions[0].accounts[0].signer,
    (x) => delete x.instructions[0].args[0].type,
  ])
    assert.throws(() => changed(edit));
});

test("CLI exit codes and machine-readable output", () => {
  const run = (...args) =>
    spawnSync(process.execPath, ["cli.js", ...args], {
      cwd: __dirname,
      encoding: "utf8",
    });
  const a = "examples/before.json",
    b = "examples/after.json";
  const out = run(a, b, "--json");
  assert.equal(out.status, 1);
  assert.deepEqual(JSON.parse(out.stdout), compare(before, after));
  assert.equal(run(a, a, "--strict").status, 0);
  assert.equal(run(a, "missing").status, 2);
  assert.equal(run(a, b, "--bad").status, 2);
});

test("browser example mirrors compiled fixtures", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(__dirname + "/sample.js", "utf8");
  assert.deepEqual(
    JSON.parse(source.trim().slice("const sample = ".length, -1)),
    {
      rattle: [before, after],
      anchor: [anchorBefore, anchorAfter],
      legacy: [legacyBefore, legacyAfter],
    },
  );
});

test("single-file build embeds assets with a restrictive policy", () => {
  const out = spawnSync(process.execPath, ["bundle.js"], {
    cwd: __dirname,
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
  assert.equal(
    out.stdout,
    require("node:fs").readFileSync(__dirname + "/rattle-diff.html", "utf8"),
  );
  assert.equal(out.stdout.match(/'sha256-/g).length, 4);
  assert.doesNotMatch(out.stdout, /<script src=|<link rel="stylesheet"/);
  assert.match(out.stdout, /connect-src 'none'/);
});

const anchorBefore = require("./examples/before.anchor.json");
const anchorAfter = require("./examples/after.anchor.json");
const { markdown, format } = require("./diff.js");

test("compiled Anchor fixtures report only the visible interface", () => {
  const changes = compare(anchorBefore, anchorAfter);
  assert.deepEqual(
    changes.map((x) => x.path),
    [
      "instructions.read.accounts[0].viewer.signer",
      "instructions.read.args[0].scale.type",
      "types.Meter.fields",
      "instructions.epoch",
    ],
  );
  assert.equal(format(anchorBefore), "Anchor");
  assert.throws(() => compare(before, anchorBefore), /same IDL format/);
  assert.throws(() => compare({ metadata: { spec: "0.0.9" } }, anchorAfter));
});

test("Anchor omitted flags and empty SPL account tags", () => {
  const idl = structuredClone(anchorBefore);
  idl.accounts = [
    { name: "Mint", discriminator: [] },
    { name: "Wallet", discriminator: [] },
  ];
  idl.errors = [{ code: 0, name: "NoRent" }];
  assert.deepEqual(
    changed((x) => {
      delete x.instructions[0].accounts[0].signer;
      delete x.instructions[0].accounts[0].writable;
    }, idl),
    [],
  );
  assert.equal(
    changed((x) => (x.instructions[0].accounts[0].optional = true), idl)[0]
      .level,
    "review",
  );
  idl.instructions[0].accounts[0].optional = true;
  assert.equal(
    changed((x) => delete x.instructions[0].accounts[0].optional, idl)[0].level,
    "breaking",
  );
});

test("Anchor grouped accounts, returns, program address and PDA changes", () => {
  const idl = structuredClone(anchorBefore);
  idl.instructions[0].accounts = [
    { name: "group", accounts: idl.instructions[0].accounts },
  ];
  for (const edit of [
    (x) => (x.instructions[0].accounts[0].accounts[0].signer = true),
    (x) =>
      (x.instructions[0].accounts[0].accounts[1].pda = {
        seeds: [{ kind: "const", value: [1, 2] }],
      }),
    (x) => (x.instructions[0].returns = "u32"),
    (x) => (x.address = "11111111111111111111111111111112"),
    (x) => (x.types[0].serialization = "borsh"),
  ])
    assert.equal(changed(edit, idl)[0].level, "breaking");
});

test("Anchor struct tuples, aliases and enum variants retain ordering", () => {
  const idl = structuredClone(anchorBefore);
  idl.types = [
    { name: "Tuple", type: { kind: "struct", fields: ["u16", "u32"] } },
    {
      name: "Choice",
      type: { kind: "enum", variants: [{ name: "A" }, { name: "B" }] },
    },
    { name: "Alias", type: { kind: "type", alias: "u64" } },
  ];
  assert.equal(
    changed((x) => x.types[1].type.variants.reverse(), idl)[0].level,
    "breaking",
  );
  assert.equal(changed((x) => x.types[0].type.fields.reverse(), idl).length, 2);
  assert.equal(
    changed((x) => (x.types[2].type.alias = "i64"), idl)[0].level,
    "breaking",
  );
});

test("reject invalid or ambiguous tags", () => {
  for (const tag of [
    [],
    [256],
    [-1],
    [1.5],
    ["1"],
    [3],
    [3, 0],
    [3, 1, 2, 3],
  ]) {
    assert.throws(() =>
      changed((x) => (x.instructions[1].discriminator = tag), anchorAfter),
    );
  }
  assert.throws(() => changed((x) => (x.accounts[0].discriminator = [0])));
  assert.doesNotThrow(() =>
    changed((x) => (x.instructions[1].discriminator = [30]), anchorAfter),
  );
});

test("duplicate keys including escaped forms are rejected", () => {
  assert.throws(() => parse('{"a":1,"\\u0061":2}'), /Duplicate JSON/);
  assert.throws(() => parse('{"a":{"b":1,"b":2}}'), /Duplicate JSON/);
  assert.deepEqual(parse('[{"a":"{\\\"x\\\":1}"},{"a":2}]'), [
    { a: '{"x":1}' },
    { a: 2 },
  ]);
});

test("Markdown keeps untrusted text inside the table", () => {
  const result = markdown(
    changed((x) => (x.errors[0].msg = "<b>hi</b>|@test")),
  );
  assert.ok(result.includes("1 review"));
  assert.doesNotMatch(result, /<b>|@test/);
  assert.equal(result.trim().split("\n").at(-1).split("|").length, 7);
});

test("CLI strict mode distinguishes reviews from additions", () => {
  const fs = require("node:fs"),
    os = require("node:os"),
    path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rattle-diff-"));
  try {
    const file = path.join(dir, "new.json");
    const run = (...flags) =>
      spawnSync(
        process.execPath,
        ["cli.js", "examples/before.json", file, ...flags],
        { cwd: __dirname, encoding: "utf8" },
      );
    const idl = structuredClone(before);
    idl.errors[0].msg = "Edited";
    fs.writeFileSync(file, JSON.stringify(idl));
    assert.equal(run().status, 0);
    assert.equal(run("--strict").status, 1);
    assert.match(run("--markdown").stdout, /1 review/);
    assert.equal(run("--markdown", "--json").status, 2);
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...before,
        instructions: [...before.instructions, after.instructions[1]],
      }),
    );
    assert.equal(run("--strict").status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("all shipped programs remain stable across JSON reserialization", () => {
  const fs = require("node:fs");
  for (const file of fs
    .readdirSync(__dirname + "/examples")
    .filter((f) => f.endsWith(".json"))) {
    const src = parse(fs.readFileSync(__dirname + "/examples/" + file, "utf8"));
    assert.deepEqual(compare(src, parse(stringify(src))), []);
  }
});

test("impact follows account layout and nested argument references across versions", () => {
  const result = compare(before, after);
  assert.deepEqual(
    result.find((x) => x.path === "accounts.Meter.size").usedBy,
    ["epoch", "read"],
  );
  const source = structuredClone(before);
  source.layouts = [
    {
      name: "Cache",
      fields: [{ name: "value", type: "u64", offset: 0 }],
      size: 8,
      align: 8,
    },
  ];
  source.accounts[0].fields[0].type = { defined: "Cache" };
  source.types = [{ name: "Bounds", fields: [{ name: "max", type: "u64" }] }];
  source.instructions[0].args[0].type = { vec: { defined: "Bounds" } };
  const impacts = changed((x) => {
    x.layouts[0].size = 16;
    x.types[0].fields[0].type = "u32";
  }, source);
  assert.equal(impacts.length, 2);
  for (const change of impacts) assert.deepEqual(change.usedBy, ["read"]);
  assert.match(markdown(impacts), /used by read/);
});

test("Anchor account names alone never imply a type relationship", () => {
  const changes = compare(anchorBefore, anchorAfter);
  assert.equal(
    changes.find((c) => c.path === "types.Meter.fields").usedBy,
    undefined,
  );
  const source = structuredClone(anchorBefore);
  source.instructions[0].args[0].type = { defined: { name: "Meter" } };
  assert.deepEqual(
    changed((x) => (x.types[0].type.fields[0].type = "u16"), source)[0].usedBy,
    ["read"],
  );
});

test("removing initialization also changes account lifecycle", () => {
  const source = structuredClone(before);
  source.instructions[0].accounts[1].init = true;
  assert.equal(
    changed((x) => delete x.instructions[0].accounts[1].init, source)[0].level,
    "breaking",
  );
});

const legacyBefore = require("./examples/before.legacy.json");
const legacyAfter = require("./examples/after.legacy.json");

test("legacy Anchor privilege and inline layout changes", () => {
  assert.equal(format(legacyBefore), "Legacy Anchor");
  const result = compare(legacyBefore, legacyAfter);
  assert.deepEqual(
    result.map((c) => c.level),
    ["breaking", "breaking", "breaking", "review", "added"],
  );
  assert.equal(result[0].path, "instructions.read.accounts[0].viewer.signer");
  assert.equal(result[2].path, "accounts.Meter.fields");
  assert.throws(() => compare(legacyBefore, anchorBefore), /same IDL format/);
  assert.throws(() =>
    changed((x) => delete x.instructions[0].accounts[0].isSigner, legacyBefore),
  );
  assert.throws(() =>
    changed((x) => (x.instructions[0].accounts[0].signer = true), legacyBefore),
  );
  assert.throws(() =>
    changed((x) => (x.instructions[0].accounts[0].isMut = true), anchorBefore),
  );
});

test("legacy nested account groups, event fields, aliases and addresses", () => {
  const src = structuredClone(legacyBefore);
  src.metadata = { address: "11111111111111111111111111111111" };
  src.instructions[0].accounts = [
    { name: "actor", accounts: src.instructions[0].accounts },
  ];
  src.events = [
    { name: "Logged", fields: [{ name: "amount", type: "u32", index: false }] },
  ];
  src.types = [{ name: "Amount", type: { kind: "alias", value: "u64" } }];
  for (const edit of [
    (x) => (x.instructions[0].accounts[0].accounts[1].isMut = true),
    (x) => (x.metadata.address += "2"),
    (x) => (x.events[0].fields[0].type = "u64"),
    (x) => (x.types[0].type.value = "u32"),
  ])
    assert.equal(changed(edit, src)[0].level, "breaking");
});

test("a move is one structural finding, without phantom permission changes", () => {
  const moved = changed((x) => x.instructions[0].accounts.reverse(), after);
  assert.equal(moved.length, 1);
  assert.equal(moved[0].path, "instructions.read.accounts");
  const both = changed((x) => {
    const list = x.instructions[0].accounts;
    list.reverse();
    list[0].writable = true;
  }, after);
  assert.deepEqual(
    both.map((c) => c.path),
    [
      "instructions.read.accounts",
      "instructions.read.accounts[0].meter.writable",
    ],
  );
});

test("a new leading argument does not change the types of existing arguments", () => {
  const added = changed((x) =>
    x.instructions[0].args.unshift({ name: "id", type: "u16" }),
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].level, "breaking");
  const renamed = changed(
    (x) => (x.instructions[0].args[0] = { name: "power", type: "u16" }),
  );
  assert.equal(renamed.length, 2);
  assert.equal(renamed[0].level, "breaking");
});

test("CLI demos, reviewer guidance and stdin on either side", () => {
  const run = (args, input) =>
    spawnSync(process.execPath, [__dirname + "/cli.js", ...args], {
      input,
      encoding: "utf8",
    });
  for (const demo of ["--demo", "--demo=rattle", "--demo=legacy"]) {
    const out = run([demo, "--explain", "--markdown"]);
    assert.equal(out.status, 1);
    assert.match(out.stdout, /Checks for reviewers/);
    assert.match(out.stdout, /required signature/);
  }
  const path = __dirname + "/examples/before.json";
  assert.equal(run(["-", path], JSON.stringify(before)).status, 0);
  assert.equal(run([path, "-"], JSON.stringify(after)).status, 1);
  assert.equal(run(["-", "-"], "{}").status, 2);
  assert.equal(run([path, "-"], Buffer.from([255])).status, 2);
  assert.match(run(["-", path], "bad").stderr, /Before input/);
  assert.equal(run(["--demo", "--json", "--explain"]).status, 2);
});
