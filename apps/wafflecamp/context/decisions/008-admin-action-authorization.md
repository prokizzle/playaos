# Decision: Authorization for Admin Server Actions

## Context

Admin server actions in `src/app/(portal)/admin/**` largely authorize by position rather than by check: the action lives under an admin route, so it is treated as an admin operation. Two upstream gates appear to enforce that and neither does.

`src/proxy.ts` (the Next.js 16 middleware entry point, renamed from `middleware.ts`) delegates to `updateSession()`, which redirects `/admin/*` requests from users without portal access. It gates on **pathname**, and a server action POSTs to whatever route the client currently occupies — so an admin action invoked from a `/member/*` page is evaluated against the `/member` rule. The admin route-group layout also redirects non-admins, but that is render-time page protection that never runs for an action invocation. Next.js states this directly: *"Page-level authentication checks do not automatically extend to Server Actions... the action serves as a separate entry point that must independently confirm the caller's permissions,"* and *"render-time gating is not a security boundary."*

Two further properties make position-based authorization unsafe here regardless of routing behaviour:

- **The portal gate is broader than the admin role.** `profileHasAdminPortalAccess()` admits any profile with `is_developer`, or any non-empty `admin_roles` entry from `["super_admin", "finance", "operations", "membership", "scholarship"]` — including profiles whose `role` is still `member`. A member holding only the `scholarship` scope passes `/admin`. Anything gated solely by position is therefore reachable by every scoped admin, not just by full admins.
- **`createServiceClient()` bypasses RLS.** Where an action uses it, the database offers no second line of defence; the in-action check is the only authorization on the path. Actions using the RLS-scoped `createClient()` still have `is_admin()` policies behind them, which makes a missing guard a defence-in-depth gap rather than an open hole — a materially different severity that the remediation must distinguish.

A live instance was found and fixed in PR #579: `updateProfileRole` accepted a caller-supplied `profileId` and `role` and wrote them to `profiles.role` behind a check that only asked whether *a* user was logged in. A scoped admin — or, given the routing behaviour above, any authenticated member — could grant themselves `super_admin`. Sibling actions in the same file allowed deleting any account, rewriting any member's emergency and medical fields, and reading the entire member directory with no authentication check at all.

That fix covered one file. The remaining admin surface has the same shape.

## Decision

Authorization for an admin server action is the action's own responsibility, asserted before any query — including read-only ones.

1. **Every exported action under `src/app/(portal)/admin/**` reaches an explicit guard.** Position, route group, and layout confer nothing.
2. **Three tiers, using the helpers already in the codebase.** No new authorization primitives.
   - `requireAdminProfile` — baseline; `role` in `admin | super_admin`
   - `hasAdminRole("finance")` — money paths
   - `isSuperAdmin(...)` — role granting, contracts and legal config, global settings
3. **Reads are gated with mutations.** The member directory and per-profile lookups are the first thing an attacker wants; a read-only action holding PII is not lower risk.
4. **Role-granting requires super admin.** Granting an admin-conferring role mints a peer with equal powers, so it is an escalation primitive regardless of who performs it.
5. **Remediation is sequenced by severity, not by file order.** Service-client actions with no gate first; RLS-scoped actions with `is_admin()` behind them last.
6. **A CI check enforces coverage,** so the guarantee is structural rather than remembered. Detection must resolve helper calls transitively — 13 files wrap the guard in a local helper under 13 different names, and one-level or regex-based detection produces false results in both directions.

## Rationale

Pushing authorization into the action is what the framework requires, and it is the only layer that sees both the caller and the target. Reusing the existing three-tier helpers keeps this a remediation rather than a redesign, and keeps the diff reviewable at the scale involved. Distinguishing service-client from RLS-scoped actions lets the work be sequenced by real exposure instead of treating 200 actions as uniformly urgent.

The CI check exists because this gap reached most of the admin surface one forgotten line at a time. A convention that depends on memory has already been shown not to hold here.

## Alternatives Considered

- **Fix the proxy to gate server actions.** Rejected: the proxy cannot reliably identify the target action from a POST whose path the caller chooses, and Next.js explicitly declines to treat routing as a security boundary. It would also not address scoped admins passing the portal gate.
- **Tighten RLS and drop `createServiceClient()`.** Attractive in principle — the database would enforce authorization for every caller. Rejected as the primary mechanism because several admin operations legitimately need to bypass RLS (cross-user reads, `auth.admin` calls, bulk imports), and reworking policies for ~200 actions is a larger and riskier change than adding guards. Worth revisiting per-action where the service client is not actually required.
- **A `withAdminAuth` wrapper migrating all admin actions.** Strongest end state, since the guard becomes structural rather than a line to forget. Deferred: it converts a security fix into a refactor touching every admin file, and the CI check delivers most of the recurrence protection at a fraction of the risk. Reconsider once the backlog is closed.
- **Granular per-domain roles for every action.** Rejected for now: it needs a per-action judgement about which scope owns it, and several domains have no matching role today. The three-tier split covers the actual exposure.

## Outcomes

- PR #579 — `admin/members/actions.ts`, 11 actions gated, `updateProfileRole` restricted to super admin for admin-conferring targets. 403 files / 6436 tests pass.
- Remaining backlog and per-action tier assignments: see the implementation spec under `docs/superpowers/specs/`.
- No audit trail exists for role changes (`profile_edit_logs` covers only `updateProfileFull`), so prior misuse cannot be checked retroactively. Adding one is out of scope here and worth its own decision.

## Related

- [Decision: Auth & Access](002-auth-access.md) — establishes Supabase Auth, JWT role gating in `src/lib/supabase/middleware.ts`, and RLS as the data-scoping mechanism. This decision narrows that: route gating there is for navigation, not for server actions.
- [Decision: Tech Stack](001-tech-stack.md) — `createServiceClient()` as the admin/server bypass.
- [Project Intent](../intent/project-intent.md)

## Status

- **Created**: 2026-08-07 (Phase: Build)
- **Approved**: 2026-08-07 — Phase 1 remediation unblocked
- **Status**: Accepted (2026-08-07)
