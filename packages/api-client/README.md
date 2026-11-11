# @playaos/api-client

Typed JavaScript/TypeScript client for the [PlayaOS](https://playaos.app) REST API.

## Installation

```bash
npm install @playaos/api-client
```

## Quick start

```typescript
import { createClient } from "@playaos/api-client";

const client = createClient({
  baseUrl: "https://api.playaos.app",
  apiKey: "pk_live_...",
});

// List members
const members = await client.members.list();

// Filter by role
const admins = await client.members.list({ role: "admin" });

// Get a single member
const member = await client.members.get("uuid-here");

// List applications
const pending = await client.applications.list({ status: "pending", year: 2025 });

// List dues status
const dues = await client.dues.list({ year: 2025 });

// List shifts
const shifts = await client.shifts.list({ publishedOnly: true, year: 2025 });

// Get org config
const org = await client.org.get();

// Submit an application through the embed host
const created = await client.applications.create({
  acknowledged_expectations: true,
  first_name: "Alice",
  last_name: "Smith",
  email: "alice@example.com",
  phone: "5551234567",
  birthday: "1990-01-01",
  hometown: "Reno",
  how_heard: "friend",
  burning_man_before: "no",
  shelter_type: "shiftpod_tent",
  ticket_status: "have_ticket",
  build_available: false,
  strike_available: false,
  about_yourself: "I am writing more than fifty characters about myself for this example.",
  agrees_to_principles: true,
});
```

If your deployment serves both route families from the same host, omit `embedBaseUrl` and the client will reuse `baseUrl`.

### External application receipts

External forms can submit only the fields they collect, plus structured
`custom_fields`. Omit uncollected birthdays and acknowledgements; never invent
affirmative consent to satisfy the multi-step wizard's separate requirements.
The camp must have an active year configured.

The approval workflow requires actual principles agreement. An intake without
that answer can be stored, but cannot be approved. Collect explicit consent in
forms intended to complete that workflow and pass `agrees_to_principles: true`
only after the applicant acknowledges it. Missing consent is never an implied
agreement, and administrators cannot manufacture it during reconciliation.

For retryable submissions, create one UUID per logical application and retain it
with the draft. Send it as `submission_id` on every identical retry:

```ts
const receipt = await client.applications.create({
  submission_id: submissionId,
  first_name: "Rain",
  last_name: "",
  email: "rain@example.com",
  custom_fields: { interests: ["pickleball"] },
});
```

A fresh opted-in acceptance returns `replayed: false`. An identical retry returns
the same `applicationId` and original `year` with `replayed: true`, without
changing the saved application. Different answers under an accepted key conflict;
an email duplicate under another key is not an owned receipt. Retries remain
scoped to the issuing camp. Keep this operation on the server when its camp
credential is server-only.

Start optional mail or spreadsheet side effects only for an explicit
`replayed === false` result. A replay or older server's missing flag does not
prove those side effects are safe to repeat. Saved acceptance and notification
delivery are separate outcomes; reconcile unknown delivery before resending.

## Route hosts

- `baseUrl` is used for authenticated `/api/v1/*` routes.
- `embedBaseUrl` optionally overrides the host for `/api/embed/v1/*` routes.
- When `embedBaseUrl` is omitted, embed requests default to `baseUrl`.

This is useful when a deployment splits API-key-authenticated routes and embed routes onto different hosts. PlayaOS production serves both route families from `https://api.playaos.app`, so most integrations can omit `embedBaseUrl`.

## Authentication

Generate an API key in the PlayaOS platform console under your org's **Developer → API Keys** page. Keys use the format `pk_live_*` and are scoped to specific resources.

For the full `/api/v1` auth model, member-scoping rules, route conventions, and examples for packing and bike rentals, see [`docs/guides/public-api.md`](../../docs/guides/public-api.md). The live OpenAPI document remains the complete endpoint inventory.

Common required scopes:

| Endpoint | Scope |
|----------|-------|
| `members.list` / `members.get` | `members:read` |
| `applications.list` | `applications:read` |
| `dues.list` | `dues:read` |
| `shifts.list` | `shifts:read` |
| `org.get` | `org:read` |

## Member-scoped calls

An API key acts as **the camp**, not as a person. Endpoints that return one member's own data — their dues, payments, application, shelter, tickets, onboarding progress, notifications, shift signup — also require the acting member's PlayaOS session JWT, sent as `X-PlayaOS-Member-Token`. Without it those endpoints return `401`; with it, a non-admin member is pinned to their own records (asking for someone else's is `403`, or `404` for a row id), while an `admin`/`super_admin` member may name any member or list the whole camp.

Hold one org key server-side and derive a per-member client from it:

```typescript
const shared = createClient({ baseUrl: "https://api.playaos.app", apiKey: process.env.PLAYAOS_API_KEY! });

// `session.access_token` is the signed-in user's Supabase JWT from auth.playaos.app
const me = shared.withMember(session.access_token);

const profile = await me.members.get("me");           // who am I in this camp (profile id, role, contact)
const myDues = await me.dues.list({ year: 2026 });    // pinned to the signed-in member
const page = await me.payments.page();                // memberId defaults to the signed-in member
```

In a year with several events there is no annual attendance answer, so a member who has not picked an event reads and saves their own profile with `scope: "profile"`:

```typescript
const mine = await me.members.selfProfile({ scope: "profile" });  // campYear is null; no event is resolved
await me.members.updateSelfProfile({ profile: { phone: "555-0100" } }, { scope: "profile" });  // profile and yearsAttended only
```

A save with no `year` or `eventId` that carries `campYear` fields is `409 EVENT_REQUIRED` in such a year; resend it with an `eventId`.

Org-level endpoints (`org.get`, `shifts.list`, `documents.list`, `contacts.list`, …) do not require the member token, so the derived client works for both — but a token that is sent must still verify: an expired or invalid one is a `401` on any `/api/v1` route that installs the member middleware, org-level or not. Refresh the session before deriving the client.

## Error handling

```typescript
import { ApiClientError } from "@playaos/api-client";

try {
  const member = await client.members.get("nonexistent-id");
} catch (err) {
  if (err instanceof ApiClientError) {
    console.error(err.status, err.code, err.message);
    // 404, "NOT_FOUND", "Member not found"
    // err.retryAfter is the Retry-After header in seconds when the server sends a
    // numeric one (commonly on 429/503); undefined otherwise.
  }
}
```

A write to an archived event is refused with `403` and code `EVENT_READ_ONLY`; reading it still
works. Test for it with `isEventReadOnlyError` rather than the status alone, since `403 FORBIDDEN`
(scope or role) is a different refusal:

```typescript
import { isEventReadOnlyError } from "@playaos/api-client";

try {
  await client.members.shifts.signup({ shiftId }, { accessToken });
} catch (err) {
  if (isEventReadOnlyError(err)) showNotice("This event is archived and can no longer be changed.");
  else throw err;
}
```

It also matches the embed spelling `event_read_only`, which methods that fall back to the embed
API receive. `ApiErrorCode` holds the codes worth branching on (`EVENT_READ_ONLY`, `EVENT_REQUIRED`).
`err.code` stays a `string`, so new server codes never break your types.

## MCP server

For AI agent access, use the companion [@playaos/mcp](https://www.npmjs.com/package/@playaos/mcp) package.



### Member-safe directory

`client.withMember(token).members.directory({ q, homeCity, attending, id, shelterId, shiftTypeId,
limit, offset })` calls `GET /api/v1/members?directory=true`. It requires a camp member token,
returns display-safe `DirectoryMember` rows and a filtered `total`, and uses the same safe projection
for admin callers. `q` matches real/playa names, not email; city/search input is literal. Optional
`id` selects one directory entry for detail without using the self/admin private profile endpoint.
Attendance and shift-type membership use the camp's active year. Apply filters before pagination;
missing/ineligible/cross-camp IDs give an empty page. Deploy the server contract before clients.

The typed helper is added on the migration branch and requires its next SDK publication; the
companion adapter uses a tested additive-query bridge on the already published 0.56 client.

### Member inbox (migration branch)

`client.withMember(jwt).notifications.inbox({ limit, offset })` returns own sent messages, total
and whole-inbox unread count. `notifications.markRead(ids)` acknowledges only those messages
(up to 100 IDs); it never calls `markSeen()`. Receipt state respects the existing portal high-water
mark. These helpers require the next SDK publication and the ADR-107 API/schema deployment.
