# ADR-122: Extract live camp workflows behind public component contracts

**Status**: Accepted; document, dashboard, profile and member-shift extractions implemented.
**Date**: 2026-10-23

## Context

Wafflecamp and BRC share public packages but still maintain overlapping portal
workflows. Source presence is misleading: production backend branches redirect
some Wafflecamp routes before historical local components render. The
[source audit](../plans/shared-camp-portal-parity.md) records reachable workflows,
existing exports, contract gaps, consumer owners and verification requirements.

## Decision

Extract only agreed, reachable workflows into the established `ui` behavior,
`ui-default` neutral presentation and `ui-kit` theme layers. Reuse existing
onboarding, signing, receipts, directory cards, shells and primitives. Preserve
public props/exports additively, including client-entry boundaries.

Shared workflow inputs use public camelCase API contracts and injected async
actions/loaders. Host adapters own session credentials, API calls, legacy record
translation, caching/invalidation, navigation and error reporting. Shared UI
cannot import camp internals or privileged domain/DB packages. API authorization,
onboarding decisions, shift rules and payment status stay authoritative.

Configure routes, copy, sections, provider capabilities, appearance and slots.
Adopt each shared implementation in Wafflecamp before BRC integration. Keep
optional capabilities separate from the current BRC repair and do not activate
providers as an extraction side effect. Prefer cohesive consumer changes over a
mandatory PR per component.

## Rationale and alternatives

Copying historical screens would duplicate dormant behavior and business rules.
Moving complete camp components without adapters would publish camp-specific
types and authentication assumptions. A new generic portal engine would duplicate
existing onboarding and require an unnecessary abstraction. Small public
workflow components preserve the established layers and independent consumers.

## Consequences

Documents/dashboard/profile/shifts have existing public read models. Dues needs
explicit adapter verification; the raw list is not a full workflow. Annotation
source needs supported export/accessibility review, and application events need
a compatible timeline contract. None of these findings authorize an incompatible
public type change or certify production readiness.

## Outcomes

The member document hub is the first extraction. Wafflecamp supplies its existing
authenticated document actions, a legacy-record adapter, and an optional file
renderer slot. Shared signing and receipt components remain the single signing
stack for the new hub. The host refreshes layout/gates after a successful
canonical reload; a saved-signature receipt locks repeat submission while a read
is retried. Production rollout and other extraction tasks remain pending.

Review hardening keeps document cards as stable keyboard-focus fallbacks after
successful signing replaces the original trigger. Embedded previews use
`strict-origin-when-cross-origin`, preserving the origin required by the
[YouTube player](https://developers.google.com/youtube/terms/required-minimum-functionality)
without sending cross-origin path/query details.

The member dashboard extraction follows the same boundary. Shared widgets take
public dashboard data plus explicit presentation requirements, progress and
actions. Wafflecamp retains its established supplemental readiness evaluator in
the host adapter; it is not copied into the kit or substituted for the API-owned
onboarding gate plan. Camp artwork, avatars, photo prompts, dietary information
and referrals remain composition slots. Date-only camp dates and meeting
instants retain their separate host formatting contracts. Production visual and
authenticated acceptance remains separately gated.

Wafflecamp declares the neutral presentation package directly because its
Tailwind source scan names that installed package. A transitive dependency of the
kit does not create the app-local path under pnpm; without the direct dependency,
removing legacy widgets also removes utility candidates such as progress colors.

The ongoing member profile editor uses public camelCase self-profile details and
patches, with host-owned active-year resolution, referrer search and directory
preview. Hidden sections do not write fields. A successful write followed by a
failed canonical reload exposes a read-only retry. Profile gate requiredness
remains API-owned; common options and dietary selection are shared. Interactive
profile, preference and photo workflows have a dedicated client entry, following
the existing onboarding boundary. The host retains the cropper dependency and
original-file transport through injected actions; shared UI owns interaction.
Wafflecamp’s existing server-action upload bridge has a 4 MiB body limit. Its
client adapter caps combined crop/original bytes at 3.5 MiB before the request
and explains the smaller-file requirement; public API photo limits remain
15 MiB original / 5 MiB avatar for hosts with other upload transports.
The old Wafflecamp form stays reachable for admin editing until its separate
extraction. Dormant phone verification is not activated by sharing these forms.


The member-shift extraction preserves Wafflecamp's live assigned-only web view.
Its raw public schedule retains published own assignments and coworkers, while
hosts supply the camp-local current date separately from the active camp year.
Today remains in the current/upcoming group. The reusable opportunity card is
presentation-only; canceled and queued signup timestamps are carried additively
in the SDK's existing public signup projection.

BRC adopts the shared cards and isolated `shifts` client entry after Wafflecamp.
It reads with the request-bound member client, verified camp profile and active
camp year. Its existing embed self-signup/cancel endpoints remain explicit:
binding the similarly named SDK signup helper would route administrators into
an assignment workflow. Mobile member actions retain their separate no-waitlist
capacity-rejection policy. Both protocols remain server-authorized.

The client control consumes the embed endpoint's atomic `{ signupId, waitlisted }`
receipt. Mobile success-only actions are not wired into these web controls.
Signup acknowledgements lock repeat writes until canonical reconciliation;
failed reads retry only the read. Owner changes invalidate old responses, and
same-owner snapshots do not hide write failures or discard pending receipts.
API guards enforce published/year-scoped mobile schedules and count occupying
rows only. Canceled rows may rejoin without reviving queued rows; cancellation
serializes with signup and promotes a queue entry only when a real slot was
released and capacity permits. Staged authenticated acceptance remains separate.

## Related
- [BRC member dues](../../apps/brc-pickleball-club/context/intent/feature-member-dues.md)
- [Dues and payments](../../context/intent/feature-dues-and-payments.md)

- [Shifts and labor](../../context/intent/feature-shifts-and-labor.md)
- [BRC member shifts](../../apps/brc-pickleball-club/context/intent/feature-member-shifts.md)

- [Communications](../../context/intent/feature-communications.md)

- [Wafflecamp member experience](../../apps/wafflecamp/context/intent/project-intent.md)

- [Wafflecamp onboarding adoption](../../apps/wafflecamp/context/decisions/019-api-owned-member-onboarding.md)

- [Audit](../plans/shared-camp-portal-parity.md)
- [Decision index](../../context/decisions/058-shared-camp-portal-components.md)
- [Camp websites](../../context/intent/feature-camp-websites.md)
- [Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [Consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Three-tier UI](../../context/knowledge/patterns/ui-kit-three-tier.md)
- ADRs [086](086-api-member-token-alongside-org-key.md),
  [102](102-waffles-playaos-oauth-sign-in.md),
  [116](116-api-owned-member-onboarding.md),
  [120](120-camp-sites-in-the-workspace.md),
  [121](121-brc-current-oauth-and-member-identity.md)
- Beads: `playa-3nz`

The org API exposes `configuredActiveCampYear` separately from its legacy
calendar-fallback `activeCampYear`. BRC shift reads require the explicit configured
value; null or an older API response without it disables the catalog and refresh
instead of selecting a calendar year.

The shift API supplies `selfSignupCapacity` from the same server policy used
by self-service signup and cancellation. BRC uses it for full/waitlist display;
an older response with null stored capacity remains unavailable rather than
guessing a default. A rejected or ambiguous write also locks repeat requests
until a fresh canonical read reconciles state, without claiming a saved receipt.
Unrelated same-member snapshots cannot unlock that retry.

Mobile signup also rejects a shift with any non-canceled queue entry under the
existing shift lock, so slots released by mobile cancellation cannot let a new
mobile request skip that queue. Mobile still creates no waitlist entries.

The embed path also joins an existing non-canceled queue when a queued backlog
remains despite spare capacity. Both new and revived canceled signups use
the same locked queue decision and atomic receipt. Displayed free slots never
guarantee immediate admission; canonical response status remains authoritative.

Future mobile cancellations now reuse the canonical locked cancellation and
promotion implementation. Past mobile cancellations remain permitted but never
promote participants into a started shift. The public open-only filter and
roster resolve the same self-service capacity before pagination/counting;
private/admin queries retain their existing null-capacity policy unless the
caller supplies a default.

The API also owns `selfServiceOpen`, computed from Pacific shift date/start time;
BRC requires it explicitly before showing signup or cancellation controls. A shared
database queue coordinator fills vacancies oldest first after admin removals,
capacity changes and self-service admissions. All participating writers lock shift
parents before signup rows, with deterministic ordering for bulk deletion. Expected
admission denials commit any completed queue reconciliation before returning an error.

Queue reconciliation takes the calling admission policy for null capacity:
canonical self-service defaults to six, mobile to two, and private portal
admissions/cancellation to unlimited. The default never silently replaces a
private admission policy.

The dues extraction publishes the existing actor-only payment overview through
the SDK. Shared summary/history accepts explicit host projections and never
converts absent balances or statuses into zero/paid. Wafflecamp adopts the
read-only summary while its hosted dues/RV redirects and legacy-only donation
behavior remain intact. BRC uses verified member-bound reads and provider
launches. Payment provider configuration is resolved by the API; neither extraction
nor validation enables a financial integration. The client-only payments entry
contains provider launch/status interaction and a tier selector accepting
server-provided availability/reasons. A provider callback can request a canonical
refresh; only an authoritative confirmed result claims payment success.

A missing member-dues status row can include profiles outside the view’s
approved/active population. Absence does not establish an unpaid obligation,
zero paid, RV ownership, or eligibility for checkout. The overview therefore
reports unavailable canonical context; Wafflecamp renders its unavailable card.
The missing-row-with-history regression preserves this distinction instead of
restoring invented financial defaults.

Default asynchronous checkout reserves a detached standalone tab during the
user’s click, before requesting metadata, so strict browser activation policies
do not force the current portal tab away. It navigates that tab only after URL
validation. Pending tabs close on failures, identity changes or unmount; closing
the tab is cancellation. Custom widget adapters reserve no automatic window. See [WebKit’s activation model](https://webkit.org/blog/13862/the-user-activation-api/) for the browser constraint.

## Bounded admin workflow extraction (playa-3nz.7)

The client-only public `/admin` entries expose `AdminMemberRoster`,
`AdminApplicationQueue`, `AdminApplicationActions`, and the repaired existing
`ActionForm`, `StatusTransition`, and `AnnotationPanel`. Hosts retain table
columns, URL/query state, pagination, camp labels and injected mutations. The
roster accepts an existing table rather than introducing another table engine.
The server-compatible `AdminActivityFeed` accepts explicit host-projected
activity; existing `AuditTimeline` email/webhook inputs remain compatible.

Admin application list/detail responses include API-owned
`workflowCapabilities`; the SDK field is optional for older servers and missing
capabilities do not authorize client actions. Projection uses canonical contract
checks and actual application-write scope after active-admin authorization. It
is advisory: mutations still enforce current state, principles, assignment,
plan/capacity and concurrency. Unassigned interviewers can be allocated by the
server; the UI does not invent an assignment requirement.

The shared record-action controller locks concurrent writes and acknowledged
writes awaiting canonical reconciliation. A failed canonical reload offers a
read-only retry, never another mutation. Owner changes invalidate obsolete
completions. Queue cell component identities stay stable while typed context
provides current callbacks, preserving other rows' locks and drafts during reload.
Failed rejection dialogs retain a usable Cancel control, and closed dialogs use a
stable focus fallback when their action trigger is disabled. Wafflecamp adopts the roster and application queue; shared activity
presentation also serves the portal application feed and W application history.
Scheduling, provider activation and unrelated admin workflows remain host-owned.
BRC admin adoption (`playa-j7g.4`) and cross-consumer acceptance (`playa-3nz.8`)
remain separate; this does not establish full admin parity.

W member detail resolves the configured active camp year and maps only real API
404 responses to not-found. Missing context and history failures remain
unavailable. Live member edit history is a second consumer of shared activity
presentation. See the [canonical reconciliation pattern](../../context/knowledge/patterns/camp-consumer-isolation.md#canonical-reconciliation-after-admin-writes)
for mutex lifetime, acknowledged/ambiguous outcomes and superseded-read rules.
The independent scheduling defect is tracked as `playa-chhay`; it is outside
this extraction and is not represented as repaired here.

## BRC member adoption (playa-j7g.3)

BRC now consumes the extracted dashboard, dues summary, profile/photo/preferences,
document hub/signature receipts and directory cards with request-bound adapters.
It preserves the existing shared shift flow. `/member/onboarding` adopts the shared
onboarding controller and makes all five API-selected gates actionable: attendance,
account, documents, profile and shelter. Request-bound actions validate the acting
profile and configured year; supported shelter operations complete their writes
atomically. Canonical rereads govern advancement, with no local readiness decision
tree or optimistic completion.

Published legacy waiver documents are projected as required agreements for hub
presentation while preserving canonical IDs, signature state and strict API sign
checks. Documents and waivers URLs remain; the application-ID lookup and legacy
embed signing path are removed. Past-year resource groups come from the public
member page contract; prior-year signed-agreement groups are not fabricated.

Dues use the club's actual collection rows plus canonical payment history;
unavailable reads do not become zero or empty history. No provider is activated.
See [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md).
BRC administration, cross-consumer acceptance and deployment remain separate.

## BRC administrator adoption (playa-j7g.4)

BRC roster and application review consume shared controlled roster/queue,
application actions, annotation and activity primitives. Detail triage and
annotations share one injected record controller, including the write/read mutex
and read-only reconciliation state. The optional controller preserves existing
consumer behavior when omitted. Administrator shell content can render as a div
when the host already owns the main landmark, with the default unchanged.

Dashboard failures remain unavailable per section; configured-year shift totals
exclude canceled and queued signups and preserve unknown capacity. Partial or
ambiguous announcement delivery returns a terminal receipt rather than enabling
a blind resend. Host cache invalidation stays in a local helper without importing
internal portal packages.

See [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)
and [application review](../../apps/brc-pickleball-club/context/intent/feature-admin-applications.md).
Staged acceptance, legacy data reconciliation and deployment remain separate.
