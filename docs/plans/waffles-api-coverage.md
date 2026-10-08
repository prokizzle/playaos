# Waffles ↔ PlayaOS API coverage

**Status**: measured 2026-09-10 · PLA-1194 (with the inventory half of PLA-1176)
**Sources**: `feeling-mindful/waffles-admin` @ `cada2f3` · playa-os @ `2ff27bc` (`apps/docs/openapi.json`, `services/api/src/routes/{v1,embed}`)

Under [ADR-085](../decisions/085-waffles-consumes-the-public-api.md) waffles-admin gets no database
connection, so "PlayaOS has this feature" stopped being the question. The question is whether the
feature is **reachable over a published HTTP surface**. This is that column.

## What was measured

| Side | Count |
|---|---|
| waffles-admin admin pages | 66 |
| waffles-admin member pages | 27 (was 31 — recounted per-route for the PLA-1176 freeze) |
| waffles-admin API routes (`src/app/api`) | 78 |
| waffles-admin exported server actions | 278 |
| waffles-admin Supabase call sites (`createClient` / `createServiceClient`) | 472 |
| playa-os `/api/v1` operations | 90 (61 reads, 29 writes) |
| playa-os `/api/embed/v1` operations | 36 **mounted** (a 4-operation admin Givebutter router exists but is never mounted — see below) |

## The headline: there are three surfaces, not one

PLA-1194 was written expecting one question — is this domain on `/api/v1`? The measurement says the
domain axis is nearly solved and a different axis is not:

1. **`/api/v1` (org key; member token only where the operation is member-scoped)** — broad but
   **read-shaped**. 61 of its 90 operations are
   `GET`. Nearly every admin read is there — three exceptions: the camp packing list (G1); email
   templates, preview and the `email_retries` dashboard state (G9 — per-message `status`,
   `sentAt`, `openedAt`, `clickedAt` *are* already published via `GET /audit/email-logs`); and
   the Givebutter settings pages, whose handlers exist but whose router is unmounted (PLA-1199).
2. **`/api/embed/v1/admin/*` (admin Supabase JWT)** — this is where the **admin writes already
   live**: member create (`POST`) and update (`PATCH`, which is also how deactivation is expressed —
   there is no `DELETE`), dues create/update, org settings update, announcement send, application
   transition/notes/tags/scores, interviewer availability + calendar, booking tokens. Most are
   wrapped by `@playaos/api-client` under `client.admin.*`, though the two sides have drifted in
   several places (see the defect list below — the admin problems are an unmounted router and a
   missing handler, not missing wrappers). `client.schedule.*` is **not** part of this surface — it wraps the public
   `/api/embed/v1/schedule/{token}` booking routes, which authenticate with a hashed booking token
   and no camp key at all.
3. **`/api/embed/v1/*`** — the member writes that exist, and **not one contract**. Four of them,
   which is the part that most complicates a facade:
   - `PUT /members/self`, shift signup, shift cancel — camp key **plus a required Supabase JWT**
     (`authenticateEmbedRequest`), the same credential the admin surface uses.
   - waiver sign — camp key plus an **optional** PlayaOS token
     (`authenticateEmbedSubmissionRequest`).
   - application submit — camp key **alone**, deliberately anonymous.
   - `/schedule/{token}` booking — a hashed booking token, **no camp key**.

So the honest coverage statement is **not** "v1 is missing every write". It is: *the writes exist,
but they live on three base paths under six different credential contracts — org key (+ member
token) on `/api/v1`; an admin Supabase JWT on `/api/embed/v1/admin/*`; and on `/api/embed/v1/*`,
camp key + required JWT, camp key + optional PlayaOS token, camp key alone, or a hashed booking
token depending on the route — and the split does not follow any rule waffles-admin can predict.*
That is the finding that matters for PLA-1188's facade shape: the facade cannot pick a credential
from the base path, it needs a per-operation map.

### Three defects and one parity gap (found while measuring)

The first three are live defects, not doc nits — filed as **PLA-1199**. The fourth is wrapper
parity, listed here because it came out of the same check, and it is only a problem if
waffles-admin is expected to reach those reads through `api-client`:

- **`embedAdminGivebutter` is never mounted.** `services/api/src/routes/embed/admin/givebutter.ts`
  defines four handlers (campaigns, discount-codes list + create, tickets create) and
  `services/api/src/index.ts` never calls `app.route()` for it. `client.admin.givebutter.*` therefore
  404s. This is the whole difference between the 40 handlers on disk and the 36 that are reachable,
  and it is what makes `/admin/settings/{givebutter,givebutter-widgets}` the one Waffles admin
  surface with no working PlayaOS endpoint despite handlers existing.
- **`client.admin.applications.history()` has no handler.** It calls
  `GET /api/embed/v1/admin/applications/:id/history`; the mounted router defines `PATCH /:id`,
  `GET /:id/annotations`, `POST /:id/notes`, `PUT /:id/tags`, `PUT /:id/scores` and nothing else.
- **`client.members.shifts.signup()` sends the wrong verb.** It calls `putEmbed` — `PUT
  /api/embed/v1/shifts/signup` — but `services/api/src/routes/embed/shifts.ts` registers only
  `post("/signup")`. Member shift signup through `@playaos/api-client` cannot work. Nothing in
  `packages/api-client` exercises it, which is why it survived; the cancel sibling is `DELETE
  /signups/:signupId` on both sides and is fine.
- **Four mounted operations have no `@playaos/api-client` wrapper**: `GET /config`,
  `GET /directory`, `GET /directory/{memberId}`, `GET /dues/me`. This one is mild and possibly
  by design — `@playaos/embed-sdk` wraps all four (`fetchConfig`, `getDirectory`,
  `getMemberDetail`, `getMyDuesStatus`) and they are the widget-facing reads that SDK exists for.
  It matters only if waffles-admin is expected to reach them through `api-client`.

So the admin-write surface is *nearly* complete rather than complete, and `@playaos/api-client` and
the routes have drifted apart in both directions — a method with no route, a route with no method,
and a method pointed at the wrong verb. Whichever option below is chosen, this drift is worth a guard
— the `/api/v1` side already has one (`__tests__/wiring.test.ts`), the embed side does not.

### The decision this forces

[ADR-054](../decisions/054-api-paradigm-rest-canonical-trpc-frozen.md) says `/api/v1` is canonical
for first-party *and* external consumers, and that `/api/embed/v1` is for **cross-origin iframe
widgets**. waffles-admin is neither an iframe nor a widget — it is a full server-rendered app. Today
it would have to call `/api/v1` with the org key for reads and `/api/embed/v1/admin/*` with an
admin's JWT for writes, i.e. hold two credentials and know, per operation, which surface owns it.

> **Superseded by [ADR-087](../decisions/087-authenticated-writes-move-to-api-v1.md) (PLA-1196).**
> Option (A) was accepted, with a wider scope than costed below: the entire
> `/api/embed/v1/admin/*` tree moves, reads included, plus the three member writes. The end state
> is one credential pair for every camp-facing operation *not* on ADR-087's retained-endpoints
> table, and that table is the authoritative exception list: it keeps the authenticated
> `/directory` and `/dues/me` widgets on the embed surface, not only public flows. The migration is
> PLA-1203. The options below are kept as the record of what was weighed; where they disagree with
> ADR-087, ADR-087 wins.

Two ways out, and this needs deciding before PLA-1188 builds the facade:

- **(A) Promote the admin-write surface to `/api/v1`**, authenticated with the org key + the
  member token from [ADR-086](../decisions/086-api-member-token-alongside-org-key.md), with
  `requireMember(c).role` gating admin operations. The member token work shipped in PLA-1195 is
  exactly the missing piece — `/api/embed/v1/admin/*` predates it and used the raw JWT because
  nothing else could carry a person. Cost: ~20 route moves, mostly mechanical (the handlers already
  exist; the auth wrapper changes). Keeps ADR-054 true. **One credential pair only if the member
  writes move too**: promoting `/api/embed/v1/admin/*` alone leaves surface 3 in place, so the seam
  narrows rather than closes. `PUT /members/self` and shift signup/cancel are the easier half, but
  **not a drop-in**: `authenticateEmbedRequest()` runs the JWT through `supabaseClaimsToOrgContext()`,
  which *requires* `org_id`, `profile_id` and `profile_role` claims, while ADR-086 takes the org
  from the API key and the identity from the token's bare `sub`. The two contracts are not
  interchangeable, so promoting means replacing that authenticator with
  `withApiKeyAndMember()` / `requireMember()` rather than re-pointing it. **And it is not a
  server-only change**: the two surfaces put the person's JWT in *different headers*. Embed reads
  it from `Authorization: Bearer` alongside `X-Camp-Key`; `/api/v1` puts the **org key** in
  `Authorization: Bearer pk_live_*` and the person's JWT in `X-PlayaOS-Member-Token`
  (`services/api/src/middleware/member-auth.ts`), deliberately separate so the org credential and
  the person credential cannot be confused. Every caller therefore has to move the token between
  headers — budget a client change and a compatibility window in PLA-1196, not just route moves.
  Waiver sign,
  application submit and `/schedule/{token}` booking are deliberately public and should **stay**
  as they are: an applicant has no member token yet, by definition. So the reachable end state is
  not one pair for literally everything. *(As decided, ADR-087 names the full exception list in
  its retained-endpoints table, which also keeps the authenticated `/directory` and `/dues/me`
  widgets on the embed surface. "Every authenticated operation" was too broad.)*
- **(B) Bless the embed-admin surface as a second first-party seam** and document the rule. Cheaper
  now, but it makes ADR-054 false, and every future endpoint needs the same coin-flip.

**Recommendation: (A).** (B) trades a week of route moves for a permanent ambiguity in the API
contract, and the ambiguity is what makes a facade leak. Filed as **PLA-1196** rather than decided
here, because it is an ADR-level call. **Decided: (A), in ADR-087** — see the note at the top of
this section for how the accepted scope differs from the estimate above.

## Coverage by domain

Status values: **served** (reachable today) · **gap** (feature exists in PlayaOS, not reachable) ·
**missing** (feature does not exist in PlayaOS at all) · **n/a** (waffles-admin does not need it
post-merge).

### Served — reads and the writes that exist

| Waffles surface | PlayaOS endpoint(s) | Notes |
|---|---|---|
| `/admin/members`, `/admin/members/[id]` | `GET /members`, `GET /members/{id}`; `POST /api/embed/v1/admin/members`, `PATCH /api/embed/v1/admin/members/{id}` | Write half on embed → see decision above. Deactivation is the `PATCH` status update — there is no `DELETE` |
| `/admin/accounts` | `GET /accounts`, `POST /accounts/bulk-invite` | |
| `/admin/applications`, `/[id]` | `GET /applications`, `GET /applications/{id}`; transition/notes/tags/scores on embed-admin | Write half on embed |
| `/admin/dues`, `/admin/payments` | `GET /dues`, `GET /payments`, `GET /payments/{id}`, `POST /payments/page`; `POST /api/embed/v1/admin/dues`, `PATCH /api/embed/v1/admin/dues/{id}` | Write half on embed |
| `/admin/shifts` | `GET/POST /shifts`, `PATCH`/`DELETE /shifts/{id}`, publish, unpublish, assign, roster | Fully served on v1 |
| `/admin/shelters` | `GET/POST /shelters`, `GET`/`PATCH /shelters/{id}`, assign | Fully served; `/admin/shelters/map` is presentation over the same data |
| `/admin/bikes` | `GET /admin/bikes/inventory`, `/admin/bikes/types`, `/admin/bikes/rentals`; `GET/POST /bikes`, `PATCH /bikes/{id}`, assign; vendor reads on `/bike-rentals` | Admin inventory/types/current-year rentals now have parity read contracts and client methods. Existing fleet writes cover create/update/assign, but Waffles checkout/return, bike-type management, and booking-link email still need API parity before Supabase shutdown. Vendor reservations and interested-not-reserved remain separate from in-house fleet (PLA-1180, ADR-088) |
| `/admin/member-tags` | `GET/POST /tags`, `PATCH`/`DELETE /tags/{id}`, `GET`/`PUT /members/{id}/tags`; `GET /tags` includes `memberCount`, `GET /tags/assignments` returns camp assignment set for admins | Fully served on v1 |
| `/admin/contacts` | `GET /contacts` | |
| `/admin/documents`, `/[id]` | `GET/POST /documents`, `PATCH`/`DELETE /documents/{id}`, publish | Fully served on v1 |
| `/admin/logistics`, `/unsure-dates` | `GET /logistics/summary`, `/headcount`, `/unsure-dates` | |
| `/admin/headcounts/*` (7 pages) | `GET /logistics/headcount` + `GET /reports/dashboard` | Verify the dietary / t-shirt / build-week cuts are derivable; not separately endpointed |
| `/admin/reports/*` | `GET /reports/dashboard` | Four Waffles report pages vs one v1 rollup — verify shape |
| `/admin/export` | `GET /export/members`, `GET /export/shifts` | |
| `/admin/audit` | `GET /audit/application-logs`, `/email-logs`, `/webhook-logs` | |
| `/admin/bookkeeping/*` | `GET /bookkeeping/summary`, `GET /budget/items` | |
| `/admin/meetings` | `GET /meetings`, `GET /meetings/{id}` | Read-only on v1 |
| `/admin/scholarships` | `GET /scholarships`, `GET /scholarships/{id}` | Read-only on v1 |
| `/admin/tickets` | `GET /tickets/admin` (admin member + `tickets:read`, `vehicle-passes:read`, `members:read`) returns year-scoped ticket/pass fields plus member name/email; `PATCH /tickets/{id}`, `PATCH /vehicle-passes/{id}` | API shape now preserves Waffles `not_needed` and vehicle-pass confirmation. Waffles read/write actions still need facade cutover before Supabase shutdown. |
| `/admin/notifications` | `GET/POST /notifications`, `GET /notifications/{id}` | Recipient filter added in PLA-1195 |
| `/admin/settings/scheduling`, `/admin/calendar`, booking + interview feeds | embed-admin scheduling availability + calendar, booking-tokens; `client.schedule.*` | Waffles' `booking/[slug]` maps onto the token-scoped schedule routes |
| `/member/shifts` | `GET /shifts`; signup + cancel on embed | Cancel works; **signup is reachable only by hand** — `client.members.shifts.signup()` sends `PUT` to a `POST`-only route (PLA-1199) |
| `/member/shelter` (view) | `GET`/`PATCH /members/{id}/shelter` | Social flow is a gap — below |
| `/member/documents` (view) | `GET /members/documents`, `/{id}` | Signing is a gap — below |
| `/member/pay-dues`, `/member/payments` | `GET /dues`, `GET /payments`, `POST /payments/page` | |
| `/member/profile` (view + self-update) | `GET /members/me` (the `{id}` param accepts the literal `me`, PLA-1195); `PUT /api/embed/v1/members/self` | |
| `/member/directory`, `/[id]` | `GET /members`; `GET /api/embed/v1/directory`, `/{memberId}` | |
| `/member/checklist` | `GET /onboarding/checklist`, `GET /onboarding/progress` | Read-only — completion write is a gap |
| `/member/referrals` | `GET /referrals`, `POST /members/referrals` | Fully served on v1 |
| `/member/bike-interest` | `POST /members/bikes/interest`, `GET /members/bikes/status`, `DELETE /members/bikes/{rentalId}` | In-house fleet. Cancel served by PLA-1232. **Semantics differ** (found in PLA-1180): Waffles writes the `member_camp_years` bike-survey fields, v1 inserts an in-house `bike_rentals` row — see the feature freeze |
| `/member/bikes` | `GET /bike-rentals/catalog`, `GET /bike-rentals/waiver`, `POST /bike-rentals/requests`, `GET /bike-rentals/reservations` | DustJunkie, not the in-house fleet. Was **missing** at audit time; served by PLA-1180 (ADR-088). Tenant-flagged per camp; request and reservations need the member token. DustJunkie exposes no cancel |
| `/member/meetings` | `GET /meetings` | `/member/important-dates` is **not** served — `GET /org` returns settings/features/branding, not the date rows; see G13 |
| `/apply` (public) | `POST /api/embed/v1/applications`, `GET /api/embed/v1/commitments` (definitions only — no write), waiver sign | |

### Gaps — the feature exists in PlayaOS, no camp-credentialed surface reaches it

The precise gap is **no surface under the camp key + member token contract** — not the absence of
any HTTP exposure. Several of these rows are already reachable some other way: G1's packing is
published on `/api/public/packing` under public-account auth, and packing, devices, preferences,
documents/sign, shelter invite/join/leave/respond, bike cancel and profile photo all have an
app-local route under `apps/portal/src/app/api/member/*` behind a portal session. waffles-admin
can call none of them with the credentials it will hold, but they are the code to promote rather
than code to write again.

Two caveats on the rest. G8 and G9 are *partly* exposed already, so their titles name only the
uncovered remainder. And "reachability" does not mean every row is a pure route promotion — five
need real work behind the endpoint: **G2** and **G3** have no write implementation to promote at
all (document signing, onboarding completion); **G4**'s `generate-name` has no PlayaOS equivalent
and needs a port-or-drop call; **G11** needs its domain logic extracted to portal-data first; and
**G12**'s realtime channels are placeholders until event sources are wired.

| # | Gap | Evidence | Proposed endpoint(s) |
|---|---|---|---|
| G1 | **Camp-scoped packing** — the largest. Waffles has `/member/packing`, `/member/pack-organizer`, `/admin/packing-list` and 4 API operations across 2 route files (`GET`/`POST /member/packing`, `PATCH`/`DELETE /member/packing/[id]`). | PlayaOS resolves packing at read time (ADR-071, `packing-resolver.ts`) and already exposes it twice, neither reachable from a camp app: `/api/public/packing` — `GET /catalog` is **anonymous**, the account-specific operations (`POST /catalog/vote`, `POST /items`, containers, placements, sources, `GET /mine`, `POST /items/status`) need a public account, and portal `GET/POST/PATCH/DELETE /api/member/packing` under a portal session. The gap is the camp-key + member-token surface, not HTTP exposure | `GET /packing` (resolved list for the acting member), `PUT /packing/items/status` with the slug **in the body** — slugs are `${category}/${name}` (`shelter-setup/rebar-caps-or-tennis-balls`), so they carry a `/` and cannot be one path segment; the portal route keeps them in the body for exactly this reason — `POST`/`PATCH`/`DELETE /packing/personal-items`, admin `GET`/`PUT /packing/camp-items` — **PLA-1197** |
| G2 | **Document signing** — `POST /member/documents/sign`, `GET /member/documents/download-url` | Waiver signing exists on embed (`POST /api/embed/v1/waivers/sign`); camp documents had no equivalent | `POST /members/documents/{id}/sign`, `GET /members/documents/{id}/download-url` — **PLA-1258** (served) |
| G3 | **Onboarding completion write** — the checklist is readable, not tickable | `GET /onboarding/progress` existed; the portal `member/checklist` action (`toggleChecklistItem`) wrote directly — promoted to `@playa-os/db` `upsertOnboardingProgress` | `PUT /onboarding/progress/{itemId}` — **PLA-1259** (served) |
| G4 | **Shelter social flow** — invite / join / leave / respond / generate-name | `apps/portal/src/app/member/shelter/actions.ts` had the member actions; **no `generate-name` equivalent exists** | `POST /shelters/{shelterId}/join`, `POST /shelters/{shelterId}/invites`, `DELETE /shelter-assignments/{assignmentId}`, `PUT /shelter-assignments/{assignmentId}/response` — **PLA-1260** (served). `generate-name` **dropped** (naming nicety, no PlayaOS equivalent) |
| G5 | **Notification read-state + devices** — `PATCH /member/notifications` (mark read), `GET/POST/DELETE /member/devices` (push tokens) | `notificationLog` + push schema exist (`packages/db/src/schema/push.ts`); portal has `GET/POST/DELETE /api/member/devices`. **There is no per-notification read state** — `notification_log` has no read column and the portal derives unread from the profile-level `profiles.notifications_last_seen_at` high-water mark (portal `PATCH /api/member/notifications` is topic subscriptions, not mark-read) | `PUT /notifications/seen` (high-water mark) rather than `PATCH /notifications/{id}` — per-item read state would need a new column, which is a schema call, not an API one; `GET/POST/DELETE /members/devices` |
| G6 | **Member preferences** — `GET/PATCH /member/preferences` | portal has `/member/settings/preferences` | `GET`/`PATCH /members/me/preferences` |
| G7 | **Member profile photo** — `POST`/`DELETE /member/profile/photo`, plus admin photo jobs (5 routes) | portal has `POST`/`DELETE /api/member/profile/photo` plus an `uploadPhoto` server action; both call `uploadFile` directly through `@playa-os/portal-infra/storage/client`, **not** the presigned `/api/storage/upload-url` route | **Not** a server-side upload: `services/api/src/index.ts` sets a global `bodyLimit({ maxSize: 256 * 1024 })`, and the portal route accepts 5 MiB, so a normal photo would be rejected before the handler ran. Either a presigned flow (`POST /members/me/photo/upload-url` → client `PUT` → `POST /members/me/photo` with the key) or an explicit per-route body-limit exemption. The five admin photo jobs are **Resolved** — `/api/v1/photo-exports` (PLA-1217) |
| G8 | **Org settings writes, minus the part `admin/org` covers** — 11 `/admin/settings/*` pages | `PATCH /api/embed/v1/admin/org` covers part | Promote to `PATCH /org`; audit which settings it actually covers |
| G9 | **Email templates, preview and retry state** — the `/admin/email` views that sending and `audit/email-logs` do not cover | Send is already exposed (`POST /announcements/send`, PLA-1203) and `GET /audit/email-logs` carries per-message `status`, `sentAt`, `openedAt`, `clickedAt` (`EmailLogSchema`, `services/api/src/routes/v1/audit.ts`). What remained unexposed was **templates, preview, and the `email_retries` dashboard state** — retry count, next retry, SMTP failure detail | `GET /email/templates`, `POST /email/templates/{id}/preview` (render-only, no send), `GET /email/retries` — **PLA-1265** (served) |
| G10 | **Bike cancel (member)** — `DELETE /member/bikes/[id]` | rentals exist in `packages/db/src/queries/bikes.ts` | `DELETE /members/bikes/{rentalId}` — **served by PLA-1232** |
| G11 | **Meetings / scholarships / tickets / vehicle-passes writes** — Waffles admins edit these; v1 was read-only | Mutations lived in portal Server Actions. **All four extracted/promoted** (`@playa-os/portal-data/{meetings,scholarships}/write`; tickets + vehicle-passes over `upsertCampYear`): `POST`/`DELETE /meetings`, `POST`/`PATCH`/`DELETE /scholarships`, `PATCH /tickets/{id}`, `PATCH /vehicle-passes/{id}` — **PLA-1266** (served) | `POST`/`PATCH` per domain |
| G12 | **Realtime** — `apps/portal` uses Supabase Realtime hooks directly; waffles-admin cannot | `GET /realtime/{channel}` is mounted but is a **placeholder**: only `heartbeat`, `dues.updates`, `members.joined` and `applications.submitted` are registered, and every non-heartbeat channel calls `writePlaceholderChannelStream`, which emits *"event source is not yet wired"* (ADR-008) and then pings | Wire real event sources for the channels Waffles needs (members, shifts, payments, checkins), or accept polling for the cutover |
| G13 | **Important dates** — `/member/important-dates` renders camp date rows | `GET /org` returns settings, features and branding, not the dates | Add the date rows to `GET /org`, or `GET /org/important-dates` |

### Missing — no PlayaOS implementation (Phase 1 features, not API work)

Eight rows at audit time. Seven had nothing behind them at all; the Expo push row is the exception —
it is a missing delivery *slice* over a device API and schema that already exist. DustJunkie bike
rentals (`src/lib/dustjunkie/*`, `/member/bikes`) were a ninth row at audit time; PLA-1180 ported them
to `/api/v1/bike-rentals`, so they now sit under **Served**. Rows are annotated with their later
resolution — Event RSVP (PLA-1270) and member shopping (PLA-1271) are now resolved.

| Feature | Waffles surface | Ticket |
|---|---|---|
| Rideshare | `/member/rideshare` + 7 API routes | PLA-1198 |
| Event RSVP | `POST`/`DELETE /member/events/rsvp` | **Resolved** — `/api/v1/summer-camp/events/{id}/rsvp` (PLA-1270); browsing was never missing, see Partial |
| Member shopping / wanted-items | Waffles `/member/shopping` — members listing and finding gear | **Resolved (parity)** — it is a view over the packing personal layer, served by `/api/v1/packing/personal-items` (PLA-1271); the marketplace is the nearest analogue. **Not** the summer-camp shopping list (`packages/portal-data/src/contracts/summer-camp/shopping.ts`), which is event grocery procurement — produce, meat, dairy — and is a different feature under the same word |
| Expo push **delivery worker** — a missing *slice*, not a missing feature; the device API and push schema exist (see G5) | the send/worker half of `/member/devices` | PLA-1182 |
| SMS phone verification | `src/lib/sms` | PLA-1198 |
| Apple auth webhook | waffles edge function | PLA-1184 |
| Burn-data sync | waffles edge function | PLA-1183 |
| ChatGPT camp-packing MCP — replaces the Camp List row, which PLA-1181 found had nothing to port (Camp List is decommissioned) | `/api/mcp` (`waffles-camp-packing`) over the Waffles OAuth server. PlayaOS `/mcp` now exposes `playaos_camp_packing_list` and `playaos_camp_bins` through per-call `orgSlug` with membership checks (PLA-1209 / ADR-092) | PLA-1209 (done) |

### Partial — implemented in PlayaOS, unreachable from a camp-facing app

These had PlayaOS implementations but no camp-facing published surface at audit time. Most still
need one; **summer camp is now resolved** (events + RSVP on `/api/v1/summer-camp`, PLA-1270).

| Feature | PlayaOS implementation | What is missing |
|---|---|---|
| Summer camp | `packages/portal-data/src/contracts/summer-camp*` — arrival, attendance, costs, dietary, lodging, meals, RSVP, shopping, tasks | **Resolved** — events + RSVP exposed on `/api/v1/summer-camp` (PLA-1270) |
| Gates | `packages/portal-data/src/gates/` (`index.ts`, `bulk.ts`, `route.ts`) and `apps/portal/src/app/api/member/gates/route.ts` | Portal-only route; no `/api/v1` equivalent. Do **not** port a second gating mechanism (PLA-1198) |
| Event browsing | `apps/portal/src/app/member/playa/{page.tsx,actions.ts}`, portal `GET /api/member/playa/events`, and `GET /api/public/playa/events` | Only the RSVP mutation is genuinely missing; browsing needs a camp-credentialed surface, not an implementation (PLA-1198) |
| Pack organizer | `src/app/(dashboard)/dashboard/packing/organizer/` over `packages/db/src/queries/packing-organizer.ts` (personal items, containers, placements, statuses) | The camp-scoped variant and a camp API surface — folds into G1, not a from-scratch feature |
| SheetDB export | `packages/portal-data/src/sheetdb/` — all seven Waffles tabs (`unified-export.ts`, `service.ts`), Vault-backed config (`config.ts`); the legacy 2-tab `syncCamperInfoToSheets` / `syncPurchaseListToSheets` remain in `apps/portal/src/app/admin/export/sheets-actions.ts` | Tab mapping ported (PLA-1187), but no `/api/v1` trigger and the Waffles `org_integrations` row is not seeded (waits on PLA-1170 Phase 3). No published surface for an external app to fire a sync |

### n/a — waffles-admin does not need these over the API

| Surface | Why |
|---|---|
| `webhooks/{givebutter,resend,ses}` | Move to playa-os as server-side endpoints (PLA-1185/1186); waffles-admin stops receiving them |
| `cron/*` (12 routes) | Scheduled on playa-os by pg_cron; each route's counterpart, drop or ticket is in [ADR-089](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md) (PLA-1185) |
| `sanity/*`, `/admin/studio` | Marketing CMS stays in waffles-admin (PLA-1171) |
| `auth/*`, `login`, `oauth/consent` | Delegated to `auth.playaos.app` (ADR-085) |
| `unsubscribe` | Email-provider surface, not app data |

## Cutover additions (2026-10-07, `feat/waffles-cutover-api`)

This section records the operations added for the Waffles backend switch ([ADR-101](../decisions/101-waffles-cutover-compatibility.md)). All of them are on `/api/v1` under the org key, plus `X-PlayaOS-Member-Token` wherever an actor is needed. `@playaos/api-client` 0.55.0 wraps them. These additions do not change the audit counts above; those numbers describe the 2026-09-10 measurement.

| Area | Operations | Auth notes |
|---|---|---|
| Scheduling | `GET`/`POST /admin/scheduling/settings`, `GET /scheduling/feed/{interviewerId}?token=`, `GET /public/booking/{token}`, `GET …/slots`, `POST …/book`, `POST …/cancel` | Requires `applications:read`. The feed token is an opaque UUID in the server-only `profile_calendar_feed_tokens` table, and it is valid only while its holder is an active admin |
| Camp configuration | `GET`/`POST /admin/camp-settings`, `/admin/important-dates`, `/admin/givebutter-catalog`, `/admin/givebutter-widgets` | Admin member |
| Email | `/email/recipients`, `/email/composer-options`, `/email/broadcasts`, `/email/history`, `/email/delivery`, `/email/delivery/retry`, `/email/templates/{id}/cms-preview`, `/email/templates/sync`, `/email/contacts/setup`, `/email/contacts/sync`, `/email/delivery/applications/{applicationId}/release` | Admin member; writes need `emails:write`. Contact sync requires a super admin. Delivery and retry read `email_retries` ([ADR-051 note](../decisions/051-email-retry-resend.md)) |
| Notifications | `POST /notifications/dispatch`, `GET /notifications/history` | |
| Applications | `GET /admin/applications/workflow-options`, `POST /admin/applications/{id}/workflow`, `GET /admin/applications/{id}/activity`, `POST /admin/applications/{id}/messages` | The invitation workflow claims a delivery receipt, sends outside the row lock, and records afterwards |
| Scholarships | `GET /scholarships/stats`, `POST /scholarships/{id}/refresh`, `GET /scholarships/admin-page` | Scholarship writes require the finance role |
| Members (admin) | `POST /members/admin/operation`, `POST /members/admin/import-operation`, `GET /members/admin/{id}/detail`, `GET /members/admin/{id}/history`, `GET /members/admin/export` | Admin member. Year-scoped operations default to the active camp year |
| Members (self) | `GET /members/me/bootstrap`, `GET /members/me/dashboard`, `GET`/`PATCH /members/me/profile`, `/members/me/referrers`, `/members/me/push-preferences`, `PATCH /members/me/onboarding`, `/members/me/bikes`, `/members/me/shelters` | Member token |
| Shelters | `/shelters/payer-requests` (+ `/resolve`), `/shelters/{id}/request-join`, `/shelters/{id}/invite-candidates`, `/shelters/join-requests/*`, `/shelters/member-search`, `POST /admin/shelters/operations` | Pending payer requests have their own table |
| Shifts | `POST /admin/shifts/operations`, `GET /admin/shifts/planner`, `POST /admin/shifts/workflow`, `GET /members/shifts/view`, `GET /members/shifts/mobile`, `POST /members/shifts/actions` | |
| Payments and bookkeeping | `/admin/payments/{operations,unmatched-refunds,member/{id},summary,export,page}`, `POST /admin/bookkeeping/operations`, `POST /admin/bikes/operations` | Admin member |

Still open for this surface:
- `apps/docs/openapi.json` has not been regenerated for these operations (`pnpm export-openapi`, then `--check`).
- The Givebutter catalog-sync and tier-drift jobs are in the services/api registry but no pg_cron migration schedules them.
- D6 (features with no v1 endpoint) is decided by [ADR-103](../decisions/103-waffles-cutover-open-decisions.md): every feature is swapped, linked out to the portal, or hidden; its readiness gates still block the flip.

## What this means for the plan

1. **PLA-1189 is not blocked by domain coverage.** Every admin page it names has a read endpoint.
   Two still need a shape check before a swap can rely on them — the headcount cuts (dietary /
   t-shirt / build-week) off `GET /logistics/headcount`, and the four Waffles report pages against
   the single `GET /reports/dashboard` rollup. Otherwise the blocker per domain is whichever gap
   above touches it.
2. **The credential split is the real facade risk** (PLA-1188). Resolve the ADR-054 question first,
   or the facade hardcodes a surface map that a later route move invalidates.
3. **G1 (packing) is on the critical path** and is the one gap large enough to need its own ticket
   — **PLA-1197**.
4. Four features had no ticket — **rideshare, events/RSVP, SMS verification, shopping**. Resolved:
   rideshare **dropped**, events/RSVP ported to `/api/v1/summer-camp` (PLA-1270), shopping is packing
   parity (PLA-1271). Only SMS verification remains (PLA-1272, provider decision) — **PLA-1198**.
5. The embed surface has **no wiring guard**, and it shows: an unmounted router, a stale SDK
   method, and an SDK method pointed at the wrong verb all survived to this audit — **PLA-1199**.
   The verb mismatch is the one that should worry us most: it is on a member-facing write path,
   and no test in `packages/api-client` would have caught it.

Gaps G2–G13 are specced above but not yet ticketed. Most are small enough to fold into their
domain's PLA-1189 swap, and doing so keeps the endpoint next to the call site that needs it. Three
are not, and the swap has to settle them rather than inherit them: **G11** is the exception to
"small" — meetings and scholarships need their domain logic extracted to portal-data before an
endpoint can be a thin adapter; **G4** leaves `generate-name` as a port-or-drop call, since nothing
in PlayaOS implements it; and **G7** does not spec the five Waffles admin photo jobs, only the
member self-service half.

## Related

- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
- [ADR-086: member token alongside the org key](../decisions/086-api-member-token-alongside-org-key.md)
- [ADR-054: REST is canonical, tRPC frozen](../decisions/054-api-paradigm-rest-canonical-trpc-frozen.md)
- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) — the row-per-route list this audit's domain verdicts feed
- [Waffles ↔ PlayaOS schema and RLS diff](waffles-tenant-schema-diff.md)
