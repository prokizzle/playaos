# 077 — Authorization for admin server actions

**Status:** Accepted
**Date:** 2026-08-12
**Linear:** [PLA-1070](https://linear.app/feelingmindful/issue/PLA-1070)

## Context

Admin server actions under `apps/portal/src/app/admin/**` often authorize by
*position*: the file lives under an admin route, so the operation is treated as
admin-only. That is not a security boundary.

Next.js is explicit that page-level checks do not extend to Server Actions — an
action is a separate entry point and must confirm the caller's permissions
itself. Render-time gating (layouts) is not a security boundary for actions.

Three layers look like they cover admin actions in PlayaOS. None does alone:

| Layer | Why it does not cover Server Actions |
|---|---|
| [`apps/portal/src/middleware.ts`](../../apps/portal/src/middleware.ts) | Session + org host resolution. Does not identify or authorize the target action. |
| [`apps/portal/src/app/admin/layout.tsx`](../../apps/portal/src/app/admin/layout.tsx) | Calls `requireAdminContext()` at **render** time. Never runs for an action POST. |
| RLS | Bypassed wherever the action uses `dbAdmin` (the common admin write path). |

A fourth property holds regardless of routing: **`requireAdminContext` is
broader than full admin.** It admits `role` in `admin | super_admin`, **or**
any non-empty `adminRoles`, **or** `isDeveloper` — including profiles whose
`role` is still `member`. Anything gated only by "they can open `/admin`" is
reachable by every scoped admin.

A live privilege-escalation instance on member actions was fixed as PLA-1057
(`requireFullAdminContext` + super-admin for grant/demote). That covered one
file. The remaining admin surface has the same shape: many exports call only
`requireOrgContext()` (any authenticated org member) or have no in-body guard
while writing through `dbAdmin`.

## Decision

Authorization for an admin server action is the **action's own responsibility**,
asserted **before any query** — including read-only ones.

1. **Every exported action under `apps/portal/src/app/admin/**` reaches an
   explicit guard.** Position, route group, and layout confer nothing.
2. **Three tiers, using helpers already in `@playa-os/portal-auth`.** No new
   authorization primitives required for remediation.
   - `requireAdminContext` — baseline portal admin (full admin **or** scoped
     `adminRoles` / `isDeveloper`)
   - `hasAdminRole("finance" | …)` — money / domain paths where nav already tiers
   - `requireFullAdminContext` (PLA-1057) — `role` in `admin | super_admin`;
     role-granting / demotion of admin-conferring roles requires super admin
3. **Reads are gated with mutations** when they return PII (member directory,
   applications list, payment summaries).
4. **Remediation is sequenced by severity**, not file order: `dbAdmin` +
   org-only / ungated first; already-`requireAdminContext` last.
5. **A CI / static check will enforce coverage** so the guarantee is structural.
   Detection must resolve guards transitively (local helpers under many names).
   Implementation of that check is a follow-up; acceptance criteria live in the
   remediation spec.

## Rationale

Pushing authorization into the action is what the framework requires, and it is
the only layer that sees both the caller and the target. Reusing the existing
three-tier helpers keeps this a remediation rather than a redesign. Distinguishing
`requireOrgContext`-only and ungated `dbAdmin` actions from already-guarded ones
lets work be sequenced by real exposure.

## Alternatives considered

- **Fix middleware to gate server actions.** Rejected: the proxy cannot reliably
  identify the target action from a POST whose path the caller chooses, and
  Next.js declines to treat routing as a security boundary. It would also not
  address scoped admins passing the portal gate.
- **Tighten RLS and drop `dbAdmin`.** Attractive in principle; rejected as the
  primary mechanism because many admin operations legitimately need privileged
  clients (cross-user reads, Auth Admin API, bulk imports). Worth revisiting
  per-action where `dbAdmin` is not required.
- **A `withAdminAuth` wrapper migrating every admin action.** Strongest end
  state; deferred until the backlog is closed — CI coverage delivers most
  recurrence protection at lower risk.
- **Granular per-domain roles for every action.** Rejected for now: needs
  per-action ownership judgements and several domains have no matching role.

## Outcomes

- PLA-1057 — member privilege mutations gated; `requireFullAdminContext` introduced.
- Remaining backlog and phase plan:
  [`docs/superpowers/specs/2026-08-12-admin-action-authorization-design.md`](../superpowers/specs/2026-08-12-admin-action-authorization-design.md)
- Role-change audit trail is out of scope here (own follow-up).

## Related

- [ADR-013 Drizzle RLS](013-drizzle-rls-enforcement.md)
- [ADR-017 portal-auth package](017-portal-auth-workspace-package.md)
- Context: [020-admin-server-action-authorization](../../context/decisions/020-admin-server-action-authorization.md)
- Pattern: [Server Action Authorization](../../context/knowledge/patterns/server-action-authorization.md)
