"use strict";

// Both the CLI and the local HTML page execute this module.
const RattleDiff = (() => {
  const sections = [
    "instructions",
    "accounts",
    "layouts",
    "types",
    "events",
    "errors",
  ];
  const levels = ["breaking", "review", "added"];

  function parse(source) {
    // Some account constraints contain u64 literals. Never compare rounded values.
    // Detect duplicate keys, including escaped spellings. JSON.parse alone
    // silently keeps the last occurrence and could mask a changed rule.
    const stack = [];
    for (const match of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
      const token = match[0];
      if (token === "{") stack.push(new Set());
      else if (token === "}") stack.pop();
      else if (stack.length) {
        let i = match.index + token.length;
        while (i < source.length && /\s/.test(source[i])) i++;
        if (source[i] !== ":") continue;
        const key = JSON.parse(token),
          keys = stack.at(-1);
        if (keys.has(key)) throw new Error("Duplicate JSON key " + token);
        keys.add(key);
      }
    }
    return JSON.parse(source, (_, value, context) => {
      if (typeof value !== "number" || Number.isSafeInteger(value))
        return value;
      if (!context?.source || !/^-?\d+$/.test(context.source))
        throw new Error("Use a current browser or Node 22+ for large integers");
      return BigInt(context.source);
    });
  }

  function stringify(value, indent) {
    return JSON.stringify(
      value,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      indent,
    );
  }

  function same(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object")
      return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
    );
  }

  function index(items, group, key = "name") {
    if (!Array.isArray(items)) throw new Error(group + " must be an array");
    const map = new Map();
    for (const item of items) {
      if (!item || typeof item.name !== "string" || !item.name)
        throw new Error("Missing name in " + group);
      if (map.has(item[key]))
        throw new Error("Duplicate " + key + " in " + group);
      map.set(item[key], item);
    }
    return map;
  }

  function format(idl) {
    if (idl?.idl === "rattle/0.1") return "Rattle";
    if (idl?.idl === undefined && idl?.metadata?.spec === "0.1.0")
      return "Anchor";
    if (
      idl?.idl === undefined &&
      idl?.metadata?.spec === undefined &&
      typeof idl?.version === "string" &&
      typeof idl?.name === "string" &&
      Array.isArray(idl?.instructions)
    )
      return "Legacy Anchor";
    throw new Error(
      "Expected Rattle 0.1, Anchor spec 0.1.0 or legacy Anchor IDL",
    );
  }

  function checkTags(items, path, native) {
    const seen = new Set();
    for (const item of items) {
      const tag = item.discriminator;
      if (!native && path === "accounts" && Array.isArray(tag) && !tag.length)
        continue;
      if (
        !Array.isArray(tag) ||
        !tag.length ||
        (native && tag.length !== 8) ||
        tag.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
      )
        throw new Error("Invalid discriminator in " + path + "." + item.name);
      const key = tag.map((n) => String(n).padStart(3, "0")).join(",");
      if (seen.has(key)) throw new Error("Duplicate discriminator in " + path);
      seen.add(key);
    }
    // Anchor custom instruction discriminators must not shadow longer tags.
    if (path === "instructions") {
      const tags = [...seen].sort();
      for (let i = 1; i < tags.length; i++)
        if (tags[i].startsWith(tags[i - 1] + ","))
          throw new Error("Ambiguous instruction prefix");
    }
  }

  function anchorAccounts(items, legacy, prefix = "") {
    const out = [];
    for (const item of index(items, "accounts").values()) {
      const name = prefix + item.name;
      if (item.accounts !== undefined) {
        out.push(...anchorAccounts(item.accounts, legacy, name + "."));
      } else {
        if (legacy) {
          const { isMut, isSigner, isOptional = false, ...rest } = item;
          if (
            ["writable", "signer", "optional"].some((key) =>
              Object.hasOwn(rest, key),
            )
          )
            throw new Error("Mixed Anchor flag formats in " + name);
          out.push({
            ...rest,
            name,
            writable: isMut,
            signer: isSigner,
            optional: isOptional,
          });
          continue;
        }
        if (
          ["isSigner", "isMut", "isOptional"].some((key) =>
            Object.hasOwn(item, key),
          )
        )
          throw new Error("Legacy flags in modern Anchor account " + name);
        const leaf = {
          signer: false,
          writable: false,
          optional: false,
          ...item,
          name,
        };
        if (typeof leaf.optional !== "boolean")
          throw new Error("Invalid optional flag in " + name);
        out.push(leaf);
      }
    }
    return out;
  }

  function anchorType(item) {
    const body = item.type;
    if (!body || !["enum", "struct", "type"].includes(body.kind))
      throw new Error("Unsupported Anchor type " + item.name);
    // Named structs and tuple structs share an ordered list. For enums and
    // aliases keep the full body as the wire type, including variant order.
    if (body.kind !== "struct") {
      if (body.kind === "enum") index(body.variants, item.name + ".variants");
      if (body.kind === "type" && !body.alias) throw new Error("Missing alias");
      return { ...item, fields: [] };
    }
    const { fields = [], ...rest } = body;
    if (!Array.isArray(fields)) throw new Error("Invalid struct fields");
    return {
      ...item,
      type: rest,
      fields: fields.map((f, i) =>
        typeof f?.name === "string" ? f : { name: String(i), type: f },
      ),
    };
  }

  function normalize(idl, kind) {
    if (kind === "Rattle") return idl;
    const legacy = kind === "Legacy Anchor";
    if (!legacy && (typeof idl.address !== "string" || !idl.address))
      throw new Error("Missing Anchor program address");
    for (const group of ["instructions", "accounts", "events", "types"]) {
      index(
        idl[group] === undefined && group !== "instructions" ? [] : idl[group],
        group,
      );
    }
    if (legacy) {
      // Older Anchor records names, privileges and inline types. Do not
      // fabricate missing discriminators or merge distinct IDL dialects.
      for (const group of ["instructions", "accounts", "events"]) {
        for (const item of index(
          idl[group] === undefined ? [] : idl[group],
          group,
        ).values()) {
          if (Object.hasOwn(item, "discriminator"))
            throw new Error("Unexpected explicit tag in legacy " + group);
        }
      }
      const { address, ...metadata } = idl.metadata ?? {};
      return {
        ...idl,
        metadata,
        address: address ?? idl.address,
        instructions: idl.instructions.map((ix) => ({
          ...ix,
          accounts: anchorAccounts(ix.accounts, true),
        })),
        accounts: (idl.accounts ?? []).map(anchorType),
        types: (idl.types ?? []).map((item) =>
          item.type?.kind === "alias"
            ? { ...item, fields: [] }
            : anchorType(item),
        ),
      };
    }
    checkTags(idl.instructions, "instructions", false);
    const { name, ...metadata } = idl.metadata;
    return {
      ...idl,
      metadata,
      instructions: idl.instructions.map((ix) => ({
        ...ix,
        accounts: anchorAccounts(ix.accounts, false),
      })),
      accounts: (idl.accounts ?? []).map((a) => ({ ...a, fields: [] })),
      events: (idl.events ?? []).map((e) => ({ ...e, fields: [] })),
      types: (idl.types ?? []).map(anchorType),
    };
  }

  function validate(idl, kind) {
    const native = kind === "Rattle";
    if (native) index(idl.instructions, "instructions", "discriminator");
    index(idl.errors ?? [], "errors", "code");
    const result = new Map();
    for (const section of sections) {
      const items = index(
        idl[section] === undefined ? [] : idl[section],
        section,
      );
      result.set(section, items);
      if (
        kind !== "Legacy Anchor" &&
        (section === "accounts" || section === "events")
      )
        checkTags(items.values(), section, native);
      for (const item of items.values()) {
        const path = section + "." + item.name;
        if (section === "errors") {
          if (
            !Number.isInteger(item.code) ||
            item.code < (native ? 1 : 0) ||
            item.code > 4294967295
          )
            throw new Error("Invalid code in " + path);
          continue;
        }
        if (section === "instructions") {
          if (
            native &&
            (!Number.isInteger(item.discriminator) ||
              item.discriminator < 0 ||
              item.discriminator > 255)
          )
            throw new Error("Invalid discriminator in " + path);
          for (const account of index(
            item.accounts,
            path + ".accounts",
          ).values()) {
            if (
              typeof account.signer !== "boolean" ||
              (kind !== "Rattle" && typeof account.optional !== "boolean") ||
              typeof account.writable !== "boolean"
            )
              throw new Error("Invalid account flags in " + path);
          }
        }
        const list = section === "instructions" ? item.args : item.fields;
        for (const field of index(list, path).values()) {
          if (!(
            (typeof field.type === "string" && field.type.length) ||
            (field.type &&
              typeof field.type === "object" &&
              !Array.isArray(field.type) &&
              Object.keys(field.type).length)
          ))
            throw new Error("Missing type in " + path);
        }
      }
    }
    return result;
  }

  // Follow explicit references only. In particular, an Anchor account label
  // alone cannot identify the type stored in that account.
  function collectUsage(schema, usage) {
    for (const ix of schema.get("instructions").values()) {
      const visited = new Set();
      function visit(section, name) {
        const key = section + "." + name;
        const declaration = schema.get(section).get(name);
        if (!declaration || visited.has(key)) return;
        visited.add(key);
        if (!usage.has(key)) usage.set(key, new Set());
        usage.get(key).add(ix.name);
        const target = section === "accounts" ? "layouts" : section;
        for (const field of declaration.fields) walk(field.type, target);
        // Anchor enum variant fields and aliases can also contain defined types.
        if (declaration.type) walk(declaration.type, target);
      }
      function walk(type, target) {
        if (!type || typeof type !== "object") return;
        if (Object.hasOwn(type, "defined")) {
          const ref = type.defined;
          const name = typeof ref === "string" ? ref : ref?.name;
          if (typeof name === "string") visit(target, name);
        }
        for (const [key, child] of Object.entries(type))
          if (key !== "docs") walk(child, target);
      }
      for (const account of ix.accounts)
        if (typeof account.data === "string") visit("accounts", account.data);
      for (const arg of ix.args) walk(arg.type, "types");
      walk(ix.returns, "types");
    }
  }
  function compare(before, after) {
    const kind = format(before);
    if (kind !== format(after))
      throw new Error("Compare files in the same IDL format");
    before = normalize(before, kind);
    after = normalize(after, kind);
    const old = validate(before, kind),
      next = validate(after, kind);
    const usage = new Map();
    collectUsage(old, usage);
    collectUsage(next, usage);
    const changes = [];
    function add(level, path, message, from = null, to = null) {
      const item = { level, path, message, from, to };
      const users = usage.get(path.split(".").slice(0, 2).join("."));
      if (users) item.usedBy = [...users].sort();
      changes.push(item);
    }

    function properties(a, b, path, ignore, account = false) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of [...keys].sort()) {
        const from = Object.hasOwn(a, key) ? a[key] : undefined;
        const to = Object.hasOwn(b, key) ? b[key] : undefined;
        if (ignore.includes(key) || same(from, to)) continue;
        let level = "review",
          message = "Value changed";
        if (account) {
          message = "Account rule changed";
          if (["signer", "writable"].includes(key)) {
            level = b[key] ? "breaking" : "review";
            message = b[key]
              ? "New transaction requirement"
              : "Requirement removed";
          } else if (
            ["init", "realloc", "close", "payer", "space"].includes(key)
          ) {
            level = "breaking";
            message = "Account lifecycle changed";
          } else if (key === "optional") {
            level = to ? "review" : "breaking";
            message = to
              ? "Account became optional"
              : "Account is now required";
          } else if (
            [
              "pda",
              "relations",
              "owner",
              "address",
              "data",
              "seeds",
              "hasOne",
              "token",
              "mint",
              "discriminator",
              "noExtensions",
            ].includes(key) &&
            b[key] != null
          ) {
            level = "breaking";
          }
        } else if (
          [
            "type",
            "offset",
            "size",
            "align",
            "packed",
            "discriminator",
            "code",
            "address",
            "serialization",
            "repr",
            "returns",
            "generics",
          ].includes(key)
        ) {
          level = "breaking";
          message = "Encoding or identity changed";
        }
        add(level, path + "." + key, message, from, to);
      }
    }

    function ordered(a, b, path, account) {
      const earlier = a.map((x) => x.name),
        later = b.map((x) => x.name);
      const positions = new Map(later.map((name, i) => [name, i]));
      const moved = earlier.some(
        (name, i) => positions.has(name) && positions.get(name) !== i,
      );
      const structural = moved || a.length !== b.length;
      if (!same(earlier, later)) {
        add(
          structural ? "breaking" : "review",
          path,
          structural ? "Ordered fields changed" : "Names changed",
          earlier,
          later,
        );
      }
      // Compare the same account after an insertion or move. Only fall
      // back to positional comparisons for a rename without movement.
      for (let i = 0; i < a.length; i++) {
        const j = structural ? positions.get(a[i].name) : i;
        if (j === undefined) continue;
        properties(
          a[i],
          b[j],
          path + "[" + j + "]." + b[j].name,
          ["name"],
          account,
        );
      }
    }

    for (const section of sections) {
      const left = old.get(section),
        right = next.get(section);
      const names = [...new Set([...left.keys(), ...right.keys()])].sort();
      for (const name of names) {
        const a = left.get(name),
          b = right.get(name),
          path = section + "." + name;
        if (!b) add("breaking", path, "Removed", name);
        else if (!a) add("added", path, "Added", null, name);
        else {
          const lists =
            section === "instructions"
              ? ["accounts", "args"]
              : section === "errors"
                ? []
                : ["fields"];
          properties(a, b, path, ["name", ...lists]);
          for (const list of lists)
            ordered(a[list], b[list], path + "." + list, list === "accounts");
        }
      }
    }
    properties(before, after, "idl", ["name", "idl", ...sections]);
    return changes.sort(
      (a, b) => levels.indexOf(a.level) - levels.indexOf(b.level),
    );
  }
  // Guidance is derived from the declaration only, never from program state.
  function guidance({ path, level, message }) {
    if (message === "Removed")
      return "Find callers that still depend on this declaration before removing it from the client.";
    if (level === "added")
      return "Regenerate clients that need this declaration. Existing clients can omit it.";
    if (path.endsWith(".signer"))
      return level === "breaking"
        ? "Provide the required signature. Check that each caller can authorize this account, including CPI callers."
        : "Verify that the handler still checks the intended authority before accepting unsigned calls.";
    if (path.endsWith(".writable"))
      return level === "breaking"
        ? "Mark this account writable in transaction builders and in callers that pass it through CPI."
        : "Check whether clients can pass this account read-only and reduce write locks.";
    if (path.endsWith(".discriminator"))
      return "Check the tag bytes used by encoders and decoders. Old data may no longer select the same declaration.";
    if (path.endsWith(".address"))
      return "Verify the target program and fixed addresses on the intended cluster before signing.";
    if (message === "Names changed")
      return "Regenerate named client bindings. Verify that renamed positions still carry the same values.";
    if (path.endsWith(".accounts"))
      return "Rebuild the ordered account metas for this instruction. Include callers that construct instructions manually.";
    if (path.includes(".accounts["))
      return "Check account derivation, permissions and ownership against the new rules with a previously valid transaction.";
    if (path.includes(".args") || path.endsWith(".returns"))
      return "Re-encode representative calls and compare their bytes. Check integer bounds and return decoders in old clients.";
    if (path.startsWith("accounts.") || path.startsWith("layouts."))
      return "Decode existing account bytes with the new layout. Confirm allocation, field offsets and whether stored data needs migration.";
    if (path.startsWith("types."))
      return "Test both readers and writers of this type. Check stored data and callers that embed it in other structures.";
    if (path.startsWith("events."))
      return "Check log parsers and indexers against both event versions.";
    if (path.startsWith("errors."))
      return "Update error mappings and confirm clients still handle the intended failure.";
    return "Review the source change and test existing clients against the upgraded program.";
  }

  function markdown(changes, { explain = false } = {}) {
    // Character references keep user-provided names inside the table.
    const cell = (value) =>
      String(value).replace(
        /[&<>|\x60*_~\[\]\\@\r\n]/g,
        (char) => "&#" + char.charCodeAt(0) + ";",
      );
    const counts = levels
      .map((l) => changes.filter((c) => c.level === l).length + " " + l)
      .join(" · ");
    const rows = ["## Solana IDL review", "", counts, ""];
    if (changes.length) {
      rows.push(
        "| Severity | Path | Change | Before | After |",
        "| --- | --- | --- | --- | --- |",
      );
      for (const c of changes)
        rows.push(
          "| " +
            [
              c.level,
              c.path,
              c.message +
                (c.usedBy ? " (used by " + c.usedBy.join(", ") + ")" : ""),
              stringify(c.from),
              stringify(c.to),
            ]
              .map(cell)
              .join(" | ") +
            " |",
        );
    }
    if (explain && changes.length) {
      rows.push("", "### Checks for reviewers", "");
      for (const item of changes)
        rows.push("- **" + cell(item.path) + "** — " + guidance(item));
    }
    return rows.join("\n") + "\n";
  }
  return { parse, stringify, compare, levels, format, markdown, guidance };
})();

if (typeof module !== "undefined") module.exports = RattleDiff;
