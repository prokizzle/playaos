# PlayaOS app for ChatGPT

The PlayaOS **public gift layer** is an [OpenAI Apps SDK](https://platform.openai.com/docs/guides/apps-sdk)
app — which *is* an MCP server. It's the same endpoint the Claude connector uses, plus
the Apps SDK widgets that render results as rich cards inside ChatGPT.

- **Endpoint:** `https://api.playaos.app/mcp`
- **Transport:** Streamable HTTP
- **Auth:** a free PlayaOS account is required for every tool. ChatGPT connects
  through **OAuth 2.1**; CLI and other compatible clients may instead send a
  personal `Authorization: Bearer pk_user_*` key.
- **Rate limit:** 60 requests / 60 seconds per IP.

Machine-readable app descriptor: [`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json).

## Add it to ChatGPT (developer mode)

1. **Settings → Connectors → Advanced → enable Developer mode.**
2. **Create → Add a connector / app** and paste the MCP URL: `https://api.playaos.app/mcp`.
3. Authentication: **OAuth**. ChatGPT discovers the flow from the endpoint's
   protected-resource metadata and completes it via the Supabase-hosted consent
   screen. Save, sign in or create a free PlayaOS account, then enable the app
   in a chat.

The account-scoped tools also accept a personal key via an
`Authorization: Bearer pk_user_...` header (get one at
<https://playaos.app/dashboard/developer>) — useful for the CLI and other hosts
that don't run the OAuth flow.

## Tools

**Public-data reads (account required)** — each renders a rich Apps SDK widget:

| Tool | Purpose | Widget |
|------|---------|--------|
| `playaos_list_events` | List Burning Man events | `ui://widget/playa-events.html` |
| `playaos_list_art` | List Burning Man art installations | `ui://widget/playa-art.html` |
| `playaos_get_packing_template` | Get the canonical packing list | `ui://widget/playa-packing.html` |
| `playaos_list_camp_directory` | List public camps | `ui://widget/playa-directory.html` |
| `playaos_search_listings` | Search the public marketplace | `ui://widget/playa-listings.html` |

**Personal and camp-scoped (require OAuth or a `pk_user_*` key):**

| Tool | Purpose |
|------|---------|
| `playaos_my_listings` | List the marketplace listings you posted |
| `playaos_my_packing_list` | Your packing list — curated base plus any joined sources plus your own items, with status and your hides applied (camp adds go through camp-scoped tools) |
| `playaos_list_packing_sources` | List additional packing-list sources you can join |
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |
| `playaos_set_packing_item_status` | Set have/need/nope/packed on any item in your packing list |
| `playaos_hide_packing_item` | Remove an item from your packing list without deleting it |
| `playaos_unhide_packing_item` | Restore a previously hidden item |
| `playaos_join_packing_source` | Opt into an additional packing-list source |
| `playaos_leave_packing_source` | Opt out of a packing-list source you joined |
| `playaos_my_camps` | List camps you belong to |
| `playaos_camp_members` | List a camp roster when your role permits it |
| `playaos_camp_shifts` | List a camp's shifts |
| `playaos_approve_member` | Approve a pending application when your role permits it |

The widgets are served by the endpoint — `registerPublicTools`
(`packages/mcp/src/tools/public.ts`) registers each `text/html+skybridge` resource and
binds it via tool `_meta`: the portable `ui.resourceUri` plus the OpenAI
`openai/outputTemplate` alias. Widgets that load external assets (e.g. the
directory's Supabase-hosted camp logos) declare their hosts in the resource CSP
(`ui.csp.resourceDomains` + the legacy `openai/widgetCSP.resource_domains`).

## Try it

> "Show me Burning Man art installations." → renders the art gallery widget.
>
> "What should I pack for the playa?" → renders the packing-list widget.

## Launch checklist (app-directory submission)

Adding by URL in developer mode works today. Submitting to the ChatGPT app directory at
launch is an OpenAI review step. Finalize in
[`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json):

- [x] `iconUrl` — `https://playaos.app/icon-512.png` (live).
- [x] `privacyPolicyUrl` — `https://playaos.app/privacy` (live).
- [x] OAuth flow for account tools — live (Supabase OAuth 2.1 server + consent
      screen; ADR-055 / ADR-058). Account tools also accept `pk_user_*` keys.
- [x] Account-required OAuth challenge and bearer-safe CORS on `/mcp`.
- [ ] Pass OpenAI's app review (metadata, safety, widget rendering).
