// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        bundle.mjs
// Topic:       nool MCP server: Worker bundle
// Description: Bundles the Worker into dist/worker.js for upload
//              through the Cloudflare API (wrangler deploy does its own).
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
// Bundles the Worker for upload. Uses the small fallback index, since the
// deployed Worker reads the full index from KV.
import { build } from "esbuild";
await build({
  entryPoints: ["src/worker.mjs"], bundle: true, format: "esm", minify: true,
  loader: { ".html": "text", ".svg": "text" }, outfile: "dist/worker.js", legalComments: "none", charset: "ascii", supported: { "template-literal": false },
  plugins: [{ name: "fallback-index", setup(b) { b.onResolve({ filter: /index-data\.mjs$/ }, (a) => ({ path: new URL("../src/index-fallback.mjs", import.meta.url).pathname })); } }],
});

// With template literals compiled away, every remaining backtick sits inside a string or a
// regex, where "\x60" means the same thing. This lets the bundle be pasted inside String.raw`...`.
import { readFile, writeFile } from "node:fs/promises";
// Also escape raw control characters so the bundle survives being pasted as text.
const out = (await readFile("dist/worker.js", "utf8"))
  .replaceAll("`", "\\x60")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
if (/[^\x09\x0a\x0d\x20-\x7e]/.test(out)) throw new Error("bundle has non-ASCII characters");
if (out.includes("${")) throw new Error("bundle still contains ${");
await writeFile("dist/worker.js", out);
