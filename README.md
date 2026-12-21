# Rattle Diff

Catch changes to a Solana program's public interface before an upgrade. Compare two native Rattle IDLs in your browser or a CI job. Both use [the same comparison code](diff.js) and have zero package dependencies.

![Meter example showing four breaking changes and one new instruction](preview.png)

### Browser

Save [the standalone viewer](https://github.com/mk-murayama/rattle-kit/raw/refs/heads/main/diff/rattle-diff.html) and open it locally. Alternatively, download this directory and open `index.html` in a current browser. Keep the adjacent JS and CSS files together. If local files are restricted, run `python3 -m http.server 9000 --bind 127.0.0.1` here and open http://127.0.0.1:9000. Choose two JSON files up to 2 MiB each. The page compares them locally. Filter by severity or save the complete report as JSON.

### Terminal

From this directory with Node 22 or later, run the following example. It intentionally exits with status 1.

```sh
node cli.js examples/before.json examples/after.json
```

The updated [Meter](examples/after.rt) needs a signing viewer, reads a narrower scale argument and adds a field to stored data. Existing accounts may need migration. The new epoch instruction alone would be additive.

| Severity | Examples | Default | With `--strict` |
| --- | --- | --- | --- |
| Breaking | Removed declaration, discriminator or type change, argument order, new signer, data size or offset change | Fail | Fail |
| Review | Relaxed signer rule, field rename in place, error message or unknown property change | Pass | Fail |
| Added | New top-level declaration | Pass | Pass |

Use `--json` for a list of changes with level, path, message, from and to. Missing values appear as null. Large integer literals outside the safe JS range are exported as decimal strings. Exit codes are 0 for pass, 1 for policy failure and 2 for an input or usage error.

### Check an upgrade

Keep the previous compiler output in version control. Run from this directory with [rattlec](https://github.com/RattleSolana/rattlec) on PATH.

```sh
rattlec build examples/before.rt --strict -o before.so --idl before.json
rattlec build examples/after.rt --strict -o after.so --idl after.json
node cli.js before.json after.json --strict --json > changes.json
```

Run `node --test test.js` for the regression suite. Fixtures use compiler revision `eee9c6df9c64ac21383cff5d95dbcc9b195991e5`.

### Scope

Use compiler-generated **rattle/0.1** JSON. Top-level declarations match by name. Account lists, arguments and fields match by position. Renaming an instruction appears as removal and addition. Program filename changes are ignored. A change can produce several findings. The policy is conservative and can flag compatible changes.

Input checks catch common mistakes such as duplicate tags. They do not constitute full schema validation. The tool cannot detect changes to program logic, authorization checks absent from the IDL or the meaning of a field whose declaration stayed the same. Always review migrations and test old clients against the new program.

Independent project. MIT licensed.

### Single-file build

Run `node bundle.js > rattle-diff.html` to embed the CSS, JavaScript and sample in one document. The build computes a content security policy for the embedded assets. There is no CDN or installation step.
