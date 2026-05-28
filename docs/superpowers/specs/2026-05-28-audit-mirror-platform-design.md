# Audit mirror at the platform level — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Slice D of the org-settings migration. Add a **read-only org-security audit view** at the platform (`/orgs/[orgId]/audit`), mirroring the portal's operational audit. The portal `/admin/audit` stays. (Sign-in options, originally bundled with "Security & Audit", were folded into Spec A.)

## Background

The portal `/admin/audit` renders an `AuditTimeline` (from `@playa-os/portal-ui/admin/audit-timeline`) showing webhook + email activity — it draws on `webhookLogs` + `emailLogs` (the only two sources `AuditTimeline` accepts today), all org-scoped. This is **operational** activity review (camp admins reviewing day-to-day events in context), so it stays in the portal. But the same data is useful as an **org-security** view for super_admins at the platform, so we mirror it (read-only) rather than move it.

## Decisions (from brainstorming)

1. **Mirror, not move:** portal keeps its operational audit; platform gets a read-only org-security audit view of the same data.
2. **Read-only:** no audit mutations anywhere.
3. **Authz:** super_admin of the target org (platform); the portal keeps its existing admin gate.

## Approach

Add an `audit.list` read procedure (tRPC) that aggregates the org's audit sources, and a platform `/orgs/[orgId]/audit` page that renders the shared `AuditTimeline` with platform-loaded data. Leave the portal audit untouched.

## Components

### API — `audit.list` (new, read-only)
- Input `{ orgId, filters?, cursor? }`; returns the org's `emailLogs` + `webhookLogs` (matching `AuditTimeline`'s accepted props today), paginated, ordered by recency. Adding `application_audit_logs` would require extending the shared component — out of scope here.
- Takes the target `orgId` + verifies the caller is a **super_admin of that org** (`ForbiddenError` otherwise).

### Platform UI — `/orgs/[orgId]/audit`
- Renders the shared `AuditTimeline` with data from `audit.list`. Read-only. Filters (event type / date) as the component already supports.

### Portal — unchanged
- `/admin/audit` keeps its existing server-side load + admin gate (operational view).

### Shared component
- `AuditTimeline` currently lives in `@playa-os/portal-ui`. **Risk/flag:** if the platform app cannot cleanly import `@playa-os/portal-ui` (it's portal-oriented), promote `AuditTimeline` to a shared UI package (or the kit) so both apps render it identically. Confirm during planning; prefer promotion over duplication.

## Data model

No schema change — the audit sources (`webhook_logs`, `email_logs`) already exist.

## Error handling

`ForbiddenError` when the caller is not a super_admin of the target org. Empty sources render an empty timeline (no error).

## Testing

- **API:** `audit.list` aggregates + paginates the right sources, org-scoped, super_admin-gated.
- **Platform UI:** renders `AuditTimeline` with loaded data; read-only (no mutation affordances).

## Out of scope

- Changing or moving the portal audit (operational view stays).
- New audit event types or audit mutations.
- Any audit retention/export features.

## Constraints respected

- super_admin-of-target-org authz consistent with the other migration slices.
- Read-only — no new write paths.
- Prefer promoting the shared `AuditTimeline` over duplicating it across apps.
