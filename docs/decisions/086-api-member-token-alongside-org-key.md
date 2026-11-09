# ADR-086: Member-scoped API calls carry the member's JWT alongside the org key

**Status**: Accepted
**Date**: 2026-09-10
**Context**: PLA-1193, extending [ADR-085](085-waffles-consumes-the-public-api.md). waffles-admin calls `/api/v1` with a server-side org API key, and its users sign in through `auth.playaos.app`. An org key acts as *the camp*, not as a person, so on its own the API cannot scope a response to whoever is signed in. Something has to carry the person, and where that check lives decides whether a mistake leaks one member's data to another.

## Decision

A member-scoped call to `/api/v1` presents **two credentials**:

- `Authorization: Bearer pk_live_*` — the org API key. Names the org.
- `X-PlayaOS-Member-Token: <Supabase session JWT>` — the acting member's own token. Names the person.

The API verifies the JWT, takes `sub` from it, takes `orgId` from the validated key, and resolves the profile by **`(orgId, supabaseUserId)`** — the same resolution the portal's `requireOrgContext()` performs. The result is a `MemberContext` (`profileId`, `supabaseUserId`, `role`, `status`, `email`) that handlers obtain through **`requireMember(c)`**, which throws 401 when no member token was presented.

Implemented as `services/api/src/middleware/member-auth.ts`, composed by `withApiKeyAndMember()`, backed by `getMemberProfileForSupabaseUser()` in `@playa-os/db`. Additive: the existing 32 routers and `withApiKey()` are untouched; member-facing routes migrate to `requireMember` per domain.

Fail-closed rules, in order:

1. No header → no member context. `requireMember` is what turns "absent" into 401 on member-scoped endpoints; org-level endpoints are unaffected.
2. Header present but the JWT does not verify → **401**. A presented-but-bad token never degrades to an org-level call.
3. JWT verifies but the user has no profile in the key's org → **403**.
4. No unverified-decode fallback in any environment.

The org key alone remains correct for machine paths — cron, webhooks, admin batch jobs — where there is no acting person.

## Rationale (or "Why X over Y")

**Identity is a credential the user holds, not an id the caller asserts.** The alternative that keeps a single credential — waffles-admin sends the member's id in a header and the API scopes to it — makes the person waffles-admin's *word*. A bug there and the API faithfully scopes to the wrong member. With the JWT, waffles-admin can only forward the token it was given; it cannot be someone else by mistake.

**A login-session JWT cannot carry the org, so the org must come from the key.** This is the finding that shaped the design. `supabaseClaimsToOrgContext()` requires `org_id`, `profile_id` and `profile_role`, and the custom access-token hook only injects those for OAuth-client tokens:

```sql
-- Direct platform/login tokens have no client_id.
IF oauth_client_id IS NULL THEN
  RETURN event;
```

A browser session carries `sub` and nothing tenant-scoped — structurally so, since one user can hold a profile in several camps. Any design that reads the org off the member's token is reading a claim nobody sends. Joining `(orgId from key, sub from token)` is the only shape that works with the tokens that exist.

**The middleware that looked like the answer would have rejected every real user.** `services/api/src/middleware/auth.ts` exports `authMiddleware()`, which verifies a Supabase JWT and yields exactly the member fields wanted. It is wired nowhere, and because it calls `supabaseClaimsToOrgContext()` it 401s a session token with `missing_org_claims`. It now carries a comment saying so. Wiring it would have been the tempting, wrong fix.

**The insecure call must not be the shorter one.** Under "waffles-admin enforces", the v1 filters that exist are optional — `GET /dues` returns every member's dues, `GET /dues?userId=…` returns one — so forgetting the filter *succeeds* with the whole camp, and nothing downstream can tell. `requireMember` inverts that: a member-scoped handler cannot run without a resolved member, so the omission fails rather than over-fetches. Same lesson as [ADR-061](061-rls-for-browser-sessions-must-key-on-sub.md) — a check keyed on something nobody sends is indistinguishable from a working one.

**One enforcement point.** Scoping moves from "something every waffles-admin call site remembers, forever" to one middleware and one accessor, tested once.

### Rejected

- **waffles-admin enforces per-member rules over the bare org key.** Fails open; correct call longer than incorrect call; RLS cannot help because the request carries org credentials. Viable only with a client wrapper that makes the unscoped call unwritable, which is this decision's enforcement moved to the wrong side of the network.
- **Wire the existing `authMiddleware` as-is.** Rejects session tokens (`missing_org_claims`). See above.
- **Org key plus an asserted member-id header.** Fails closed on the filter but not on identity: the member is whoever waffles-admin says. Strictly weaker than forwarding the user's own token for the same header cost.
- **Replace the org key with the member JWT for all calls.** Loses the org for multi-org users (the token cannot name it) and leaves machine paths with no credential.

## Consequences

### Good

- Fails closed at the API, with the identity check cryptographic rather than trust-based.
- The org key's blast radius shrinks toward machine paths; member-facing reads no longer *depend* on it alone.
- Needs no change to token claims, the auth hook, or Supabase configuration — works with the tokens that exist today.
- `requireMember` gives handlers the resolved `profileId` to filter with, so the existing optional `userId`-style filters become mandatory by construction on member-scoped routes.

### Bad / Risks

- **Two credentials per member-scoped call.** waffles-admin must hold the org key server-side *and* have the user's JWT. That is a requirement on the auth redirect (PLA-1178): the login flow has to hand waffles-admin a session it can read server-side, not only a browser-side one. If the Waffles host is outside `.{NEXT_PUBLIC_BASE_DOMAIN}`, the shared cookie does not reach it and the token has to be conveyed explicitly.
- **Every member-facing route must migrate to `requireMember`.** The middleware is additive; routes that keep `withApiKey()` and an optional filter are exactly as exposed as before. Tracked as its own ticket; PLA-1189 swaps domains onto it as they move.
- **`GET /notifications` has no recipient filter at all** (PLA-1194), so even with a resolved member there is nothing to scope by on that endpoint until it gains one.
- **No dev fallback.** Local API development against member-scoped endpoints needs the Supabase JWT config set; `auth.ts`'s decode-without-verifying convenience is deliberately not replicated for a scoping credential.
- ~~Endpoints still take explicit ids (`/members/{id}`); a `me` alias that reads `requireMember(c).profileId` is optional sugar, not required for correctness.~~ Shipped in PLA-1195 (see Outcomes): `me` and an omitted `memberId` both resolve to the acting member.

## Outcomes

**2026-09-10 — routes migrated (PLA-1195).** The "Every member-facing route must migrate" risk above is closed. The rule applied, per endpoint: *does it return or act on one member's private record, and could a member-facing app call it?* If yes, it is member-scoped; if it is an admin or camp-wide surface, it stays on the org key alone so machine paths keep working.

Member-scoped (`withApiKeyAndMember()` + `scopeToMember` / `canAccessMemberRow`; **401** with an org key alone):

| Domain | Endpoints |
|---|---|
| Members | `GET /members/{id}` (the full profile carries phone + emergency contact; `GET /members` directory summary stays org-level) |
| Applications | `GET /applications`, `GET /applications/{id}` |
| Dues | `GET /dues` |
| Payments | `GET /payments`, `GET /payments/{id}`, `POST /payments/page` |
| Tickets / vehicle passes / scholarships | list + get |
| Onboarding | `GET /onboarding/progress` (`/checklist` stays org-level) |
| Check-ins | list, `POST /checkins`, `POST /checkins/{id}/checkout` |
| Shelters | `POST /shelters/{id}/assign`, `GET`/`PATCH /members/{memberId}/shelter` (shelter CRUD stays org-level) |
| Bikes | `POST /members/bikes/interest`, `GET /members/bikes/status` (fleet CRUD stays org-level). `POST /bikes/{id}/assign` is admin-only on both the annual and event paths since playa-0i3qp.11.65 (2026-11-09): an assign skips the waiver and deposit, so a non-admin is 403 and takes a bike through `POST /members/me/bikes` |
| Tags | `GET /members/{memberId}/tags` (tag CRUD and `PUT /members/{memberId}/tags` are admin labelling, org-level) |
| Shifts | `POST /shifts/{id}/assign` (schedule + shift CRUD stay org-level). A non-admin caller runs the portal's guarded self-signup path, never the force-assign helper — the row is a regular signup |
| Referrals | all three |
| Notifications | `GET /notifications` (new `recipientId` filter), `GET /notifications/{id}` (`POST` stays org-level) |

Single-member endpoints (`/members/{id}`, the `/members/{memberId}/…` routes, `POST /payments/page`, the assign / interest / check-in / referral bodies) resolve their target through `resolveMemberTarget`: the id `me` is the acting member for any role, a non-admin may omit the id (it defaults to them), and an admin who omits it gets 400 — so a member-facing app never has to learn its user's profile id out of band. `GET /members/me` is the "who am I" call.

Scoping semantics, from `scopeToMember(c, requested)`: an `admin`/`super_admin` member's `requested` id is honoured as given, `undefined` meaning the whole camp; anyone else always gets their own `profileId`, and naming someone else is **403**. For get-by-row-id endpoints `canAccessMemberRow` returns **404** on a foreign row so ids are not an oracle. Every org-level router carries a one-line note saying why it stays on `withApiKey()`.

**Breaking change on `/api/v1`.** The endpoints above no longer answer an org key alone. Measured before shipping: 3 active keys in one org, last used 2026-08-10, no external consumer — so this shipped without a deprecation window. `@playaos/api-client` 0.13.0 adds `memberToken` / `client.withMember(token)`; org-level calls are unaffected.

## Related

- [ADR-085: waffles-admin consumes the public API](085-waffles-consumes-the-public-api.md)
- [ADR-013: Drizzle RLS enforcement](013-drizzle-rls-enforcement.md)
- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
