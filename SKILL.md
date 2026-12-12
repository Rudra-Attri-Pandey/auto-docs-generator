# DocuForge AI — Skill: Codebase Documentation with Mermaid Flowcharts

## What this skill does
DocuForge AI turns code changes, modules, or git diffs into production-ready READMEs, API specifications, unit tests, OWASP security audits, and interactive Mermaid flowcharts — using Code RAG with WASM SQLite vector search.

## Capabilities
- **Codebase documentation** — Auto-generates READMEs, API specs, unit tests from code
- **Mermaid flowcharts** — Interactive diagrams for code architecture
- **OWASP security audits** — Scans for common vulnerabilities
- **WASM SQLite Code RAG** — Vector search over codebase for context-aware docs
- **Dual-mode storage** — Supabase PostgREST when configured, local SQLite otherwise

## How to invoke
```bash
git clone https://github.com/Rudra-Attri-Pandey/auto-docs-generator.git
cd auto-docs-generator
npm install
npm start
# Open http://localhost:3003

# Live app: https://04autodocsgenerator.vercel.app
```

## Input/Output
- **Input:** Code changes, git diffs, module paths
- **Output:** READMEs, API specs, unit tests, Mermaid diagrams, security audits

## Stack
- Express.js + sql.js (WASM SQLite)
- NVIDIA Nemotron 3 Ultra 550B
- Supabase PostgREST (optional)

## License
MIT License 2026 — VoidReformer

Documentation generation returns 503 when an AI provider cannot produce an answer. NVIDIA_API_KEY routes requests to NVIDIA and GEMINI_API_KEY routes them to Gemini. NVIDIA_MODEL and GEMINI_MODEL override their respective defaults.
