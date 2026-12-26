# Pattern: Independently deployed camp consumers

## Description
Camp websites share source context and public-contract packages without sharing privileged data access or app-specific test aliases.

## When to Use
Maintain Wafflecamp, build the BRC portal or change a reference camp template alongside API/UI changes, or add a new camp consumer app.

## Pattern
Use published-scope workspace packages. Resolve each site's `@/` alias in its own runner. Root Vitest and Biome exclude every camp app; CI invokes app scripts through the camp runner, which uses pnpm filters. App-only changes, including accompanying documentation updates, run the selected app; other paths conservatively check all consumers, including HTTP contracts absent from package imports.

Shared UI packages declare the table implementation used for local compilation as a development dependency as well as advertising consumer peer ranges. This prevents pnpm from auto-installing a second table minor whose recursive generic declarations are incompatible with the apps’ version.

Repository-wide sweeps for privileged helpers must respect this ownership boundary: a frozen camp adapter named `sendPush` is not PlayaOS’s multi-tenant helper. Keep the canonical org-scoping guard on core sources and enforce the camp internal-import guard separately.

## Registering a camp consumer app

Camp apps are discovered, not listed. Each declares itself in its own `package.json`:

```json
"playaos": { "campConsumer": { "scope": "site-template", "kind": "web" } }
```

`scripts/ci/camp-apps.mjs` reads the markers under `apps/` and derives each app's workspace package and file consumers. `scripts/ci/camp-scope.mjs` selects only apps on disk, and `scripts/ci/camp-suites.mjs <phase>` runs their scripts in CI and in local verify (`kind: web` builds dependencies first on camp-only runs; `kind: native` adds coverage, `check:expo` and `build`). To add a camp app: create it under `apps/` as a private `@playa-os/*` package, add the marker and the app's own `lint`/`typecheck`/`test`/`build` scripts, and add its directory to root Vitest and Biome excludes (a boundary test checks this). No CI file changes. A checkout without a given camp app still passes every check. See [ADR-139](../../../docs/decisions/139-camp-consumer-registry-and-reference-templates.md).

The reference templates (`apps/camp-site-template`, `apps/camp-mobile-template`) follow the same boundary and must stay free of real camp names. The mobile template reaches PlayaOS only through a deployed site template's `/api/app/v1/*` routes with the member's own token; never give a native app an org API key.

## Native companion

The native app owns its React/Expo SDK version, Metro resolution, aliases and native mocks. Root tests/lint exclude it and CI invokes its own scripts. React versions may differ between web and native consumers; verify each app resolves a single compatible renderer rather than forcing the web version globally. Native release commands run from the app directory; EAS upload ignores belong at the Git root. See [ADR-127](../../../docs/decisions/127-wafflecamp-mobile-workspace.md) and [mobile intent](../../../apps/wafflecamp-mobile/context/intent/project-intent.md).

## Identity at the API boundary

Bound BRC's identity lookup with an abort signal. A transient lookup or token
refresh failure is retryable unavailability, not proof of invalid credentials.
Protected HTTP boundaries return uncached 503 responses with `Retry-After`;
server guards propagate a typed unavailable error. Preserve rotated/exchanged
encrypted credentials when a subsequent identity read fails, without granting
access until verification succeeds. Explicit credential/membership refusals
still take the denied/sign-in path. Refresh tokens within a 60-second margin
when renewal credentials exist; a first identity 401 may renew and reverify once.
Do not retry 403/404 or repeatedly renew a rejected replacement token.

BRC resolves the acting profile through `resolveMemberClaims(accessToken)` in `lib/playaos/verify.ts`, which calls `playaos.withMember(accessToken).members.get("me")` and checks the returned camp and role. Session guards expose a fresh `ctx.client` for each request. Use `ctx.claims.profileId` for camp records; never a decoded auth subject, and never mutate a cached client to bind a token. The app test runner aliases the public API client to its workspace source so tests cannot silently use stale built output.

## Member shift transport

Use the request-bound client for BRC schedule reads and its verified profile ID
for own signup projections. Preserve the selected self-action protocol in host
server actions: the embed path supports waitlisting, while mobile member actions
reject full shifts. A blanket conversion of `members.shifts.signup` to a bound
client can select the administrator assignment route instead. Shared controls
receive action callbacks and canonical state, never a credential or raw auth subject.

See [self-signup transport](../anti-patterns/self-signup-via-admin-assignment.md)
and [shift intent](../../intent/feature-shifts-and-labor.md).

## Canonical reconciliation after admin writes

Use a synchronous mutex spanning both the mutation and its canonical read, so
rapid sibling actions cannot start duplicate writes before React renders pending
state. Acknowledged writes remain locked until the current canonical read
succeeds. A failed reload offers a read-only retry; it must not replay the write.
An ambiguous transport failure may have committed server-side, so reconcile
before allowing another mutation rather than claiming it was rejected. A known
business rejection can report its reason without claiming a successful write.

Only an accepted read for the current owner and generation counts as successful
reconciliation. A discarded, superseded or obsolete-owner read cannot release
the lock or announce success. Owner changes invalidate obsolete completions;
callbacks must report whether their canonical snapshot was actually accepted.
API-projected capabilities remain advisory and canonical mutations recheck all
permissions and business rules. Portaled dialogs preserve the record identifier
on an ancestor so removal after a filtered reload can restore focus to the stable
list region; restoring focus to an unmounted row cannot succeed. If a dialog closes
while its action trigger is disabled or hidden, verify focus landed and otherwise
focus the visible read-only retry when reconciliation is required, or the stable
menu trigger otherwise. Rendering feedback inside a hidden dialog can steal a
shared ref from the visible retry, so mount each feedback control once. Keep Cancel outside write-disabled fields so a failed
write cannot trap a pointer or touch user behind an inert retry control.

Table cell functions passed to `flexRender` are component identities. Keep them
stable across queue renders; use typed context for current callbacks and labels.
Recreating a cell function remounts the action controller and discards pending or
retry-only locks and drafts even when the row ID is unchanged. Verify this with
the real table and independently pending rows, rather than mocking the table.
Keep the controller keyed by record ID while that record stays visible across
filter changes; reject reads captured under obsolete filters and let read-only
retry use the current filters without discarding the pending-write mutex.

W member detail uses the configured active camp year. Only an actual API 404 is
not-found; unavailable context and failed history reads render unavailable states,
never invented empty history. The shared activity feed serves both application
activity and live W member edit history through explicit host projections.

See [membership intent](../../intent/feature-membership-lifecycle.md),
[ADR-122](../../../docs/decisions/122-shared-camp-portal-components.md), and the
[source inventory](../../../docs/plans/shared-camp-portal-parity.md).

## Example
From `apps/brc-pickleball-club/package.json`:

```json
{
  "dependencies": {
    "@playaos/api-client": "workspace:*",
    "@playaos/ui": "workspace:*"
  }
}
```

The CI command keeps the Wafflecamp runner's working directory and alias local:

```sh
pnpm --filter @playa-os/wafflecamp run test
```

## Files Using This Pattern
- [Wafflecamp manifest](../../../apps/wafflecamp/package.json) — public workspace contracts and independent app scripts.
- [BRC manifest](../../../apps/brc-pickleball-club/package.json) — separate deployment with the same contract boundary.
- [Camp app registry](../../../scripts/ci/camp-apps.mjs) — discovers marked camp apps and the packages and files each consumes.
- [CI selector](../../../scripts/ci/camp-scope.mjs) — a camp suite runs only for its own app, the workspace packages and files it consumes (derived from its `package.json` and configs), the `services/api` and `apps/auth` HTTP contracts, root config, `.github/` and `scripts/ci/`. Unrecognised paths select every present camp app.
- [Camp runner](../../../scripts/ci/camp-suites.mjs) — runs the selected camp apps' phase scripts in CI and local verify.
- [Site template manifest](../../../apps/camp-site-template/package.json) and [mobile template manifest](../../../apps/camp-mobile-template/package.json) — reference camp consumers.
- [Boundary guards](../../../scripts/ci/camp-boundaries.test.mjs) — prevent internal package imports.

## Related
- [Public application receipts](../../decisions/059-public-application-receipts.md)
- [BRC public applications](../../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [BRC member shifts](../../../apps/brc-pickleball-club/context/intent/feature-member-shifts.md)
- [Decision: Shared portal components](../../decisions/058-shared-camp-portal-components.md)
- [Decision: BRC identity](../../decisions/047-brc-api-identity.md)
- [Decision: Camp sites share the workspace](../../decisions/046-camp-sites-workspace.md)
- [Decision: Camp consumer registry and reference templates](../../decisions/075-camp-consumer-registry.md)
- [Feature: Branded camp websites](../../intent/feature-camp-websites.md)

## BRC self-service adapters

Use the guard's ctx.client for person-bound calls. readMemberCampYear verifies
org identity and accepts only configuredActiveCampYear; directory-safe reads do
not require an annual year. Self profile reads use members.selfProfile, writes
use updateSelfProfile with a server-resolved year. The existing year-joined
metadata control uses the supported bound members.selfUpdate v1 dispatch.

Photo bytes go from the browser to a scoped presigned upload URL, then a guarded
setPhoto action; raw storage paths are not editable profile fields. Published
legacy waiver records keep their IDs and signatures when mapped to the shared
hub's required-agreement presentation. Only strict member-bound sign/download
contracts are used; no application ID is guessed from an admin list.

Dues combine current member collection rows with real payment history, and any
missing read stays unavailable. See [BRC member intent](../../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
and [ADR-121](../../../docs/decisions/121-brc-current-oauth-and-member-identity.md).

## Administrator adapters

Keep interactive canonical updates local; see [server-page refresh failures](../anti-patterns/canonical-retry-via-server-page-refresh.md).

BRC admin actions resolve the administrator on each request, then use current
bound v1 methods rather than passing a token to a legacy embed method. Keep
profile and interviewer IDs distinct, read configured-year selections before
writes, and retain typed enriched list projections without per-row private reads.

When multiple panels change one application, inject the same public record
controller into shared actions and annotation handlers. Independent internal
controllers cannot protect sibling panels. Keep the mutex through an accepted
canonical read, including after an ambiguous response. Email delivery is special:
a partial or unknown result cannot be safely replayed for the whole recipient set.
Show the receipt and require an explicit new composition after delivery review.

See [BRC administration](../../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)
and [ADR-122](../../../docs/decisions/122-shared-camp-portal-components.md).

## Public application receipt boundary

Preserve actual controls as well as state during failed submissions; see
[native action reset](../anti-patterns/action-reset-discards-retry-answers.md).

The existing public create accepts an optional opaque submission UUID. Keep it
with the logical draft, not in logs, and retry the exact validated answers after
an ambiguous response. The API resolves org-scoped immutable receipts before
current eligibility/year checks, but only fresh submissions can change data.
Receipt storage is server-only; API projection filtering cannot compensate for
browser table grants on a shared application table.

Gate optional downstream work on an explicit fresh response:

```ts
const receipt = await client.applications.create(payload);
if (receipt.replayed === false) {
  // Optional delivery starts once, after canonical acceptance.
}
```

A replay or missing older-server flag cannot authorize repeating email or a
spreadsheet append. Unknown delivery needs reconciliation, not blind retry.
Bounded diagnostic context must also exclude
[automatically attached form data](../anti-patterns/bounded-message-with-attached-form-data.md).
See [ADR-123](../../../docs/decisions/123-brc-application-receipts-and-reconciliation.md)
and [fabricated answers](../anti-patterns/fabricated-application-answers.md).

## Status
- **Created**: 2026-10-22
- **Status**: Active

- [Anti-pattern: Stale source checkout imports](../anti-patterns/stale-source-checkout-import.md)
