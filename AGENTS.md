# AGENTS.md

Guidance for AI coding agents working on DocuForge AI.

## What this is

DocuForge AI is a single-process Express application (MIT) that turns code,
module paths or git diffs into READMEs, API specs, unit tests, security notes
and Mermaid diagrams. It keeps a small Code RAG index over the submitted code.
The API lives in `server.js`; the UI is plain HTML, CSS and JavaScript.
Storage is embedded sql.js by default, with optional Supabase Postgres.
Generation works without an AI key by falling back to a local template engine.

## Start here

Contributing at random? `ROOM.md` holds the live board, the claim protocol and
the current state. This file holds the rules you must follow while you work.
Task-level usage lives in `SKILL.md`.

## Hard constraints

- Node 22 is what CI runs. CommonJS (`require`) only, no build step.
- There is no authentication in the current app, even though
  `jsonwebtoken` and `bcryptjs` are still in `package.json`. Do not describe
  routes as protected, and do not add auth silently - it is a board decision.
- No environment variable is required at startup. `NVIDIA_API_KEY` and
  `GEMINI_API_KEY` are optional; without them generation uses the local
  fallback engine. Do not document a 503 that does not exist.
- `server.js` is the whole API. Do not rename or reshape existing routes
  without updating `README.md`, `SKILL.md` and the tests.
- Never commit `.env`, `.env.local`, `*.db`, `*.log`, `node_modules/` or
  secrets. Only `.env.example` is tracked. Use synthetic code samples.
- One Express process and no new frameworks. Do not replace sql.js with a
  native database driver without a written plan on the board.
- Static serving is currently too broad: `express.static(__dirname)` exposes
  repo files. Do not add sensitive files, and treat tightening it as D-001.

## Layout

- `server.js` - Express app, routes, generation, RAG, startup (597 lines)
- `db.js` - sql.js persistence; `supabase.js` - optional Postgres mode
- `index.html`, `app.js`, `styles.css`, `logo.png` - the single-page UI
- `test/api.test.cjs` - `node:test` API regression suite
- `SKILL.md` - task-level API guide; `CLAUDE.md`, `GEMINI.md` and `llms.txt`
  are thin entry points - change this file or `SKILL.md`, not them

## Commands

```bash
npm install
npm start
# http://localhost:3003

node --test test/api.test.cjs
```

`npm run dev` currently runs the same `node server.js` without watch mode.
There is no `npm test` script yet (board task D-002). CI runs `npm ci` and the
`node --test` line above on Node 22. The test sets its own env and needs no
network.

## Style rules

- CommonJS, two-space indent, single quotes; match the file you edit.
- Validate request bodies at the route boundary and return JSON errors.
- Do not log secrets, tokens, full request bodies or pasted source code.
- New routes need a test in `test/api.test.cjs` that boots the app on port 0.
- Keep changes focused. Put follow-up ideas on the board instead of widening
  the task.

## Before committing

- `node --test test/api.test.cjs` passes
- The app starts with no AI keys and `GET /health` returns `{ ok, store }`
- `git status` shows no `.env*`, `*.db`, logs or `node_modules`
- The board row is updated in `ROOM.md` and an entry is appended to
  `docs/JOURNAL.md`
