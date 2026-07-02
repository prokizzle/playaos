# AI-platform connectors

Thin fan-out layers that expose the PlayaOS **public gift layer** to MCP-native AI
clients. They all point at the same anonymous, stateless public MCP server:

- **Endpoint:** `https://api.playaos.app/mcp` (Streamable HTTP)
- **Server:** `services/api/app/mcp/route.ts` → `@playaos/mcp` public tools ([ADR-043](../decisions/043-public-mcp-transport.md))
- **Auth:** none for reads; an optional `pk_user_*` key unlocks the write tools.

| Connector | Status | Docs |
|-----------|--------|------|
| Claude (claude.ai / Desktop / Code) | Ready (add by URL) | [`claude.md`](./claude.md) + [`playaos-public.connector.json`](./playaos-public.connector.json) |
| ChatGPT app (OpenAI Apps SDK) | Ready (add by URL, dev mode) | [`chatgpt.md`](./chatgpt.md) + [`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json) |

For the SKILL.md agent harnesses (OpenClaw / Hermes / Claude Code) that consume the
`playaos` CLI rather than the MCP, see the [`playaos/ai-toolkit`](https://github.com/playaos/ai-toolkit) repo.

**Nothing here auto-submits.** Adding a connector by URL works today; listing in a
platform's connector/app directory is a launch-time step (see each connector's launch
checklist).
