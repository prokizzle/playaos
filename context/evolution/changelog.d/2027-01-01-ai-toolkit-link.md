## 2027-01-01 — AI toolkit links point at the real repository

- The `/agents` page, the site-wide Organization JSON-LD, `llms.txt` (also served at `/llms.txt`), and `docs/connectors/README.md` linked to `playaos/ai-toolkit`, which returns 404. They now link to `prokizzle/playaos-ai-toolkit`.
- `/agents` no longer says the CLI wraps the same API as the MCP server. It now lists what `@playaos/cli` covers and says Burning Man event and art search is MCP only, because `events list` and `art list` in 0.1.0 get HTTP 410.
- `docs/connectors/README.md` now describes the CLI as the fallback for harnesses without MCP, matching the toolkit's own skill file.
- No API, MCP, or CLI behavior changed.
