// Runs the bundled Worker in Node to check live Study Hall hours, streaming answers
// and answer feedback. Run `npm run bundle` first.
import assert from "node:assert/strict";
if (!crypto.subtle.timingSafeEqual) crypto.subtle.timingSafeEqual = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const worker = (await import("../dist/worker.js")).default;

const kv = new Map();
const dbRows = [];
let lastSystem = "";
const sse = (chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } });
const env = {
  HOURS_TOKEN: "h0urs",
  MIN_SCORE: "0",
  NOOL_KV: { get: async (k, t) => { const v = kv.get(k); return v === undefined ? null : t === "json" ? JSON.parse(v) : v; }, put: async (k, v) => void kv.set(k, v) },
  DB: { prepare: (sql) => ({ bind: (...args) => ({ run: async () => { dbRows.push({ sql, args }); return {}; } }) }) },
  AI: {
    run: async (model, input) => {
      if (input.text) return { data: input.text.map(() => new Array(768).fill(0.01)) };
      lastSystem = input.messages[0].content;
      if (input.stream) return sse(['data: {"response":"Math Study Hall "}\n\n', 'data: {"response":"is open in person until 4 p.m. [1]"}\n\n', "data: [DONE]\n\n"]);
      return { response: "ok" };
    },
  },
};
const ctx = { waitUntil() {} };
let ip = 0;
const call = (path, init = {}) => worker.fetch(new Request("https://x" + path, init), env, ctx);
const post = (path, body, auth) => call(path, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "10.0.0." + ++ip, ...(auth ? { authorization: "Bearer " + auth } : {}) }, body: JSON.stringify(body) });

// Today in Toronto, as the sheet writes dates (M/D/YYYY), and a session around right now.
const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "numeric", day: "numeric", weekday: "long", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
const today = `${p.month}/${p.day}/${p.year}`;
const h = Number(p.hour);
const hhmm = (x) => String(Math.max(0, Math.min(24, x)) * 100);
const regular = [
  ["Math - Calculus", p.weekday, hhmm(h), hhmm(h + 2), "In-Person", today, today],
  ["Coding and Programming", p.weekday, hhmm(h), hhmm(h + 1), "In-Person", today, today],
  ["Bad row", "Someday", "x", "y", "In-Person", "soon", "later"],
];
const deviations = [["Coding and Programming", "Cancellation", today, hhmm(h), hhmm(h + 1), "In-Person"]];

// ---------- Hours ----------
assert.equal((await post("/admin/hours", { regular }, "nope")).status, 401);
const up = await (await post("/admin/hours", { regular, deviations, links: { "Math - Calculus": "http://meet.google.com/abc-defg-hij" } }, "h0urs")).json();
console.log("HOURS UPLOAD:", JSON.stringify(up));
assert.equal(up.regular, 2); assert.equal(up.skipped.regular, 1); assert.equal(up.deviations, 1);
if (h < 23) assert.deepEqual(up.openNow, ["Math - Calculus"]); // Coding was cancelled
const feed = await (await call("/hours")).json();
assert.equal(feed.days.length, 7);
assert.ok(feed.days[0].sessions.some((s) => s.subject === "Coding and Programming" && s.cancelled));
assert.equal(feed.links["Math - Calculus"], "https://meet.google.com/abc-defg-hij");
console.log("HOURS FEED today:", JSON.stringify(feed.days[0].sessions));

// ---------- Hours reach the prompt only for hours questions ----------
await (await post("/chat", { messages: [{ role: "user", content: "Is Math Study Hall open right now?" }] })).json();
assert.ok(lastSystem.includes("LIVE STUDY HALL HOURS (official") && lastSystem.includes("CANCELLED"), "hours block in prompt");
await (await post("/chat", { messages: [{ role: "user", content: "Explain the chain rule for derivatives" }] })).json();
assert.ok(!lastSystem.includes("LIVE STUDY HALL HOURS (official"), "no hours block for course questions");
assert.ok(!lastSystem.includes("SLS DETAILS. Use only") && lastSystem.includes("SLS) BASICS"), "course questions get only the short SLS basics");
await (await post("/chat", { messages: [{ role: "user", content: "My QuadC account is frozen, what do I do?" }] })).json();
assert.ok(lastSystem.includes("SLS DETAILS. Use only") && lastSystem.includes("freeze the student's QuadC account"), "SLS questions get the full details");
await (await post("/chat", { messages: [{ role: "user", content: "Is Math Study Hall open on December 31, 2099?" }] })).json();
assert.ok(lastSystem.includes("Dates the student asked about:") && lastSystem.includes("not posted yet"), "far-off date is flagged, not guessed");
console.log("HOURS IN PROMPT: ok");

// ---------- Streaming (Workers AI backup) ----------
async function events(res) {
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((b) => ({ ev: /event: (\w+)/.exec(b)[1], data: JSON.parse(/data: (.*)/.exec(b)[1]) }));
}
let res = await post("/chat", { stream: true, messages: [{ role: "user", content: "Is Math Study Hall open?" }] });
assert.match(res.headers.get("content-type"), /text\/event-stream/);
let evs = await events(res);
const streamed = evs.filter((e) => e.ev === "delta").map((e) => e.data.t).join("");
const done = evs.find((e) => e.ev === "done");
console.log("STREAM (workers-ai):", evs.map((e) => e.ev).join(","), "|", streamed);
assert.ok(streamed.startsWith("Math Study Hall is open") && done && done.data.model === "workers-ai-fallback");

// ---------- Streaming (Gemini) and the crisis hold-back ----------
const realFetch = globalThis.fetch;
let geminiChunks = [];
globalThis.fetch = async (url) => {
  assert.match(String(url), /streamGenerateContent\?alt=sse/);
  return new Response(sse(geminiChunks.map((t, i) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] }, ...(i === geminiChunks.length - 1 ? { finishReason: "STOP" } : {}) }] })}\r\n\r\n`)), { headers: { "content-type": "text/event-stream" } });
};
env.GEMINI_API_KEY = "k"; env.GEMINI_MODEL = "test-model";
geminiChunks = ["Integration by parts ", "turns one integral ", "into an easier one."];
evs = await events(await post("/chat", { stream: true, messages: [{ role: "user", content: "integration by parts?" }] }));
assert.equal(evs.filter((e) => e.ev === "delta").map((e) => e.data.t).join(""), geminiChunks.join(""));
assert.equal(evs.at(-1).data.answer, geminiChunks.join("")); assert.equal(evs.at(-1).data.model, "test-model");
geminiChunks = ["[[CRI", "SIS]]"];
evs = await events(await post("/chat", { stream: true, messages: [{ role: "user", content: "everything is too much" }] }));
assert.equal(evs.filter((e) => e.ev === "delta").length, 0, "crisis signal never streamed");
assert.equal(evs.at(-1).data.model, "safety");
globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Your prepayment credits are depleted." } }), { status: 402 });
evs = await events(await post("/chat", { stream: true, messages: [{ role: "user", content: "hello there" }] }));
assert.equal(evs.at(-1).ev, "error"); assert.match(evs.at(-1).data.debug.detail, /402.*depleted/);
globalThis.fetch = realFetch;
console.log("STREAM (gemini, crisis, error): ok");

// ---------- Feedback ----------
dbRows.length = 0;
const fb = await call("/e", { method: "POST", body: JSON.stringify({ ev: "feedback", v: "down", model: "test-model", sources: ["Integration by parts", 42], mobile: false }) });
assert.equal(fb.status, 204);
const row = dbRows.find((r) => r.sql.includes("INSERT"));
assert.equal(row.args[1], "feedback"); assert.equal(row.args[5], "down"); assert.equal(row.args[9], '["Integration by parts"]');
dbRows.length = 0;
await call("/e", { method: "POST", body: JSON.stringify({ ev: "feedback", v: "meh" }) });
assert.equal(dbRows.length, 0, "unknown votes are ignored");
console.log("FEEDBACK: ok");

const page = await (await call("/ask")).text();
assert.ok(page.includes('id="new"') && page.includes("askhunter-convo") && page.includes("Was this helpful?") && page.includes("stream: true"));
console.log("ALL FEATURE CHECKS PASSED");
