# PlayaOS public app for ChatGPT

The PlayaOS **public gift layer** is an [OpenAI Apps SDK](https://platform.openai.com/docs/guides/apps-sdk)
app — which *is* an MCP server. It's the same endpoint the Claude connector uses, plus
the Apps SDK widgets that render results as rich cards inside ChatGPT.

- **Endpoint:** `https://api.playaos.app/mcp`
- **Transport:** Streamable HTTP
- **Auth:** none for reads. A personal `pk_user_*` key (optional) unlocks the write tools.
- **Rate limit:** 60 requests / 60 seconds per IP.

Machine-readable app descriptor: [`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json).

## Add it to ChatGPT (developer mode)

1. **Settings → Connectors → Advanced → enable Developer mode.**
2. **Create → Add a connector / app** and paste the MCP URL: `https://api.playaos.app/mcp`.
3. Authentication: **None** (reads). Save, then enable the app in a chat.

To use the write tools, configure an `Authorization: Bearer pk_user_...` header
(get a key at <https://playaos.app/dashboard/developer>).

## Tools

**Read (anonymous)** — each renders a rich Apps SDK widget:

| Tool | Purpose | Widget |
|------|---------|--------|
| `playaos_list_events` | List Burning Man events | `ui://widget/playa-events.html` |
| `playaos_list_art` | List Burning Man art installations | `ui://widget/playa-art.html` |
| `playaos_get_packing_template` | Get the canonical packing list | `ui://widget/playa-packing.html` |
| `playaos_list_camp_directory` | List public camps | `ui://widget/playa-directory.html` |
| `playaos_search_listings` | Search the public marketplace | `ui://widget/playa-listings.html` |

**Write (require a `pk_user_*` key):**

| Tool | Purpose |
|------|---------|
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |

The widgets are already served by the endpoint — `registerPublicTools`
(`packages/mcp/src/tools/public.ts`) registers each `text/html+skybridge` resource and
binds it via the tool's `openai/outputTemplate` `_meta`.

## Try it

> "Show me Burning Man art installations." → renders the art gallery widget.
>
> "What should I pack for the playa?" → renders the packing-list widget.

## Launch checklist (app-directory submission)

Adding by URL in developer mode works today. Submitting to the ChatGPT app directory at
launch is an OpenAI review step. Finalize in
[`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json):

- [ ] `iconUrl` — a hosted square icon.
- [ ] `privacyPolicyUrl` — a public privacy policy (no privacy route exists yet).
- [ ] Decide whether write tools are exposed publicly (they'd need an OAuth flow for
      `pk_user_*` issuance rather than a manual header) or kept developer-only for launch.
- [ ] CORS on the `/mcp` route if a browser context needs it (ADR-043 notes it's unset).
- [ ] Pass OpenAI's app review (metadata, safety, widget rendering).
