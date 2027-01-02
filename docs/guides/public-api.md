# Public API developer guide

PlayaOS exposes camp data through the versioned REST API at
`https://api.playaos.app/api/v1`. This is the canonical API surface for
first-party server integrations and external consumers; cross-origin iframe
widgets stay on `/api/embed/v1`.

Use this guide when changing `/api/v1` routes, the typed API client, member-token
auth, OpenAPI export, or first-party consumers that call the public API.

## Source map

| Concern | Source |
|---------|--------|
| API app mount | `services/api/src/index.ts` |
| v1 router and OpenAPI metadata | `services/api/src/routes/v1/index.ts` |
| API key auth and scope checks | `services/api/src/middleware/api-key-auth.ts` |
| Member-token auth and member scoping | `services/api/src/middleware/member-auth.ts` |
| Middleware ordering helper | `services/api/src/middleware/with-api-key.ts` |
| Error envelope | `services/api/src/middleware/error-handler.ts`, `services/api/src/lib/errors.ts` |
| Typed client | `packages/api-client/src/client.ts`, `packages/api-client/src/types.ts` |
| OpenAPI artifact | `apps/docs/openapi.json` |

Related decisions:

- [ADR-054](../decisions/054-api-paradigm-rest-canonical-trpc-frozen.md):
  REST `/api/v1` is canonical; tRPC is removed.
- [ADR-086](../decisions/086-api-member-token-alongside-org-key.md):
  member-scoped calls carry a Supabase session JWT alongside the org key.
- [ADR-087](../decisions/087-authenticated-writes-move-to-api-v1.md):
  authenticated camp-facing writes belong on `/api/v1`, not embed-admin.

## Surfaces

| Surface | Purpose | Credential |
|---------|---------|------------|
| `/api/v1/*` | Published camp API for first-party server apps and external integrations | `Authorization: Bearer pk_live_*`; add `X-PlayaOS-Member-Token` only when the operation is member-scoped |
| `/api/embed/v1/*` | Cross-origin widgets and public applicant flows | Varies by route: camp key, member bearer token, or schedule token |
| `/api/public/*` | Anonymous public/gift-layer reads, and the public support form (`POST /support-requests`) | No org API key; IP-rate limited |

The live OpenAPI document is available at `/api/v1/openapi.json`, with Swagger UI
at `/api/v1/docs`; both are public and need no API key (ADR-136). Do not use this guide as the endpoint inventory; it documents
the conventions that keep the inventory correct.

## Authentication model

An API key names the camp, not a person:

```http
Authorization: Bearer pk_live_...
```

`apiKeyAuth()` validates that key and stores `{ orgId, scopes, keyId }` in the
Hono context. Handlers call `requireApiScope(c, "scope:name")`; missing scopes
return `403`.

Member-scoped endpoints require a second credential:

```http
X-PlayaOS-Member-Token: <supabase-session-jwt>
```

`memberAuth()` verifies that JWT, takes the Supabase user id from `sub`, takes
the org from the validated API key, and resolves the profile by
`(orgId, supabaseUserId)`. A route that returns or writes private member data
must call `requireMember(c)` or one of the helper functions built on it.

Fail-closed rules:

- no `Authorization: Bearer pk_live_*` header -> `401`;
- key present but missing a required scope -> `403`;
- no member-token header -> no member context; member-scoped handlers turn that
  into `401`;
- member-token header present but invalid -> `401`;
- valid member token, but no profile in the key's org -> `403`;
- foreign row ids answer `404` when existence would otherwise leak.

Keep org keys server-side. For browser widgets, prefer the embed routes designed
for that surface.

## Typed client usage

Create one server-side org client, then derive per-member clients only when a
request needs the acting person.

```typescript
import { createClient } from "@playaos/api-client";

const camp = createClient({
  baseUrl: "https://api.playaos.app",
  apiKey: process.env.PLAYAOS_API_KEY!,
});

const shifts = await camp.shifts.list({ publishedOnly: true, year: 2026 });
const org = await camp.org.get();

// session.access_token is the signed-in member's Supabase JWT.
const member = camp.withMember(session.access_token);

const me = await member.members.get("me");
const dues = await member.dues.list({ year: 2026 });
const paymentPage = await member.payments.page();
```

`withMember(token)` sends the same org key plus `X-PlayaOS-Member-Token` on v1
calls. A derived client can still call org-level endpoints, but any token it sends
must verify; an expired token returns `401` on routers that install member auth.

## Member-scoping helpers

Use the helper that matches the route shape:

| Helper | Use when | Rule |
|--------|----------|------|
| `requireMember(c)` | The endpoint always acts as the signed-in profile | Throws `401` without a member token |
| `scopeToMember(c, requestedId)` | List filters where admins may omit `memberId` for the whole camp | Admin/super_admin may name anyone; other roles are pinned to self |
| `resolveMemberTarget(c, ref)` | Single-target paths or bodies | `"me"` means self; non-admin omission means self; admin omission is `400` |
| `canAccessMemberRow(member, ownerId)` | Get-by-row-id endpoints | Admins may see camp rows; others see only their own; foreign rows become `404` |

The endpoint OpenAPI `security` block is the source of truth for whether a
specific route requires `memberToken`. Some routers use `withApiKeyAndMember()`
because they mix org-level and member-scoped operations; do not infer endpoint
auth from the router middleware alone.

## Recently added route patterns

### Camp-scoped packing

`services/api/src/routes/v1/packing.ts` exposes the acting member's packing list.
Every operation is self-scoped; there is no `memberId` parameter.

```typescript
const member = camp.withMember(session.access_token);

const list = await member.packing.list({ year: 2026, shelter: "tent" });

await member.packing.setStatus({
  slug: "water/reusable-water-bottle",
  status: "packed",
  year: list.year,
  shelter: "tent",
});
```

Constraints:

- resolved lists merge the curated base, camp layer, personal layer, hides,
  overrides, status, and placement at read time;
- item identity is the slug, not a row uuid;
- status writes put the slug in the JSON body because slugs contain `/`;
- if a read used a `shelter` override, repeat it on `setStatus` so validation
  checks the same resolved list;
- `personalItems.toggle(id)` flips only between `need` and `have`; use
  `setStatus` for `packed`.

### DustJunkie bike rentals

`services/api/src/routes/v1/bike-rentals.ts` is separate from `/bikes`: DustJunkie
owns the inventory, reservations, waiver, and payment workflow. PlayaOS passes
requests through and stores neither billing details nor reservation consent.

| Client method | Credential | Notes |
|---------------|------------|-------|
| `bikeRentals.catalog({ delivery })` | Org key | Live vendor availability and estimated totals |
| `bikeRentals.waiver()` | Org key | Vendor text, checkboxes, and version |
| `bikeRentals.requestReservation(payload)` | Org key + member token | Always for the acting member; applicants may submit |
| `bikeRentals.reservations({ memberId })` | Org key + member token | Admins may omit `memberId` for the camp; others are self-only |
| `bikeRentals.interestedNotReserved()` | Org key | Active camp year interest list |

Common error cases:

- camp has no active DustJunkie config -> `403`;
- unknown or unavailable model -> `400`;
- sold out model -> `409`;
- vendor failure or unexpected vendor response -> `502`;
- duplicate profile emails when matching member reservations -> `409`.

## Error handling

Known API errors use a consistent JSON envelope:

```json
{
  "error": "Member token required (X-PlayaOS-Member-Token)",
  "code": "AUTH_REQUIRED"
}
```

Validation errors may include field details:

```json
{
  "error": "Please fill in the required details",
  "code": "VALIDATION",
  "details": {
    "fields": {
      "phone": "Phone number must include at least 10 digits"
    }
  }
}
```

`@playaos/api-client` throws `ApiClientError` with `status`, `code`, and
`message`. When the response includes a numeric delta-seconds `Retry-After`
header, `retryAfter` is set to that number; HTTP-date `Retry-After` values are
left undefined.

## Adding or changing a v1 route

1. Put new camp-facing routes under `services/api/src/routes/v1/`; use
   `/api/embed/v1` only for iframe widgets or deliberately public applicant flows.
2. Keep domain logic in `@playa-os/portal-data` or `@playa-os/db` helpers; route
   handlers should be thin adapters.
3. Install `withApiKey()` for org-level routers, or `withApiKeyAndMember()` when
   any handler calls member-scoping helpers.
4. Call `requireApiScope()` inside every handler with the narrowest existing
   scope. Reuse established scopes unless a new scope is a product/API decision.
5. For private member data, use the member-scoping helpers above. Never trust a
   caller-supplied `memberId` by itself.
6. Define `@hono/zod-openapi` schemas and make route `security` match the actual
   required credentials.
7. Add or update `@playaos/api-client` methods and types.
8. Regenerate `apps/docs/openapi.json` when the contract changes with
   `pnpm build:packages && pnpm export-openapi` (the export script uses
   synchronous module hooks, so it needs Node >=22.15 — CI runs Node 24; verify
   without writing with `pnpm export-openapi --check`).
9. Add route tests under `services/api/src/routes/v1/__tests__/` and client tests
   under `packages/api-client/src/client.test.ts`.

Targeted verification:

```bash
pnpm test services/api/src/routes/v1/__tests__/wiring.test.ts --pool=forks
pnpm test services/api/src/routes/v1/__tests__/<route>.test.ts --pool=forks
pnpm test packages/api-client/src/client.test.ts --pool=forks
pnpm build:packages && pnpm export-openapi
pnpm export-openapi --check
```

## Pitfalls

- **Do not put the member JWT in `Authorization` on `/api/v1`.** That header is
  reserved for the org API key; the person credential goes in
  `X-PlayaOS-Member-Token`.
- **Do not rely on router middleware to prove endpoint auth.** A router can
  accept an optional member token for some handlers and require it in others.
- **Do not make the unscoped call the short path.** Member-private endpoints must
  fail without `requireMember()` instead of returning camp-wide data.
- **Mount literal `/members/*` routers before `membersRouter`.** Hono's
  mounted-sub-app matching can otherwise route literals through `/members/{id}`;
  `routes/v1/__tests__/wiring.test.ts` guards the current order.
- **Keep OpenAPI, client, and route tests together.** Drift in any one of those
  three surfaces is a public contract bug.
