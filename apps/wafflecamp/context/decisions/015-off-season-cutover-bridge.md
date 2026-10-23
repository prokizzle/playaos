# Decision: Off-season cutover bridge and local dashboard

## Context
The owner requested an off-season mobile maintenance gate before switching the shared web/API
host. The staged admin dashboard currently links out to the PlayaOS portal instead of retaining
the Waffles frontend. The canonical API already supplies the admin dashboard rollup.

## Decision
Keep the PlayaOS-backed admin dashboard on the Waffles host, using member-bound SDK requests
and the existing admin-portal permission check. Resolve its year from the org configuration and
use the camp's Pacific date cutoff. Display supported rollup metrics and local drill-down links;
report failed reads visibly instead of replacing them with zero. Legacy dashboard behavior stays
unchanged. This supersedes the admin-dashboard link-out disposition only.

Add `MOBILE_MAINTENANCE_MODE=true` as an independent gate for member/admin API requests carrying Authorization. Return
uncached 503 responses with `MOBILE_MAINTENANCE` and Retry-After before any domain/auth work.
When disabled, preserve route-owned bearer authentication. Do not gate cron/webhook routes.

The native app has a separate, runtime-compatible JS maintenance gate that prevents startup of
camp routes and offline replay. API gating cannot stop old clients' direct Supabase writes; device
acceptance, outstanding-edit reconciliation and legacy dependency inventory remain prerequisites.
Production maintenance activation and backend switching are distinct from code deployment.

## Rationale
The dashboard should demonstrate the Waffles frontend connected to PlayaOS. A compatible OTA
bridge can pause off-season mobile use without permanently splitting backend hosts.

## Alternatives Considered
The prior portal dashboard link-out adds a cross-app transition to the first signed-in screen.
A web flag alone changes the API under installed clients. A single current-runtime OTA cannot
reach binaries with older fingerprints. Retaining separate deployments remains the fallback.

## Outcomes
Implementation and staging acceptance are verified separately from installed-client OTA receipt.
No zero values are invented for legacy metrics absent from the rollup contract.

## Related
- [Feature: Admin dashboard](../intent/feature-admin-dashboard.md)
- [Feature: Auth and access](../intent/feature-auth-access.md)
- [Backend flip runbook](../../docs/runbooks/playaos-backend-flip.md)
- [Decision: Independent web host](014-independent-playaos-web-host.md)

## Status
- **Created**: 2026-10-11 (Phase: Build)
- **Status**: Accepted
- **Note**: Owner requested the bridge and dashboard fix; production flip is evidence-gated.
