// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        entries.mjs
// Topic:       nool MCP server: index entries
// Description: Turns a raw crawl of nool (pages and linked documents)
//              into search-index entries with sections and types.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-15
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Shared by the Node crawler (scripts/build-index.mjs) and the Worker's
// upload endpoint, so both build the index the same way.

export const ORIGIN = "https://nool.ontariotechu.ca";
export const DOC_RE = /\.(pdf|docx?|pptx?|xlsx?)$/i;

export const clean = (s = "") => String(s).replace(/\s+/g, " ").trim();

export const titleCase = (s) =>
  s.toLowerCase() === s || s.toUpperCase() === s
    ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())
    : s;

export function normalizeUrl(href, base) {
  try {
    const u = new URL(href, base);
    u.hash = "";
    u.search = "";
    return u.href.replace(/\/index\.php$/, "/");
  } catch {
    return null;
  }
}

export function youtubeWatchUrl(src) {
  const m = String(src).match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,})/);
  return m ? `https://www.youtube.com/watch?v=${m[1]}` : src;
}

export const isOntarioTechHost = (url) => /(^|\.)ontariotechu\.ca$/.test(new URL(url).hostname);

// "/mathematics/calculus/derivatives/x.php" -> ["mathematics", "calculus", "derivatives"]
const dirParts = (url) =>
  new URL(url).pathname.split("/").filter(Boolean).filter((p) => !p.endsWith(".php")).map(decodeURIComponent);

/**
 * @param {{pages: {url,title,description,text,videos}[], docs: {url,title,foundOn}[]}} crawl
 * @returns index entries
 */
export function buildEntries({ pages, docs }) {
  // Normalize defensively, so a crawl from any source gives the same index.
  const seen = new Set();
  pages = pages
    .map((p) => ({ ...p, url: normalizeUrl(p.url), videos: (p.videos || []).map(youtubeWatchUrl) }))
    .filter((p) => p.url && p.url.startsWith(ORIGIN) && !seen.has(p.url) && seen.add(p.url));
  docs = docs
    .map((d) => ({ ...d, url: normalizeUrl(d.url), foundOn: normalizeUrl(d.foundOn) }))
    .filter((d) => d.url && DOC_RE.test(d.url) && isOntarioTechHost(d.url) && clean(d.title));

  // Name each directory after its own landing page, e.g. "calculus" -> "Introduction to Calculus".
  const dirTitle = new Map();
  for (const p of pages) {
    if (new URL(p.url).pathname.endsWith("/")) dirTitle.set(dirParts(p.url).join("/"), p.title);
  }
  const sectionOf = (url) => {
    const parts = dirParts(url);
    const names = parts.map((_, i) => {
      const key = parts.slice(0, i + 1).join("/");
      return dirTitle.get(key) || titleCase(parts[i].replace(/[-_]/g, " "));
    });
    return { subject: parts[0] || "general", section: names.join(" > ") || "Nool" };
  };

  const entries = [];
  const pageByUrl = new Map();
  for (const p of pages) {
    const { subject, section } = sectionOf(p.url);
    const title = titleCase(clean(p.title));
    const description = clean(p.description);
    const e = {
      type: p.videos.length ? "video lesson" : "page",
      title,
      url: p.url,
      subject,
      section,
      description: description && description.toLowerCase() !== title.toLowerCase() ? description : clean(p.text).slice(0, 200),
      videos: p.videos,
    };
    pageByUrl.set(p.url, e);
    entries.push(e);
  }

  const seenDocs = new Set();
  for (const d of docs) {
    if (seenDocs.has(d.url)) continue;
    seenDocs.add(d.url);
    const parent = pageByUrl.get(d.foundOn);
    const { subject, section } = sectionOf(d.foundOn);
    entries.push({
      type: /tip\s*-?sheet/i.test(`${d.foundOn} ${parent?.title || ""}`) ? "tip sheet" : "document",
      title: titleCase(clean(d.title)),
      url: d.url,
      subject,
      section: parent ? `${section} > ${parent.title}`.replace(/ > ([^>]+) > \1$/, " > $1") : section,
      description: parent ? `From the nool page "${parent.title}".` : "",
      videos: [],
    });
  }
  return entries.map((e, i) => ({ id: i + 1, ...e }));
}

export const makeIndex = (entries, source) => ({ source, builtAt: new Date().toISOString(), count: entries.length, entries });
