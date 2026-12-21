"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const {compare,parse,stringify} = require("./diff.js");
const before = require("./examples/before.json");
const after = require("./examples/after.json");

function changed(edit, source = before) {
  const target = structuredClone(source);
  edit(target);
  return compare(source, target);
}

test("compiled Meter program", () => {
  const result = compare(before,after);
  assert.deepEqual(result.map(c=>c.level), ["breaking","breaking","breaking","breaking","added"]);
  assert.deepEqual(result.map(c=>c.path), [
    "instructions.read.accounts[0].viewer.signer",
    "instructions.read.args[0].scale.type",
    "accounts.Meter.size", "accounts.Meter.fields","instructions.epoch"
  ]);
});

test("top-level order, program name and JSON key order have no effect", () => {
  assert.deepEqual(changed(x => {
    x.name = "new";
    x.errors.reverse();
    x.instructions.reverse();
    x.instructions[1].args[0] = {type:"u32",name:"scale"};
  },after),[]);
});

test("positional account changes and relaxed flags", () => {
  assert.equal(changed(x=>x.instructions[0].accounts.reverse())[0].level,"breaking");
  assert.equal(changed(x=>x.instructions[0].accounts[0].signer=false,after)[0].level,"review");
  assert.equal(changed(x=>x.instructions[0].accounts[1].writable=true)[0].level,"breaking");
  assert.equal(changed(x=>x.instructions[0].accounts[1].seeds=[{const:"v1"}])[0].level,"breaking");
});

test("u64 discriminator values retain the low bits", () => {
  const a = structuredClone(before);
  a.instructions[0].accounts[1].discriminator = parse("18446744073709551614");
  const changes = changed(x=>x.instructions[0].accounts[1].discriminator=parse("18446744073709551615"),a);
  assert.equal(changes.length,1);
  assert.match(stringify(changes), /18446744073709551615/);
});

test("nested declarations and generated errors", () => {
  for (const section of ["events","layouts","types"]) {
    const source = structuredClone(before);
    source[section] = [{name:"Pair",fields:[{name:"a",type:"u8"},{name:"b",type:"u8"}]}];
    assert.equal(changed(x=>x[section][0].fields.reverse(),source)[0].level,"breaking");
  }
  assert.equal(changed(x=>x.errors[0].code=4000)[0].level,"breaking");
  assert.equal(changed(x=>x.errors[0].msg="Updated")[0].level,"review");
  assert.equal(changed(x=>x.accounts[0].fields[0].offset=8)[0].level,"breaking");
});

test("detect new attributes, removals, same-position renames and tag changes", () => {
  assert.equal(changed(x=>x.instructions[0].accounts[0].futureRule=true)[0].level,"review");
  assert.equal(changed(x=>x.instructions.pop())[0].level,"breaking");
  assert.equal(changed(x=>x.instructions[0].args[0].name="precision")[0].level,"review");
  assert.equal(changed(x=>x.instructions[0].discriminator=0)[0].level,"breaking");
});

test("reject malformed and duplicate declarations", () => {
  for (const edit of [
    x=>delete x.idl, x=>delete x.instructions, x=>x.accounts=null,
    x=>x.instructions.push({...x.instructions[0],name:"duplicate"}),
    x=>x.instructions[0].discriminator=256, x=>x.errors.push(x.errors[0]),
    x=>delete x.instructions[0].accounts[0].signer,
    x=>delete x.instructions[0].args[0].type
  ]) assert.throws(()=>changed(edit));
});

test("CLI exit codes and machine-readable output", () => {
  const run = (...args) => spawnSync(process.execPath,["cli.js",...args],{cwd:__dirname,encoding:"utf8"});
  const a = "examples/before.json", b = "examples/after.json";
  const out = run(a,b,"--json");
  assert.equal(out.status,1);
  assert.deepEqual(JSON.parse(out.stdout),compare(before,after));
  assert.equal(run(a,a,"--strict").status,0);
  assert.equal(run(a,"missing").status,2);
  assert.equal(run(a,b,"--bad").status,2);
});

test("browser example mirrors compiled fixtures", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(__dirname+"/sample.js","utf8");
  assert.deepEqual(JSON.parse(source.trim().slice("const sample = ".length,-1)),[before,after]);
});

test("single-file build embeds assets with a restrictive policy", () => {
  const out = spawnSync(process.execPath,["bundle.js"],{cwd:__dirname,encoding:"utf8"});
  assert.equal(out.status,0);
  assert.equal(out.stdout, require("node:fs").readFileSync(__dirname + "/rattle-diff.html","utf8"));
  assert.equal(out.stdout.match(/'sha256-/g).length,4);
  assert.doesNotMatch(out.stdout,/<script src=|<link rel="stylesheet"/);
  assert.match(out.stdout,/connect-src 'none'/);
});
