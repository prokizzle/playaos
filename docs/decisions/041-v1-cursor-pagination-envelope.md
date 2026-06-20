# 041 — Cursor pagination + `{ data, nextCursor }` envelope for v1 list endpoints

- **Status:** Accepted
- **Date:** 2026-06-20
- **Linear:** PLA-779 (also PLA-777, PLA-778; unblocks PLA-775)

## Context

The public `/api/v1` list endpoints (`/members`, `/dues`, `/applications`,
`/shifts`) returned **unbounded plain arrays**. The `@playaos/cli` was designed
with `--limit` / `--cursor` flags and reserves a `nextCursor` field in its JSON
envelope, but the API never shipped pagination, so the CLI couldn't honor it and
recipes like `dues list --status unpaid` / `shifts list --open` were implemented
as **client-side** filters over the full array (a stopgap).

Existing v1 routes that did paginate used **offset/limit + raw-array** responses
(e.g. `/shifts` had `limit`/`offset`). There was no cursor pagination and no
response envelope anywhere in v1.

## Decision

v1 list endpoints adopt **cursor pagination with a response envelope**:

- Request: `limit` (1–100, default 50) + `cursor` (opaque).
- Response: `{ "data": [...], "nextCursor": string | null }`.

The cursor is **opaque** (base64url, currently encoding an offset — see
`services/api/src/lib/cursor.ts`). Keeping it opaque lets the internal strategy
move to keyset pagination later without changing the public contract. Server-side
filters that compose with pagination were added in the same pass: `paymentStatus`
on `/dues` (PLA-777) and `openOnly` on `/shifts` (PLA-778, filtered in SQL so
limit/offset apply to the open set, matching the roster view's
non-cancelled-signup definition).

`@playaos/api-client` list methods now return `Paginated<T> = { data, nextCursor }`
instead of `T[]`. This is a **breaking change** to the client and SDK — accepted
because the v1 API + CLI are pre-release and this is exactly the gap the CLI was
built against. The `@playaos/react` / `@playaos/sdk` hooks unwrap `.data` to keep
their existing array return type, containing the break to the client surface.

## Consequences

- v1 list responses are no longer raw arrays — consumers read `body.data` and
  follow `body.nextCursor`.
- Previously-unbounded lists now page at 50 by default; the SDK hooks surface the
  first page (full pagination is available via the client directly).
- `db` list helpers (`listProfiles`, `listApplications`, `getDuesStatus`,
  `listShifts`) gained stable `orderBy` + `limit`/`offset`; signatures are
  additive (existing callers unaffected).
- New v1 endpoints SHOULD use `paginationQuery` + `paginatedResponse()` from
  `services/api/src/lib/cursor.ts` rather than returning raw arrays.

## Alternatives considered

- **Offset/limit + raw arrays** (the prior convention): non-breaking, but never
  delivers the CLI's reserved `nextCursor` — leaves the gap open.
- **Cursor via response header** (`X-Next-Cursor`), keeping raw-array bodies:
  non-breaking on the body, but diverges from the CLI's documented
  envelope-field design and splits the contract across body + headers.
