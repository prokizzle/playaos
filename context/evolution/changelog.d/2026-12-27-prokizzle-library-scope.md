## 2026-12-27 — Extracted libraries live in their own repos (ADR-140)

- Records how general-purpose code leaves PlayaOS: each library gets its own `github.com/prokizzle/<name>` repo, is MIT, publishes as `@prokizzle/<name>`, and PlayaOS depends on the published version. No library ships in this change, and no code changes.
