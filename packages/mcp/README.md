# @playaos/mcp

Model Context Protocol (MCP) server for [PlayaOS](https://playaos.app) — lets AI agents manage camp data and query public playa reference data via natural language.

## Installation

```bash
npx -y @playaos/mcp
```

Or install globally:

```bash
npm install -g @playaos/mcp
```

## Configuration

There are two supported entrypoints:

| Entrypoint | Transport | Auth | Tool surface |
|------------|-----------|------|--------------|
| `npx -y @playaos/mcp` | stdio | Per-camp `pk_live_*` API key | Camp-admin tools and resources for one org |
| `https://api.playaos.app/mcp` | streamable HTTP | PlayaOS account OAuth (`openid profile email`) | Account-gated public-data tools only |

Use the npm stdio server when an agent needs to act against a specific camp with a scoped API key.
Use the hosted server when an MCP client needs the public PlayaOS/Burning Man gift-layer tools.

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "playaos": {
      "command": "npx",
      "args": ["-y", "@playaos/mcp"],
      "env": {
        "PLAYAOS_API_KEY": "your-api-key-here",
        "PLAYAOS_API_URL": "https://your-camp.playaos.app"
      }
    }
  }
}
```

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `PLAYAOS_API_KEY` | Yes | API key from the platform org **Developer → API Keys** page |
| `PLAYAOS_API_URL` | Yes | Your camp's PlayaOS URL (e.g. `https://wafflecamp.playaos.app`) |

Generate API keys in the PlayaOS platform console under the org's **Developer → API Keys** page
(owners and super admins only). Keys are shown once on creation; store them before closing the
success message.

### Hosted public MCP

The registry remote points at `https://api.playaos.app/mcp`. That hosted transport is
OAuth-protected, so clients discover auth from the `401` + `WWW-Authenticate` response and the
protected-resource metadata at `https://api.playaos.app/.well-known/oauth-protected-resource/mcp`.
Supabase OAuth currently issues the standard `openid`, `profile`, and `email` scopes; the server
maps a verified account token to its internal public-tool capability.

The hosted public server deliberately does **not** register the private camp-admin tools or
resources. In code, `createServer({ publicOnly: true })` registers only `registerPublicTools()`;
the default `createServer()` registers the private tools/resources used by the npm stdio server.

## API Key Scopes

Each API key is granted one or more scopes. Tools and resources that require a scope will fail with a clear error if the key lacks it.

| Scope | Tools / Resources |
|-------|------------------|
| `members:read` | `playaos_list_members`, `playaos_get_member`, `playaos://members` |
| `members:write` | *(reserved for future tools)* |
| `dues:read` | `playaos_list_dues`, `playaos://dues` |
| `dues:write` | `playaos_collect_dues` |
| `applications:read` | `playaos_list_applications`, `playaos://applications` |
| `applications:write` | `playaos_update_application` |
| `shifts:read` | `playaos_list_shifts` |
| `shifts:write` | `playaos_signup_shift` |
| `emails:write` | `playaos_send_email` *(coming soon)* |
| `org:read` | `playaos_get_org`, `playaos://org` |

## Tools

### Hosted public-data tools

These tools are available on the hosted `/mcp` transport after account OAuth. They expose public
reference data and do not require a camp API key.

| Tool | Description |
|------|-------------|
| `playaos_list_events` | List official Burning Man events with optional keyword, type, day, and playa-local hour-window filters |
| `playaos_playa_stats` | Return aggregate event/camp/art/vehicle counts, event type labels, start-hour counts, and top host camps |
| `playaos_list_art` | Search art by keyword, category, program, tours or volunteer needs |
| `playaos_list_mutant_vehicles` | Search official mutant vehicles by keyword/tag (2026+) |
| `playaos_get_bm_resource` | Get an event, art, camp or vehicle by official UID |
| `playaos_list_bm_camps` | Search the official Burning Man theme-camp registry |
| `playaos_get_packing_template` | Return the curated Burning Man packing list, optionally narrowed by shelter type |
| `playaos_list_camp_directory` | Browse public PlayaOS camp profiles |
| `playaos_search_listings` | Search public marketplace listings |
| `search` / `fetch` | ChatGPT Deep Research search/fetch pair over public PlayaOS data |

Official data is fetched on demand with a bounded process-local cache (1h fresh, at most 24h stale on failed refresh). Set server-only `BURNING_MAN_API_KEY` on the hosted API deployment. Notes disclose fetch time and stale status; unavailable sources produce tool errors. Semantic similarity tools are retired.

List/search tools cap responses at 50 rows and surface a `note` when Burning Man data for a year
has no published records yet. Without a `year`, official data comes from the latest year Burning Man
has published (the current year, or the previous one), and the response reports the year used. Public list/search tools return plain JSON; they do not carry
ChatGPT widget `_meta`. Interactive widgets are registered separately for the personal-account
packing tools.

### Read tools

These tools are available on the npm stdio server and require the scoped `PLAYAOS_API_KEY`.

| Tool | Scope | Description |
|------|-------|-------------|
| `playaos_list_members` | `members:read` | List camp members, optionally filtered by role or status |
| `playaos_get_member` | `members:read` | Get a single member profile by ID |
| `playaos_list_dues` | `dues:read` | List dues payments and per-member payment status, for one event (`eventId`) or camp year |
| `playaos_list_applications` | `applications:read` | List applications with optional status and event/year filters |
| `playaos_list_shifts` | `shifts:read` | List shifts and signups with optional date/type and event/year filters |
| `playaos_get_org` | `org:read` | Get camp name, slug, feature flags, events, and `activeEventId` |

### Event scope

Tools over event-scoped data (dues, applications, shifts, documents, shelters, camp shifts) take
`eventId` and the legacy `year`. Event IDs come from `events` on `playaos_get_org`. A `year`
works when it matches at most one event. When it matches several, the tool fails with a JSON
error `{ "code": "EVENT_REQUIRED", "details": { "year", "candidates" } }`; resend with one
candidate's `eventId`. An `eventId` from another camp fails with `NOT_FOUND`, and a `year` that
disagrees with `eventId` fails with `VALIDATION`. A year with no event reads and writes the
annual records as before, and its reads return only year-scoped rows (`eventId` null). A list
call with neither param is the organization-wide read: every row, each with its `eventId`.
`playaos_create_shelter` with only a `year` writes the annual shelter, which the admin shelter
tools manage; only an explicit `eventId` places a shelter in an event, and `playaos_list_shelters`
follows the same split (only `eventId` lists event shelters). Camp packing and bins are keyed by
year: an `eventId` selects its event's year, and a `year` is read directly even when several
events share it. A `year` outside 2000-2100 fails with `VALIDATION`. Camp tools acting as a
member never disclose draft events: a draft `eventId` fails with `NOT_FOUND` and drafts are left
out of `EVENT_REQUIRED` candidates. `playaos_collect_dues` on the event path returns a payment
link that names the event. No tool picks an event from today's date.

Archived events are read-only (ADR-128/132). A write tool aimed at an archived event fails with
the same JSON error shape as `EVENT_REQUIRED`,
`{ "error", "code": "EVENT_READ_ONLY", "details"?: { "eventId" } }` (`details` only when the
refusal names one event): `playaos_create_document` and `playaos_create_shelter` (also when a year-only
call's only event is archived), `playaos_signup_shift`, `playaos_update_application` and
`playaos_approve_member` (the application's event). When a year matches several events, write
tools leave archived events out of the `EVENT_REQUIRED` candidates, and fail with
`EVENT_READ_ONLY` when every candidate is archived. Reads, and `playaos_collect_dues` (a dues
lookup and payment link), still work on archived events.

### Write tools

| Tool | Scope | Description |
|------|-------|-------------|
| `playaos_update_application` | `applications:write` | Approve, reject, waitlist, or otherwise update an application |
| `playaos_signup_shift` | `shifts:write` | Sign a member up for a shift |
| `playaos_collect_dues` | `dues:write` | Look up a member's dues status (optionally for one event or year) and return their payment link |
| `playaos_send_email` | `emails:write` | Send a templated email to one or more members *(coming soon)* |

## Resources

Resources are read-only contextual snapshots AI clients can fetch without a tool call. They give an agent a "what is this camp right now" overview before deciding what to do.

| URI | Scope | Description |
|-----|-------|-------------|
| `playaos://org` | `org:read` | Camp name, slug, terminology, feature flags, branding |
| `playaos://members` | `members:read` | Member counts by role and status |
| `playaos://applications` | `applications:read` | Application counts by status and year |
| `playaos://dues` | `dues:read` | Payment status counts and total balances, annual and per event |

## MCP Registry

`server.json` in this directory is the manifest for the [official MCP
registry](https://registry.modelcontextprotocol.io), reserving the name
`io.github.prokizzle/playaos-mcp`. **The submission has not been made yet** — publishing
requires an interactive `mcp-publisher login github` against the `prokizzle` GitHub account, so the
server does not appear in registry search today.

It declares both ways to reach PlayaOS:

- `packages[]` — the stdio npm CLI you run locally with your own API key.
- `remotes[]` — the hosted server at `https://api.playaos.app/mcp`, which speaks streamable HTTP
  and is OAuth-protected. There is no auth field in the registry's `RemoteTransport` schema;
  clients discover the requirement from the `401` + `WWW-Authenticate` response and the
  [protected-resource metadata](https://api.playaos.app/.well-known/oauth-protected-resource/mcp).

Invariants the registry enforces, all checked in `src/server-json.test.ts`:

- `mcpName` in `package.json` must equal `name` in `server.json` — that pairing is how the
  registry proves this npm package belongs to this server entry.
- `version` must match across `package.json`, `server.json`, and `server.json`'s package entry.
- the remote's `type` must be exactly `streamable-http` and its `url` must match the schema's
  URL pattern.

Publishing a new version to the registry (requires GitHub auth for the `io.github.prokizzle`
namespace):

```bash
mcp-publisher login github
mcp-publisher publish   # run from packages/mcp
```

## Local development

```bash
# From repo root
pnpm --filter @playaos/mcp build
PLAYAOS_API_KEY=pk_live_... PLAYAOS_API_URL=https://your-camp.playaos.app node packages/mcp/dist/cli.js
```

## Publishing

This package is published to npm by `.github/workflows/publish-mcp.yml`, which runs on any push
to `main` touching `packages/mcp/**`. **There is no tag trigger** — pushing an `mcp-v*` tag does
nothing.

The workflow compares `package.json`'s version against the version already on npm and skips the
publish (green, no-op) when they match. So bump the version in `packages/mcp/package.json` in the
same PR as the change you want released, or nothing ships.

## License

MIT

Official Burning Man lists support `limit` (1–50), `offset`, `total`, `nextOffset` and structured `dataStatus`. See [API coverage and caching](../../docs/guides/burning-man-ingest.md#complete-api-coverage-adr-119) for filters, years, detail/error semantics and Deep Research IDs.
