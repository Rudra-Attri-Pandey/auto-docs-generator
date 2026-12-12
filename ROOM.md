# The Room

This repo is a room, not a queue assigned to anyone. Workers - human or AI -
arrive at random intervals, take one piece of work, finish it, and leave the
room ready for the next arrival.

No meetings, no assignment, no schedule. The board is the only coordination.

## Where the project stands

Updated 2026-12-12.

- Version 1.0.0 in `package.json`; Express 4.19, Node 22 in CI, CommonJS,
  no build step.
- CI is green on `main` at `3f11713`: `npm ci`, then
  `node --test test/api.test.cjs`.
- One regression test exists. It checks `/health`, request validation and
  baseline HTTP headers. There is no `npm test` script.
- No environment variable is required to boot. `NVIDIA_API_KEY` and
  `GEMINI_API_KEY` are optional at startup. Generation returns 503 without a working provider. The `.env.example` comment says Gemini first, but the code tries
  `NVIDIA_API_KEY` first and calls `nvidia/nemotron-4-340b-instruct`.
- Storage is embedded sql.js by default, or Supabase Postgres when
  `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are both set. Responses carry
  `X-Storage-Tier`. Demo data is not durable on Vercel.
- Security gap: `express.static(__dirname)` serves the whole repo directory,
  so `server.js`, `db.js`, `package.json` and the local `auto_docs.db` are
  reachable. Tracked as D-001.
- There is no authentication, but `jsonwebtoken` and `bcryptjs` are still
  dependencies and the test sets `JWT_SECRET` and `ADMIN_PASSWORD` that the
  server never reads. Tracked as D-006.
- README drift: "How to Run locally" suggests `npx live-server`, which serves
  the HTML but not the API. `package.json` and `SKILL.md` still point at
  `voidreformer/auto-docs-generator`. 5 Dependabot PRs are open.
- Rules: `AGENTS.md`. Task-level API guide: `SKILL.md`. Visit history:
  `docs/JOURNAL.md`.

## The board

Take one `open` task per visit. Do not start a second one in the same visit.

Sizes: **S** one sitting, **M** a long sitting, **L** needs a plan or several
sittings.

| ID | Task | Done when | Size | Status |
| --- | --- | --- | --- | --- |
| D-001 | Restrict static file serving | Only `index.html`, `app.js`, `styles.css`, `logo.png` and the API are reachable; `server.js`, `db.js` and `*.db` are not | M | open |
| D-002 | Add `npm test` and use it in CI | `npm test` runs the `node:test` suite; CI calls it | S | open |
| D-003 | Fix the README local run | Instructions use `npm install` + `npm start` on port 3003, not `npx live-server` | S | open |
| D-004 | Fix stale `voidreformer` links | `package.json` repository, bugs and homepage point at `Rudra-Attri-Pandey/auto-docs-generator`; `SKILL.md` matches | S | open |
| D-005 | Document the AI provider honestly | `SKILL.md` and `.env.example` say NVIDIA first, Gemini as fallback; model name matches the code; provider errors documented | S | open |
| D-006 | Reconcile unused auth code | Either auth is removed from deps and tests, or it is implemented and documented - one of the two | M | open |
| D-007 | Triage the Dependabot backlog | 5 open PRs merged or closed with a reason; CI green | M | open |
| D-008 | Write `docs/API.md` from the routes | Every route, request shape and error shape documented | M | open |
| D-009 | Test the 404 and error shape | Unknown route and thrown handler return consistent JSON | S | open |
| D-010 | Reconcile the storage and health docs | README, `SKILL.md` and `/health` agree on sql.js vs Supabase vs demo | S | open |

| D-011 | Remove production demo data | Removed prefilled code and ungrounded documentation and diagrams. | S | in review |

### Ideas without a shape yet

Turn one of these into a board row before starting it.

- Split `server.js` (597 lines) into routes, generation and RAG modules
  without changing URLs.
- A fixture with a small synthetic repo for RAG index/query tests.
- A readiness check that reports Supabase connectivity, not just process up.

## How to take a task

1. Read `AGENTS.md`, and the `SKILL.md` section for the route you will touch.
2. Pick one `open` row.
3. Claim it in its own commit: change the status to
   `claimed by <name> at <YYYY-MM-DD HH:MM UTC>`, then push that commit before
   you start. If the push is rejected, `git pull --rebase`; if the row is no
   longer yours, pick another task.
4. Work on a branch named `task/<id>-<short-name>`.
5. Run the checks in `AGENTS.md`, plus `node --test test/api.test.cjs`.
6. Open a PR. In the same PR, mark the row `done` and append one entry to
   `docs/JOURNAL.md`.
7. If you stop early, set the row back to `open` and leave a handoff note in
   the journal. Unfinished is fine; silent is not.

Workers without push access: open an issue titled `[claim] D-00X` with your
plan, then send a PR when it is ready.

## Rules of the room

- One task per visit. Small PRs only.
- If a task does not fit in one PR, split it and put the rest back on the board.
- Never rewrite someone else's claim or journal entry. Append, do not delete.
- Do not change route names, storage fallbacks or static paths without a test.
- New idea mid-task? Add a row. Do not silently widen the task.
- Keep the room clean: no secrets, no local databases, no absolute local paths.

## Leaving the room

The next worker should be able to start from the board and the journal alone.
That is the only definition of done that matters here.
