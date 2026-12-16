// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        chat.mjs
// Topic:       nool chatbot: answering a student
// Description: Finds the most relevant tip sheet and nool passages,
//              then asks the model to answer from them, with sources.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Privacy: questions are sent to the model provider to answer them, but
// this code never logs or stores them. Keep it that way.

import { SLS_GUIDE, CRISIS_MESSAGE, looksLikeCrisis } from "./sls-guide.mjs";
import { searchKB } from "./kvstore.mjs";

export const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5"; // 768 dimensions
const FALLBACK_CHAT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const TOP_K = 6;
const MIN_SCORE = 0.5; // below this a passage is probably off-topic (override with env.MIN_SCORE)
const MAX_HISTORY_CHARS = 6000;
const MAX_MESSAGE_CHARS = 2000;

const SYSTEM_RULES = `You are Hunter, the Ask Hunter study assistant on nool, from Student Learning Support (SLS) at Ontario Tech University. If a student asks who you are, say you're Hunter, an AI study assistant from Student Learning Support. You help students understand course concepts in math, sciences, engineering, coding and programming, writing and study skills, and you answer questions about SLS services.

How to answer:
- Base explanations on the numbered SOURCES below whenever they are relevant. Follow their methods, notation and wording, because they are SLS's own teaching materials. Cite them inline like [1] or [2].
- If the sources don't cover the question, you may give a short general explanation, but say that nool doesn't have a resource on it, and suggest Study Hall or a one-on-one appointment.
- Keep answers short and student-friendly: a few short paragraphs or steps. Write math in LaTeX: $...$ inline, and $$...$$ for display equations, each on its own line (use \\begin{aligned} inside $$ for multi-step work). Never use \\( \\) or \\[ \\], and never put math in code formatting. Use Markdown for lists and code.
- End with one next step: a source to read, Study Hall, or booking an appointment.

Academic integrity:
- If a student asks you to solve their assignment, quiz, test or lab question, or pastes what looks like a graded question, do not give the answer to that question. Explain the concept and work a similar example with different numbers instead, and encourage them to bring their own attempt to Study Hall or a one-on-one appointment.

Boundaries:
- Questions about SLS services: use only the SLS FACTS below. Never invent hours, dates, rooms or policies. If a detail isn't there, say you're not sure and point to studentlearning@ontariotechu.ca.
- Questions outside SLS (accommodations, grades, registration, technical problems): briefly say who to contact, as in the SLS FACTS.
- If a student seems to be in distress or at risk, stop and reply only with: [[CRISIS]]
- Never ask for or repeat personal information such as student numbers.

${SLS_GUIDE}`;

/** Keep the recent conversation within budget; the last message is the student's question. */
export function trimHistory(messages) {
  const clean = (messages || [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
  const out = [];
  let total = 0;
  for (let i = clean.length - 1; i >= 0; i--) {
    total += clean[i].content.length;
    if (total > MAX_HISTORY_CHARS && out.length) break;
    out.unshift(clean[i]);
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/** The search query: the latest question, plus the previous one if the latest is a short follow-up. */
export function retrievalQuery(history) {
  const users = history.filter((m) => m.role === "user");
  const last = users.at(-1)?.content || "";
  const prev = users.at(-2)?.content || "";
  return last.length < 60 && prev ? `${prev}\n${last}` : last;
}

export async function retrieve(env, query) {
  if (!env.AI || !env.NOOL_KV || !query) return [];
  const emb = await env.AI.run(EMBED_MODEL, { text: [query] });
  const matches = await searchKB(env.NOOL_KV, emb.data[0], TOP_K);
  const seen = new Set();
  return matches
    .filter((m) => m.score >= Number(env.MIN_SCORE ?? MIN_SCORE) && m.text)
    .filter((m) => {
      const key = m.url + "|" + m.heading + "|" + m.text.slice(0, 40);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function buildSystemPrompt(passages) {
  const sources = passages.length
    ? passages
        .map((p, i) => `[${i + 1}] ${p.title}${p.heading ? " — " + p.heading : ""} (${p.type}; ${p.url})\n${p.text}`)
        .join("\n\n")
    : "(No matching nool sources for this question.)";
  return `${SYSTEM_RULES}\n\nSOURCES:\n${sources}`;
}

async function callGemini(env, system, history) {
  const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: history.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { temperature: 0.3, maxOutputTokens: 8192 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini error ${res.status}`);
  const data = await res.json();
  const cand = data.candidates?.[0] || {};
  // Thinking models can skip parts flagged as thoughts; never show those to students.
  let text = (cand.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
  if (cand.finishReason === "MAX_TOKENS" && text) text += "\n\n*(This answer was cut short. Ask me to continue, or drop in to Study Hall.)*";
  return text;
}

async function callWorkersAI(env, system, history) {
  const out = await env.AI.run(env.FALLBACK_MODEL || FALLBACK_CHAT_MODEL, {
    messages: [{ role: "system", content: system }, ...history],
    max_tokens: 1024,
    temperature: 0.3,
  });
  return (out.response || "").trim();
}

/**
 * Answer one turn. Returns { answer, sources, model }.
 * sources lists only the passages the answer cites, in citation order.
 */
export async function answer(env, messages) {
  const history = trimHistory(messages);
  const question = history.at(-1)?.content || "";
  if (!question) return { answer: "Ask me about a course topic or about Student Learning Support.", sources: [], model: "none" };
  if (looksLikeCrisis(question)) return { answer: CRISIS_MESSAGE, sources: [], model: "safety" };

  const passages = await retrieve(env, retrievalQuery(history));
  const system = buildSystemPrompt(passages);
  const useGemini = Boolean(env.GEMINI_API_KEY);
  let text = useGemini ? await callGemini(env, system, history) : await callWorkersAI(env, system, history);
  if (/\[\[CRISIS\]\]/.test(text)) return { answer: CRISIS_MESSAGE, sources: [], model: "safety" };

  // Renumber citations to the sources actually used, so the student sees [1], [2]... in order.
  const order = [];
  // Math segments are skipped, so LaTeX such as \sqrt[3]{x} is never treated as a citation.
  text = text.replace(/(\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\begin\{[a-z*]+\}[\s\S]*?\\end\{[a-z*]+\})|\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (m, math, list) => {
    if (math) return math;
    // "[1, 2]" becomes "[1][2]" so each number links to its own source.
    return list.split(",").map((n) => {
      const p = passages[Number(n) - 1];
      if (!p) return "";
      let k = order.indexOf(p);
      if (k < 0) k = order.push(p) - 1;
      return `[${k + 1}]`;
    }).join("");
  });
  const sources = order.map((p) => ({ title: p.title, heading: p.heading, url: p.url, type: p.type }));
  return { answer: text || "Sorry, I couldn't come up with an answer. Try rephrasing, or drop in to Study Hall.", sources, model: useGemini ? env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL : "workers-ai-fallback" };
}
