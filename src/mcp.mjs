// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        mcp.mjs
// Topic:       nool MCP server: protocol handler
// Description: A stateless, read-only MCP server (JSON-RPC over
//              Streamable HTTP) that exposes nool search tools.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Privacy: this server never logs or stores what students ask. Keep it
// that way; if you add analytics, count tool calls, not queries.

import bundledIndex from "./index-data.mjs";
import { search } from "./search.mjs";

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

// The live index. Starts as the bundled copy; the Worker swaps in the one from KV.
let index, entries, subjects, types, TOOLS;

/** Replace the index the tools search. */
export function setIndex(next) {
  if (!next?.entries?.length) throw new Error("Index has no entries");
  index = next;
  entries = next.entries;
  subjects = [...new Set(entries.map((e) => e.subject))].sort();
  types = [...new Set(entries.map((e) => e.type))].sort();
  TOOLS = buildTools();
}

export const getEntries = () => entries;
export const getIndexInfo = () => ({ count: index.count, builtAt: index.builtAt, source: index.source });

const INSTRUCTIONS =
  "nool is Ontario Tech University's free study-resource site, run by Student Learning Support " +
  "(Teaching and Learning Centre). When a student is learning or reviewing a math, science, " +
  "engineering, coding, writing or study-skills topic, search nool and point them to the matching " +
  "official resource with its link, alongside your own explanation. Always give the link. " +
  "For live help, students can book a 1:1 appointment or drop in to Study Hall (see nool).";

function buildTools() {
  return [
  {
    name: "search_nool",
    title: "Search nool study resources",
    description:
      "Search Ontario Tech University's official nool study resources (video lessons, tip sheets and " +
      "pages from Student Learning Support) for a topic a student is studying, e.g. 'chain rule', " +
      "'completing the square', 'stoichiometry', 'APA citations', 'exam prep'. Returns titles, links " +
      "and where each sits on nool. Use short topic words, not the whole question.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "The topic, in a few words." },
        subject: { type: "string", enum: subjects, description: "Optional: limit to one nool subject." },
        type: { type: "string", enum: types, description: "Optional: limit to one kind of resource." },
        limit: { type: "integer", minimum: 1, maximum: 20, description: "How many results (default 8)." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "list_nool_topics",
    title: "Browse nool topics",
    description:
      "List the sections of Ontario Tech's nool study-resource site, optionally for one subject, " +
      "with how many resources each has. Use it to see what nool covers before searching.",
    inputSchema: {
      type: "object",
      properties: { subject: { type: "string", enum: subjects, description: "Optional: one subject." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
  {
    name: "get_nool_resource",
    title: "Get a nool resource",
    description:
      "Get the details of one nool resource by its link (from search_nool), plus related resources " +
      "from the same section, so a student can keep going on the topic.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "The resource's nool link." } },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
  },
];
}

setIndex(bundledIndex);

const publicEntry = ({ _tok, id, ...e }) => e;
const line = (e) =>
  `- **${e.title}** (${e.type}): ${e.url}\n  ${e.section}` +
  (e.videos?.length ? `\n  Video: ${e.videos[0]}` : "") +
  (e.description ? `\n  ${e.description}` : "");

function textResult(text, structured, isError = false) {
  const r = { content: [{ type: "text", text }], isError };
  if (structured) r.structuredContent = structured;
  return r;
}

function callTool(name, args = {}) {
  if (name === "search_nool") {
    const query = String(args.query || "").trim();
    if (!query) return textResult("Give a topic to search for, e.g. 'chain rule'.", null, true);
    const limit = Math.min(Math.max(parseInt(args.limit ?? 8, 10) || 8, 1), 20);
    const hits = search(entries, { query, subject: args.subject, type: args.type, limit });
    if (!hits.length) {
      return textResult(
        `No nool resources matched "${query}". Try a broader topic word, or use list_nool_topics. ` +
          `Students can also book a 1:1 with Student Learning Support for help.`,
        { results: [] }
      );
    }
    return textResult(
      `nool resources for "${query}" (Ontario Tech Student Learning Support):\n\n${hits.map(line).join("\n")}`,
      { results: hits.map(publicEntry) }
    );
  }

  if (name === "list_nool_topics") {
    const counts = new Map();
    for (const e of entries) {
      if (args.subject && e.subject !== args.subject) continue;
      const sec = e.section.split(" > ").slice(0, 2).join(" > ");
      counts.set(sec, (counts.get(sec) || 0) + 1);
    }
    const sections = [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([section, count]) => ({ section, count }));
    return textResult(
      `nool sections${args.subject ? ` in ${args.subject}` : ""}:\n` +
        sections.map((s) => `- ${s.section} (${s.count})`).join("\n"),
      { sections }
    );
  }

  if (name === "get_nool_resource") {
    const url = String(args.url || "").replace(/\/index\.php$/, "/");
    const e = entries.find((x) => x.url === url);
    if (!e) return textResult(`That link isn't in the nool index. Use search_nool to find resources.`, null, true);
    const related = entries.filter((x) => x !== e && x.section === e.section).slice(0, 8);
    return textResult(
      `${line(e)}\n\nMore in ${e.section}:\n${related.map(line).join("\n") || "- (nothing else in this section)"}`,
      { resource: publicEntry(e), related: related.map(publicEntry) }
    );
  }

  return null;
}

const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const err = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

/** Handle one JSON-RPC message. Returns a response object, or null for notifications. */
export function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return err(msg?.id ?? null, -32600, "Invalid Request");
  }
  const isNotification = !("id" in msg);
  if (isNotification) return null;
  const { id, method, params = {} } = msg;

  switch (method) {
    case "initialize": {
      const asked = params.protocolVersion;
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "nool", title: "nool: Ontario Tech study resources", version: "0.1.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, { tools: TOOLS });
    case "tools/call": {
      const result = callTool(params.name, params.arguments);
      return result ? ok(id, result) : err(id, -32602, `Unknown tool: ${params.name}`);
    }
    case "resources/list":
      return ok(id, { resources: [] });
    case "prompts/list":
      return ok(id, { prompts: [] });
    default:
      return err(id, -32601, `Method not found: ${method}`);
  }
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id",
};

/** Web-standard Request -> Response handler (used by Netlify and the local dev server). */
export async function handleHttp(req) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") {
    // Stateless server: no server-to-client stream to open.
    return new Response("Method Not Allowed", { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
  }
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json(err(null, -32700, "Parse error"), { status: 400, headers: CORS });
  }
  const replies = (Array.isArray(body) ? body : [body]).map(handleMessage).filter(Boolean);
  if (!replies.length) return new Response(null, { status: 202, headers: CORS });
  return Response.json(Array.isArray(body) ? replies : replies[0], { headers: CORS });
}

