"use strict";

// Both the CLI and the local HTML page execute this module.
const RattleDiff = (() => {
  const sections = ["instructions", "accounts", "layouts", "types", "events", "errors"];
  const levels = ["breaking", "review", "added"];

  function parse(source) {
    // Some account constraints contain u64 literals. Never compare rounded values.
    return JSON.parse(source, (_, value, context) => {
      if (typeof value !== "number" || Number.isSafeInteger(value)) return value;
      if (!context?.source || !/^-?\d+$/.test(context.source))
        throw new Error("Use a current browser or Node 22+ for large integers");
      return BigInt(context.source);
    });
  }

  function stringify(value, indent) {
    return JSON.stringify(value, (_, v) => typeof v === "bigint" ? v.toString() : v, indent);
  }

  function same(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
  }

  function index(items, group, key = "name") {
    if (!Array.isArray(items)) throw new Error(group + " must be an array");
    const map = new Map();
    for (const item of items) {
      if (!item || typeof item.name !== "string" || !item.name)
        throw new Error("Missing name in " + group);
      if (map.has(item[key])) throw new Error("Duplicate " + key + " in " + group);
      map.set(item[key], item);
    }
    return map;
  }

  function validate(idl) {
    if (idl?.idl !== "rattle/0.1") throw new Error("Expected native rattle/0.1 IDL");
    index(idl.instructions, "instructions", "discriminator");
    index(idl.errors ?? [], "errors", "code");
    const result = new Map();
    for (const section of sections) {
      const items = index(idl[section] === undefined ? [] : idl[section], section);
      result.set(section, items);
      for (const item of items.values()) {
        const path = section + "." + item.name;
        if (section === "errors") {
          if (!Number.isInteger(item.code) || item.code < 1 || item.code > 4294967295)
            throw new Error("Invalid code in " + path);
          continue;
        }
        if (section === "instructions") {
          if (!Number.isInteger(item.discriminator) || item.discriminator < 0 || item.discriminator > 255)
            throw new Error("Invalid discriminator in " + path);
          for (const account of index(item.accounts, path + ".accounts").values()) {
            if (typeof account.signer !== "boolean" || typeof account.writable !== "boolean")
              throw new Error("Invalid account flags in " + path);
          }
        }
        const list = section === "instructions" ? item.args : item.fields;
        for (const field of index(list, path).values()) {
          if (field.type == null) throw new Error("Missing type in " + path);
        }
      }
    }
    return result;
  }

  function compare(before, after) {
    const old = validate(before), next = validate(after);
    const changes = [];
    function add(level, path, message, from = null, to = null) {
      changes.push({level, path, message, from, to});
    }

    function properties(a, b, path, ignore, account = false) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of [...keys].sort()) {
        if (ignore.includes(key) || same(a[key], b[key])) continue;
        let level = "review", message = "Value changed";
        if (account) {
          message = "Account rule changed";
          if (["signer", "writable"].includes(key)) {
            level = b[key] ? "breaking" : "review";
            message = b[key] ? "New transaction requirement" : "Requirement removed";
          } else if (["owner", "address", "data", "seeds", "hasOne", "token", "mint",
                      "discriminator", "noExtensions"].includes(key) && b[key] != null) {
            level = "breaking";
          }
        } else if (["type","offset","size","align","packed","discriminator","code"].includes(key)) {
          level = "breaking";
          message = "Encoding or identity changed";
        }
        add(level, path + "." + key, message, a[key], b[key]);
      }
    }

    function ordered(a, b, path, account) {
      const earlier = a.map(x => x.name), later = b.map(x => x.name);
      if (!same(earlier, later)) {
        const reorder = earlier.some((name, i) => later.includes(name) && later.indexOf(name) !== i);
        const breaking = a.length !== b.length || reorder;
        add(breaking ? "breaking" : "review", path,
            breaking ? "Ordered fields changed" : "Names changed", earlier, later);
      }
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        properties(a[i], b[i], path + "[" + i + "]." + a[i].name, ["name"], account);
      }
    }

    for (const section of sections) {
      const left = old.get(section), right = next.get(section);
      const names = [...new Set([...left.keys(), ...right.keys()])].sort();
      for (const name of names) {
        const a = left.get(name), b = right.get(name), path = section + "." + name;
        if (!b) add("breaking", path, "Removed", name);
        else if (!a) add("added", path, "Added", null, name);
        else {
          const lists = section === "instructions" ? ["accounts","args"] :
            section === "errors" ? [] : ["fields"];
          properties(a, b, path, ["name", ...lists]);
          for (const list of lists) ordered(a[list], b[list], path + "." + list, list === "accounts");
        }
      }
    }
    properties(before, after, "idl", ["name","idl", ...sections]);
    return changes.sort((a,b) => levels.indexOf(a.level) - levels.indexOf(b.level));
  }
  return {parse, stringify, compare, levels};
})();

if (typeof module !== "undefined") module.exports = RattleDiff;
