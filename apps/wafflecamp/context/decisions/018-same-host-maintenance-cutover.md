# Decision: Same-host maintenance cutover

## Context
The owner cannot change Squarespace DNS and requires the Waffles web interface and existing
`wafflecamp.com/admin` and `/member` URLs. Both public domains currently reach the same legacy
Vercel deployment. A separate portal redirect does not meet that requirement.

Installed mobile versions have multiple Expo runtimes. One device has confirmed the maintenance
screen and successful website handoff. Older versions can write directly to legacy Supabase, so
neither one OTA publication nor an API-only maintenance gate proves a complete write freeze.

## Decision
Keep the existing production domains/project as the Waffles entry point. Use the existing
PlayaOS-backed Waffles frontend there after acceptance; do not require DNS movement or redirect
all admin/member pages into the PlayaOS portal. The independent candidate remains staging.

Pause mobile use with compatible historical-runtime OTAs. Preserve pending edits and cached data.
Continue maintenance wording until a replacement binary is actually released; only then publish
mandatory store-update wording with the store link and a website alternative.

Use the existing `MOBILE_MAINTENANCE_MODE` API gate independently from `PLAYAOS_BACKEND`.
Rehearse a separate server/database write freeze before the final import. It must prevent old
human clients, including direct Supabase and offline replay, from changing imported legacy data.
Provider/system writers need explicit ownership and final-delta accounting rather than blanket
shutdown. See the [freeze rehearsal plan](../../docs/runbooks/legacy-mobile-write-freeze.md).

The database and ingress controls are implemented but not activated in production. No
production flags, policies, data, domain assignments or worker ownership change in this decision.

## Rationale
Compatible OTAs provide a useful maintenance explanation while server controls protect the
migration from clients that have not received them. Keeping the deployment and URLs avoids DNS
work and retains the intended Waffles web experience.

## Enforcement implementation
Use a private, operator-only database switch, initially false. Statement triggers guard existing
application tables and storage objects; row guards prevent sensitive account/identity changes
through the Auth service while permitting unchanged-identity/sign-in timestamp updates and
operational session refresh. End-user requests cannot change
the switch. Service-role requests and direct operator work remain separately owned.

Check both the connection role and JWT role: a security-definer RPC changing its claims must
not turn an authenticated connection into an exempt service writer. Client write transactions
hold a shared lock on the switch row. Activation takes the conflicting
update lock, so it waits for earlier client writes and later writers observe maintenance. Verify
trigger coverage before enabling; adding a table requires installing its guard before cutover.

`LEGACY_WRITE_FREEZE=true` gates human ingress only while the deployment uses the legacy
backend. It blocks legacy pages, actions and public/member/admin APIs, including privileged
helpers. Explicit cron, queue and provider-webhook paths retain their existing authentication.
This deployment switch and the database switch are separate: activate ingress first, then the
database guard, and reconcile continuing privileged writers before taking the final snapshot.

## Privileged worker freeze extension
Use the same default-off `LEGACY_WRITE_FREEZE` environment switch in Supabase Edge Functions
and the existing Vercel cron backend guard. A frozen Edge request returns uncached 503 with
Retry-After before creating privileged clients, reading queues or making external requests.
Preflight remains available. Cover account deletion, burn sync, email/photo drains, Givebutter
queue consumption and Expo sends. Preserve existing authentication when disabled. Apple signed
security events remain separately owned and reconciled, not automatically paused.

Supabase function secrets and Vercel deployment variables are independent configuration stores;
setting one does not set the other. These guards do not settle in-flight work or stop webhooks,
external jobs or old deployments. Drain those paths and preserve backlog/event receipts before
accepting the database snapshot boundary. Default-off deployment is not activation.

## Untracked legacy deployment quarantine
The live source audit found APNs and OneSignal senders whose repository implementations were
already retired, plus a one-off signed-PDF transfer deployment containing a hard-coded provider
credential and person-specific mappings. No current repository/native callers or direct source
cron/function references were found; a sampled 24-hour log window showed no requests. That
absence does not establish that every external caller has stopped.

Keep these three function URLs as reversible maintenance-only responders: allow preflight,
otherwise return uncached retryable 503 before reading bodies, creating clients, sending push or
transferring documents. This quarantine is unconditional, independent from LEGACY_WRITE_FREEZE;
turning off migration maintenance must not revive retired senders or replay a one-off transfer.
Preserve existing gateway JWT settings on rollout and keep previous source in private operator
backups, never in git. Do not import the credential or personal mapping data. Quarantine is not
permission to delete functions, revoke credentials, remove provider infrastructure or discard
pending work. Credential ownership/rotation and final retirement remain separate operator tasks.

Restoring the old implementations or a flag-dependent fallback was rejected because it would
reintroduce removed product behavior and preserve an unsafe one-off mutation endpoint. Deleting
the routes now would lose a reversible pause boundary and conceal unexpected callers.

## Alternatives Considered
- Moving the app domain to the independent deployment requires domain work outside this plan.
- Redirecting all pages to the PlayaOS portal changes the requested frontend experience.
- Retaining unrestricted legacy mobile indefinitely permits divergent post-import writes.
- Relying only on OTAs misses offline/unupdated installations and incompatible runtimes.

## Outcomes
The member Payments screen now reads the authenticated member’s overview from the PlayaOS public API, retaining the Waffles URL and presentation. API failures remain failures rather than appearing as an empty ledger. Other route dispositions are unchanged.

Historical OTA delivery, native adoption, database enforcement, final migration and web acceptance
are separate evidence gates. Migration 00302 and the legacy ingress gate are implemented and
default off. Forward migration 00303 narrows identity updates without resetting existing freeze
state and retains identity truncate protection. Local pgTAP and real Auth/REST/Storage fixture probes verify denial, preserved reads
and original object bytes, privileged REST/Storage access, password sign-in, token refresh, rollback and activation
concurrency. A separate full repository-schema rehearsal replayed 299 baseline migrations with 102 public
tables / 418 seeded rows unchanged and passed 29 SQL assertions plus 24 real service checks.
This does not prove live-schema parity, production-scale locking or provider acceptance. Auth identity changes,
including admin Auth API operations, are paused; migration/operator SQL remains available.
Live-schema acceptance, provider ownership and production activation remain pending.
Existing feature-specific dispositions still require
functional acceptance; this decision does not certify complete web parity.

## Related
- [Feature: Auth and access](../intent/feature-auth-access.md)
- [Decision: Independent web host](014-independent-playaos-web-host.md)
- [Decision: Off-season bridge](015-off-season-cutover-bridge.md)
- [Backend flip runbook](../../docs/runbooks/playaos-backend-flip.md)
- [Legacy write-freeze rehearsal](../../docs/runbooks/legacy-mobile-write-freeze.md)

## Status
- **Created**: 2026-10-15 (Phase: Intent)
- **Status**: Accepted; controls implemented and locally rehearsed, production activation pending
- **Note**: Owner approved maintenance/update gating and keeping the Waffles frontend at existing URLs.
