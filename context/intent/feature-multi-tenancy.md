# Feature: Multi-Tenancy and Org Context

## What

One PlayaOS deployment serves many independent camps. Each camp gets its own branded space with
its own members, settings, content, and data, reachable at its own web address.

A person can belong to more than one camp, and their experience of each camp is separate — being an
administrator of one camp grants nothing in another.

A camp can also have outside integrations, such as a bike-rental vendor it works with, switched on
for itself alone. The switch and the camp's identity at that vendor both belong to the camp:

- A camp without the switch is refused. It never falls back to another camp's setup.
- Turning one integration on never changes which provider handles anything else for the camp,
  such as its email.

## Why

Camps are independent organizations that happen to share software. A camp's roster, finances, and
member data are private to that camp, and leadership expects that boundary to be absolute.

Running one system per camp would not be viable to operate or afford, so the isolation has to hold
inside a shared deployment rather than around it. The same reuse applies to branding: a camp's look
is a token-level appearance pack over the shared kit, not a separate build. Waffles — a first-party
tenant that keeps its own app (ADR-084/085) — wears the `waffles` pack shipped in
`@playaos/ui-kit` (PLA-1190).

## Acceptance Criteria

- [ ] Each camp is reachable at its own address and shows only its own data
- [ ] A member of one camp cannot see another camp's members, finances, or content
- [ ] A person can hold separate memberships in multiple camps without them interacting
- [ ] Camp administrators can only administer camps they belong to
- [x] An outside integration is off for a camp until it is switched on for that camp, and no shared default identity exists for another camp to inherit (PLA-1180)
- [x] Switching vendor bike rentals on for a camp does not change which provider sends that camp's email (PLA-1180). Other integrations get the same guarantee only by writing a non-email category by hand; the schema does not enforce it
- [x] A camp can attach its own domain; after DNS verification that host resolves to the camp and may be allowlisted for absolute auth redirects (session cookies remain on the base domain) (PLA-1221 / ADR-090)
- [x] Only PlayaOS platform staff can create a camp. Server actions refuse everyone else, the create page 404s for them, and every sign-up call to action points to "request a camp" (email) instead. Joining an existing camp (member sign-up, applications, invites) is unchanged (ADR-135)
- [x] A camp cannot be named, or renamed to, anything that reads as "PlayaOS", including spaced and common lookalike spellings, because the sign-in approval screen shows the camp name. One rule covers camp creation, platform settings and both API routes that update a camp

- [x] Waffles migration previews identify missing suppression and personal packing preservation separately from intentional exclusions; unknown source counts remain unresolved. Partial rehearsals do not establish production readiness.

## Privileged operations

- Browser callers cannot transfer other accounts' identities, read unrestricted authentication metadata or invoke internal jobs.
- Authorized members retain the access checks needed for ordinary camp workflows.

## Cutover acceptance

- Existing camp workflows retain their authorization, annual state, notifications, editable contracts, and signed records when their backend changes.
- A failed request cannot silently write to a different backend.
- Production migration requires source-data reconciliation and operational acceptance; code readiness alone is insufficient.

## Account lifecycle

The auth app offers verified, explicitly confirmed global deletion across camps. Personal data and
login access are removed; financial attribution, signed agreements and historical camp records remain
on anonymized detached profiles. Owners and sole usable administrators must transfer responsibility;
pending cleanup rejects stale sessions and remains retryable outside the camp portal. See
[decision 045](../decisions/045-global-account-deletion.md) and [ADR-104](../../docs/decisions/104-global-self-service-account-deletion.md).

## Related

- [Decision: Consistent member-name search](../decisions/063-consistent-member-name-search.md)
- [Planned event operations](feature-event-operations.md) — approved target; existing annual behavior remains until migration and cutover

- [Anti-pattern: Unhandled driver type discovery](../knowledge/anti-patterns/unhandled-driver-type-discovery.md)
- [Anti-pattern: Waiting on the database without a limit](../knowledge/anti-patterns/unbounded-database-wait.md)

- [Anti-pattern: PUBLIC-only function revocation](../knowledge/anti-patterns/public-only-function-revocation.md)
- [Decision: Privileged function browser grants](../decisions/048-security-definer-browser-grants.md)

- [Decision: Waffles cutover compatibility](../decisions/042-waffles-cutover-compatibility.md)

- [Project Intent](project-intent.md)
- [Decision: Multi-Tenancy Model](../decisions/003-multi-tenancy-model.md)
- [Decision: Browser-Reachable RLS Keys on sub](../decisions/015-browser-session-rls.md)
- [Decision: RLS is Audited from a Database Snapshot](../decisions/024-rls-snapshot-audit.md)
- [Decision: Waffles Consumes the Public API](../decisions/027-waffles-consumes-the-public-api.md)
- [Decision: Per-Camp Integration Config Without Credentials](../decisions/030-per-org-integration-config-without-credentials.md)
- [Decision: Verified Custom Domain Allowlist](../decisions/031-verified-custom-domain-vercel-allowlist.md)
- [Decision: Camps are provisioned by platform staff only](../decisions/071-staff-only-org-provisioning.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Pattern: UI Kit Three-Tier](../knowledge/patterns/ui-kit-three-tier.md)
- [Pattern: Org Integration Tenant Flag](../knowledge/patterns/org-integration-tenant-flag.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-Pattern: Unscoped Tenant Query](../knowledge/anti-patterns/unscoped-tenant-query.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
