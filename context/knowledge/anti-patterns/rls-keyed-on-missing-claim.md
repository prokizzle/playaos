# Anti-Pattern: RLS Keyed on Missing Claim

## Description

Writing a Postgres RLS policy that filters on `current_org_id()` (or any JWT claim) that browser
session tokens never carry. The policy looks like org-wide visibility but matches nothing for
Realtime and any other path that uses the session token.

## Why It Breaks

Portal session tokens deliberately omit `org_id` — a user can belong to multiple camps, and org
is resolved from the host (ADR-020, ADR-024). Policies keyed only on `current_org_id()` become
deny-all for browser Realtime while `dbAdmin` and `dbRls` paths still appear to work.

## Wrong Shape

```sql
-- Looks tenant-safe; is deny-all for session tokens without org_id
CREATE POLICY "…" ON public.shift_signups
  FOR SELECT USING (org_id = public.current_org_id());
```

## Fix

Key browser-reachable SELECT policies on membership via `sub` / `current_supabase_user_id()`,
or another claim the session actually includes. Keep application-level `org_id` filters. Verify
with `pnpm test:rls` when changing policies.

## Related

- [Decision: Browser-Reachable RLS Keys on sub](../../decisions/015-browser-session-rls.md)
- [Decision: Multi-Tenancy Model](../../decisions/003-multi-tenancy-model.md)
- [Pattern: Realtime Updates](../patterns/realtime-updates.md)
- [Pattern: RLS Dual Client](../patterns/rls-dual-client.md)
- ADR: [061](../../../docs/decisions/061-rls-for-browser-sessions-must-key-on-sub.md)

## Status
- **Created**: 2026-08-04
- **Status**: Active
- **Note**: Drawn from PLA-977/978 (Realtime silently empty)
