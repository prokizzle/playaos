# Context Mesh hookify install (local)

Hookify rules under `.claude/hookify.*.local.md` are **gitignored** (see `.gitignore`).
They only fire on machines that have the files. Tracked enforcement is the always-apply
rule `.cursor/rules/context-mesh.mdc` plus `context/AGENTS.md` / `CLAUDE.md`.

Copy these onto each developer/agent host so file-edit and stop warnings reinforce the
hard gates.

## `context-mesh-update-required`

Create `.claude/hookify.context-mesh-update-required.local.md`:

```markdown
---
name: context-mesh-update-required
enabled: true
event: file
action: warn
pattern: "(apps/portal/.+\\.(tsx?|ts)$|packages/mcp/.+\\.ts$|packages/db/src/(schema|queries)/packing.*\\.ts$|packages/portal-data/.+\\.ts$|services/api/.+\\.ts$|supabase/migrations/.+\\.sql$)"
---
You edited a product / schema / MCP path. Context Mesh obligations apply (`.cursor/rules/context-mesh.mdc`).

**Before continuing implementation**, confirm you already loaded in this task:
1. `context/.context-mesh-framework.md`
2. `context/intent/project-intent.md`
3. The matching `context/intent/feature-*.md` (see path→feature map in the rule)

**Before claiming done / opening a PR**, you must not stop at changelog-only:
- Update matching `intent/feature-*.md` if user-facing behaviour changed
- Add/update `context/decisions/` index when the approach changed (real ADR stays in `docs/decisions/`)
- Bidirectional links (feature ↔ decision)
- Anti-pattern if you found a recurring mistake
- Add a changelog fragment in `context/evolution/changelog.d/`

Skip this warning only for trivial mechanical edits (typo, formatting, no behaviour change) or when the mesh updates are already staged in the same change set.
```

## `context-mesh-done-check`

Create `.claude/hookify.context-mesh-done-check.local.md`:

```markdown
---
name: context-mesh-done-check
enabled: true
event: stop
action: warn
pattern: "(?i)(opened (a |the )?PR|pull request|ready for review|implementation complete|shipped|merged|#\\d{3,}|gh pr create|arm(?:ed)? auto-merge)"
---
You are about to finish a turn that sounds like delivery (PR / complete / merge).

If this session changed product behaviour, schema, auth, MCP tools, or a load-bearing convention, verify Context Mesh was updated **beyond** changelog-only:

- Matching `context/intent/feature-*.md` updated or explicitly marked unchanged with reason
- `context/decisions/` index ↔ `docs/decisions/` ADR when the approach changed
- Bidirectional feature ↔ decision links
- Anti-pattern / pattern when warranted
- Changelog fragment in `context/evolution/changelog.d/`

If the mesh is incomplete, fix it in this turn before stopping. Rule: `.cursor/rules/context-mesh.mdc`.
```

## Related

- [Framework](../.context-mesh-framework.md)
- [AGENTS supplement](../AGENTS.md)
- Always-apply rule: `.cursor/rules/context-mesh.mdc`
