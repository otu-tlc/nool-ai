// Privacy-first analytics for Ask Hunter.
// Records counts only: no question text, no answer text, no IP addresses, no visitor IDs.
// Stored in D1 (binding DB). The dashboard at /dashboard is protected by DASHBOARD_PASSWORD.

import dashboardPage from "../public/dashboard.html";

// The "Try Asking" suggestions on /ask. A chip is recorded only if the question matches one exactly,
// so a student's own words are never stored.
export const CHIPS = [
  "How does integration by parts work?",
  "What's the difference between BFS and DFS?",
  "How do I paraphrase a source without plagiarizing?",
  "How do I book a one-on-one appointment?",
];

const RETENTION_DAYS = 400;
const COOKIE = "nool_dash";
const SESSION_HOURS = 12;

const clip = (s, n) => (typeof s === "string" ? s.slice(0, n) : null);

// Fire-and-forget: analytics never slows down or breaks a student's request.
export function logEvent(env, ctx, e) {
  if (!env.DB) return;
  const run = env.DB.prepare(
    "INSERT INTO events (ts, kind, path, ref, mobile, outcome, model, latency_ms, n_sources, sources, chip, tool) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
  )
    .bind(
      Date.now(),
      e.kind,
      clip(e.path, 40),
      clip(e.ref, 100),
      e.mobile == null ? null : e.mobile ? 1 : 0,
      clip(e.outcome, 20),
      clip(e.model, 60),
      Number.isFinite(e.latency_ms) ? Math.round(e.latency_ms) : null,
      Number.isFinite(e.n_sources) ? e.n_sources : null,
      e.sources ? clip(JSON.stringify(e.sources), 2000) : null,
      clip(e.chip, 120),
      clip(e.tool, 40)
    )
    .run()
    .catch((err) => console.error("analytics insert failed", err?.message));
  if (ctx?.waitUntil) ctx.waitUntil(run);
}

// Page beacons from /ask: page views and disclaimer accepts.
export async function handleBeacon(req, env, ctx) {
  let b = {};
  try {
    b = JSON.parse(await req.text());
  } catch {}
  // Thumbs up/down on an answer: the vote, the model and the cited tip sheet titles only.
  if (b.ev === "feedback" && (b.v === "up" || b.v === "down")) {
    const sources = Array.isArray(b.sources) ? b.sources.filter((t) => typeof t === "string").slice(0, 8).map((t) => t.slice(0, 120)) : [];
    logEvent(env, ctx, { kind: "feedback", outcome: b.v, model: typeof b.model === "string" ? b.model : null, n_sources: sources.length, sources, mobile: b.mobile == null ? null : !!b.mobile });
    return new Response(null, { status: 204 });
  }
  const kind = b.ev === "agree" ? "agree" : b.ev === "view" ? "view" : null;
  if (kind) {
    let ref = "direct";
    try {
      if (b.ref) ref = new URL(b.ref).hostname.replace(/^www\./, "");
    } catch {}
    logEvent(env, ctx, { kind, path: "/ask", ref, mobile: !!b.mobile });
  }
  return new Response(null, { status: 204 });
}

export const chipFor = (text) => (CHIPS.includes((text || "").trim()) ? text.trim() : null);

// ---------- Dashboard sign-in ----------

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
}

async function signedIn(req, env) {
  if (!env.DASHBOARD_PASSWORD) return false;
  const m = (req.headers.get("cookie") || "").match(new RegExp(`${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return same(sig, await hmac(env.DASHBOARD_PASSWORD, `dash:${exp}`));
}

const attempts = new Map();
function tooManyAttempts(req) {
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  recent.push(now);
  attempts.set(ip, recent);
  if (attempts.size > 1000) attempts.clear();
  return recent.length > 10;
}

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function loginPage(message = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in | Ask Hunter analytics</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Ubuntu:wght@300;400;500;700&display=swap">
<style>
body{margin:0;font:300 16px/24px "Ubuntu",Arial,sans-serif;color:#414042;background:#F3F1F0;min-height:100vh;display:flex;flex-direction:column}
header{background:#003C71;padding:16px 24px}header img{width:160px;display:block}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px}
form{background:#fff;padding:32px;width:100%;max-width:24rem}
h1{font-size:28px;line-height:34px;color:#003C71;margin:0}.rule{width:48px;height:6px;background:#E75D2A;margin:16px 0}
label{display:block;font-weight:500;margin-bottom:6px}input{width:100%;box-sizing:border-box;font:400 16px/24px inherit;padding:10px 12px;border:1px solid #5B6770;border-radius:2px}
button{margin-top:16px;width:100%;background:#003C71;color:#fff;border:0;padding:12px;font:500 16px/24px "Ubuntu",Arial,sans-serif;cursor:pointer}button:hover{background:#00283C}
:focus-visible{outline:none;box-shadow:0 0 0 2px #fff,0 0 0 4px #0077CA}.msg{color:#B3261E;font-weight:400;margin:0 0 12px}
</style></head><body><header><img src="/logo.svg" alt="Ontario Tech University"></header>
<main><form method="post" action="/dashboard/login"><h1>Ask Hunter analytics</h1><div class="rule" aria-hidden="true"></div>
${message ? `<p class="msg" role="alert">${esc(message)}</p>` : ""}
<label for="pw">Password</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Sign in</button></form></main></body></html>`;
}

const html = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...extra } });

export async function handleDashboard(req, env) {
  const url = new URL(req.url);
  if (!env.DB) return html(loginPage("Analytics storage isn't connected yet."), 503);
  if (!env.DASHBOARD_PASSWORD) return html(loginPage("Set the DASHBOARD_PASSWORD secret in Cloudflare to turn the dashboard on."), 503);

  if (url.pathname === "/dashboard/login" && req.method === "POST") {
    if (tooManyAttempts(req)) return html(loginPage("Too many attempts. Try again in 15 minutes."), 429);
    const form = await req.formData().catch(() => null);
    const pw = String(form?.get("password") || "");
    if (!(await same(pw, env.DASHBOARD_PASSWORD))) return html(loginPage("That password isn't right."), 401);
    const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
    const cookie = `${COOKIE}=${exp}.${await hmac(env.DASHBOARD_PASSWORD, `dash:${exp}`)}; Path=/dashboard; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
    return new Response(null, { status: 303, headers: { location: "/dashboard", "set-cookie": cookie } });
  }
  if (url.pathname === "/dashboard/logout") {
    return new Response(null, { status: 303, headers: { location: "/dashboard", "set-cookie": `${COOKIE}=; Path=/dashboard; Max-Age=0` } });
  }

  if (!(await signedIn(req, env))) return html(loginPage());

  if (url.pathname === "/dashboard/data") {
    const days = Math.min(Math.max(parseInt(url.searchParams.get("days") || "30", 10) || 30, 1), 365);
    return Response.json(await summary(env, days), { headers: { "cache-control": "no-store" } });
  }
  if (url.pathname === "/dashboard") return html(dashboardPage);
  return new Response("Not found", { status: 404 });
}

// ---------- Queries ----------

async function summary(env, days) {
  const now = Date.now();
  const since = now - days * 86400000;
  const db = env.DB;
  await db.prepare("DELETE FROM events WHERE ts < ?").bind(now - RETENTION_DAYS * 86400000).run();

  const all = (sql, ...args) => db.prepare(sql).bind(...args).all().then((r) => r.results);
  const [hourly, totals, outcomes, models, chips, refs, devices, tools, latency, sourceRows] = await Promise.all([
    // Hour buckets (UTC epoch hour); the page converts them to Toronto time.
    all("SELECT ts/3600000 AS h, kind, COUNT(*) AS n FROM events WHERE ts >= ? AND kind IN ('view','chat') GROUP BY h, kind", since),
    all("SELECT kind, COUNT(*) AS n FROM events WHERE ts >= ? GROUP BY kind", since),
    all("SELECT outcome, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='chat' GROUP BY outcome ORDER BY n DESC", since),
    all("SELECT model, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='chat' AND outcome='answered' GROUP BY model ORDER BY n DESC", since),
    all("SELECT chip, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='chat' AND chip IS NOT NULL GROUP BY chip ORDER BY n DESC", since),
    all("SELECT ref, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='view' GROUP BY ref ORDER BY n DESC LIMIT 8", since),
    all("SELECT mobile, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='view' GROUP BY mobile", since),
    all("SELECT tool, COUNT(*) AS n FROM events WHERE ts >= ? AND kind='mcp' GROUP BY tool ORDER BY n DESC", since),
    all("SELECT latency_ms AS ms FROM events WHERE ts >= ? AND kind='chat' AND outcome='answered' AND latency_ms IS NOT NULL ORDER BY latency_ms", since),
    all("SELECT n_sources, sources FROM events WHERE ts >= ? AND kind='chat' AND outcome='answered'", since),
  ]);
  const feedbackRows = await all("SELECT outcome, sources FROM events WHERE ts >= ? AND kind='feedback'", since);
  const feedback = { up: 0, down: 0 };
  const downBySource = {};
  for (const r of feedbackRows) {
    if (r.outcome !== "up" && r.outcome !== "down") continue;
    feedback[r.outcome]++;
    if (r.outcome === "down") {
      let titles = [];
      try { titles = JSON.parse(r.sources || "[]"); } catch {}
      for (const t of titles.length ? titles : ["(no tip sheet cited)"]) downBySource[t] = (downBySource[t] || 0) + 1;
    }
  }

  const sources = {};
  let noSources = 0;
  for (const r of sourceRows) {
    if (!r.n_sources) noSources++;
    try {
      for (const t of JSON.parse(r.sources || "[]")) sources[t] = (sources[t] || 0) + 1;
    } catch {}
  }
  const pct = (p) => (latency.length ? latency[Math.min(latency.length - 1, Math.floor(p * latency.length))].ms : null);

  return {
    generatedAt: new Date(now).toISOString(),
    days,
    since,
    totals: Object.fromEntries(totals.map((r) => [r.kind, r.n])),
    hourly,
    outcomes,
    models,
    chips: CHIPS.map((c) => ({ chip: c, n: chips.find((r) => r.chip === c)?.n || 0 })),
    refs,
    devices: { mobile: devices.find((r) => r.mobile === 1)?.n || 0, desktop: devices.find((r) => r.mobile === 0)?.n || 0 },
    tools,
    feedback,
    notHelpful: Object.entries(downBySource).map(([title, n]) => ({ title, n })).sort((a, b) => b.n - a.n).slice(0, 10),
    latency: { median: pct(0.5), p90: pct(0.9) },
    answered: sourceRows.length,
    noSources,
    topSources: Object.entries(sources)
      .map(([title, n]) => ({ title, n }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 12),
  };
}
