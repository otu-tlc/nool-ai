// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        kb.mjs
// Topic:       nool chatbot: knowledge base preparation
// Description: Turns tip sheet LaTeX sources and nool page text into
//              titled passages ("chunks") ready to embed and search.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================

const MAX_CHUNK = 1600; // characters; keeps each passage focused and under Vectorize's metadata limit

/** Remove a balanced {...} argument after a command, keeping its contents. */
function unwrap(src, cmd, keep = true) {
  const re = new RegExp(`\\\\${cmd}\\*?(\\[[^\\]]*\\])?\\{`, "g");
  let out = "";
  let i = 0;
  let m;
  while ((m = re.exec(src))) {
    out += src.slice(i, m.index);
    let depth = 1;
    let j = re.lastIndex;
    while (j < src.length && depth) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") depth--;
      j++;
    }
    if (keep) out += src.slice(re.lastIndex, j - 1);
    i = j;
    re.lastIndex = j;
  }
  return out + src.slice(i);
}

/** Remove setup commands (and all their [..]/{..} arguments) that some sheets put inside the body. */
export function stripSetupCommands(src) {
  const re = /\\(lstdefinestyle|lstset|definecolor|newcommand|renewcommand|providecommand|tikzset|pgfplotsset|lstdefinelanguage|newtcolorbox|tcbset)\b\*?/g;
  let out = "";
  let i = 0;
  let m;
  while ((m = re.exec(src))) {
    out += src.slice(i, m.index);
    let j = re.lastIndex;
    for (;;) {
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] === "[") {
        while (j < src.length && src[j] !== "]") j++;
        j++;
        continue;
      }
      if (src[j] !== "{") break;
      let depth = 0;
      do {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        j++;
      } while (j < src.length && depth);
    }
    i = j;
    re.lastIndex = j;
  }
  return out + src.slice(i);
}

/** Tip sheet LaTeX -> { title, sections: [{ heading, text }] }. Math stays as LaTeX, which models read well. */
export function latexToSections(tex) {
  const title = (tex.match(/\\newcommand\\tipsheettitle\{([^}]*)\}/) || [])[1]?.trim() || "";
  let body = tex.includes("\\begin{document}") ? tex.split("\\begin{document}")[1] : tex;
  body = stripSetupCommands(body.split("\\end{document}")[0]).replace(/``/g, '"').replace(/''/g, '"');
  body = body
    .replace(/(^|[^\\])%.*$/gm, "$1") // comments
    .replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g, " (see the diagram in the tip sheet) ")
    .replace(/\\begin\{axis\}[\s\S]*?\\end\{axis\}/g, "")
    .replace(/\\(renewcommand|setlength)\{[^}]*\}\{[^}]*\}/g, "")
    .replace(/\\(small|scriptsize|footnotesize|tiny|large|Large|normalsize|ttfamily|bfseries|itshape|raggedright|raggedleft|arraystretch)\b/g, "")
    .replace(/\\(rowcolor|cellcolor|color)(\[[^\]]*\])?\{[^}]*\}/g, "")
    .replace(/\\begin\{longtable\}\{[^}]*\}/g, "")
    .replace(/\\end\{longtable\}/g, "")
    .replace(/\\(endhead|endfirsthead|endfoot|endlastfoot)\b/g, "")
    .replace(/\\(input|include|includegraphics|label|vspace|hspace|vspacer|newpage|clearpage|centering|noindent|medskip|bigskip|smallskip)\b\*?(\[[^\]]*\])?(\{[^}]*\})?/g, "")
    .replace(/\\begin\{(center|flushleft|flushright|minipage|figure|table|itemize|enumerate|description|multicols|tcolorbox|mdframed)\}(\{[^}]*\})*(\[[^\]]*\])?/g, "")
    .replace(/\\end\{(center|flushleft|flushright|minipage|figure|table|itemize|enumerate|description|multicols|tcolorbox|mdframed)\}/g, "")
    .replace(/\\begin\{tabular\}\{[^}]*\}/g, "")
    .replace(/\\end\{tabular\}/g, "")
    .replace(/\\(hline|toprule|midrule|bottomrule)/g, "")
    .replace(/\\item(\[[^\]]*\])?/g, "\n- ");
  for (const cmd of ["textbf", "textit", "emph", "underline", "texttt", "mbox", "text"]) {
    // keep \text{} inside math untouched: only unwrap formatting outside $...$ is hard, so leave \text alone
    if (cmd !== "text") body = unwrap(body, cmd);
  }
  body = unwrap(body, "textcolor\\{[^}]*\\}");
  body = unwrap(body, "colorbox\\{[^}]*\\}");
  body = body.replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, "$2 ($1)").replace(/\\url\{([^}]*)\}/g, "$1");
  // Mark section headings before braces are touched.
  body = body.replace(/\\(?:sub)*section\*?\{((?:[^{}]|\{[^{}]*\})*)\}/g, "\u0002$1\u0002");
  // Protect code and math so the text clean-up below can't damage them.
  const kept = [];
  const keep = (str) => "\u0001" + (kept.push(str) - 1) + "\u0001";
  body = body.replace(/\\begin\{(lstlisting|verbatim|minted)\}(\[[^\]]*\])?(\{[^}]*\})?([\s\S]*?)\\end\{\1\}/g, (_, _e, _o, _l, code) =>
    "\n" + keep("\u0060\u0060\u0060\n" + code.replace(/^\n+|\s+$/g, "") + "\n\u0060\u0060\u0060") + "\n");
  body = body.replace(/\\lstinline(\[[^\]]*\])?([|!+])([^|!+]*)\2/g, (_, _o, _d, c) => keep("\u0060" + c + "\u0060"));
  body = body.replace(/\\verb([|!+])([^|!+]*)\1/g, (_, _d, c) => keep("\u0060" + c + "\u0060"));
  body = body.replace(/\\begin\{(align\*?|equation\*?|gather\*?|multline\*?)\}([\s\S]*?)\\end\{\1\}/g, (m) => "\n" + keep("$$" + m + "$$") + "\n");
  body = body.replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => "\n" + keep("$$" + m.trim() + "$$") + "\n");
  body = body.replace(/\$\$([\s\S]*?)\$\$/g, (m) => "\n" + keep(m) + "\n");
  body = body.replace(/\$([^$]+?)\$/g, (m) => keep(m));
  body = unwrap(body, "texttt");
  // Table rows and forced line breaks become new lines; columns become " | ".
  body = body.replace(/\\\\(\[[^\]]*\])?/g, "\n").replace(/\s*&\s*/g, " | ");
  body = body.replace(/\\ldots/g, "...").replace(/~/g, " ").replace(/\\[,;:!]/g, " ").replace(/\\&/g, "&").replace(/\\%/g, "%").replace(/\\_/g, "_");
  body = body.replace(/[{}]/g, ""); // leftover grouping braces, e.g. {\small ...}
  const restore = (str) => str.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[i]);

  const sections = [];
  const parts = body.split(/\u0002([^\u0002]*)\u0002/);
  // parts: [pre, heading1, text1, heading2, text2, ...]
  const clean = (s) => restore(s.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim());
  if (clean(parts[0])) sections.push({ heading: "", text: clean(parts[0]) });
  for (let i = 1; i < parts.length; i += 2) {
    const text = clean(parts[i + 1] || "");
    if (text) sections.push({ heading: clean(parts[i]), text });
  }
  return { title, sections };
}

/** Split long text on paragraph boundaries into pieces under MAX_CHUNK. */
function splitText(text, max = MAX_CHUNK) {
  if (text.length <= max) return [text];
  const paras = text.split(/\n\s*\n/);
  const out = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length > max && cur) {
      out.push(cur);
      cur = "";
    }
    if (p.length > max) {
      for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max));
    } else cur = cur ? cur + "\n\n" + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Build chunks from one document.
 * doc: { id, title, url, type, source, sections: [{heading, text}] } or { ..., text }
 */
export function chunkDoc(doc) {
  const sections = doc.sections || [{ heading: "", text: doc.text || "" }];
  const chunks = [];
  for (const s of sections) {
    for (const piece of splitText(s.text)) {
      chunks.push({
        id: `${doc.id}#${chunks.length}`,
        title: doc.title,
        heading: s.heading,
        url: doc.url,
        type: doc.type,
        source: doc.source,
        text: piece,
      });
    }
  }
  return chunks;
}

/** The text that gets embedded: title and heading give each passage its context. */
export const embedText = (c) => `${c.title}${c.heading ? " — " + c.heading : ""}\n${c.text}`;

export const normTitle = (s = "") =>
  s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|a|an|tip ?sheet|pdf)\b/g, " ").replace(/\s+/g, " ").trim();

/** Find the nool link for a tip sheet title, using the crawled nool index. */
export function matchNoolUrl(title, indexEntries, fallback) {
  const t = normTitle(title);
  if (!t) return fallback;
  const docs = indexEntries.filter((e) => e.type === "tip sheet" || e.type === "document");
  const exact = docs.find((e) => normTitle(e.title) === t);
  if (exact) return exact.url;
  const words = new Set(t.split(" "));
  let best = null;
  let bestScore = 0;
  for (const e of docs) {
    const w = normTitle(e.title).split(" ");
    const overlap = w.filter((x) => words.has(x)).length / Math.max(words.size, w.length);
    if (overlap > bestScore) [best, bestScore] = [e, overlap];
  }
  return bestScore >= 0.75 ? best.url : fallback;
}
