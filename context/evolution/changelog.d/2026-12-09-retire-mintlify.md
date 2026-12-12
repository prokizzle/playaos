## 2026-12-09 — Mintlify retired

- `apps/docs` is no longer a workspace package (ADR-135). `mint.json`, `.mintignore` and the `@playa-os/docs build` CI step are gone; `generate:docs` no longer writes `mint.json`.
- Generated OpenAPI specs and MDX stay in `apps/docs/` for the root app and tests. Clears the Mintlify-only `pnpm audit` findings. No runtime behaviour changed.
