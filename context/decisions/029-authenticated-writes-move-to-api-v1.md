# Decision: The admin surface moves to `/api/v1`; the embed surface is iframes and public flows only

## Context

[Decision 010](010-api-paradigm.md) made `/api/v1` canonical for first-party and external
consumers, reserving `/api/embed/v1` for cross-origin iframe widgets. The PLA-1194 coverage audit
measured what is deployed and found the boundary does not hold: the admin writes are on
`/api/embed/v1/admin/*` behind an admin Supabase JWT, not on `/api/v1`.

They landed there for a mechanical reason. When they were built, nothing on `/api/v1` could carry a
person — the org key names a camp, so a route needing "which admin is doing this" had nowhere to ask.
The embed surface already accepted a Supabase JWT. [Decision 028](028-api-member-token-alongside-org-key.md)
supplied the missing piece.

waffles-admin is what forces the question: it is neither an iframe nor a widget, yet it would have to
hold two credentials and keep a per-operation map of which surface owns what. The audit counted three
base paths under six credential contracts — a facade cannot infer the credential from the path.

## Decision

The whole `/api/embed/v1/admin/*` tree moves to `/api/v1` under the org key plus the member token,
with `requireMember(c).role` gating it — **reads included**. It is the admin-console surface, not a
widget surface, and its reads (application annotations, Givebutter lists, interviewer availability,
calendar status, booking-token lookup) are as authenticated as its writes.

The three authenticated member writes on `/api/embed/v1/*` move with it: `PUT /members/self`,
`POST /shifts/signup`, `DELETE /shifts/signups/{signupId}`. They already require a person's JWT, and
leaving them behind would keep a second credential contract alive for no reason.

The embed paths remain as deprecated aliases until waffles-admin cuts over. `/api/embed/v1` keeps
cross-origin iframe widget reads (`/config`, `/directory`, `/dues/me`, `/commitments`) and the
deliberately public applicant flows.

The cost is higher than the audit first scored it, and the ADR records why: neither embed
authenticator can be re-pointed — `authenticateEmbedAdminRequest()` and `authenticateEmbedRequest()`
both require `org_id`/`profile_id`/`profile_role` claims that the member-token path does not use —
and the two surfaces carry the person's JWT in different headers, so every caller has to move it. That makes this a client-visible migration with a compatibility window rather than a
refactor. It does not change the answer — the alternative, blessing embed-admin as a second
first-party seam, trades a one-time migration for a permanent ambiguity in the contract.

The target is **one credential pair for every camp-facing operation that is not a widget or a public
flow** — not "every authenticated operation", which is the tempting shorthand and the wrong rule.

What embed keeps, by credential rather than by category: `GET /config` and `GET /commitments` take a
camp key only and are public; `GET /directory`, `GET /directory/{memberId}` and `GET /dues/me` take a
camp key **plus a Bearer token**, so they are authenticated yet stay, because they serve cross-origin
iframes; waiver sign takes an optional PlayaOS token; application submit is anonymous; and
`/schedule/{token}` uses a hashed booking token. An implementer migrating by "authenticated ⇒ move"
would break the directory and dues widgets.

See [ADR-087](../../docs/decisions/087-authenticated-writes-move-to-api-v1.md).

## Outcomes

- **2026-09-12 (PLA-1196):** decision recorded. The migration itself — route moves, per-route
  non-admin 403 tests, `@playaos/api-client` wrappers, OpenAPI regeneration — is tracked separately
  so PLA-1188 can start against a known destination without waiting on a client-visible auth change.

## Related

- [Decision: API Paradigm](010-api-paradigm.md) — boundary amended here
- [Decision: Waffles Consumes the Public API](027-waffles-consumes-the-public-api.md)
- [Decision: Member Token Alongside Org Key](028-api-member-token-alongside-org-key.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [ADR-087](../../docs/decisions/087-authenticated-writes-move-to-api-v1.md)

## Status
- **Created**: 2026-09-12 (Phase: Intent)
- **Status**: Accepted
