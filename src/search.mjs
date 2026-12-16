// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        search.mjs
// Topic:       nool MCP server: resource search
// Description: Keyword search over the nool index, weighted toward
//              titles, with a few student-shorthand synonyms.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================

// Shorthand students type -> words nool pages use. Extend freely.
const SYNONYMS = {
  trig: ["trigonometry", "trigonometric"],
  log: ["logarithm", "logarithmic", "logarithms"],
  logs: ["logarithm", "logarithmic", "logarithms"],
  ln: ["logarithm", "logarithmic"],
  deriv: ["derivative", "derivatives"],
  differentiation: ["derivative", "derivatives"],
  differentiate: ["derivative", "derivatives"],
  integral: ["antiderivative", "antiderivatives", "integration"],
  integrals: ["antiderivative", "antiderivatives", "integration"],
  integration: ["antiderivative", "antiderivatives"],
  stats: ["statistics"],
  prob: ["probability"],
  sd: ["standard", "deviation"],
  calc: ["calculus"],
  chem: ["chemistry"],
  bedmas: ["order", "operations"],
  pemdas: ["order", "operations"],
  matrices: ["matrix"],
  essay: ["writing"],
  exam: ["exam", "test", "preparation"],
  exams: ["exam", "test", "preparation"],
  procrastination: ["time", "management"],
  python: ["coding", "programming"],
  java: ["coding", "programming"],
  code: ["coding", "programming"],
};

const STOP = new Set(
  "a an and are as at be by do does for from help how i in is it me my need of on or the to what with you your can about i'm im".split(" ")
);

export const tokenize = (s = "") =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t));

// Light stemming so "derivative" matches "derivatives", "factoring" matches "factor".
const stem = (t) => t.replace(/(ing|ies|es|s)$/, (m) => (m === "ies" ? "y" : "")).replace(/(.{4,})e$/, "$1");

function fieldTokens(entry) {
  if (!entry._tok) {
    const path = new URL(entry.url).pathname.replace(/[-_/.]/g, " ");
    entry._tok = {
      title: new Set(tokenize(entry.title).map(stem)),
      section: new Set(tokenize(entry.section).map(stem)),
      body: new Set(tokenize(`${entry.description} ${path} ${entry.type}`).map(stem)),
    };
  }
  return entry._tok;
}

function scoreToken(tok, fields, weight) {
  let best = 0;
  for (const [name, w] of [["title", 3], ["section", 1.5], ["body", 1]]) {
    const set = fields[name];
    if (set.has(tok)) best = Math.max(best, w);
    else if (tok.length >= 4) {
      for (const t of set) if (t.startsWith(tok) || (t.length >= 4 && tok.startsWith(t))) { best = Math.max(best, w * 0.5); break; }
    }
  }
  return best * weight;
}

export function search(entries, { query, subject, type, limit = 8 }) {
  const raw = tokenize(query);
  const terms = [];
  for (const t of raw) {
    terms.push([stem(t), 1]);
    for (const s of SYNONYMS[t] || []) terms.push([stem(s), 0.8]);
  }
  if (!terms.length) return [];
  const q = query.toLowerCase().trim();

  const scored = [];
  for (const e of entries) {
    if (subject && e.subject !== subject) continue;
    if (type && e.type !== type) continue;
    const f = fieldTokens(e);
    let score = 0;
    let matchedRaw = 0;
    for (const t of raw) {
      const direct = scoreToken(stem(t), f, 1);
      const viaSyn = Math.max(0, ...(SYNONYMS[t] || []).map((s) => scoreToken(stem(s), f, 0.8)));
      const s = Math.max(direct, viaSyn);
      if (s > 0) matchedRaw++;
      score += s;
    }
    if (!score) continue;
    score *= matchedRaw / raw.length; // favour results that cover the whole question
    if (e.title.toLowerCase().includes(q)) score += 3;
    if (e.type !== "page") score += 0.25; // a concrete video or tip sheet beats a landing page on ties
    scored.push([score, e]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].title.length - b[1].title.length);
  return scored.slice(0, limit).map(([, e]) => e);
}
