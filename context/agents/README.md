# Agents

Specialized agent definitions for this project.

This repository already defines agents elsewhere:

- `.claude/agents/` — Claude Code subagent definitions
- `.cursor/rules/*.mdc` — per-topic rules that shape agent behaviour (including always-apply
  `context-mesh.mdc`)
- `.claude/rules/code-review-toolkit-priority.md` — which review agents to trust, with measured
  reliability per severity tier
- `.claude/hookify.*.local.md` — warn-only local hooks (**gitignored**); install Context Mesh
  copies from [context-mesh-hooks.md](./context-mesh-hooks.md)

## Files in this directory

| File | Purpose |
|---|---|
| [context-mesh-hooks.md](./context-mesh-hooks.md) | Tracked template for local hookify warns (load-before / update-after) |

Add a file here when defining an agent whose scope is specific to Context Mesh — for example an
agent that audits `context/` for stale links or drift against the code.

Each agent file should state: role, scope, guardrails, and the context files it must load.

## Related

- [Framework](../.context-mesh-framework.md)
- [AGENTS.md](../AGENTS.md)

## Status
- **Created**: 2026-07-29
- **Updated**: 2026-08-11 (context-mesh-hooks install doc)
- **Status**: Active
