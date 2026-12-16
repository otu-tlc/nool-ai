// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        smoke.mjs
// Topic:       nool MCP server: end-to-end test
// Description: Starts the dev server and talks to it with the
//              official MCP SDK client, as an AI assistant would.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Usage: npm test            (against a local dev server it starts)
//        MCP_URL=https://<site>/mcp npm test   (against a deployed one)

import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

let server;
const url = process.env.MCP_URL || "http://localhost:8787/mcp";
if (!process.env.MCP_URL) {
  server = spawn(process.execPath, ["scripts/dev-server.mjs"], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => server.stdout.once("data", resolve));
}

const top = async (client, query, extra = {}) => {
  const r = await client.callTool({ name: "search_nool", arguments: { query, ...extra } });
  return r.structuredContent.results.map((e) => e.title);
};

try {
  const client = new Client({ name: "smoke-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  console.log("Connected:", client.getServerVersion().title);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["get_nool_resource", "list_nool_topics", "search_nool"]);
  console.log("Tools:", tools.map((t) => t.name).join(", "));

  const cases = [
    ["chain rule", "Chain Rule: Examples"],
    ["how do I do completing the square", "Completing the Square"],
    ["quadratic formula", "The Quadratic Formula"],
    ["trig unit circle", "Trigonometry on the Unit Circle"],
    ["logs", "Logarithms"],
    ["stoichiometry", "Stoichiometry"],
    ["bedmas", "Order of Operations"],
    ["sd", "Standard Deviation"],
  ];
  for (const [q, want] of cases) {
    const got = await top(client, q);
    console.log(`  "${q}" -> ${got.slice(0, 3).join(" | ")}`);
    assert.equal(got[0], want, `top result for "${q}"`);
  }

  const chem = await top(client, "structures", { subject: "sciences" });
  assert.ok(chem.length && chem.every((t) => t !== "Chain Rule: Examples"), "subject filter");

  const none = await client.callTool({ name: "search_nool", arguments: { query: "medieval falconry" } });
  assert.equal(none.structuredContent.results.length, 0);
  assert.match(none.content[0].text, /No nool resources/);

  const topics = await client.callTool({ name: "list_nool_topics", arguments: { subject: "mathematics" } });
  assert.ok(topics.structuredContent.sections.length > 3);

  const res = await client.callTool({
    name: "get_nool_resource",
    arguments: { url: "https://nool.ontariotechu.ca/mathematics/calculus/derivatives/chain-rule-examples.php" },
  });
  assert.ok(res.structuredContent.related.some((e) => e.title === "Product Rule: Examples"));

  const bad = await client.callTool({ name: "search_nool", arguments: { query: "" } });
  assert.equal(bad.isError, true);

  console.log("\nSample tool output the AI sees:\n" + (await client.callTool({ name: "search_nool", arguments: { query: "chain rule", limit: 2 } })).content[0].text);
  await client.close();
  console.log("\nAll checks passed.");
} finally {
  server?.kill();
}
