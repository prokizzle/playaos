# Anti-pattern: Canonical retry through server-page refresh

## Problem

A client record controller may acknowledge a write and offer read-only retry when
its canonical read fails. Calling revalidatePath inside the write action can also
make Next render the current server page before the action response is handled.
If that page's read fails, its error boundary replaces the controller, receipt and
draft. Calling router.refresh after an accepted canonical read adds another
unnecessary opportunity to replace the retained client state.

## Use instead

Return the mutation receipt without invalidating the interactive route. Let the
shared record controller invoke a guarded read-only server action, accept the
canonical snapshot for the current owner, and update the client view from it.
Keep writes locked until that read succeeds; retry only the read. Keep normal
guarded page loaders for initial navigation. Reserve host cache invalidation for
views that actually require server-page regeneration.

A parent client panel can own a table and its form together, so one accepted read
updates both without a server-page refresh. Non-idempotent announcement receipts
also remain local until the operator explicitly starts a new composition.

## Evidence

BRC production-browser fixtures held post-write reads at 503. Automatic page
refresh replaced application and dues retries with the global error page at both
360px and 1280px. Unit mocks alone did not exercise this Next.js behavior.

## Related

- [Consumer isolation and reconciliation](../patterns/camp-consumer-isolation.md)
- [BRC administration](../../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
