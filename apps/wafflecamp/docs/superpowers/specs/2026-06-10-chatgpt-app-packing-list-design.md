# ChatGPT App for Waffles & House: Member Packing List (V1)

## Problem

Members manage packing lists, bins, and item statuses through the Next.js web portal. ChatGPT is a natural surface for quick conversational mutations and queries ("did I pack sunscreen?", "add bug spray to my carry-on bin"). V1 of a ChatGPT app exposes the packing list as MCP tools so members can interact with their list from chat.

## Scope (V1)

- Member-facing only. No admin features.
- Packing list anchor feature only. No reminders, templates beyond existing camp list, file uploads, or other surfaces.
- Internal/dev distribution only. Not submitted to ChatGPT app store. App registered in ChatGPT dev mode for testing against personal accounts.

## Architecture

```
ChatGPT (Apps SDK client)
   ↓ POST /api/mcp  (Streamable HTTP, JSON-RPC 2.0)
   ↓ Authorization: Bearer <Supabase access token>
Next.js App (Vercel Fluid Compute, same project as web portal)
   ↓ Validate token → createClient(token) with user JWT
Supabase Postgres (RLS auto-enforces auth.uid() = user_id)
```

OAuth flow:

1. Member triggers oauth2-gated tool in ChatGPT
2. ChatGPT performs Dynamic Client Registration (DCR) against Supabase OAuth server
3. ChatGPT redirects member to `/oauth/consent` (existing Camp List flow)
4. Member signs in via Supabase Auth (magic link / Google / Apple / password)
5. Consent screen approves, Supabase returns auth code
6. ChatGPT exchanges code (PKCE S256) for access + refresh tokens
7. ChatGPT calls tools with `Authorization: Bearer <access_token>`
8. MCP server passes token into Supabase client → RLS applies

## Stack

- **MCP SDK**: `@modelcontextprotocol/sdk` (official TypeScript)
- **Transport**: Streamable HTTP only (current MCP spec). Single `/api/mcp` POST handler.
- **Runtime**: Next.js App Router API route on Vercel (Fluid Compute Node.js runtime).
- **Auth**: Supabase Auth OAuth 2.1 server (existing setup, DCR enabled).
- **Output**: Text/JSON only. No widgets in V1.
- **Year scoping**: Server derives current year via `new Date().getFullYear()`. Members never pass year.

## File Structure

```
src/
├── app/
│   └── api/
│       └── mcp/
│           └── route.ts                  # POST handler, MCP transport wiring
└── lib/
    └── mcp/
        ├── server.ts                     # Constructs MCP server + registers tools
        ├── auth.ts                       # Bearer token validation, supabase client factory
        ├── errors.ts                     # MCP error codes + Result→throw helpers
        └── tools/
            ├── search-packing-list.ts    # noauth
            ├── get-my-packing-list.ts    # oauth2
            ├── add-packing-item.ts       # oauth2
            ├── update-item-status.ts     # oauth2
            ├── assign-item-to-bin.ts     # oauth2
            ├── list-my-bins.ts           # oauth2
            ├── create-bin.ts             # oauth2
            └── what-am-i-missing.ts      # oauth2

supabase/
└── config.toml                           # MODIFY: allow_dynamic_registration = true
```

Each tool file exports a tool definition: name, description, input schema (Zod), security scheme, handler.

## Tools

All tools defined with Zod input schemas, validated by the MCP SDK before invocation.

### Noauth

**`search_packing_list`**
- Input: `{ query: string }`
- Logic: SELECT from `packing_list_items` WHERE name ILIKE %query%, no user filter
- Output: `{ items: [{ id, name, category, priority }] }`

### OAuth2

**`get_my_packing_list`**
- Input: `{}`
- Logic: Reuse `member/packing-list/actions.ts` `getMemberPackingList()` (or inline equivalent if action requires next-action context)
- Output: `{ items: [{ id, name, priority, status, is_custom, bin_name?, bin_id? }] }` grouped by status

**`add_packing_item`**
- Input: `{ name: string, priority?: "must" | "nice" | "optional" }`
- Logic: INSERT into `member_custom_packing_items` for current user + year
- Output: `{ id, name, priority, status: "need" }`

**`update_item_status`**
- Input: `{ item_id: string, is_custom: boolean, status: "have" | "need" | "nope" }`
- Logic: UPSERT `member_packing_items` (default) or UPDATE `member_custom_packing_items` (custom)
- Output: `{ item_id, status, updated_at }`

**`assign_item_to_bin`**
- Input: `{ bin_id: string, item_id: string, is_custom: boolean }`
- Logic: Reuse `pack-organizer/actions.ts` `assignItemToBin()` (year check + RLS already in place)
- Output: `{ bin_item_id, bin_name }`

**`list_my_bins`**
- Input: `{}`
- Logic: SELECT from `pack_bins` for current user + year + item counts
- Output: `{ bins: [{ id, name, transport_type, item_count }] }`

**`create_bin`**
- Input: `{ name: string, transport_type: "shipping" | "carrying" | "container" }`
- Logic: Reuse `pack-organizer/actions.ts` `createBin()`
- Output: `{ id, name, transport_type }`

**`what_am_i_missing`**
- Input: `{}`
- Logic: SELECT packing_list_items where priority = 'must' AND id NOT IN (member's items with status in `have`, `packed`, `camp_has`, or `nope` — i.e. anything the member has already resolved). The original "have only" semantic was tightened during PR #466 review to avoid false-missing reports for items the member already packed, has access to via camp inventory, or explicitly opted out of.
- Output: `{ missing: [{ id, name, priority, category }] }`

## Auth + Error Handling

### `src/lib/mcp/auth.ts`

```ts
export async function authenticateRequest(req: Request): Promise<AuthContext> {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) throw new McpError(-32001, "Missing bearer token");
  const token = header.slice(7);
  const supabase = createUserClient(token); // creates @supabase/ssr client with user JWT
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) throw new McpError(-32001, "Invalid token");
  return { user, supabase };
}
```

For noauth tools, skip the bearer check but still construct an anon-key supabase client.

### Error codes

| Code | Meaning | When |
|---|---|---|
| `-32001` | Unauthorized | Missing/invalid token on oauth2 tool |
| `-32602` | Invalid params | Zod validation fails |
| `-32603` | Internal error | Supabase error or Result<T> failure |

Server actions returning `Result<T>` are unwrapped:

```ts
const result = await assignItemToBin(binId, itemId, isCustom);
if (!result.success) throw new McpError(-32603, result.error ?? "Action failed");
return result.data;
```

Errors logged via existing `logError()` from `@/lib/errors/logger`.

## Config Changes

### `supabase/config.toml`

```toml
[auth.oauth_server]
enabled = true
authorization_url_path = "/oauth/consent"
allow_dynamic_registration = true  # CHANGE from false
```

Reload required: `supabase stop && supabase start` locally; production picks up via existing Supabase project settings sync.

### Migrations

One small migration was added during PR review (#466):

- `00280_pack_bins_sort_order_unique.sql` — `UNIQUE INDEX (user_id, year, sort_order)` on `pack_bins`. Lets `create_bin` retry on Postgres `23505` instead of guessing the next slot via stale `max + 1`. Rollout note: index is partial-friendly — additive, no data backfill, no downtime; safe to ship in any environment that has run the prior `pack_organizer` migration (`00279`).

Otherwise V1 reuses existing tables only: `packing_list_items`, `member_packing_items`, `member_custom_packing_items`, `pack_bins`, `pack_bin_items`, `oauth_consents`, `oauth_clients`.

## Testing

### Unit (Vitest)

- Each tool file has a `.test.ts` next to it asserting:
  - Input schema rejects bad params
  - Happy path calls expected supabase RPC with correct args (mock supabase client)
  - Error path throws correct MCP code

### Integration

- `src/app/api/mcp/route.test.ts` — exercise full JSON-RPC envelope over the route handler with a mocked Supabase client. Assert `tools/list`, `tools/call` for one noauth + one oauth2 tool, and unauthorized rejection.

### Manual

After PR merge:

1. Register MCP server URL in ChatGPT dev settings: `https://<vercel-preview-url>/api/mcp`
2. Trigger DCR (ChatGPT auto-handles)
3. Complete OAuth via existing `/oauth/consent` page
4. Exercise each tool conversationally; verify against web portal state

## Risks + Decisions

- **DCR security**: enabling DCR means any client can register. Mitigations: existing rate limiting on `/oauth/*`, no PII exposure pre-auth (noauth tools only return public packing-list catalog).
- **Token refresh**: Supabase access tokens expire (default 1h). ChatGPT handles refresh per OAuth 2.1 spec. No special server-side work.
- **Streamable HTTP vs SSE**: chose Streamable HTTP only. If older ChatGPT clients require SSE, add SSE upgrade later (incremental).
- **Server action reuse**: pack-organizer actions use Next.js `redirect`/cache invalidation patterns. MCP context may not support these — confirm in implementation; fall back to direct supabase calls if needed.
- **Year edge case**: members spanning camp-year transition (Dec→Jan) may see empty list. Acceptable for V1; document in tool descriptions.

## Out of Scope (V2+)

- Inline UI widgets (React components rendered in chat)
- Reminders
- Custom packing templates
- Delete tools (destructive ops stay in web portal)
- Bulk operations
- App store submission (branding, screenshots, terms/privacy URLs)
- Other camp data (dues, RSVP, profile)
- Admin tools
