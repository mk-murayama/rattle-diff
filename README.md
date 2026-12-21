# Rattle Diff

**Will an upgrade break existing Solana clients?** Compare two Rattle or Anchor IDLs before shipping a new program. See changed account permissions, instruction bytes and stored layouts in your browser, a terminal or a pull request report.

[Download the offline viewer](https://github.com/mk-murayama/rattle-diff/raw/refs/heads/main/rattle-diff.html) · [Example IDLs](examples/) · [Python SDK](https://github.com/mk-murayama/rattle-wire) · [Rattle Kit](https://github.com/mk-murayama/rattle-kit)

![Offline comparison of two Solana program interfaces](preview.png)

## Try it in a browser

Save **rattle-diff.html** and open it locally. The example loads immediately. Search for `viewer` to see the new signature requirement. Swap the files to review a rollback. Both file inputs stay on your device. JSON and Markdown downloads include the complete report, even with a filter applied.

Use two native `rattle/0.1` files or two Anchor `metadata.spec = "0.1.0"` files, up to 2 MiB each. A pair must use the same format. If local files are restricted, run `python3 -m http.server 9000 --bind 127.0.0.1` from the checkout and open http://127.0.0.1:9000.

## Try it in a terminal

Use Node 22+ from a checkout. Both examples intentionally exit with code 1. No dependencies or installation step.

```sh
node cli.js examples/before.json examples/after.json
node cli.js examples/before.anchor.json examples/after.anchor.json --markdown
```

To install the command locally, run `npm install --global .` in a checkout and use `rattle-diff --help`. The module and the browser use [the same comparison code](diff.js).

### Read the result

The [updated Meter](examples/after.rt) requires a signer, narrows an argument and adds an epoch field. Rattle reports both the field change and the account size increase. Anchor puts the fields in its type definition and omits the separate size. Existing accounts may require migration. Both reports identify the new epoch instruction as additive.

| Finding | Examples | Default | With `--strict` |
| --- | --- | --- | --- |
| Breaking | Removed declaration, new signer, required account, discriminator, type, offset, account order or program address change | Fail | Fail |
| Review | Relaxed signer rule, field rename in place, error message or unknown property change | Pass | Fail |
| Added | New top-level declaration | Pass | Pass |

Exit codes are **0** for pass, **1** for policy failure and **2** for invalid input or usage. Use `--markdown` for human review or `--json` for a list of changes with `level`, `path`, `message`, `from`, `to` and optional `usedBy`. Missing values appear as null. Large integer literals outside the safe JS range are exported as decimal strings.

### Embed the comparison

```js
const { readFileSync } = require("node:fs");
const { parse, compare, markdown } = require("./diff.js");
const load = path => parse(readFileSync(path, "utf8"));
const report = compare(load("examples/before.json"), load("examples/after.json"));
console.log(markdown(report));
```

Use `parse` on the original JSON text to preserve u64 integers and reject duplicate keys. Use `stringify(report, 2)` from the same module to export large integers safely. These functions and the documented report fields make up the 1.x API. Display wording may change.

## How matching works

- For changes to account data, layouts and types, `usedBy` lists instructions that explicitly reference the declaration in either version. This follows nested references. Anchor account labels alone cannot establish a data type, so the viewer leaves the field out when the link is unknown.
- Match declarations by name. A renamed instruction appears as removal and addition. Program filenames are ignored.
- Compare arguments, instruction accounts and fields by position. Flag renamed fields for review. A change can cause multiple findings.
- Flatten Anchor account groups in order. Omitted signer, writable and optional flags default to false. Check custom tag prefixes. Compare struct fields positionally and enum or alias bodies as a whole. Changes to a type are reported at the type definition.
- Anchor IDLs can omit Rattle checks such as owners and constraints. Prefer native IDLs for Rattle upgrades when available.

This is a conservative review aid. It can flag compatible changes. The input checks cover common errors, not every schema rule. Legacy Anchor IDLs without explicit instruction discriminators are unsupported. Program logic, implicit authorization and migrations need separate tests.

## Verify and rebuild

```sh
npm test
npm run build
```

The tests compare the standalone HTML byte for byte against a fresh build. The bundle embeds the scripts, CSS and demo, with a content security policy that blocks external connections. For optional browser tests run `python -m pip install playwright`, `python -m playwright install chromium` and `python browser_test.py`.

The examples use [rattlec](https://github.com/RattleSolana/rattlec) revision `eee9c6df9c64ac21383cff5d95dbcc9b195991e5`. Rebuild the fixtures from the project root with the following commands. The Anchor fixtures use the compiler's placeholder address.

```sh
for version in before after; do
  rattlec build "examples/$version.rt" --strict -o "$version.so" --idl "examples/$version.json"
  rattlec build "examples/$version.rt" --strict -o "$version.so" --idl-format anchor --idl "examples/$version.anchor.json"
done
```

Independent project. [MIT license](LICENSE).
