# Rattle Diff

**Catch breaking changes in Solana programs before an upgrade.** See which accounts now require a signature, which arguments changed width and which instructions use a modified type. Compare modern Anchor, legacy Anchor or Rattle IDLs locally.

[**Download the offline viewer**](https://github.com/mk-murayama/rattle-diff/raw/refs/heads/main/rattle-diff.html) · [CLI quickstart](#try-it-in-a-terminal) · [Sample IDLs](examples/) · [Static screenshot](preview.png)

![Filter an Anchor upgrade for a new signer, inspect the suggested check and swap versions to review a rollback](demo.gif)

## Try it in a browser

Save **rattle-diff.html** and open it locally. Select **Breaking**, search for `viewer` and expand **What to check**. Swap the files to review a rollback. The new signature requirement becomes a warning that a required signature was removed.

Choose a file or paste JSON on each side. The browser processes up to 2 MiB per input without uploading your IDLs. JSON and Markdown exports include the entire comparison, regardless of filters. Markdown includes the proposed checks. If local files are restricted, run `python3 -m http.server 9000 --bind 127.0.0.1` in the checkout and open http://127.0.0.1:9000.

| Input pair | What is compared |
| --- | --- |
| Anchor spec `0.1.0` | Explicit discriminators, signer and writable flags, optional accounts, PDAs, grouped accounts and types |
| Legacy Anchor (0.29-style) | `isSigner`, `isMut`, `isOptional`, inline accounts, event fields and types |
| Rattle `rattle/0.1` | Account constraints, offsets, sizes, nested layouts and instruction data |

Both files must use the same format. Legacy IDLs often omit instruction discriminators. Rattle Diff compares the declarations present and does not infer missing tags. To review a format migration, first generate both IDLs with the same toolchain.

## Try it in a terminal

With Node 22+ and npm, run the bundled Anchor example from any directory. This downloads the public release. The comparison itself runs offline. The example intentionally exits with **1** because it includes breaking changes.

```sh
npx --yes --package=https://codeload.github.com/mk-murayama/rattle-diff/tar.gz/refs/tags/v1.1.0 rattle-diff --demo --explain
```

From a checkout, use `node cli.js` directly. There are no runtime dependencies.

```sh
node cli.js --demo=legacy
node cli.js examples/before.json examples/after.json --markdown --explain
node cli.js examples/before.anchor.json examples/after.anchor.json --json
```

### Compare with a Git revision

Run `npm install --global .` from the Rattle Diff checkout to install the command. In your program repository, pipe a tracked IDL from Git into the CLI. Replace the example path with the location of your IDL. Use `-` once for either input.

```sh
git show HEAD:idl/vault.json | rattle-diff - idl/vault.json --markdown --explain > review.md
```

The command reads the committed version from stdin and compares it with your working copy. Use `--strict` to fail on review findings as well. If the input cannot be read, the CLI exits with status 2.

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
- Compare declaration order first. After an insertion, deletion or move, compare attributes by name to avoid reporting false signer or type changes. A same-position rename is flagged for review. Paths use the new index for matched fields.
- Flatten Anchor account groups in order. Omitted signer, writable and optional flags default to false. Check custom tag prefixes. Compare struct fields positionally and enum or alias bodies as a whole. Changes to a type are reported at the type definition.
- Anchor IDLs can omit Rattle checks such as owners and constraints. Prefer native IDLs for Rattle upgrades when available.

This is a conservative review aid. It can flag compatible changes. The input checks cover common errors, not every schema rule. Program logic, implicit authorization and migrations need separate tests.

## Verify and rebuild

```sh
npm test
npm run build
```

The tests compare the standalone HTML byte for byte against a fresh build. The bundle embeds the scripts, CSS and demo, with a content security policy that blocks external connections. For optional browser tests run `python -m pip install playwright`, `python -m playwright install chromium` and `python browser_test.py`.

The legacy examples are hand-written. The modern Anchor and native Rattle fixtures use [rattlec](https://github.com/RattleSolana/rattlec) revision `eee9c6df9c64ac21383cff5d95dbcc9b195991e5`. Rebuild the fixtures from the project root with the following commands. The Anchor fixtures use the compiler's placeholder address.

```sh
for version in before after; do
  rattlec build "examples/$version.rt" --strict -o "$version.so" --idl "examples/$version.json"
  rattlec build "examples/$version.rt" --strict -o "$version.so" --idl-format anchor --idl "examples/$version.anchor.json"
done
```

## Related tools

[**Rattle Wire**](https://github.com/mk-murayama/rattle-wire) traces Rattle instruction bytes in Python. [**Rattle Kit**](https://github.com/mk-murayama/rattle-kit) contains reusable math, quota and ticket programs.

If this caught a breaking change, a GitHub star helps other Solana developers find the project. For a false positive, [open an issue](https://github.com/mk-murayama/rattle-diff/issues/new) with a minimal, public pair of IDLs and the expected result.

Independent project. [MIT license](LICENSE).
