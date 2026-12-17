// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        hours.mjs
// Topic:       Ask Hunter: live Study Hall hours
// Description: Turns the "Data Store for Drop-In Hours" sheet (Regular
//              Hours + Deviations, pushed by Apps Script) into what is
//              open now and over the next 7 days, in Toronto time.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// The sheet stays the single source of truth. Apps Script (apps-script/push-hours.gs)
// posts its rows to /admin/hours; this file never guesses hours that aren't in it.

export const TZ = "America/Toronto";
export const KV_HOURS = "sh-hours";
const STALE_MS = 48 * 3600 * 1000; // older than this and Hunter links the schedule instead
const DAYS_AHEAD = 7;
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const SCHEDULE_URL = "https://tlc.ontariotechu.ca/student-learning-support/";

// Questions that should get the live hours in Hunter's prompt (hours words, or a written date).
export const HOURS_RE =
  /\b(open|opens|opening|close[sd]?|closing|hours?|study ?hall|drop[- ]?in|today|tonight|tomorrow|right now|now|when|schedule|available|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|this week|next week|google meet|meet link|online room)\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\/\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b/i;

// ---------- Parsing the sheet ----------

/** "12/8/2026" or "09/14/2026" -> "2026-12-08"; anything else -> null. */
export function parseDate(s) {
  const m = String(s || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** "1400", "900", "14:00" or "9:30" -> minutes after midnight; anything else -> null. */
export function parseTime(s) {
  const t = String(s || "").trim().replace(":", "");
  if (!/^\d{3,4}$/.test(t)) return null;
  const n = Number(t);
  const h = Math.floor(n / 100), m = n % 100;
  return h <= 24 && m < 60 ? h * 60 + m : null;
}

const modeOf = (s) => (/online/i.test(String(s)) ? "online" : "in-person");
const DOW = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

/**
 * Raw rows from Apps Script -> clean data. Rows that don't parse are counted, not guessed at.
 * raw = { regular: [[subject, day, start, end, location, startDate, endDate], ...],
 *         deviations: [[subject, type, date, start, end, modalityBefore], ...],
 *         links: { subject: url } }
 */
export function normalize(raw, now = Date.now()) {
  const regular = [], deviations = [], skipped = { regular: 0, deviations: 0 };
  for (const r of Array.isArray(raw?.regular) ? raw.regular.slice(0, 3000) : []) {
    if (!Array.isArray(r) || !String(r[0] || "").trim()) continue;
    const row = {
      subject: String(r[0]).trim().slice(0, 80),
      dow: DOW[String(r[1] || "").trim().toLowerCase()],
      start: parseTime(r[2]),
      end: parseTime(r[3]),
      mode: modeOf(r[4]),
      from: parseDate(r[5]),
      to: parseDate(r[6]),
    };
    if (row.dow === undefined || row.start == null || row.end == null || row.end <= row.start || !row.from || !row.to) skipped.regular++;
    else regular.push(row);
  }
  for (const r of Array.isArray(raw?.deviations) ? raw.deviations.slice(0, 3000) : []) {
    if (!Array.isArray(r) || !String(r[0] || "").trim()) continue;
    const type = String(r[1] || "").trim().toLowerCase();
    const row = {
      subject: String(r[0]).trim().slice(0, 80),
      type: type.includes("cancel") ? "cancel" : type.includes("online") ? "to-online" : type.includes("person") ? "to-in-person" : null,
      date: parseDate(r[2]),
      start: parseTime(r[3]),
      end: parseTime(r[4]),
    };
    if (!row.type || !row.date || row.start == null || row.end == null) skipped.deviations++;
    else deviations.push(row);
  }
  const links = {};
  for (const [k, v] of Object.entries(raw?.links || {})) {
    if (/^https?:\/\/meet\.google\.com\//i.test(String(v).trim())) links[String(k).trim().slice(0, 80)] = String(v).trim().replace(/^http:/, "https:");
  }
  return { updatedAt: new Date(now).toISOString(), regular, deviations, links, skipped };
}

// ---------- Dates in Toronto ----------

/** The Toronto calendar date, weekday and minute of the day for a moment in time. */
export function torontoNow(ms = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value])
  );
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, dow: dowOf(date), min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

const dowOf = (date) => new Date(date + "T12:00:00Z").getUTCDay();
const addDays = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export function fmtTime(min) {
  if (min === 12 * 60) return "noon";
  if (min === 0 || min === 24 * 60) return "midnight";
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "a.m." : "p.m."}`;
}
const fmtRange = (s) => `${fmtTime(s.start)} to ${fmtTime(s.end)}`;
const fmtDay = (date) => `${DAY_NAMES[dowOf(date)]}, ${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`;

// ---------- Sessions ----------

/** Every session on one date, after deviations. Cancelled sessions are kept and marked. */
export function sessionsOn(data, date) {
  const dow = dowOf(date);
  const out = data.regular
    .filter((r) => r.dow === dow && r.from <= date && date <= r.to)
    .map((r) => ({ subject: r.subject, start: r.start, end: r.end, mode: r.mode, cancelled: false, changed: false }));
  for (const d of data.deviations) {
    if (d.date !== date) continue;
    const s = out.find((x) => x.subject === d.subject && x.start === d.start && x.end === d.end);
    if (!s) continue; // the sheet already flags deviations that match nothing
    if (d.type === "cancel") s.cancelled = true;
    else { s.mode = d.type === "to-online" ? "online" : "in-person"; s.changed = true; }
  }
  return out.sort((a, b) => a.start - b.start || a.subject.localeCompare(b.subject));
}

/** Open-now list and the next 7 days, ready for the prompt or /hours. */
export function status(data, ms = Date.now()) {
  const now = torontoNow(ms);
  const days = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const date = addDays(now.date, i);
    days.push({ date, label: fmtDay(date), today: i === 0, sessions: sessionsOn(data, date) });
  }
  const openNow = days[0].sessions.filter((s) => !s.cancelled && s.start <= now.min && now.min < s.end);
  return { now, days, openNow, links: data.links, updatedAt: data.updatedAt };
}

function linkFor(links, subject) {
  if (links[subject]) return links[subject];
  const k = Object.keys(links).find((x) => x.split(" - ")[0] === subject.split(" - ")[0]);
  return k ? links[k] : null;
}

const describe = (s, links) => {
  const where = s.mode === "online" ? `online${linkFor(links, s.subject) ? " (" + linkFor(links, s.subject) + ")" : ""}` : "in person, SHA 229";
  return `${s.subject}: ${fmtRange(s)}, ${s.cancelled ? "CANCELLED" : where}${s.changed && !s.cancelled ? " (changed from the usual)" : ""}`;
};

// ---------- Specific dates a student asks about ----------

const MONTH_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const MONTH_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";

/**
 * Calendar dates written in a question ("January 12", "Jan 12th", "12 January", "1/12",
 * "2027-01-12"), as YYYY-MM-DD. A date with no year means the next one to come, so in
 * December "January 12" is next January. Numbers like 1/12 are read month/day. At most 3.
 */
export function datesMentioned(text, ms = Date.now()) {
  const today = torontoNow(ms).date;
  const thisYear = Number(today.slice(0, 4));
  const out = new Set();
  const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const add = (y, m, d) => {
    if (!(m >= 0 && m <= 11) || !(d >= 1 && d <= 31)) return;
    let date = iso(y ?? thisYear, m, d);
    if (y == null && date < today) date = iso(thisYear + 1, m, d);
    if (new Date(date + "T12:00:00Z").toISOString().slice(0, 10) !== date) return; // e.g. February 30
    if (date >= today) out.add(date);
  };
  const t = String(text || "");
  // Lowercase "may" is usually the verb ("I may 2..."), so only "May" counts as the month.
  const verb = (w) => w === "may";
  for (const m of t.matchAll(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, "gi")))
    if (!verb(m[1])) add(m[3] ? Number(m[3]) : null, MONTH_IDX[m[1].toLowerCase()], Number(m[2]));
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:,?\\s+(\\d{4})\\b)?`, "gi")))
    if (!verb(m[2])) add(m[3] ? Number(m[3]) : null, MONTH_IDX[m[2].toLowerCase()], Number(m[1]));
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g)) add(m[3] ? Number(m[3]) : null, Number(m[1]) - 1, Number(m[2]));
  return [...out].sort().slice(0, 3);
}

/** The last date the sheet has regular hours for; later dates aren't posted yet. */
export function coverageEnd(data) {
  return data.regular.reduce((max, r) => (r.to > max ? r.to : max), "");
}

/** The text block Hunter answers hours questions from, or null when there's no fresh data. */
export function promptBlock(data, ms = Date.now(), askedDates = []) {
  if (!data?.regular?.length || !data.updatedAt || ms - Date.parse(data.updatedAt) > STALE_MS) return null;
  const st = status(data, ms);
  const lines = [
    `LIVE STUDY HALL HOURS (official SLS schedule, including cancellations and changes; right now it is ${fmtDay(st.now.date)}, ${fmtTime(st.now.min)} Eastern time).`,
    "In person means Study Hall, SHA 229 (second floor of Shawenjigewining Hall, northeast corner; one room, a table per subject, find yours by its banner). Online means that subject's Google Meet room.",
    st.openNow.length ? "Open right now: " + st.openNow.map((s) => `${s.subject} (${s.mode === "online" ? "online" : "in person"} until ${fmtTime(s.end)})`).join("; ") + "." : "Nothing is open right now.",
  ];
  for (const d of st.days) {
    const list = d.sessions.map((s) => "  - " + describe(s, st.links));
    lines.push(`${d.label}${d.today ? " (today)" : ""}:`, ...(list.length ? list : ["  - no Study Hall"]));
  }
  const inWeek = new Set(st.days.map((d) => d.date));
  const later = askedDates.filter((d) => !inWeek.has(d));
  if (later.length) {
    const end = coverageEnd(data);
    lines.push("Dates the student asked about:");
    for (const date of later) {
      if (date > end) {
        lines.push(`${fmtDay(date)}:`, `  - hours for this date are not posted yet (the schedule runs to ${fmtDay(end)}). Do not state or guess hours; link the schedule.`);
        continue;
      }
      const list = sessionsOn(data, date).map((s) => "  - " + describe(s, st.links));
      lines.push(`${fmtDay(date)}:`, ...(list.length ? list : ["  - no Study Hall"]));
    }
  }
  return lines.join("\n");
}

// ---------- Storage ----------

let cache = null, cachedAt = 0;
export async function loadHours(env) {
  if (!env.NOOL_KV) return null;
  if (cache && Date.now() - cachedAt < 5 * 60 * 1000) return cache;
  try {
    cache = await env.NOOL_KV.get(KV_HOURS, "json");
    cachedAt = Date.now();
  } catch (e) {
    console.error("Could not read Study Hall hours from KV", e?.message);
  }
  return cache;
}
export function setHoursCache(data) { cache = data; cachedAt = Date.now(); }
