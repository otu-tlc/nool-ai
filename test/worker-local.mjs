// Runs the bundled Worker in Node with stand-ins for Workers AI, Vectorize and KV.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
if (!crypto.subtle.timingSafeEqual) crypto.subtle.timingSafeEqual = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const worker = (await import("../dist/worker.js")).default;

const vec = (s) => { const v = new Array(768).fill(0); for (const w of s.toLowerCase().split(/\W+/)) if (w) v[[...w].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 768, 7)] += 1; const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const store = new Map();
const kv = new Map();
let lastSystem = "";
const env = {
  UPLOAD_TOKEN: "t0k",
  DAILY_CAP: "3",
  MIN_SCORE: "0",
  NOOL_KV: {
    get: async (k, t) => { const v = kv.get(k); if (v === undefined) return null; if (t === "json") return JSON.parse(v); if (t === "arrayBuffer") return v; return v; },
    put: async (k, v) => void kv.set(k, v),
  },
  AI: {
    run: async (model, input) => {
      if (input.text) return { data: input.text.map(vec) };
      lastSystem = input.messages[0].content;
      return { response: "Use LIATE to pick $u$ [1], then apply $\\int u\\,dv = uv - \\int v\\,du$ [1]. See also [9]." };
    },
  },
};
const call = (path, init = {}) => worker.fetch(new Request("https://x" + path, init), env);
const post = (path, body, auth) => call(path, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: "Bearer " + auth } : {}), "cf-connecting-ip": "1.2.3.4" }, body: JSON.stringify(body) });

const tipsheets = [
  { project: "math", path: "Calculus/IntegrationByParts/IntegrationByParts.tex", tex: await readFile("test/fixtures/IntegrationByParts.tex", "utf8") },
  { project: "cp", path: "ProgrammingBasics/Recursion/Recursion.tex", tex: await readFile("test/fixtures/Recursion.tex", "utf8") },
];
assert.equal((await post("/admin/ingest", { tipsheets }, "wrong")).status, 401);
const dry = await (await post("/admin/ingest", { tipsheets, dryRun: true, sampleSize: 10 }, "t0k")).json();
console.log("DRY RUN:", dry.docs, "docs,", dry.chunks, "chunks; urls:", JSON.stringify(dry.urls));
for (const c of dry.sample) console.log(`--- ${c.title} / ${c.heading}\n${c.text}`);
const real = await (await post("/admin/ingest", { reset: true, shard: "t1", tipsheets, pages: [{ url: "https://nool.ontariotechu.ca/writing/apa.php", title: "APA citations", text: "In APA 7, cite the author and year in text." }] }, "t0k")).json();
console.log("INGEST:", JSON.stringify(real));

const r1 = await (await post("/chat", { messages: [{ role: "user", content: "How do I choose u in integration by parts?" }] })).json();
console.log("CHAT:", JSON.stringify(r1));
assert.ok(r1.sources.length === 1 && r1.sources[0].title === "Integration by parts" && !r1.answer.includes("[9]"));
assert.ok(lastSystem.includes("SOURCES:") && lastSystem.includes("LIATE") && lastSystem.includes("Student Learning Support"));
const crisis = await (await post("/chat", { messages: [{ role: "user", content: "honestly I want to die" }] })).json();
assert.equal(crisis.model, "safety"); console.log("CRISIS: ok");
await post("/chat", { messages: [{ role: "user", content: "hi" }] });
const capped = await post("/chat", { messages: [{ role: "user", content: "hi again" }] });
console.log("DAILY CAP, 4th message:", capped.status, (await capped.json()).error);
assert.equal(capped.status, 429);
const ask = await call("/ask");
assert.equal(ask.status, 200); assert.match(await ask.text(), /Ask Hunter/);
const mcp = await (await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json();
assert.equal(mcp.result.tools.length, 3);
const health = await (await call("/health")).json();
console.log("HEALTH:", JSON.stringify(health.kb));
assert.equal(health.kb.passages, 6);
console.log("ALL LOCAL WORKER CHECKS PASSED");
