# GEMINI.md

DocuForge AI is an Express app (MIT) that turns code, module paths or git
diffs into READMEs, API specs, unit tests and Mermaid diagrams, with a small
Code RAG index. Storage is embedded sql.js or optional Supabase Postgres.
Generation falls back to a local engine when no AI key is set.

Project instructions, layout and commands:

@./AGENTS.md

When you need to use the app rather than change it, load the API quick
reference:

@./SKILL.md

Verify any change with `node --test test/api.test.cjs`. The suite sets its own
env and needs no network.
