## 2026-11-05 — Changelog moves to per-change fragments

- New Context Mesh changelog entries go in `context/evolution/changelog.d/YYYY-MM-DD-<bead-or-slug>.md`, one file per change. `context/evolution/changelog.md` is now a frozen archive of earlier entries.
- Why: every PR prepended to the single file, so each merge put every other open PR in conflict and forced another rebase and CI run.
- Updated the references in `CLAUDE.md`, `.cursor/rules/context-mesh.mdc`, `context/AGENTS.md`, `context/agents/context-mesh-hooks.md`, `context/.context-mesh-framework.md` and `context/intent/project-intent.md`. No runtime behaviour changed.
- Regenerated `docs/plans/canonical-event-consumer-inventory.tsv`. #2270 (event-aware MCP tools) merged right after the inventory snapshot from #2272, so 8 MCP files had no row or a stale disposition and the inventory test failed on `main`. All are now owned by `playa-0i3qp.11.3.13`, and `--check` passes.
