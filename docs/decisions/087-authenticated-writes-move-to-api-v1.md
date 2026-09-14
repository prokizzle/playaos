# 87. The admin surface and authenticated member writes belong on `/api/v1`

**Date:** 2026-09-12

## Status

Accepted — amends the [ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md) surface boundary.
Implementation is tracked separately (see **Decision**, point 6).

## Context

[ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md) says `/api/v1` is canonical for first-party
*and* external consumers, and reserves `/api/embed/v1` for **cross-origin iframe widgets**. The
PLA-1194 coverage audit ([`waffles-api-coverage.md`](../plans/waffles-api-coverage.md)) measured what
is actually deployed, and the boundary does not hold.

`/api/v1` is read-shaped: 61 of its 90 operations are `GET`. The admin writes that look missing are
not missing — they live on `/api/embed/v1/admin/*` behind an **admin Supabase JWT** rather than the
org key: member create and update, dues create and update, org settings update, announcement send,
application transition/notes/tags/scores, Givebutter campaigns, interviewer availability and
calendar, booking tokens.

Nothing about those routes is an iframe widget. They landed on the embed surface for a mechanical
reason: when they were built, **nothing on `/api/v1` could carry a person**. The org key identifies a
camp, not a user, so a route needing "which admin is doing this" had no way to ask. The embed surface
already accepted a Supabase JWT, so the writes went there. [ADR-086](086-api-member-token-alongside-org-key.md)
introduced the member token and PLA-1195 shipped `requireMember()` — the missing piece now exists.

The consumer that forces the question is waffles-admin. Under
[ADR-085](085-waffles-consumes-the-public-api.md) it gets no database connection and calls `/api/v1`
with an org key. It is neither an iframe nor a widget, yet to do its job it would have to hold two
credentials and keep a per-operation map of which surface owns what. That map is what would make
PLA-1188's facade leak: every later route move invalidates it.

The audit counted the real shape — **three base paths under six credential contracts**:

| Surface | Credential |
|---|---|
| `/api/v1` | org key, plus the member token where an operation is member-scoped |
| `/api/embed/v1/admin/*` | admin Supabase JWT |
| `/api/embed/v1/*` | camp key + **required** Supabase JWT (self-update, shift signup/cancel) |
| `/api/embed/v1/*` | camp key + **optional** PlayaOS token (waiver sign) |
| `/api/embed/v1/*` | camp key alone, deliberately anonymous (application submit) |
| `/api/embed/v1/schedule/{token}` | hashed booking token, no camp key |

A facade cannot infer the credential from the base path. It needs a per-operation map, which is the
definition of a leaky abstraction here.

### What the options cost

**(A) Promote the admin surface and the authenticated member writes to `/api/v1`** behind the org
key + ADR-086 member token, with `requireMember(c).role` gating the admin operations. The whole
`/api/embed/v1/admin/*` tree is the bulk; the three authenticated member writes go with it, since
they already require a person's JWT.

**(B) Bless embed-admin as a second first-party seam** and document the rule.

The audit originally scored (A) as "~20 route moves, mostly mechanical — the handlers already exist,
the auth wrapper changes". Review of PLA-1199 (#1948) proved that estimate wrong in two ways, and
both are recorded here so the next person does not inherit the cheap version:

1. **Neither authenticator can be re-pointed.** Two helpers are involved and they are not the same
   function: the admin routes use `authenticateEmbedAdminRequest()` (which additionally gates
   `profile_role ∈ {admin, super_admin}` — the only authorization check on that surface), and the
   member writes use `authenticateEmbedRequest()`. Both run the JWT through
   `supabaseClaimsToOrgContext()`, which returns `missing_org_claims` unless `org_id`, `profile_id`
   *and* `profile_role` are all present (`packages/auth/src/supabase.ts`) — claims that come from the
   Supabase auth hook. ADR-086 instead takes the org from the API key and the identity from the bare
   `sub`. The contracts are not interchangeable, so promoting means replacing both helpers with
   `withApiKeyAndMember()` / `requireMember()`, with the admin role gate re-expressed as
   `requireMember(c).role`.
2. **It is not a server-only change.** The two surfaces carry the person's JWT in *different
   headers*. Embed reads it from `Authorization: Bearer` alongside `X-Camp-Key`; `/api/v1` puts the
   **org key** in `Authorization: Bearer pk_live_*` and the person's JWT in `X-PlayaOS-Member-Token`
   — deliberately separate, per the docstring on `MEMBER_TOKEN_HEADER`, so the org credential and the
   person credential cannot be confused. Every caller has to move the token between headers.

So (A) is a client-visible migration with a compatibility window, not a refactor. That raises its
cost but does not change the answer, because (B)'s cost is permanent and unbounded: it makes ADR-054
false, and every future endpoint inherits the same coin-flip about which surface owns it. A one-time
migration with deprecated aliases is preferable to a standing ambiguity in the contract.

## Decision

**The whole `/api/embed/v1/admin/*` surface and the authenticated member writes belong on
`/api/v1`, under the org key plus the ADR-086 member token, with `requireMember(c).role` gating the
admin operations. `/api/embed/v1` is for cross-origin iframe widgets and the deliberately public
applicant flows — nothing else.**

1. **The entire `/api/embed/v1/admin/*` tree moves, reads included.** It is the admin-console
   surface, not a widget surface, and its reads are as authenticated as its writes — application
   annotations, Givebutter campaign and discount-code lists, interviewer availability, calendar
   status and calendar lists, booking-token lookup. Moving only the writes would leave authenticated
   admin reads behind and the boundary would still need a table to explain.
2. **The three authenticated *member* writes on `/api/embed/v1/*` move with it** —
   `PUT /members/self`, `POST /shifts/signup`, `DELETE /shifts/signups/{signupId}`. They already
   require a person's JWT, so they are the cheaper half of the same change, and leaving them behind
   would keep a second credential contract alive for no reason. The embed paths stay as deprecated
   aliases until waffles-admin is cut over, then are removed.
3. **Every moved route requires the member token**, and the admin ones additionally gate on
   `requireMember(c).role` with a non-admin → 403 test each. The org key alone must never be
   sufficient for an authenticated write. The member writes keep the scoping `requireMember()`
   already gives them — a non-admin acts only on themselves.
4. **Callers migrate the person's JWT** from `Authorization: Bearer` to `X-PlayaOS-Member-Token`, and
   put the org key in `Authorization`. The deprecated aliases exist to make that a staged change
   rather than a flag day.
5. **The deliberately public flows and the widget reads stay where they are.** They are what the
   embed surface is for. Their credential contracts differ per endpoint, so they are listed rather
   than generalised:

   | Endpoint | Credential | Wrapped by |
   |---|---|---|
   | `GET /config` | camp key only (public) | `@playaos/embed-sdk` (`fetchConfig`) |
   | `GET /commitments` | camp key only (public) | `@playaos/api-client` (`client.commitments.list()`) |
   | `GET /directory`, `GET /directory/{memberId}` | camp key + Bearer (`authenticateEmbedSubmissionRequest`) | `@playaos/embed-sdk` |
   | `GET /dues/me` | camp key + Bearer (`authenticateEmbedSubmissionRequest`) | `@playaos/embed-sdk` |
   | waiver sign | camp key + optional PlayaOS token | `@playaos/api-client` |
   | application submit | camp key only, anonymous | `@playaos/api-client` |
   | `/schedule/{token}` | hashed booking token, no camp key | `@playaos/api-client` (`client.schedule.*`) |

   Waiver sign, anonymous application submit and `/schedule/{token}` booking are public by design —
   an applicant has no member token yet, by definition. These are the only writes `/api/embed/v1`
   keeps.

   The target is therefore *one credential pair for every camp-facing operation not in the table
   above* — not one pair for literally everything, and not "every authenticated operation" either.
   Two retained rows (`/directory`, `/dues/me`) **are** authenticated, with different header
   placement than the `/api/v1` pair; they stay because they serve cross-origin iframes, not because
   they are public. An implementer migrating by the rule "authenticated ⇒ move" breaks the widgets.
6. **This ADR records the decision only.** The route moves, per-route 403 tests, `@playaos/api-client`
   wrappers and `pnpm export-openapi` regeneration are tracked as their own ticket. PLA-1188 needs
   the answer, not the completed migration, and bundling a client-visible auth migration into a
   decision ticket is how a 5-point estimate becomes a 13-point one mid-flight.

## Consequences

- **PLA-1188 is unblocked.** The facade can be built against one surface map that is known to be the
  destination, instead of hardcoding a split that is about to change.
- **`@playaos/api-client` gets a breaking change, staged.** Deprecated aliases mean consumers move on
  their own schedule; the alias removal is the breaking release, not the promotion.
- **`/api/embed/v1` shrinks to what ADR-054 always said it was.** After the cut-over it holds iframe
  widgets and the public applicant flows — a rule a reviewer can apply without checking a table. This
  is why the scope is the whole admin tree plus the member writes: leaving either behind keeps an
  authenticated credential contract on the embed surface, and the rule would still need a table.
- **ADR-054 stays true.** This amends its boundary by moving routes to comply with it, rather than
  rewriting the boundary to match where routes happened to land.
- **The embed surface needs its wiring guard kept.** PLA-1199 added
  `services/api/src/routes/embed/__tests__/wiring.test.ts` after an unmounted router, a handler-less
  SDK method and a wrong-verb SDK call all shipped unnoticed. A migration that moves ~20 routes is
  exactly when that class of defect recurs, so the guard must keep passing throughout — and its
  `/api/v1` sibling (`routes/v1/__tests__/wiring.test.ts`) covers the destination.
- **Reversible if wrong.** If the migration proves worse than the split, the deprecated aliases are
  still live during the window, and a superseding ADR can stop it before they are removed.

## Related

- [ADR-054: REST v1 is canonical, tRPC is frozen](054-api-paradigm-rest-canonical-trpc-frozen.md) — amended here
- [ADR-085: Waffles consumes the public API](085-waffles-consumes-the-public-api.md)
- [ADR-086: member token alongside the org key](086-api-member-token-alongside-org-key.md)
- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](089-node-scheduled-jobs-invoked-by-pg-cron.md) — machine-only `/api/internal/*`, outside the surfaces counted here
- [Waffles ↔ PlayaOS API coverage](../plans/waffles-api-coverage.md)
- [Waffles ↔ PlayaOS feature freeze](../plans/waffles-feature-freeze.md)
