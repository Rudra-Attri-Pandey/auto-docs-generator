# CLAUDE.md

DocuForge AI is an Express app (MIT) that turns code, module paths or git
diffs into READMEs, API specs, unit tests and Mermaid diagrams, with a small
Code RAG index. Storage is embedded sql.js or optional Supabase Postgres.
Generation falls back to a local engine when no AI key is set.

Repo rules, layout and commands live in `AGENTS.md` and are imported below.
Task-level usage lives in `SKILL.md`.

@AGENTS.md

@SKILL.md

## Quick check before you finish

```bash
npm ci
node --test test/api.test.cjs
```
