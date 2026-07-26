# PlayaOS public app for ChatGPT

The PlayaOS **public gift layer** is an [OpenAI Apps SDK](https://platform.openai.com/docs/guides/apps-sdk)
app — which *is* an MCP server. It's the same endpoint the Claude connector uses, plus
the Apps SDK widgets that render results as rich cards inside ChatGPT.

- **Endpoint:** `https://api.playaos.app/mcp`
- **Transport:** Streamable HTTP
- **Auth:** anonymous for the public read tools. Account-scoped tools (the write
  tools plus `playaos_my_listings` / `playaos_my_packing_list`) require the
  connected user — via the connector's **OAuth 2.1** flow (recommended; the
  endpoint advertises `/.well-known/oauth-protected-resource/mcp` and accepts
  Supabase OAuth tokens) **or** a personal `Authorization: Bearer pk_user_*` key.
- **Rate limit:** 60 requests / 60 seconds per IP.

Machine-readable app descriptor: [`playaos-public.chatgpt-app.json`](./playaos-public.chatgpt-app.json).

## Add it to ChatGPT (developer mode)

1. **Settings → Connectors → Advanced → enable Developer mode.**
2. **Create → Add a connector / app** and paste the MCP URL: `https://api.playaos.app/mcp`.
3. Authentication: **OAuth** to reach the account tools (ChatGPT discovers the flow
   from the endpoint's protected-resource metadata and completes it via the
   Supabase-hosted consent screen); or **None** to use only the anonymous reads.
   Save, then enable the app in a chat.

The account-scoped tools also accept a personal key via an
`Authorization: Bearer pk_user_...` header (get one at
<https://playaos.app/dashboard/developer>) — useful for the CLI and other hosts
that don't run the OAuth flow.

## Tools

**Read (anonymous)** — each renders a rich Apps SDK widget:

| Tool | Purpose | Widget |
|------|---------|--------|
| `playaos_list_events` | List Burning Man events | `ui://widget/playa-events.html` |
| `playaos_list_art` | List Burning Man art installations | `ui://widget/playa-art.html` |
| `playaos_get_packing_template` | Get the canonical packing list | `ui://widget/playa-packing.html` |
| `playaos_list_camp_directory` | List public camps | `ui://widget/playa-directory.html` |
| `playaos_search_listings` | Search the public marketplace | `ui://widget/playa-listings.html` |

**Account-scoped (require OAuth or a `pk_user_*` key):**

| Tool | Purpose |
|------|---------|
| `playaos_my_listings` | List the marketplace listings you posted |
| `playaos_my_packing_list` | List the items on your personal packing list |
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |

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

- [ ] `iconUrl` — a hosted square icon.
- [ ] `privacyPolicyUrl` — a public privacy policy (no privacy route exists yet).
- [x] OAuth flow for account tools — live (Supabase OAuth 2.1 server + consent
      screen; ADR-055 / ADR-058). Account tools also accept `pk_user_*` keys.
- [ ] CORS on the `/mcp` route if a browser context needs it (the
      `/.well-known/oauth-protected-resource/mcp` route sets CORS; `/mcp` itself does not).
- [ ] Pass OpenAI's app review (metadata, safety, widget rendering).
