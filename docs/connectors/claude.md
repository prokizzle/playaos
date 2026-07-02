# PlayaOS public connector for Claude

Connect Claude to the PlayaOS **public gift layer** — Burning Man events, art, the
canonical packing list, the public camp directory, and the public marketplace — over the
[Model Context Protocol](https://modelcontextprotocol.io). It's a remote MCP server, so
there's nothing to install and **no account is required** to read.

- **Endpoint:** `https://api.playaos.app/mcp`
- **Transport:** Streamable HTTP
- **Auth:** none for reads. A personal `pk_user_*` key (optional) unlocks the write tools.
- **Rate limit:** 60 requests / 60 seconds per IP.

The machine-readable descriptor lives next to this file: [`playaos-public.connector.json`](./playaos-public.connector.json).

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

**Read (anonymous):**

| Tool | Purpose |
|------|---------|
| `playaos_list_events` | List Burning Man events |
| `playaos_list_art` | List Burning Man art installations |
| `playaos_get_packing_template` | Get the canonical Burning Man packing list |
| `playaos_list_camp_directory` | List public camps |
| `playaos_search_listings` | Search the public marketplace |

**Write (require a `pk_user_*` key):**

| Tool | Purpose |
|------|---------|
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |

Without a key, the write tools respond that a key is required — reads keep working.

## Try it

> "Using PlayaOS, what art installations are on the playa this year?"
>
> "Search the PlayaOS marketplace for a bike."

## Launch checklist (directory submission)

Adding the connector by URL works today. To list it in Anthropic's connector directory at
launch, finalize in [`playaos-public.connector.json`](./playaos-public.connector.json):

- [ ] `iconUrl` — a hosted square icon.
- [ ] `privacyPolicyUrl` — a public privacy policy (no privacy route exists yet).
- [ ] Confirm the production endpoint (`https://api.playaos.app/mcp`) is reachable and CORS-enabled if a browser client needs it (ADR-043 notes CORS isn't set on the route yet).
