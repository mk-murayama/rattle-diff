#!/usr/bin/env node
"use strict";
// Embed the local assets and allow only the exact bundled scripts and styles.
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const read = (name) =>
  fs.readFileSync(__dirname + "/" + name, "utf8").replace(/\r\n/g, "\n");
const hash = (text) =>
  "'sha256-" + createHash("sha256").update(text).digest("base64") + "'";
const css = read("style.css");
const scripts = [];
const page = read("index.html")
  .replace(
    '<link rel="stylesheet" href="style.css" />',
    () => "<style>" + css + "</style>",
  )
  .replace(/<script src="([a-z]+\.js)"><\/script>/g, (_, name) => {
    const source = read(name);
    if (/<\/script/i.test(source))
      throw new Error("Unsafe script delimiter in " + name);
    scripts.push(hash(source));
    return "<script>" + source + "</script>";
  })
  .replace("script-src 'self'", "script-src " + scripts.join(" "))
  .replace("style-src 'self'", "style-src " + hash(css));
if (scripts.length !== 3 || page.includes("src=") || !page.includes("<style>"))
  throw new Error("Unexpected template");
process.stdout.write(page);
