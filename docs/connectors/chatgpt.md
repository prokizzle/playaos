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

## Widget host support

Gift-layer tools that return a card register **two** HTML resources for the same
markup (`packages/mcp/src/tools/widgets.ts`):

| MIME / URI shape | Who renders it |
|------------------|----------------|
| `text/html+skybridge` at `ui://widget/*.html` | **ChatGPT** (OpenAI Apps SDK) — this is the path ChatGPT keys off |
| `text/html;profile=mcp-app` at `ui://widget/*.mcp-app.html` | Conforming **MCP Apps** hosts (SEP-1865 / ext-apps) |

ChatGPT is the only host we actively dogfood for rich cards today. Other MCP Apps
hosts can load the `.mcp-app.html` twin (tool `_meta.ui.resourceUri` points there);
Claude’s connector uses the same `/mcp` tools but does **not** ship an Apps-SDK
iframe host, so you get tool JSON there, not PlayaOS cards (see [`claude.md`](./claude.md)).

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

**Public-data reads (account required)** — most render a rich Apps SDK widget;
`playaos_playa_stats` is structured JSON for the model only (no card):

| Tool | Purpose | Widget |
|------|---------|--------|
| `playaos_list_events` | List Burning Man events | `ui://widget/playa-events.html` |
| `playaos_list_art` | List Burning Man art installations | `ui://widget/playa-art.html` |
| `playaos_get_packing_template` | Get the canonical packing list | `ui://widget/playa-packing.html` |
| `playaos_list_camp_directory` | List public camps | `ui://widget/playa-directory.html` |
| `playaos_list_bm_camps` | List registered Burning Man camps | `ui://widget/bm-camps.html` |
| `playaos_search_listings` | Search the public marketplace | `ui://widget/playa-listings.html` |
| `playaos_similar_camps` | Camps similar to a camp uid | `ui://widget/bm-camps.html` |
| `playaos_similar_events` | Events similar to an event uid | `ui://widget/playa-events.html` |
| `playaos_playa_stats` | Playa aggregates (no card) | — |

**Personal and camp-scoped (require OAuth or a `pk_user_*` key):**

| Tool | Purpose |
|------|---------|
| `playaos_my_listings` | List the marketplace listings you posted |
| `playaos_my_packing_list` | Your packing list **as data for the model** (no multi-item widget). Curated base + joined sources + your items, with status/hides/placements. For a ChatGPT card, use `playaos_show_packing_item` one slug at a time |
| `playaos_list_containers` | List bags/totes with item counts |
| `playaos_list_packed_items` | Filter by placement (`packed` / `unpacked` / container) |
| `playaos_show_packing_item` | Single packing item card with have/need/nope/packed/camp_has + hide (interactive widget) |
| `playaos_list_packing_sources` | List additional packing-list sources you can join |
| `playaos_create_listing` | Post a marketplace listing |
| `playaos_vote_packing_item` | Vote on a packing-catalog item |
| `playaos_add_packing_item` | Add an item to your personal packing list |
| `playaos_set_packing_item_status` | Set have/need/nope/packed/camp_has; returns the same single-item interactive card |
| `playaos_create_container` | Create a packing container |
| `playaos_update_container` | Update a packing container |
| `playaos_delete_container` | Delete a container (unpacks contents → have) |
| `playaos_pack_item` | Place/move into a container (status → packed); returns item card |
| `playaos_unpack_item` | Clear placement (status → have); returns item card |
| `playaos_hide_packing_item` | Hide an item from your list; returns single-item card |
| `playaos_unhide_packing_item` | Restore a previously hidden item |
| `playaos_join_packing_source` | Opt into an additional packing-list source |
| `playaos_leave_packing_source` | Opt out of a packing-list source you joined |
| `playaos_my_camps` | List camps you belong to |
| `playaos_camp_members` | List a camp roster when your role permits it |
| `playaos_camp_shifts` | List a camp's shifts |
| `playaos_approve_member` | Approve a pending application when your role permits it |

The widgets are served by the endpoint — `registerPublicTools`
(`packages/mcp/src/tools/public.ts`) registers each widget twice (skybridge + MCP Apps
mime; see above) and binds tools via `_meta`: portable `ui.resourceUri` (`.mcp-app.html`)
plus the OpenAI `openai/outputTemplate` alias (skybridge URI). Widgets that load external
assets (directory logos, art thumbnails on `burningman.widen.net`) declare hosts in the
resource CSP (`ui.csp.resourceDomains` + legacy `openai/widgetCSP.resource_domains`).

## Packing triage (ChatGPT widgets)

Long packing lists stay as tool JSON for the model. Interactive UI is **one item at a time**:

1. `playaos_my_packing_list` — get slugs (no multi-item widget).
2. `playaos_show_packing_item` with a `slug` — small card with status buttons.
3. Or `playaos_set_packing_item_status` — same card after update.

Refresh the connector in **Settings → Connectors** after deploy so new tools appear.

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
