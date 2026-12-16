// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        worker.mjs
// Topic:       nool MCP server: Cloudflare Worker entry
// Description: Serves the MCP endpoint at /mcp and a connect page
//              at /, using the index stored in Workers KV.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Routes:
//   POST /mcp          MCP (Streamable HTTP, stateless)
//   GET  /             "Add nool to your AI assistant" page
//   GET  /health       index size and build date
//   GET  /ask          the "Ask Hunter" chat page
//   POST /chat         chatbot API: { messages: [{role, content}] } -> { answer, sources }
//   POST /admin/index  replace the MCP index (only when the UPLOAD_TOKEN secret is set)
//   POST /admin/ingest add tip sheets / nool pages to the chatbot knowledge base (UPLOAD_TOKEN)
//
// Bindings (see wrangler.toml): NOOL_KV (KV: MCP index + chatbot knowledge base), AI (Workers AI).
// Secrets: GEMINI_API_KEY (chat model; without it a Workers AI model is used),
// UPLOAD_TOKEN (only while loading data; delete it afterwards).

import { handleHttp, setIndex, getIndexInfo, getEntries } from "./mcp.mjs";
import { buildEntries, makeIndex } from "./entries.mjs";
import { latexToSections, chunkDoc, embedText, matchNoolUrl } from "./kb.mjs";
import { answer, EMBED_MODEL } from "./chat.mjs";
import { addShard, resetKB, kbStats } from "./kvstore.mjs";
import landingPage from "../public/index.html";
import askPage from "../public/ask.html";
import logoSvg from "../public/logo-reverse-on-future-blue.svg";
import faviconSvg from "../public/favicon.svg";
import { logEvent, handleBeacon, handleDashboard, chipFor } from "./analytics.mjs";

const KV_INDEX = "index";
const KV_BUILT_AT = "index-built-at";
const RECHECK_MS = 5 * 60 * 1000;
const MIN_ENTRIES = 100; // refuse uploads that look like a broken crawl

let checkedAt = 0;
let loadedBuiltAt = null;

// Swap in the KV index when it changes. Checks a tiny key first so the
// big one is only parsed after a re-index.
async function refreshIndex(env) {
  if (!env.NOOL_KV || Date.now() - checkedAt < RECHECK_MS) return;
  checkedAt = Date.now();
  try {
    const builtAt = await env.NOOL_KV.get(KV_BUILT_AT);
    if (!builtAt || builtAt === loadedBuiltAt) return;
    const idx = await env.NOOL_KV.get(KV_INDEX, "json");
    if (idx?.entries?.length) {
      setIndex(idx);
      loadedBuiltAt = builtAt;
    }
  } catch (e) {
    console.error("Could not load the KV index; keeping the current one.", e?.message);
  }
}

async function tokenMatches(given, expected) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

async function uploadIndex(req, env) {
  const cors = { "access-control-allow-origin": "*" };
  if (!env.UPLOAD_TOKEN || !env.NOOL_KV) return new Response("Not found", { status: 404 });
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !(await tokenMatches(auth.slice(7), env.UPLOAD_TOKEN))) {
    return new Response("Unauthorized", { status: 401, headers: cors });
  }
  let body;
  try {
    body = await req.json();
  } catch {
    return new Response("Body must be JSON", { status: 400, headers: cors });
  }
  // Accept either a raw crawl ({pages, docs}) or a built index ({entries}).
  const entries = Array.isArray(body.entries) ? body.entries : buildEntries({ pages: body.pages || [], docs: body.docs || [] });
  if (entries.length < MIN_ENTRIES) {
    return Response.json({ error: `Only ${entries.length} entries; index not replaced.` }, { status: 422, headers: cors });
  }
  const idx = makeIndex(entries, body.source || "upload");
  await env.NOOL_KV.put(KV_INDEX, JSON.stringify(idx));
  await env.NOOL_KV.put(KV_BUILT_AT, idx.builtAt);
  setIndex(idx);
  loadedBuiltAt = idx.builtAt;
  const byType = entries.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
  return Response.json({ ok: true, count: idx.count, byType, builtAt: idx.builtAt }, { headers: cors });
}


const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
};

async function authorized(req, env) {
  const auth = req.headers.get("authorization") || "";
  return Boolean(env.UPLOAD_TOKEN) && auth.startsWith("Bearer ") && (await tokenMatches(auth.slice(7), env.UPLOAD_TOKEN));
}

const FALLBACK_URLS = {
  math: "https://nool.ontariotechu.ca/mathematics/tipsheets.php",
  cp: "https://nool.ontariotechu.ca/coding-programming/",
};
const SOURCE_NAMES = { math: "SLS Math Tip Sheets", cp: "SLS Coding and Programming Tip Sheets" };

async function vectorId(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Body: { shard, tipsheets: [{project, path, tex}] } and/or { pages: [{url, title, text, type}] },
// optional reset (start a fresh knowledge base) and dryRun (show the passages, store nothing).
async function ingest(req, env) {
  if (!env.UPLOAD_TOKEN) return new Response("Not found", { status: 404 });
  if (!(await authorized(req, env))) return new Response("Unauthorized", { status: 401, headers: CORS });
  const body = await req.json();
  const docs = [];
  for (const t of body.tipsheets || []) {
    const { title, sections } = latexToSections(t.tex || "");
    if (!title || !sections.length) continue;
    docs.push({
      id: `${t.project}:${t.path}`,
      title,
      url: matchNoolUrl(title, getEntries(), FALLBACK_URLS[t.project] || "https://nool.ontariotechu.ca/"),
      type: "tip sheet",
      source: SOURCE_NAMES[t.project] || "SLS Tip Sheets",
      sections,
    });
  }
  for (const p of body.pages || []) {
    if (!p.url || !p.text) continue;
    docs.push({ id: p.url, title: p.title || "nool", url: p.url, type: p.type || "page", source: "nool", text: p.text });
  }
  const chunks = docs.flatMap(chunkDoc);
  if (body.dryRun) return Response.json({ docs: docs.length, chunks: chunks.length, sample: chunks.slice(0, body.sampleSize || 3), urls: docs.map((d) => [d.title, d.url]) }, { headers: CORS });

  if (body.reset) await resetKB(env.NOOL_KV);
  if (!chunks.length) return Response.json({ ok: true, docs: 0, chunks: 0, kb: await kbStats(env.NOOL_KV) }, { headers: CORS });
  const embeddings = [];
  for (let i = 0; i < chunks.length; i += 50) {
    const emb = await env.AI.run(EMBED_MODEL, { text: chunks.slice(i, i + 50).map(embedText) });
    embeddings.push(...emb.data);
  }
  const shardId = String(body.shard || (await vectorId(chunks.map((c) => c.id).join("|"))));
  await addShard(env.NOOL_KV, shardId, chunks, embeddings);
  const stored = chunks.length;
  return Response.json({ ok: true, docs: docs.length, chunks: stored, kb: await kbStats(env.NOOL_KV) }, { headers: CORS });
}

// Abuse and cost limits: per-visitor (per instance) and a daily total across all visitors.
const recent = new Map();
const PER_IP_LIMIT = 15; // messages
const PER_IP_WINDOW_MS = 10 * 60 * 1000;

async function overLimit(req, env) {
  // Returns [message, reason] when the request is over a limit.
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const times = (recent.get(ip) || []).filter((t) => now - t < PER_IP_WINDOW_MS);
  if (times.length >= PER_IP_LIMIT) return ["You're sending messages quickly. Please wait a few minutes and try again.", "rate_limited"];
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();

  if (env.NOOL_KV) {
    const key = `chat-count-${new Date().toISOString().slice(0, 10)}`;
    const count = Number((await env.NOOL_KV.get(key)) || 0);
    const cap = Number(env.DAILY_CAP || 400);
    if (count >= cap) return ["Ask Hunter has reached its limit for today. Please try again tomorrow, or drop in to Study Hall.", "daily_cap"];
    await env.NOOL_KV.put(key, String(count + 1), { expirationTtl: 3 * 24 * 3600 });
  }
  return null;
}

async function chat(req, env, ctx) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body must be JSON" }, { status: 400, headers: CORS });
  }
  // Analytics: counts only. The question itself is never logged; a suggestion chip is
  // recorded only when the message is exactly one of our own "Try Asking" questions.
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const last = msgs.filter((m) => m?.role === "user").at(-1)?.content;
  const base = { kind: "chat", chip: chipFor(last), mobile: body.mobile == null ? null : !!body.mobile };
  const limited = await overLimit(req, env);
  if (limited) {
    logEvent(env, ctx, { ...base, outcome: limited[1] });
    return Response.json({ error: limited[0] }, { status: 429, headers: CORS });
  }
  const started = Date.now();
  try {
    const result = await answer(env, body.messages);
    const outcome = result.model === "safety" ? "crisis" : result.model === "none" ? "empty" : "answered";
    const titles = [...new Set((result.sources || []).map((s) => s.title))];
    logEvent(env, ctx, { ...base, outcome, model: result.model, latency_ms: Date.now() - started, n_sources: titles.length, sources: titles });
    return Response.json(result, { headers: CORS });
  } catch (e) {
    console.error("chat failed", e?.message);
    logEvent(env, ctx, { ...base, outcome: "error", latency_ms: Date.now() - started });
    return Response.json({ error: "Sorry, something went wrong on our end. Please try again." }, { status: 502, headers: CORS });
  }
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);

    if (pathname === "/admin/index") {
      if (req.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "POST",
            "access-control-allow-headers": "authorization, content-type",
          },
        });
      }
      if (req.method === "POST") return uploadIndex(req, env);
    }

    if (req.method === "OPTIONS" && (pathname === "/chat" || pathname === "/admin/ingest")) {
      return new Response(null, { status: 204, headers: CORS });
    }

    await refreshIndex(env);

    if (pathname === "/mcp") {
      if (req.method === "POST" && env.DB && ctx?.waitUntil) {
        // Analytics: which MCP tools assistants call (tool name only, never the arguments).
        ctx.waitUntil(req.clone().json().then((m) => {
          for (const c of [].concat(m)) if (c?.method === "tools/call") logEvent(env, ctx, { kind: "mcp", tool: c.params?.name });
        }).catch(() => {}));
      }
      return handleHttp(req);
    }
    if (pathname === "/e" && req.method === "POST") return handleBeacon(req, env, ctx);
    if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) return handleDashboard(req, env);
    if (pathname === "/chat" && req.method === "POST") return chat(req, env, ctx);
    if (pathname === "/admin/ingest" && req.method === "POST") return ingest(req, env);
    if (pathname === "/logo.svg" || pathname === "/favicon.svg" || pathname === "/favicon.ico") {
      return new Response(pathname === "/logo.svg" ? logoSvg : faviconSvg, {
        headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" },
      });
    }
    if (pathname === "/ask" && req.method === "GET") {
      return new Response(askPage, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (pathname === "/health") return Response.json({ ...getIndexInfo(), kb: env.NOOL_KV ? await kbStats(env.NOOL_KV) : null }, { headers: CORS });
    if (pathname === "/" && req.method === "GET") {
      return new Response(landingPage, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return new Response("Not found", { status: 404 });
  },
};
