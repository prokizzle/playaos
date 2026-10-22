# PlayaOS public connector for Claude

Connect Claude to the PlayaOS **public gift layer** — Burning Man events, art, the
canonical packing list, the public camp directory, and the public marketplace — over the
[Model Context Protocol](https://modelcontextprotocol.io). It's a remote MCP server, so
there's nothing to install — but **a free PlayaOS account is required**. The gift-layer
data is public; access to it is not.

- **Endpoint:** `https://api.playaos.app/mcp`
- **Transport:** Streamable HTTP
- **Auth:** required for every tool. Claude runs the OAuth 2.1 flow for you; a personal
  `pk_user_*` key is the alternative for clients that don't. Unauthenticated requests get
  `401` — including `initialize`.
- **Rate limit:** 60 requests / 60 seconds per IP.

The machine-readable descriptor lives next to this file: [`playaos-public.connector.json`](./playaos-public.connector.json).

## Widgets (rich cards)

**Claude does not render PlayaOS gift-layer widgets.** The connector exposes the same
tools as ChatGPT (`https://api.playaos.app/mcp`); the one interactive tool
(`playaos_show_packing_item`) still advertises a widget resource for MCP Apps hosts, but
Claude.ai / Desktop / Code treat MCP as tools + JSON — there is no OpenAI Apps SDK iframe
(and no Claude-native equivalent that loads our `text/html+skybridge` or
`text/html;profile=mcp-app` HTML today).

Expect structured tool results in the transcript, not a PlayaOS packing-item card.
For the rich card, use ChatGPT in developer mode ([`chatgpt.md`](./chatgpt.md)).

## Add it to Claude

### Claude.ai / Claude Desktop (custom connector)

1. **Settings → Connectors → Add custom connector.**
2. **Name:** `PlayaOS (public)`
3. **URL:** `https://api.playaos.app/mcp`
4. Leave authentication empty. Save, then enable the connector in a chat.

To also use the write tools, add an `Authorization: Bearer pk_user_...` header in the
connector's advanced settings (get a key at <https://playaos.app/dashboard/developer>).

### Claude Code

```sh
claude mcp add --transport http playaos-public https://api.playaos.app/mcp
# with a personal key for the write tools:
claude mcp add --transport http playaos-public https://api.playaos.app/mcp \
  --header "Authorization: Bearer pk_user_your_key_here"
```

## Tools

Every tool below requires an authenticated session. They differ in what they touch, not in
whether they need an account.

**Public gift-layer reads:**

| Tool | Purpose |
|------|---------|
| `playaos_list_events` | List Burning Man events |
| `playaos_list_art` | Search art by keyword, category, program, tours or volunteer needs |
| `playaos_list_mutant_vehicles` | Search official mutant vehicles by keyword/tag (2026+) |
| `playaos_get_bm_resource` | Get an official event, art, camp or vehicle by UID |
| `playaos_get_packing_template` | Get the canonical Burning Man packing list |
| `playaos_list_camp_directory` | List public camps |
| `playaos_search_listings` | Search the public marketplace |
| `playaos_playa_stats` | Get Burning Man playa statistics |
| `playaos_list_bm_camps` | List registered Burning Man camps |
| `search` / `fetch` | Generic search and resource fetch |

**Your own data:**

| Tool | Purpose |
|------|---------|
| `playaos_my_listings` | List your marketplace listings |
| `playaos_my_packing_list` | Your packing list — curated base plus any joined sources plus your own items, with status, placements, and your hides applied (camp adds go through camp-scoped tools) |
| `playaos_list_containers` | List your bags/totes (size/description are freeform) |
| `playaos_list_packed_items` | Filter by physical placement (`packed` / `unpacked` / container) |
| `playaos_show_packing_item` | Single packing item (status / hide card in ChatGPT) |
| `playaos_list_packing_sources` | List additional packing-list sources you can join |
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |
| `playaos_set_packing_item_status` | Set have/need/nope/packed/camp_has on any item in your packing list |
| `playaos_create_container` | Create a packing container |
| `playaos_update_container` | Update a packing container |
| `playaos_delete_container` | Delete a container (unpacks contents → have) |
| `playaos_pack_item` | Place/move an item into a container (status → packed) |
| `playaos_unpack_item` | Remove an item from its container (status → have) |
| `playaos_hide_packing_item` | Remove an item from your packing list without deleting it |
| `playaos_unhide_packing_item` | Restore a previously hidden item |
| `playaos_join_packing_source` | Opt into an additional packing-list source |
| `playaos_leave_packing_source` | Opt out of a packing-list source you joined |

**Camps you belong to** (additionally gated by your role in that camp):

| Tool | Purpose |
|------|---------|
| `playaos_my_camps` | List your camps |
| `playaos_camp_members` | List camp members |
| `playaos_camp_shifts` | List camp shifts |
| `playaos_camp_packing_list` | Camp-composed packing list |
| `playaos_camp_bins` | Packing bins for a camp you belong to |
| `playaos_approve_member` | Approve a pending member application |

## Try it

> "Using PlayaOS, what art installations are on the playa this year?"
>
> "Search the PlayaOS marketplace for a bike."

## Launch checklist (directory submission)

Adding the connector by URL works today. To list it in Anthropic's connector directory at
launch, finalize in [`playaos-public.connector.json`](./playaos-public.connector.json):

- [x] `iconUrl` — `https://playaos.app/icon-512.png` (live).
- [x] `privacyPolicyUrl` — `https://playaos.app/privacy` (live).
- [ ] Confirm the production endpoint (`https://api.playaos.app/mcp`) is reachable and CORS-enabled if a browser client needs it (ADR-043 notes CORS isn't set on the route yet).

Burning Man lists expose `limit` (1–50), `offset`, `total`, `nextOffset` and structured freshness in `dataStatus`. See [official API coverage](../guides/burning-man-ingest.md#complete-api-coverage-adr-119).
