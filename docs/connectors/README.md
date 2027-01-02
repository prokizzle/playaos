# AI-platform connectors

Thin fan-out layers that expose the PlayaOS **public gift layer** to MCP-native AI
clients. They all point at the same stateless MCP server:

- **Endpoint:** `https://api.playaos.app/mcp` (Streamable HTTP)
- **Server:** `services/api/app/mcp/route.ts` → `@playaos/mcp` public tools ([ADR-043](../decisions/043-public-mcp-transport.md))
- **Auth:** a free PlayaOS account is required for **every** call, via OAuth 2.1 or a
  personal `pk_user_*` bearer key. The gift-layer *data* is public; access to it is not.
  Unauthenticated requests get `401` — including `initialize` — with an RFC 9728
  `WWW-Authenticate` challenge pointing at the
  [protected-resource metadata](https://api.playaos.app/.well-known/oauth-protected-resource/mcp).

| Connector | Status | Docs |
|-----------|--------|------|
| Claude (claude.ai / Desktop / Code) | Ready (add by URL); **tools only — no widget cards** | [`claude.md`](./claude.md) + [`playaos-public.connector.json`](./playaos-public.connector.json) |
| ChatGPT app (OpenAI Apps SDK) | Ready (add by URL, dev mode); **one interactive card** (packing item) | [`chatgpt.md`](./chatgpt.md) + [`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json) |

Widget MIME / host matrix (skybridge vs MCP Apps): see [Widget host support](./chatgpt.md#widget-host-support).

Maintainers changing packing-list MCP tools or widgets should use the
[MCP packing tools developer guide](../guides/mcp-packing-tools.md).

For the SKILL.md skill pack (OpenClaw / Hermes / Claude Code) and the `playaos` CLI, the
fallback for harnesses without MCP, see the [`prokizzle/playaos-ai-toolkit`](https://github.com/prokizzle/playaos-ai-toolkit) repo.

**Nothing here auto-submits.** Adding a connector by URL works today; listing in a
platform's connector/app directory is a launch-time step (see each connector's launch
checklist).
