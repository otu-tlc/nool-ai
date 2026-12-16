# nool AI (prototype): Ask Hunter chatbot and nool MCP server

A small, read-only [MCP](https://modelcontextprotocol.io) server that lets AI assistants (Claude, ChatGPT and others that support custom connectors) search **nool**, Ontario Tech University's study-resource site, and point students to the official video lesson or tip sheet for what they're studying.

Ontario Tech Student Learning Support · Teaching and Learning Centre. Prototype, December 2026.

**Live:** `https://nool-ai.otu-tlc.workers.dev/mcp` (Cloudflare Workers, free plan)

## Ask Hunter chatbot

`https://nool-ai.otu-tlc.workers.dev/ask` is a student-facing chat page in the Ontario Tech design system. It answers from SLS's own Math and Coding and Programming tip sheets (retrieved from Workers KV with Workers AI embeddings), cites them, and uses Gemini when `GEMINI_API_KEY` is set (Workers AI otherwise). Math renders with KaTeX. Guardrails: no answers to graded work, a fixed crisis message (draft, pending SLS approval), a per-IP rate limit, and a daily cap (`DAILY_CAP`). Students see a disclaimer they accept before chatting.

Tip sheets are loaded with `POST /admin/ingest` (needs the `UPLOAD_TOKEN` secret; delete the secret when you are done).

## Analytics dashboard

`https://nool-ai.otu-tlc.workers.dev/dashboard` shows visits, questions per day, busiest hours, most-cited tip sheets, Try Asking clicks, outcomes, referrers, answer time and MCP tool calls. It records counts only: never question text, IP addresses or visitor IDs. Data lives in the D1 database `nool-ai-analytics` (schema in `migrations/`) and is kept for 400 days.

Turn it on by adding a `DASHBOARD_PASSWORD` secret to the Worker. Sign-in lasts 12 hours.

## How it works

```
nool (Cascade, public) ──weekly crawl (GitHub Action)──▶ Workers KV: index (~650 resources)
                                                               │
Student's AI assistant ──POST /mcp──▶ Cloudflare Worker: search_nool / list_nool_topics / get_nool_resource
```

- **Nothing in Cascade changes.** A GitHub Action crawls the public site weekly and stores the index in Workers KV. The Worker checks for a new index every 5 minutes, so there's no redeploy.
- **Stateless and read-only.** No sign-in, no database writes, no sessions.
- **No query logging.** The server never stores what students ask.
- **A fallback:** if KV is unreachable, the Worker serves a small bundled index instead of failing.

## Tools the assistant gets

| Tool | What it does |
| --- | --- |
| `search_nool` | Finds resources for a topic (`"chain rule"`, `"stoichiometry"`). Optional `subject` and `type` filters. Returns titles, nool links, section and YouTube link. |
| `list_nool_topics` | Lists nool's sections and how many resources each has. |
| `get_nool_resource` | Details for one link, plus related resources from the same section. |

Search handles student shorthand (`trig`, `logs`, `bedmas`, `sd`, `integral`). Add more in `SYNONYMS` in `src/search.mjs`.

## Run it locally

```bash
npm install
npm run sample      # build a 40-entry sample index (no network needed)
npm run build-index # or crawl the live site
npm run dev         # Node server at http://localhost:8787/mcp
npm test            # end-to-end test with the official MCP client
npx wrangler dev    # or run the real Worker locally
```

Test the live server with `MCP_URL=https://nool-ai.otu-tlc.workers.dev/mcp npm test` (the sample-index ranking checks assume the sample, so expect small differences).

## Deploy

```bash
npx wrangler login
npm run deploy      # wrangler deploy, using wrangler.toml
```

`wrangler.toml` already points at the `nool-mcp-index` KV namespace on the account that hosts the prototype. On a new account, create a namespace (`npx wrangler kv namespace create nool-mcp-index`) and put its ID in `wrangler.toml`.

### Weekly re-index

`.github/workflows/rebuild-index.yml` runs every Monday (and on demand from the Actions tab). It needs two repo secrets:

- `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with **Account › Workers KV Storage › Edit**
- `CLOUDFLARE_ACCOUNT_ID`: the account ID (Workers & Pages › Overview, right sidebar)

### Manual index upload (optional)

`POST /admin/index` replaces the index from a raw crawl (`{pages, docs}`) or built entries (`{entries}`). It's **off** unless the Worker has an `UPLOAD_TOKEN` secret (`npx wrangler secret put UPLOAD_TOKEN`), and it rejects anything under 100 entries. Delete the secret afterwards (`npx wrangler secret delete UPLOAD_TOKEN`). The prototype's initial index was loaded this way, and the secret has since been removed.

## Connect an assistant

Add `https://nool-ai.otu-tlc.workers.dev/mcp` as a custom connector (MCP server) in the assistant's settings. Where that setting lives, and which plans allow it, varies by app and changes often. `https://nool-ai.otu-tlc.workers.dev/` has a student-facing "how to connect" page.

## Files

| Path | Purpose |
| --- | --- |
| `src/worker.mjs` | Cloudflare Worker entry: routes, KV index loading, upload endpoint |
| `src/mcp.mjs` | MCP protocol handler and tools |
| `src/search.mjs` | Search ranking and synonyms |
| `src/entries.mjs` | Turns a crawl into index entries (shared by crawler and Worker) |
| `scripts/build-index.mjs` | Crawler |
| `scripts/dev-server.mjs` | Local Node server |
| `scripts/bundle.mjs` | Bundle for upload through the Cloudflare API |
| `test/smoke.mjs` | End-to-end test |
| `public/index.html` | Connect page |
| `wrangler.toml` | Worker config |

## Known limits

- Resources are indexed by topic, not by course code. nool pages don't list courses, so `"CSCI 2010U"` won't match until pages say which courses they support.
- Ranking is keyword-based, so a near-miss sometimes appears in the top three (e.g. "Right Hand Rule" for "chain rule"). An embeddings-based search would handle paraphrases better if this goes past the pilot.
- About 170 linked files are typed "document" rather than "tip sheet" because they sit on regular pages (e.g. Physics summary sheets).
- The assistant decides when to call the server. Clear tool descriptions make that more likely but can't guarantee it.
- The prototype runs on a personal Cloudflare account. Move it to an Ontario Tech or TLC account (and get sign-off on hosting, and on any move to Gemini) before using it beyond a pilot.
