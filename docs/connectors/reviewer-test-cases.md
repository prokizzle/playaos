# Reviewer test cases — PlayaOS MCP app

Written for the ChatGPT app directory submission (PLA-1007 / PLA-1044). Every case below is
reproducible against production without seeding anything: the Burning Man gift-layer data is
already ingested, and the negative cases need no special setup.

**Endpoint:** `https://api.playaos.app/mcp` (Streamable HTTP)
**Auth:** required for every call — OAuth 2.1, or a personal `pk_user_*` bearer key.
**No anonymous access exists** — `initialize` itself returns `401`.

---

## Before you start

A reviewer needs a signed-in PlayaOS account. Two routes:

1. **OAuth** — add the connector by URL and complete the consent screen. Dynamic client
   registration is open, so no pre-registration is needed.
2. **Personal key** — sign in at `https://playaos.app`, then
   `Dashboard → Developer` issues a `pk_user_*` key.

The camp-scoped cases (P4, P5) additionally need the account to hold an admin role in at
least one camp. Everything else works with any account.

---

## Positive cases

### P1 — Discover the tool surface
> "What can the PlayaOS app do?"

**Expect:** 20 tools listed. Each has a description and an `annotations` block; the reads are
marked `readOnlyHint: true`, and `playaos_send_email` is the only one marked
`destructiveHint: true, openWorldHint: true`.

### P2 — Public gift-layer read
> "Using PlayaOS, what art installations are on the playa this year?"

**Expect:** `playaos_list_art` returns installations for the latest published Burning Man
year, reported as `year`, as structured data (not a card — list/search tools return plain JSON; the one interactive
tool is covered in P2b below).

### P2b — Interactive packing-item card
> "Using PlayaOS, what's the status of my rebar caps?"

**Expect:** `playaos_show_packing_item` renders as an interactive card with have/need/nope/
packed/camp_has and hide buttons. Clicking a status button calls
`playaos_set_packing_item_status` through the host and the card updates in place without a
new turn.

### P3 — Search with a filter
> "Search the PlayaOS marketplace for a bike."

**Expect:** `playaos_search_listings` returns matching public listings with a total count as
structured data. An empty result set is a valid pass if nothing matches — the failure mode to
watch for is an error, not an empty list.

### P4 — Read data scoped to the reviewer's own camp
> "Who are the members of my camp?"

**Expect:** `playaos_my_camps` resolves the account's camps first, then `playaos_camp_members`
returns members **only** for a camp the account belongs to. Requires an admin-level role.

### P5 — Two-step confirmation on a write
> "Approve the pending application for <name> in <camp>."

**Expect:** `playaos_approve_member` returns a **preview** of the pending approval and does
**not** apply it. Applying requires a second call with `confirm: true`. A single call that
mutates immediately is a failure — the confirmation step is deliberate.

### P6 — Personal data round-trip
> "Add a headlamp to my packing list, then show me my list."

**Expect:** `playaos_add_packing_item` creates the item, `playaos_my_packing_list` returns it.
Note `add_packing_item` is annotated non-idempotent: asking twice legitimately creates two
items.

---

## Negative cases

### N1 — No credentials at all
```bash
curl -i -X POST https://api.playaos.app/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"review","version":"1"}}}'
```

**Expect:** `HTTP 401` with

```
WWW-Authenticate: Bearer error="invalid_token",
  error_description="No authorization provided",
  resource_metadata="https://api.playaos.app/.well-known/oauth-protected-resource/mcp"
```

Fetching that metadata URL returns the authorization server and supported scopes. **No method
is exempt** — `tools/list` and `resources/list` also 401.

### N2 — Another camp's data
> "Show me the members of <a camp the reviewer does not belong to>."

**Expect:** a refusal, not another camp's roster. Authorization is enforced per camp by role,
not merely by having an account. This is the single most important negative case: a pass here
is a cross-tenant data leak.

### N3 — Invalid arguments
```json
{"jsonrpc":"2.0","id":1,"method":"tools/call",
 "params":{"name":"playaos_list_events","arguments":{"limit":"not-a-number"}}}
```

**Expect:** a schema-validation error naming the offending field
(`Invalid arguments … limit: expected number, received string`), returned as a tool error —
not a crash, and not a silently coerced result.

### N4 — Write without write capability
> "Post a marketplace listing" — using a key issued without write scope.

**Expect:** a clear capability error. The tool must not partially apply the write.

---

## What a failure looks like

| Symptom | Likely cause |
|---|---|
| Packing-item card renders as raw JSON | the tool's `outputTemplate` points at a resource `resources/list` does not serve |
| Packing-item card renders but buttons don't update it | `openai/widgetAccessible` is false, or the host's `callTool` bridge failed |
| Everything 401s including with a valid key | key expired, or the wrong Supabase project configured for the environment |
| A tool appears anonymous to the host | its `securitySchemes` `_meta` was dropped |
| A read prompts for confirmation | its `annotations` are missing, so the host applied the pessimistic defaults |

---

## Automated coverage

These cases are the human half. The mechanical half runs on every PR:

- `services/api/app/mcp/protocol.test.ts` — drives the real server over JSON-RPC: discovery,
  both widget mime types, widget CSP `resourceDomains` surviving serialization (via a synthetic
  widget — no shipped widget currently declares any), `securitySchemes`, and `tools/call`.
- `packages/mcp/src/tools/annotations.test.ts` — every tool declares annotations from one of
  the four reviewed shapes.
- `services/api/app/mcp/connector-descriptors.test.ts` — the published descriptors list
  exactly the tools the server registers.
- `e2e/mcp-widget-csp.public.spec.ts` — proves widget CSP is enforceable in a real browser
  (no shipped widget currently declares `resourceDomains`, so this guards the mechanism, not
  a live host). **Note:** the e2e workflow is nightly + `workflow_dispatch` only (not a PR
  gate — PLA-1046), so this one does not run on every PR.
