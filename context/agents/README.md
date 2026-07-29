# Agents

Specialized agent definitions for this project.

Empty at Context Mesh adoption (2026-07-29). This repository already defines agents elsewhere:

- `.claude/agents/` — Claude Code subagent definitions
- `.cursor/rules/*.mdc` — per-topic rules that shape agent behaviour
- `.claude/rules/code-review-toolkit-priority.md` — which review agents to trust, with measured
  reliability per severity tier

Add a file here when defining an agent whose scope is specific to Context Mesh — for example an
agent that audits `context/` for stale links or drift against the code.

Each agent file should state: role, scope, guardrails, and the context files it must load.

## Related

- [Framework](../.context-mesh-framework.md)
- [AGENTS.md](../AGENTS.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active (empty)
