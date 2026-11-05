# MCP packing tools developer guide

PlayaOS exposes packing-list workflows through the hosted MCP endpoint so AI
clients can help a signed-in person review what they need, mark item status, and
hide irrelevant items without opening the portal.

Use this guide when changing MCP packing tools, connector manifests, packing
widgets, or the composed packing-list resolver.

## Source map

| Concern | Source |
|---------|--------|
| Hosted MCP route | `services/api/app/mcp/route.ts` |
| Public gift-layer tool registration | `packages/mcp/src/tools/public.ts` |
| Account-scoped packing reads | `packages/mcp/src/tools/public-read.ts` |
| Camp-scoped packing / bins reads | `packages/mcp/src/tools/camp-read.ts` (`playaos_camp_packing_list`, `playaos_camp_bins`) |
| Account-scoped packing writes | `packages/mcp/src/tools/public-write.ts` |
| Widget resources and Apps SDK metadata | `packages/mcp/src/tools/widgets.ts` |
| Auth/write guard | `packages/mcp/src/tools/account-auth.ts` |
| Composed packing queries | `packages/db/src/queries/packing-composition.ts` |
| Layer merge rules | `packages/db/src/queries/packing-resolver.ts` |
| Template source data | `packages/db/src/seed/packing-template/source.ts` |
| Connector descriptors | `docs/connectors/playaos-public.*.json`, `docs/connectors/{claude,chatgpt}.md` |
| Descriptor drift guard | `services/api/app/mcp/connector-descriptors.test.ts` |

## Tool surfaces

Every hosted MCP call requires a PlayaOS account. Clients authenticate either
through OAuth 2.1 or by sending `Authorization: Bearer pk_user_*`.

| Tool | Writes? | Widget | Notes |
|------|---------|--------|-------|
| `playaos_get_packing_template` | No | Multi-item list | Curated base only. Optional `shelter` filters universal vs shelter-specific items. |
| `playaos_my_packing_list` | No | None | Account-scoped list as JSON for the model. Returns slugs, status, optional `containerId`/`containerName`, hidden-filtered rows, `year`, and `total`. |
| `playaos_camp_packing_list` | No | None | Same composition with an explicit camp layer (`orgSlug` + membership via `withOrgAccount`). Wrong-camp calls are refused. Takes `eventId` or `year` (ADR-132): `eventId` selects its event's year, and a `year` is read directly even when several events share it (packing is year-keyed). With neither it uses the camp's configured active year, and fails rather than using the calendar year. |
| `playaos_list_containers` | No | None | Bags/totes with item counts; `description` maps from notes. Size is freeform. |
| `playaos_camp_bins` | No | None | Same bags/totes as containers, gated on camp membership (`orgSlug`). Waffles pack_bins parity. Same `eventId` / `year` rule as the camp packing list. |
| `playaos_list_packed_items` | No | None | Filter by placement: `packed` / `unpacked` / optional `containerId`. |
| `playaos_show_packing_item` | No | Single item | Opens one slug as an interactive card. Use after reading slugs from `playaos_my_packing_list`. |
| `playaos_add_packing_item` | Yes | Single item | Creates a personal item and returns its card. Standalone personal slugs are `me:<uuid>`. |
| `playaos_set_packing_item_status` | Yes | Single item | Sets `have`, `need`, `nope`, `packed`, or `camp_has` for a slug/year (does not create/clear placements). |
| `playaos_create_container` | Yes | None | Create a bag/tote/box (`name`, optional `type`/`size`/`description`). |
| `playaos_update_container` | Yes | None | Update container fields. |
| `playaos_delete_container` | Yes | None | Delete container; unpacks contents and sets their status to `have`. |
| `playaos_pack_item` | Yes | Single item | Place/move slug into a container; sets status `packed`. |
| `playaos_unpack_item` | Yes | Single item | Clear placement; sets status `have`. |
| `playaos_hide_packing_item` | Yes | Single item | Hides a slug from the caller's resolved list without deleting source rows. |
| `playaos_unhide_packing_item` | Yes | Single item | Removes the user hide and returns a visible card when the row resolves. |
| `playaos_list_packing_sources` | No | None | Lists joinable source lists and whether the caller has joined each one. |
| `playaos_join_packing_source` | Yes | None | Adds a source list to future personal list resolution. |
| `playaos_leave_packing_source` | Yes | None | Removes that extra source from future personal list resolution. |

The current joinable source is `community`. The curated source is always present
and is not joinable.

## Authentication and limits

- Read tools use `withAccount()`: they require a resolved
  `supabaseUserId`, but they do not require write scope and they do not consume
  the per-account write bucket.
- Write tools use `withAccountWrite()`: they require the same account plus
  `public:write` scope, then consume one account write slot before the handler
  runs (not after post-auth validation inside the handler). Handler-side
  validation failures can therefore still count against the write bucket.
- The write bucket is 20 account writes per 60 seconds. This is separate from
  the route-level IP rate limit documented in `docs/connectors/`.
- Do not add a packing write tool that bypasses `withAccountWrite()` or a read
  tool that trusts user-supplied identity. The route resolves identity from the
  verified bearer/OAuth token.

## Packing-list composition

`playaos_my_packing_list` calls `getResolvedPackingList()` with:

```ts
{
  supabaseUserId: account.supabaseUserId,
  orgId: null,
  year,
  shelter: input.shelter ?? null,
}
```

That means the personal MCP list currently includes:

1. the curated global template;
2. any source lists the user joined, such as `community`;
3. the caller's own `personal_items`;
4. the caller's slug-keyed status and user hides;
5. the caller's slug-keyed placements (`containerId` / `containerName` when packed into a bag).

**Placement vs status:** being in a container is `packing_item_placements`. Packing via
`playaos_pack_item` also sets status `packed`; unpacking sets `have`. Setting status alone
does not invent a placement. `playaos_list_packed_items` filters on placement.

It does **not** guess a camp. A Supabase user can belong to zero, one, or many
camps, so the personal gift-layer tool deliberately passes `orgId: null`.
Camp-added packing rows are included by `playaos_camp_packing_list`, which takes
an explicit `orgSlug` and resolves membership through `withOrgAccount` (PLA-1209 /
ADR-092).

Resolver rules are in `packing-resolver.ts`:

- base items keep their real slug, for example `water/reusable-water-bottle`;
- camp adds would use `camp:<uuid>` when an org layer is supplied;
- personal adds use `me:<uuid>`;
- overrides fold notes, quantity, and unit into the base slug, but do not change
  the base name;
- org hides and user hides remove base items before overrides apply;
- user hides also hide standalone camp/personal add slugs;
- shelter filtering runs last, so overrides cannot reintroduce shelter-specific
  rows for the wrong shelter.

The status table is keyed by `(supabaseUserId, slug, year)`. Callers should pass
slugs returned by `playaos_my_packing_list` or `playaos_show_packing_item`; an
unknown slug can still persist status but may only produce a generic fallback
card.

## Recommended client workflow

Use the list tool for planning, then one-item tools for UI.

```json
{ "tool": "playaos_my_packing_list", "args": { "shelter": "tent" } }
```

Pick a returned `slug`, then show or mutate one card:

```json
{ "tool": "playaos_show_packing_item", "args": { "slug": "water/reusable-water-bottle" } }
```

```json
{
  "tool": "playaos_set_packing_item_status",
  "args": { "slug": "water/reusable-water-bottle", "status": "packed" }
}
```

Do not render the full personal packing list as a ChatGPT widget. Neither the
public curated template nor a personal list gets a multi-item widget — a
scrollable list renders no better as a card than as tool JSON. Personal triage
is intentionally one item at a time (`playaos_show_packing_item`) to keep
model output, iframe state, and write-back actions small.

## Widget architecture

Widgets are no-build HTML strings registered from `packages/mcp/src/tools/widgets.ts`.

- `registerPublicTools()` registers every `ALL_WIDGETS` entry before registering
  tools.
- Each widget is registered twice:
  - `ui://widget/<name>.html` as `text/html+skybridge` for ChatGPT Apps SDK;
  - `ui://widget/<name>.mcp-app.html` as `text/html;profile=mcp-app` for
    portable MCP Apps hosts.
- Tool `_meta` carries both `_meta.ui.resourceUri` and
  `openai/outputTemplate`.
- `packingItemWidget` is interactive. Its `_meta` sets
  `openai/widgetAccessible: true`, and its buttons call the host tool bridge.
- Interactive buttons currently require ChatGPT's `window.openai.callTool`.
  Portable MCP Apps hosts can render the card, but tool-call buttons degrade
  when `callTool` is absent.

All widget renderers escape external strings. Keep new widgets self-contained:
they are embedded with `.toString()` and do not run a bundler.

## Keeping connector docs in sync

When a packing MCP tool changes:

1. Update registration in `packages/mcp/src/tools/*`.
2. If it has a widget, add or update a `WidgetDef` and include it in
   `ALL_WIDGETS`.
3. Update both machine-readable descriptors:
   - `docs/connectors/playaos-public.connector.json`
   - `docs/connectors/playaos-public.chatgpt-app.json`
4. Update the human connector docs:
   - `docs/connectors/claude.md`
   - `docs/connectors/chatgpt.md`
5. Run the descriptor drift guard:

```bash
pnpm test services/api/app/mcp/connector-descriptors.test.ts --pool=forks
```

That test compares descriptor tool lists to the tools registered by the server,
asserts every tool is authenticated, and prevents the prose from describing an
anonymous connector.

## Common pitfalls

- **Do not infer a camp for personal tools.** If a tool needs camp packing rows,
  make it camp-scoped and require an explicit org/camp selector.
- **Do not use UUIDs for base item identity.** Base items are keyed by stable
  slug because the template can be regenerated.
- **Do not add a multi-item personal widget.** Keep model data and interactive
  cards separate.
- **Do not add uncited curated items.** Numeric, safety-relevant, or contested
  template data belongs in `packages/db/src/seed/packing-template/source.ts`
  with sources.
- **Do not forget descriptors.** Directory reviewers read `docs/connectors/*`
  and the JSON manifests, not the TypeScript registrations.
