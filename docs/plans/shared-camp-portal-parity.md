# Shared camp portal parity audit

Beads: `playa-3nz.1`, swarm `playa-4jf`. Source baseline: `02196ff7b` on
`feat/brc-api-integration`, audited 2026-10-23. This is a source reachability audit;
it does not certify production behavior or activate any provider.

## Rollout verification — 2026-10-25

Implementation baseline: merged `87ca6d900cbbaa3529c7c6a9f4bb64e028f6e853`
(PRs #2185, #2186 and #2187). This supersedes the initial audit's statements
that BRC member/admin adoption is still unimplemented. It does **not** certify
authenticated staging or release acceptance.

| Journey | Shared adoption / supported host boundary | Existing local acceptance evidence | Deployed acceptance |
| --- | --- | --- | --- |
| Identity, navigation and access | Current OAuth/PKCE; API-resolved member and administrator guards | Session, refresh, role/org/year negative tests and guarded production-build browser fixtures | Signed-out redirects verified; positive OAuth blocked as described below |
| Dashboard and preparation | Shared dashboard and all five API-selected onboarding gates | Member tests and synthetic API production-browser coverage in #2185 | Controlled-account check pending |
| Profile, photo, preferences and directory | Shared profile/photo/preferences presentation; member-safe directory projection | Draft, explicit-clear, canonical-read retry, privacy and avatar-origin regressions | Controlled-account check pending; strict self-original recrop implemented in `playa-3714n` |
| Documents and waivers | Shared member document hub and signing receipts | Published-resource, retained-receipt and unavailable-state regressions | Read-only member/resource check pending; real signature creation is excluded |
| Shifts | W assigned/coworker presentation and BRC signup/waitlist presentation through shared controls | Configured-year, eligibility, canonical refresh and error regressions | Read-only schedule check pending; no real signup/cancel |
| Dues | Shared balance/history and configured payment launch presentation; API-owned ledger | Unknown balance, provider-disabled and accepted-write/read-retry regressions | Read-only balance check pending; no checkout or real payment entry |
| Administration | Shared roster, application queue, annotations/activity and controlled record workflows | #2186 administrator/member/foreign fixtures at 360/1280, including unknown financial outcomes and scheduling precision | Administrator and ordinary-member denial checks pending; no real sends/bookings/saves |
| Public applications and reconciliation | Durable receipt contract; truthful answers; read-only duplicate-preserving SheetDB report | #2187 draft/replay/consent/unknown delivery/sparse source/telemetry/GA browser and contract tests | Public appearance verified; live submission intentionally excluded |

The existing W production redirects for dues checkout and application detail
remain valid host configuration. Dormant local wizards are not shared acceptance
evidence. Optional camp features and provider activation are not parity requirements.

### Observed deployment and access prerequisites

The BRC production domain resolves to ready deployment
`dpl_<redacted>` at the baseline above. Its preceding ready
production deployment `dpl_<redacted>` (`42872b5c9`) remains
available. Current project/settings and prior deployment metadata were captured
outside git for rollback; no secret values were exported.

Real production browser reads at 360/1280 verified home, privacy, terms and
sign-in responses, no horizontal overflow or JavaScript errors, and signed-out
member/admin redirects. The initial sign-in render exposed a nested main landmark;
the follow-up source correction leaves the root layout as the sole main landmark.

Wafflecamp passive production reads also passed 16 navigations (eight paths at
both widths), without overflow or page errors. Protected routes reached PlayaOS
sign-in without an observed redirect error. W login and central auth login had
no main landmark; these unchanged screens are not evidence of complete keyboard
or authenticated accessibility acceptance. No login or other form was submitted.

OAuth start produces the expected confidential client, apex callback, S256 PKCE
and Secure/HttpOnly/SameSite=Lax transaction cookie. Following the real facade to
Supabase returns `400 validation_failed: invalid redirect_uri`. A read-only
comparison confirms the local client metadata includes the apex callback while
**both authoritative Supabase registrations contain only the hosted-portal
callback**. Local metadata is not proof of provider configuration. Repair requires
the supported OAuth admin client-update operation, preserving existing client
IDs, secrets and registered callbacks; direct auth-table writes are excluded.

The preview environment lacks the camp key, org and OAuth client configuration.
Its exact callback also needs explicit registration before authenticated stage
checks. The missing public Supabase avatar origin has been added for production
and preview; it takes effect with a fresh build. No provider activation, secret
rotation, historical import, real application/signature/payment/calendar mutation
or authenticated readiness is claimed. Controlled member/admin account access
and supported OAuth administration are still required. Beads `playa-3nz.8` and
`playa-j7g.6` remain open until those acceptance checks pass.

## Scope and evidence

Below, W means `apps/wafflecamp`, B means `apps/brc-pickleball-club`, and shared
means `packages/{ui,ui-default,ui-kit}`. W member routes are under
`src/app/(portal)/member`; B member routes are under `app/member`.
Production W uses `PLAYAOS_BACKEND=playaos`. A historical component counts only
when its route reaches it under that backend. B's current OAuth foundation is
retained; member workflow repair remains `playa-j7g.3`, admin repair `.4`.

| Capability / permission | Live route and imported source | Existing shared equivalent / real gap | Contract and camp configuration | Adoption owner |
|---|---|---|---|---|
| Documents / own member | W `documents/page.tsx` → `src/components/documents/document-list.tsx` → viewer/sign dialogs; B `documents/page.tsx` is status plus resource placeholder, `waivers/_components/SignWaiverForm.tsx` uses `WaiverSigner` | Reuse `DocumentSigningGate`, `SignedDocumentCopies`, previews and signing behavior; missing complete required/resource/history hub | `MemberDocumentPage`; `documents.memberPage/sign/sourceDownloadUrl/signatureDownloadUrl`; retain external/video/HTML, attachments and historical signed copies. Host supplies resource links, labels and destinations. Application-waiver signing remains a distinct supported contract. | `playa-3nz.2`, then `playa-j7g.3` |
| Dashboard / own member | W `dashboard/page.tsx` → `ProfileCard`, getting-started/readiness checklists, meetings and photo/status widgets via `memberPortal.getDashboard`; B `page.tsx` has inline profile/dues/waiver cards | Reuse stat/card/alert primitives and existing gate controller; missing composed widgets | `members.dashboard(): MemberDashboard`; API supplies canonical year, progress and settings. Configure sections, artwork, referral origin, links and copy; do not recreate gate order. | `.3`, then `playa-j7g.3` |
| Full profile / own member | W `profile/page.tsx` → `PhotoUpload`, `ProfileForm` and identity/travel/history/diet/social/preferences/bike/shipping sections; B `profile/page.tsx` → `ProfileEditForm` | `DirectoryProfileCard` and onboarding profile gate already shared; missing full editor/photo/settings sections | `members.selfProfile(): MemberProfileDetails`, `updateSelfProfile(MemberSelfProfilePatch)` plus existing photo helpers. Typed host adapters isolate legacy form shapes. Configure section visibility; B need not collect W shipping/travel/bike fields. | `.4`, then `playa-j7g.3` |
| Shifts / own member | W `shifts/page.tsx` → `domains.shifts.getMemberView`, travel-date gate, assigned upcoming/past and coworkers; B `shifts/page.tsx` → `ShiftSignupButton`, opportunities/capacity | Missing assigned/opportunity views; reuse cards/forms/status controls | `shifts.memberView(): MemberShiftView`, `memberAction(signup/cancel)`; API owns capacity, eligibility, assignments and cancellation. The audited B global-client and clock-year reads are repaired in `.5`; broader integration remains in `playa-j7g.3`. Configure labels and enabled views, not duplicated scheduling rules. | `.5`, then `playa-j7g.3` |
| Dues / own member | W `pay-dues/page.tsx:78` and `pay-rv-fees/page.tsx:18` redirect to hosted portal before local wizard on production backend; B member home → `PayDuesButton` | Missing portable balance/payment launcher; dormant W wizard is excluded as an extraction source | `dues.list(): Paginated<DuesStatus>` is insufficient proof of a complete page. Verify dashboard/payments adapters before extending API. Configure currency, provider capability, checkout URL, labels and link-out destination; server remains payment-status authority. | `.6`, then `playa-j7g.3` |
| Admin members / administrator | W admin member list/detail workflows; B `app/admin/members/{page.tsx,member-table.tsx,[id]/page.tsx}` | Reuse table, editable-row, directory/status primitives; missing reusable member-management containers | Public member list/detail/update contracts with admin-bound host actions. Keep filters/columns, links, enabled operations and camp wording configurable; preserve field privacy and API authorization. | `.7`, then `playa-j7g.4` |
| Admin applications / administrator | W live list imports `ApplicationTable` and actions; production `admin/applications/[id]/page.tsx:101` redirects before old detail. B `app/admin/applications/{page.tsx,[id]/page.tsx}` owns current detail | `AnnotationPanel.tsx` exists in headless source but is not exported from public index; publish/repair that contract rather than duplicate. `AuditTimeline` accepts email/webhook logs, not B application events. `ApplicationKanban` has no non-test importer. | Typed application transitions/annotations/history and supported scheduling methods. Narrow event adapter or additive timeline extension, never a forced incompatible cast. Configure columns, status labels, destinations and available actions. | `.7`, then `playa-j7g.4` |

## Existing public boundary and compatibility

Admin shells are already shared: W `src/app/(portal)/admin/layout.tsx` and B
`app/admin/layout.tsx` consume `AdminShellLayout`. W roster query state in
`admin/members/use-members-query.ts` is already camelCase; HTTP endpoints, query
keys and polling stay in the host. The reusable roster receives controlled
filters/pagination, rows/total, pending/error state and callbacks. Camp import
pipelines and B SheetDB reconciliation controls remain app-owned.

W admin dashboard selects `playaos-dashboard` before legacy widgets. Admin
document management is live but separate from the member hub; Drive controls
stay optional. Redirected headcounts, calendar, contacts/sync, bookkeeping
archives, integration settings and unsure-date bodies are excluded. W
`requirePlayaosAdmin()` verifies request-bound `admin`/`super_admin` membership;
shared components must retain that host/API boundary. Verify full tab keyboard
and focus behavior before publicly adopting the existing annotation panel.

- `packages/ui/src/MemberOnboardingController.tsx` owns refresh/write coordination
  using `MemberGatePlan`. Keep it authoritative.
- `packages/ui-default/src/onboarding/index.ts` and the public
  `@playaos/ui-default/onboarding` entry expose forms, document gates, shelter
  wizard and receipts. `tsdown.config.ts` preserves the client directive.
- `packages/ui-kit/src/index.ts` exports gates, receipts, directory cards,
  interview scheduler, audit timeline and branded `MemberOnboarding`. Extend
  supported exports additively; existing consumers and props must keep working.
- `packages/api-client/src/{client,types}.ts` supply dashboard, self-profile,
  member-document and member-shift contracts. Sharing source does not permit
  importing internal domain/DB packages into a camp or shared UI package.

Components take public camelCase API response types and injected async actions
and loaders. Do not expose W-specific `Result`, session or legacy snake_case
types. A narrowly owned host adapter translates existing action envelopes into
resolved typed values or rejected, displayable failures. Keep server-only
credentials and fresh member-bound clients in the host. Never accept a caller's
asserted auth subject as a camp profile ID.

Place reusable behavior/accessibility in `ui`, neutral presentation in
`ui-default`, and theme defaults in `ui-kit`; do not create three independent
workflow implementations. Appearance, slots and explicit links extend existing
patterns. Client-only forms need supported client entries rather than pulling
browser dependencies into server-safe utility imports.

## Observable acceptance contract

Every extracted workflow must support loading, empty, unavailable/retry, saving,
success and rejected-write states with accessible status text. Disabled or
ineligible actions remain explained. Dialogs need named headings, keyboard
operation and restored focus; forms need associated labels and error feedback.
Layouts must preserve usable mobile controls and readable tables/cards.

Await writes, then invalidate host caches and refetch canonical data. A successful
write followed by a read failure retries the read without repeating the write.
Ignore stale/superseded async results. Signing or payment launch alone cannot
optimistically unlock a gate or mark a payment settled. Preserve signed downloads
and any saved sharing/confirmation state during refresh.

API permissions, gate order, required documents, active year, shift eligibility
and capacity, and payment status remain authoritative. Hide/show controls for
usability; server actions and API independently enforce access.

## Optional capabilities and explicit dispositions

W has API-backed shelter management, packing/pack organizer, bikes/interest,
meetings, shopping, payments and summer-camp routes. These are real W workflows,
not automatically B requirements. Shelter onboarding is already shared; ongoing
shelter management is a separate capability. B packing is static camp content,
not persisted progress. W rideshare explicitly hides under the PlayaOS backend.
Referral presentation can be a dashboard slot; full referral management is not
part of the current B repair. Keep these modules disabled unless explicitly
selected; retain camp-provided packing content and provider-unconfigured states.

The existing epic covers the agreed extraction gaps. Do not create speculative
implementation tickets for optional modules. Audit any selected optional
workflow's reachable imports, API contract and consumer demand before scheduling
it. Never port redirected W application detail panels, the unimported kanban or
the bypassed dues wizard as live production parity.

## Verification and extraction sequence

1. Documents and dashboard first; switch W to each shared implementation before B
   adoption. Profile, shifts, dues and admin follow the audited boundaries.
   Prefer one cohesive extraction/consumer change; separate only for real risk or
   release boundaries. B auth is not redone.
2. Preserve W document-list/viewer/sign-dialog/action tests, profile
   form/helper/action/section tests and dashboard/profile-card tests. Shared
   controller/onboarding/sign-dialog tests already cover authoritative refresh,
   stale reads, branding slots, preview readiness and receipt retention.
3. B currently has auth/session/middleware coverage, with no identified member
   dashboard/document/profile/shift/dues component tests. Add consumer tests for
   actual permissions and failures, not snapshots mirroring implementation.
   W application-table/action tests cover triage, notes, capacity and referrers;
   roster query/action/import/export tests exist, but a roster-container test was
   not found. B admin workflow component coverage was not found.
4. Add public-export/build compatibility checks; test resource/history/signing
   failures, configured profile sections, assigned vs signup shifts, payment
   launch variants, denied admin actions and disabled modules. Build affected
   packages and both camp consumers, preserving app-local aliases.
5. Authenticated staged member/admin and mobile/keyboard/appearance acceptance
   remains `playa-3nz.8` and `playa-j7g.6`, including external dependencies
   `playa-j7g.3/.4`. Local source inspection cannot satisfy rollout acceptance.

No product code changed and no runtime tests were run for this audit. Validate
document links and diff hygiene before closing the audit task.

## Related

- [Extraction boundary decision](../decisions/122-shared-camp-portal-components.md)
- [Camp websites](../../context/intent/feature-camp-websites.md)
- [Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [BRC integration audit](../../apps/brc-pickleball-club/docs/plans/playaos-api-integration.md)

## Extraction outcomes

- `playa-3nz.2`: Wafflecamp's live member document route adopts the shared hub,
  signing and receipt stack (PR #2171).
- `playa-3nz.3`: Wafflecamp's dashboard adopts shared dashboard/checklist and
  profile presentation. The host retains its existing supplemental readiness
  mapping, authenticated API transport, artwork, avatar and Pacific meeting
  formatter; the shared layer never evaluates raw gate inputs. Superseded local
  widgets are removed. The API-owned onboarding layout remains authoritative.
- `playa-3nz.4`: shared profile/photo/preferences controls adopt public self
  contracts in the Wafflecamp member routes. The old full form remains live for
  admin editing; dormant phone verification stays disabled. Cropper/transport
  remain host-owned, including Wafflecamp’s existing upload body limit.
- Shared shift schedules and opportunity cards preserve Wafflecamp's assigned-only
  web view. BRC adopts self-service controls with verified profile identity,
  configured year and its existing embed waitlist protocol. Canonical refreshes
  retain receipts and do not replay successful writes. API publication/capacity
  guards and atomic cancellation promotion protect the same public workflows.
- Dues and administration extraction remain the next
  planned work. BRC workflow integration and authenticated appearance/rollout
  acceptance remain separately gated by `playa-j7g.3/.4/.6` and `playa-3nz.8`.

## Status
- **Created**: 2026-10-23 (Phase: Intent)
- **Status**: Audited source baseline; document/dashboard/profile/shift extraction implemented.
  Further extraction and staged parity remain pending.

- `playa-3nz.6`: live Wafflecamp payment summary/history adopts the shared
  readonly view; production dues/RV linkouts remain unchanged. Shared provider
  launch and tier selection live in a dedicated client entry. BRC uses verified
  member/configured-year reads and keeps unavailable balances distinct from
  paid/zero; provider settings are resolved by the API without activation.

Read-only configuration audit, 2026-10-24: canonical organization
`brc-pickleball-club` has `financial_provider = null`. BRC is therefore
unconfigured for the hosted payment endpoint at this checkpoint; the extraction
does not select Givebutter, Crowded or a campaign. The provider response is
resolved at launch, with configured-off responses shown as unavailable. Only
organization metadata was read; no payment rows or settings were changed.

## Admin extraction implementation boundary (playa-3nz.7)

W's live member roster now composes `AdminMemberRoster` around its existing
table, filters and pagination. Its application list composes
`AdminApplicationQueue`/`AdminApplicationActions` with API-projected
`workflowCapabilities`. Production list/detail loaders preserve that public
projection; absent capabilities disable mutation presentation rather than
reconstructing permissions from status. Legacy-only adapters remain explicitly
host-owned. W detail history and the portal application feed use the generic
`AdminActivityFeed`; the historical redirected W detail body is not evidence of
additional live functionality.

The shared `/admin` client entry publishes the existing repaired action form,
status transition and annotation primitives plus these containers. The record
action controller prevents duplicate writes during mutation/reconciliation and
retries only canonical reads after acknowledged-write reload failures. Activity
uses explicit host projections, not casts into email/webhook `AuditTimeline`
shapes. API capabilities are advisory; canonical writes retain authorization and
business-rule enforcement.

This source inventory does not certify production acceptance. The BRC admin
implementation (`playa-j7g.4`) is recorded below; cross-consumer acceptance
(`playa-3nz.8`) remains pending.
Scheduling, provider activation, SheetDB extras and unrelated admin workflows
remain host-owned.

W member detail resolves the configured active camp year and maps only real API
404 responses to not-found. Missing context and history failures remain
unavailable. Live member edit history is a second consumer of shared activity
presentation. See the [canonical reconciliation pattern](../../context/knowledge/patterns/camp-consumer-isolation.md#canonical-reconciliation-after-admin-writes)
for mutex lifetime, acknowledged/ambiguous outcomes and superseded-read rules.
The independent scheduling defect is tracked as `playa-chhay`; it is outside
this extraction and is not represented as repaired here.


## BRC member adoption candidate (playa-j7g.3)

The BRC member home/dues, profile/photo/preferences, documents/waivers and safe
directory now consume the public shared surfaces through verified member-bound
adapters. Existing shift signup/cancel/waitlist transport and views are preserved.
Current configured-year data is required for annual workflows; directory browsing
is season-independent. Year-joined editing remains a host metadata control over
the supported self-update contract, with canonical read-only retry.

Only the API gate plan determines preparation status and next step. BRC's
`/member/onboarding` uses the shared onboarding journey for all five selected
gates: attendance, account, documents, profile and shelter. Its request-bound
actions validate the acting profile and configured camp year, and supported
shelter completion operations are atomic. Saved progress is reread before
advancement; failed reads retry without repeating acknowledged writes. The supported document page
exposes current-year signatures and past-year resource groups; prior-year signed
agreement groups are not fabricated. Existing signed records are never deleted.

This source adoption does not certify authenticated staging, configure providers,
provision OAuth/session secrets, retire SheetDB, or deploy production. BRC admin
adoption is recorded below; parity acceptance and release remain playa-3nz.8 and
playa-j7g.6. See [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md).

Original-source recropping uses the strict member-self download contract and an
injected shared editor loader (`playa-3714n`, [ADR-125](../decisions/125-member-self-original-photo-recropping.md)).
Missing originals do not silently select avatars; failed reads support retry.
Recropping uploads only avatar bytes, preserving the stored original. The
administrator-only download route is not used as a bypass. Controlled-account
release acceptance remains pending.

## BRC administrator adoption candidate (playa-j7g.4)

BRC now consumes shared controlled roster/queue, application actions, annotations
and activity presentation with current member-bound administrator adapters. One
injected record controller spans application triage and assessment panels; read
retries never replay writes. Administrator shell embedding preserves one host
main landmark without changing default consumer behavior.

Existing dashboard, dues, shift, settings, announcement, scheduling and provider
addresses remain. Missing or failed reads remain unavailable rather than empty
data or invented configuration. API additions expose actual configured booking
links and canonical saved branding; no internal domain imports are used in BRC.
Calendar/provider activation, legacy data reconciliation and authenticated staged
acceptance remain separate. See [admin intent](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md).
