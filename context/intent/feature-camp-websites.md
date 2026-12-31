# Feature: Branded camp websites

## What
Wafflecamp and Black Rock City Pickleball Club retain their own public identities and member experiences while using PlayaOS camp services. Their maintainers can develop a shared capability and its camp-specific experience together.

Wafflecamp is maintained as an established camp experience. BRC provides the foundation for ongoing club portal and integration development.

## Why
Camp websites need their own character and continuity. Coordinating shared service changes and branded experiences together reduces repeated reviews and prevents consumers from drifting behind supported capabilities.

## Acceptance Criteria

- Members can retrieve their own original photo for recropping without administrator access. Missing originals remain visible failures, and recropping the avatar preserves the original photograph.

- Club applications confirm success only after saved acceptance; original answers remain available and spreadsheet retirement requires reviewed reconciliation evidence.
- Wafflecamp retains its assigned-shift and coworker view; club portals can offer their supported signup and waitlist interactions through the same branded presentation. Saved changes are reconciled without repeat submissions, and unavailable reads remain visible failures.
- Members can edit their own profile, replace their directory photo and change
  communication preferences through brandable forms. Explicit clearing is
  preserved, failed saves retain drafts, and successful writes are confirmed
  from saved data without repeating writes during read retries.
- Camp dashboards retain their profile summary, preparation progress and upcoming
  commitments while allowing camp-specific wording, destinations and optional
  sections. Unavailable information is never presented as completed preparation.
- Members can review required agreements, camp resources and past-year resources
  through the same brandable document experience. Saved signatures retain a
  downloadable receipt during status-read failures without prematurely marking
  preparation complete.
- BRC members sign in and return to their club portal; ordinary members cannot enter administrator areas. Renewed sign-in remains available across protected interactions.
- Existing public pages, member paths and branding are preserved during consolidation.
- Each camp retains its own domain, configuration and independently deployable experience.
- Wafflecamp deployments do not activate retired background jobs alongside the canonical camp scheduler.
- Assistants can find scoped camp context alongside shared capability context.
- Camp-specific changes can be checked independently from a clean checkout; shared changes verify their consumers.
- A shared repository does not widen members' access to camp data.

Member dues presentation preserves each camp’s configured collection route and
keeps unavailable balances distinct from paid or zero. Payment activation and
authenticated staged rollout remain separately controlled. See [dues intent](feature-dues-and-payments.md).

## Reference camp templates

### What
A camp that wants its own website or member app can start from two generic reference apps: a camp website and a camp mobile app. They show a camp's name and branding, its published events and dates, the apply form, member sign-in, and a signed-in member's dashboard for one event. They ship as a fictional "Example Camp" and are rebranded through configuration.

### Why
The open-source repository does not include the real camp apps. Camps and contributors still need a working example of a branded camp experience built only on the public PlayaOS contracts.

### Acceptance Criteria
- The templates use only the published PlayaOS API, embed and UI contracts, never internal data access.
- They contain no real camp names, domains, photos or member data.
- The mobile app never holds a camp's org API key or a client secret; it reads camp data through a deployed camp website with the member's own sign-in.
- A member whose account belongs to another camp is refused; unavailable information is shown as unavailable, never as empty or complete.
- When a member's camp runs several events, the member picks the event before seeing event data.
- A missing configuration shows setup guidance instead of failing.
- A checkout without any real camp app passes every check, and adding a camp app needs no CI change.

See [registry and templates decision](../decisions/075-camp-consumer-registry.md).

## Native companion preservation

Waffles members retain the native companion's existing identity, offline information, sign-in behavior and release channels during repository consolidation. Importing its source does not publish an update or switch account/data services. Native backend migration and real-device release acceptance remain separate.

The event a member picks in the companion reaches PlayaOS for the directory, shifts and shelter. When PlayaOS needs a choice of event, the companion receives the code and the events to choose from. Shift signup and cancel follow the shift's own event. Dues on this host stay refused as a retained mobile route (playa-0i3qp.11.83). Packing and the member's own profile take the event too: the host forwards `eventId` to PlayaOS, binds a packing write context to the event it was read for, and passes PlayaOS's event errors (409 `EVENT_REQUIRED` with candidates, 403 `EVENT_READ_ONLY`, 404 `Event not found`, sent upstream with the event id appended and answered in the canonical form) through with their code. Under the legacy backend an `eventId` is refused with 400, and a client that sends none behaves as before (playa-0i3qp.11.4.7). In a year with several events and no event picked, the host reads and saves the member's profile alone: GET returns `profileScope: "profile"` with the events to choose from, and a save with no event and no camp-year field goes to PlayaOS as `scope=profile` (playa-0i3qp.11.4.19).

See [mobile intent](../../apps/wafflecamp-mobile/context/intent/project-intent.md) and [workspace decision](../decisions/064-wafflecamp-mobile-workspace.md).

## Related

- [Decision: Canonical scheduled job ownership](../decisions/031-node-scheduled-jobs-via-api.md)

- [Pattern: Three-tier UI](../knowledge/patterns/ui-kit-three-tier.md)
- [Decision: Member-self original photo recropping](../decisions/061-member-self-original-photo-recropping.md)
- [Decision: Public application receipts](../decisions/059-public-application-receipts.md)
- [BRC public applications](../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)
- [Decision: Shared portal components](../decisions/058-shared-camp-portal-components.md)
- [Decision: BRC identity](../decisions/047-brc-api-identity.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)
- [Anti-pattern: Unbounded local validation](../knowledge/anti-patterns/unbounded-local-validation.md)
- [Project Intent](project-intent.md)
- [Decision: Camp sites share the workspace](../decisions/046-camp-sites-workspace.md)
- [Decision: Camp consumer registry and reference templates](../decisions/075-camp-consumer-registry.md)
- [Decision: Public core repo, private camp repos](../decisions/077-public-core-private-camp-repos.md)
- [Feature: Public API and Embeds](feature-public-api-and-embeds.md)

## BRC member journeys

Club members retain their branded home, profile, documents, waivers, shifts and
safe directory. Personal data, annual obligations and saved signatures belong to
the verified member; unavailable information never confirms completion. Existing
profile/document preparation steps stay actionable without inventing destinations
for other server-selected steps. See [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
and [identity decision](../decisions/047-brc-api-identity.md).

## BRC administration

Club organizers retain their administrative routes and branded tools while
reviewing applications, members, dues, shifts and communications as verified camp
administrators. Failed reads remain unavailable, successful changes are
confirmed without replay, and unconfigured integrations remain inactive. See
[BRC administration intent](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md).

## Status
- **Created**: 2026-10-22 (Phase: Build)
- **Status**: Active — workspace rollout complete; BRC integration tracked in `playa-j7g`

- [Anti-pattern: Stale source checkout imports](../knowledge/anti-patterns/stale-source-checkout-import.md)

Wafflecamp canonical member APIs verify camp membership independently of native navigation. Applicants retain explicit access to their own application and account endpoints, while member-only operations reject applicant identities before domain writes. See [Wafflecamp auth decision](../../apps/wafflecamp/context/decisions/002-auth-access.md).
