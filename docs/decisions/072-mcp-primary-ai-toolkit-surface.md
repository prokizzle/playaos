# 072. MCP-primary agent surface for the AI toolkit; CLI as thin wrapper

**Status:** Accepted
**Date:** 2026-08-10

## Context

The AI toolkit (`playa-os-ai-toolkit`) ships three agent-facing surfaces for the same
domain: a zero-dependency REST CLI (`@playaos/cli`), an MCP server (`@playaos/mcp`, stdio
and remote at `https://api.playaos.app/mcp`), and a generated skill pack (`skills/playaos/SKILL.md`)
that documents CLI usage for Hermes/OpenClaw.

These surfaces are **separate implementations of the same wire contract**, and they have
already drifted:

- The published `@playaos/cli` (npm 0.1.0) ships pagination (`--cursor`/`--limit`) while the
  local source still references PLA-779.
- `@playaos/mcp` (npm 0.3.0) exposes 35 tools — reads, writes, packing catalog, marketplace,
  discovery — while the CLI covers ~6 read commands.
- Every new feature therefore lands twice (or once, and the other surface lags). The entire
  parity backlog (PLAYAAI-2..12) exists because of this duplication.

Agent hosts already speak MCP natively (Hermes, Claude, Codex, OpenClaw, Cursor). The remote
endpoint is versioned and centralized with the deployed API, authenticated by the two key
tiers (`pk_live_` org, `pk_user_` personal). A fresh agent gets the full surface with zero
install friction; the CLI instead requires an npm install, PATH availability, and version
synchronization — all failure modes observed in practice.

## Decision

**The MCP server is the primary, canonical agent surface.** The CLI is retained as a *thin
human/ops wrapper* over the same shared client — not a parallel implementation.

- `@playaos/api-client` remains the only package that knows the wire format.
- `@playaos/mcp` is the agent surface: one tool per API capability, exposed over stdio (dev)
  and the remote streamable-HTTP endpoint (prod).
- `@playaos/cli` maps commands to client methods (~200 lines of arg parsing + output
  formatting) and keeps its stable JSON envelope / exit-code contract (0/2/3/4/5) for
  existing scripts and cron jobs.
- `skills/playaos/SKILL.md` becomes a thin layer: setup docs (key-creation pages per tier),
  key-tier table, and use-case playbooks for the MCP tools — not a second command reference.
- New features are built once (API route → MCP tool → optional CLI command via the client).
  The parity backlog routes through MCP first.

## Consequences

- One codebase, no surface drift; the sync cost that created PLAYAAI-2..12 disappears.
- Agents use the remote MCP by default (no install, always current); the CLI remains for
  terminals, cron, and harnesses without MCP.
- The CLI's exit-code/JSON contract is a compatibility promise: it must not change without
  updating SKILL.md, USAGE, and tests together (existing rule preserved).
- The MCP write gate (`PLAYAOS_ALLOW_WRITES`) and key-tier scoping live naturally in the
  MCP layer, matching how the remote endpoint already authenticates.

## References

- PLAYA-1 (pk_user_ scope), PLAYAAI-13 (setup UX), PLAYAAI-12 (parity epic)
