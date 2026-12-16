// ============================================================
// Ontario Tech University | Student Learning Support (SLS)
// Teaching and Learning Centre · Coding and Programming
// ------------------------------------------------------------
// File:        kvstore.mjs
// Topic:       nool chatbot: knowledge base storage and search
// Description: Stores passage embeddings in Workers KV (8-bit, in
//              shards) and finds the closest passages to a question.
// Author:      Benjamin D. Fedoruk
// Contact:     Benjamin.Fedoruk@ontariotechu.ca
// Created:     2026-12-16
// License:     SPDX-License-Identifier: MIT  (see LICENSE)
//
// This is a learning resource, not an assignment solution.
// Do not submit it, or adapt it and submit it, as your own work.
// ============================================================
//
// Layout in KV:
//   kb/manifest      { dims, shards: [{ id, count }] }
//   kb/vec/<id>      raw bytes: count x dims signed 8-bit values (unit vectors x 127)
//   kb/meta/<id>     JSON array of { title, heading, url, type, source, text }
// A few thousand passages search in a few milliseconds, so no vector database is needed.

const MANIFEST = "kb/manifest";
const CACHE_MS = 10 * 60 * 1000;

let cache = null; // { at, dims, shards: [{ id, count, vec: Int8Array }] }
const metaCache = new Map();

export function quantize(values) {
  const norm = Math.hypot(...values) || 1;
  return Int8Array.from(values, (v) => Math.max(-127, Math.min(127, Math.round((v / norm) * 127))));
}

/** Start a fresh knowledge base (the old shards are left in place but no longer listed). */
export async function resetKB(kv) {
  await kv.put(MANIFEST, JSON.stringify({ dims: 0, shards: [] }));
  cache = null;
  metaCache.clear();
}

/** Store one shard of passages with their embeddings. */
export async function addShard(kv, id, chunks, embeddings) {
  const dims = embeddings[0].length;
  const vec = new Int8Array(chunks.length * dims);
  embeddings.forEach((e, i) => vec.set(quantize(e), i * dims));
  await kv.put(`kb/vec/${id}`, vec.buffer);
  await kv.put(`kb/meta/${id}`, JSON.stringify(chunks.map(({ title, heading, url, type, source, text }) => ({ title, heading, url, type, source, text }))));
  const manifest = JSON.parse((await kv.get(MANIFEST)) || '{"dims":0,"shards":[]}');
  manifest.dims = dims;
  manifest.shards = manifest.shards.filter((s) => s.id !== id).concat({ id, count: chunks.length });
  await kv.put(MANIFEST, JSON.stringify(manifest));
  cache = null;
  return manifest;
}

export async function kbStats(kv) {
  const m = JSON.parse((await kv.get(MANIFEST)) || '{"dims":0,"shards":[]}');
  return { shards: m.shards.length, passages: m.shards.reduce((a, s) => a + s.count, 0), dims: m.dims };
}

async function load(kv) {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const manifest = JSON.parse((await kv.get(MANIFEST)) || '{"dims":0,"shards":[]}');
  const shards = await Promise.all(
    manifest.shards.map(async (s) => ({ ...s, vec: new Int8Array((await kv.get(`kb/vec/${s.id}`, "arrayBuffer")) || new ArrayBuffer(0)) }))
  );
  cache = { at: Date.now(), dims: manifest.dims, shards };
  return cache;
}

async function meta(kv, id) {
  if (!metaCache.has(id)) metaCache.set(id, JSON.parse((await kv.get(`kb/meta/${id}`)) || "[]"));
  return metaCache.get(id);
}

/** Top-k passages by cosine similarity. Scores are on the usual -1..1 scale. */
export async function searchKB(kv, queryEmbedding, k = 6) {
  const { dims, shards } = await load(kv);
  if (!dims || !shards.length) return [];
  const q = quantize(queryEmbedding);
  const top = []; // [score, shardIndex, row], kept sorted, length <= k
  shards.forEach((s, si) => {
    const rows = Math.floor(s.vec.length / dims);
    for (let r = 0; r < rows; r++) {
      let dot = 0;
      const off = r * dims;
      for (let d = 0; d < dims; d++) dot += q[d] * s.vec[off + d];
      if (top.length < k || dot > top[top.length - 1][0]) {
        top.push([dot, si, r]);
        top.sort((a, b) => b[0] - a[0]);
        if (top.length > k) top.pop();
      }
    }
  });
  return Promise.all(
    top.map(async ([dot, si, r]) => ({ ...(await meta(kv, shards[si].id))[r], score: dot / (127 * 127) }))
  );
}
