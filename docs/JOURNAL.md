# Journal

Append-only. One entry per visit, newest at the bottom. Date, worker, what
changed, and anything the next worker needs to know.

## 2026-12-12 - room opened, agent entry points added

Worker: OpenCode agent

- Added `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `llms.txt` and this journal.
- Added `ROOM.md` with 10 board rows.
- Added the pull request template and a short agent section in `README.md`.
- Corrected `SKILL.md` to use `npm start` (port 3003) instead of `npm run dev`.
- Found but did not fix: `express.static(__dirname)` serves the repo root, so
  `server.js`, `db.js` and `auto_docs.db` are reachable. Board row D-001.
- Found: no auth exists, but JWT dependencies and test env vars remain.
  Board row D-006.
- Verified: clean tree at `3f11713`, CI green, and
  `node --test test/api.test.cjs` passes with no AI key.

Next worker: D-001 is the one that matters - tighten static serving before any
deployment that carries real data. D-002 and D-003 are cheap. Do not commit
`.env`, `.env.local`, `*.db` or logs.

## 2026-12-12 · D-011

Removed prefilled code and ungrounded documentation and diagrams. Existing user records remain in place.

## 2026-12-12 · D-005

Production uses Gemini. Route its configured credential to Google and cover that path with a mocked regression test.
