# Member Home: purpose, audit, and proposed dashboard plan

Date: 2026-10-11
Status: Correctness, compact briefing hierarchy, and upcoming camp dates are implemented locally under ADRs 0012–0014. Dashboard API adoption is implemented locally under ADR 0015. Phase policy, organizer-update eligibility, broader backend migration and device acceptance remain pending; nothing deployed.
Baseline: mobile migration branch at `738d3d0`. Scope is the native member Home and its shared readiness/data dependencies; applicant status remains its own experience.

## What the app is for

Waffles & House Mobile helps people join camp, get ready, coordinate contributions, and feel part of the camp. Preparation is useful because it supports participation, rather than being the whole experience. On playa, the app should make a commitment or needed resource easy to find, including with unreliable connectivity.

The four tabs already provide a useful division:

| Surface | Primary question |
|---|---|
| Home | What matters for me now? |
| Crew | Who is here, and how do I find my campmates? |
| Plan | What am I doing, and when? |
| Camp | Where are the camp's information, resources, and services? |

Home should be a welcome and a short briefing. It should point into the other surfaces rather than reproduce their full contents. Character is part of the welcome: cats, waffles, music, camp language and familiar imagery give the app a sense of belonging.

Evidence: [project intent](../../context/intent/project-intent.md), [member shell](<../../app/(member)/index.tsx>), [Crew](../../components/member/scenes/crew-scene.tsx), [Plan](../../components/member/scenes/plan-scene.tsx), [Camp](../../components/member/scenes/camp-scene.tsx).

## Audit of the current experience

This is a source/behavior audit, not a device usability study or a claim about production usage. No analytics or member interviews were used.

| Finding | Evidence | Implication |
|---|---|---|
| Strong camp identity: personal greeting, cats, disco ball, yellow/ink stamped surfaces, display typography | [HomeScene](../../components/member/scenes/home-scene.tsx) | Keep the visual language. Rework hierarchy and density before proposing a new visual system. |
| Large illustrated cards mix documents, dues, shelter, profile chores, next shift, WhatsApp, Meownual and a spreadsheet | [useFeedCards](../../hooks/use-feed-cards.ts) | Important information competes with permanent links and decorative images. |
| Incomplete cards precede completed cards, but ordering does not express deadlines or urgent commitments | [useFeedCards](../../hooks/use-feed-cards.ts) | A shift today can sit behind undated chores and links. |
| A completed member still gets the same chores and permanent resources | [useFeedCards](../../hooks/use-feed-cards.ts) | Home has no distinct ready, on-playa or offseason experience. |
| Feed requires both aggregate dashboard and profile data; profile errors are not returned by the feed | [useFeedCards](../../hooks/use-feed-cards.ts) | Failure of one dependency can remove the entire feed instead of preserving useful sections. |
| Dashboard tracks section failures, but Home/feed do not consume them; Home ignores the returned feed error | [legacy dashboard query](../../lib/queries/dashboard.ts), [dashboard hook](../../hooks/use-dashboard.ts), [HomeScene](../../components/member/scenes/home-scene.tsx) | Unknown status can look completed or empty. Readiness can remain a spinner after a failed initial read. |
| Failed document queries become count zero; feed treats zero as all signed. Missing dues balance renders `$0.00 unpaid` | [dashboard hook](../../hooks/use-dashboard.ts), [useFeedCards](../../hooks/use-feed-cards.ts), [readiness screen](<../../app/(member)/readiness.tsx>) | Trust failures take priority over decorative changes. |
| Home camp-info progress uses seven checks; readiness uses four; onboarding has separate gates and required-profile checks | [useFeedCards](../../hooks/use-feed-cards.ts), [readiness](<../../app/(member)/readiness.tsx>), [onboarding status](../../hooks/use-onboarding-status.ts), [gate onboarding](<../../app/(member)/onboarding/index.tsx>) | “Complete” has multiple meanings. Agree on required versus helpful items before displaying another percentage. |
| An empty dietary array counts as unfinished, and photo/T-shirt fields contribute to camp-info progress | [useFeedCards](../../hooks/use-feed-cards.ts), [onboarding status](../../hooks/use-onboarding-status.ts) | Distinguish confirmed “none” from unanswered. Confirm actual camp requirements rather than equating profile richness with readiness. |
| Next-shift card has an empty press handler | [useFeedCards](../../hooks/use-feed-cards.ts) | A prominent invitation to act must have a working destination. |
| “Packing List” opens a spreadsheet. Packing hooks/components exist, but no live native packing route was found; Meownual opens general documents | [useFeedCards](../../hooks/use-feed-cards.ts), [packing hooks](../../hooks/use-packing.ts), [member shell](<../../app/(member)/index.tsx>) | Do not assume native packing is a live feature just because retained code exists. Decide its value before migrating or restoring it. Make resource destinations match labels. |
| Countdown guesses August 24 when an applicable Burn Week date is unavailable | [burn countdown](../../lib/burn-countdown.ts) | An attractive tile currently presents a guessed date as authoritative. Unconfigured dates need an honest state. |
| Pull-to-refresh only refreshes the aggregate dashboard, although Home also reads profile, dates and inbox | [HomeScene](../../components/member/scenes/home-scene.tsx), [useFeedCards](../../hooks/use-feed-cards.ts) | A single last-updated label does not establish freshness for the whole screen. |
| Crew's nearby filter and Camp's profile card consume the dashboard just to obtain profile fields | [Crew](../../components/member/scenes/crew-scene.tsx), [Camp](../../components/member/scenes/camp-scene.tsx) | Dashboard migration has a wider dependency boundary than Home; those surfaces should use the profile read. |

## Proposed Home hierarchy

Keep the greeting/avatar and inbox shortcut. Below them:

1. **One camp hero.** A meaningful phase/context message, one relevant camp illustration, and an authoritative milestone if available. The hero yields to an imminent personal commitment.
2. **Your next action.** One clearly labeled primary action with its consequence or due date. Up to two secondary actions in compact rows; “See all preparation” opens the full checklist.
3. **Today / coming up.** Next personal shift, plus at most two relevant camp dates. Show readable day/time, location only when known, and a real destination into Plan/detail. During camp, this section moves above preparation.
4. **From camp.** At most one current organizer message worth surfacing, linked to the inbox. The bell retains the full unread count. Do not treat every notification as a camp announcement.
5. **Your camp.** A compact route to useful resources and Crew. Keep Meownual/community access here or in Camp; do not manufacture a social feed to fill space.

Completed preparation collapses to a short acknowledgment and a link to details. A member with no action has a deliberate welcome state, not an empty feed. Static camp resources remain accessible when personal reads fail.

An example during preparation (illustrative copy/data, not a real deadline):

```text
Hey, Mooncat                              Inbox (2)

[Camp illustration]  Getting closer to dusty hugs.
Camp opens Aug 23 · only when configured

NEXT UP
Sign your camp agreement                 [Review & sign]
2 other preparation tasks                [See all]

COMING UP
Kitchen shift · Tue, 10:00                [Open Plan]
Camp briefing · Thursday                 [Details]

FROM CAMP
Container drop-off details are ready     [Read update]

YOUR CAMP
Meownual · Packing · Crew
```

On a ready member's Home, replace the task block with “You're ready for camp” and emphasize their next commitment or useful resource. Amounts, signatures, deadlines and emergency information use direct language; playful copy belongs around them.

## Priority and eligibility rules

- An urgent organizer notice or imminent personal shift can take the primary slot. Routine unread messages cannot displace a time-sensitive commitment.
- Next come applicable overdue/soon-due requirements, then unresolved blockers, then helpful preparation. Tie-break deterministically; do not randomly reorder tasks.
- Use actual configured deadlines. With no deadline, say what needs doing without inventing urgency.
- Attendance state is explicit: attending, undecided, not attending, unknown. A non-attending member should not be nagged about camp dues/shelter/travel tasks that do not apply.
- Required, optional, not applicable, completed, pending save, and unavailable are distinct. Unknown never counts as complete, zero owed or absent obligation.
- Do not show a global readiness percentage until its denominator and applicable requirements are agreed and shared across Home, readiness and onboarding. Prefer “2 required steps left” with an explainable checklist.
- Existing server eligibility remains authoritative. This plan does not silently change admission, payment, shift or shelter gates.
- A packing resource belongs in near-departure preparation. Retain a clearly labeled working resource link initially. A native checklist needs an explicit value/scope decision before restoration or migration; display progress only if genuinely required items can be distinguished from optional gear.

## Adapt to the camp cycle

Adaptive Home is the recommended assumption pending product direction. Phase must come from configured camp dates/settings, with a neutral fallback when configuration is missing; an inferred device-year date is insufficient.

| Situation | Lead with | Reduce or hide |
|---|---|---|
| Undecided attendance | Attendance decision and camp information | Inapplicable travel/shelter nags |
| Attending, preparing | Applicable required steps, next deadline, then upcoming plans | Completed chores and repeated static resources |
| Ready, before arrival | Next milestone, packing/resource access, camp update | Full preparation card feed |
| Build / camp / strike | Today's contribution and current organizer information | Countdown and already-completed preparation |
| Offseason or not attending | Real camp updates, community/resources, next configured milestone | Annual obligations that do not apply |
| Configuration unavailable | Neutral welcome, known actions and resources | Guessed phase, guessed countdown or invented events |

The first release can implement preparation + ready + unknown states. Add configured camp/offseason ordering within the same consolidated change only if the data already supports it; otherwise keep it out of the initial build.

## Keep the character

- Retain the camp palette, display type, stamped edges/shadows, familiar cat imagery and personal playa-name greeting. Improve dark mode and large-text behavior using the existing theme conventions.
- Use one expressive hero and small accents, rather than a large unrelated image on every operational row. Preserve semantic visual anchors for major sections.
- Warm copy: “You're ready for dusty hugs” alongside an unambiguous readiness summary; “Your next camp contribution” alongside the actual shift.
- A ready-state celebration should be brief and nonblocking. Do not add recurring gamification, streaks, leaderboards, randomized tasks or an endless feed.
- Respect reduced motion, readable contrast, screen-reader labels and large text. Color and animation cannot carry the only status signal.
- Personality should make Home feel like camp while the hierarchy makes obligations easy to understand.

## Delivery plan

### 1. Agree on meaning before migrating the aggregate

Inventory the existing gates, profile checks and camp policies. Classify each as required, helpful or conditional; settle dietary “none,” photo/T-shirt requirements, attendance exclusions and readiness denominators. Confirm authoritative phase dates and which organizer message qualifies for Home. Record the agreed behavior in feature intent; record technical ownership in an ADR before implementation.

### 2. Define the smallest data contract that supports this Home

Specify profile/attendance, applicable preparation tasks, next personal commitments, relevant dates, and one eligible camp update. Each independently loaded section needs known/error/stale status and source update time. Bind reads to the authenticated member and camp. Keep cached data visible with an honest freshness/offline label; identify pending changes without claiming they are saved.

Reuse existing profile, gates, shifts, dates and inbox contracts where they have the right meaning. The current dashboard/payments canonical adapters still reject reads; address the gaps needed for agreed content. Do not migrate every field in the legacy aggregate simply because it exists. Move Crew/Camp identity consumers to the profile query. Decide server aggregation versus composed reads in the ADR, after scope is settled.

### 3. Build the hierarchy and reconcile readiness together

Replace the current card feed with the proposed short sections, wire every action, align the full checklist/onboarding semantics, and collapse completed work. Keep packing a verified resource link unless a native feature is separately justified; give Meownual a verified destination. Refresh all displayed dynamic sections and expose section-specific recovery. Keep the shell/tabs and existing character assets.

Consolidate this work on the existing migration branches, ideally one coordinated PR per affected repository. A separate PR is justified only for a required backend prerequisite that must deploy first. No feature-by-feature PR stack is needed.

### 4. Verify with scenarios and members

Check: undecided attendance; non-attending; required items outstanding; all ready; shift today; no upcoming commitments; missing dates; dues/document failure; profile failure; stale offline cache; pending edits; account/camp transition; dark mode; large text; reduced motion; screen reader; action navigation.

Required outcomes:

- A member can identify their next action without scrolling through completed chores.
- Every displayed action opens the promised task/detail.
- Failed/unknown payment or document reads cannot produce a success badge or fabricated balance.
- Home, readiness and onboarding agree on completion for the same member.
- Dates and phases are authoritative or clearly unavailable.
- Useful sections survive unrelated failures; refresh/freshness labels describe what actually refreshed.
- The ready member sees a welcoming, useful Home.
- No private information from another account/camp appears after transition.

Run the affected automated checks and native export, then review on a device. Use a short walkthrough with a few members to check findability and whether it still feels like Waffles & House. If event measurement is added later, measure task completion and findability; more screen time is not itself success. No existing usage data establishes these outcomes yet.

## Open product choices

Recommended defaults: phase-aware Home; required work separated from optional enrichment; a verified packing resource rather than restoring an unproven native feature; one organizer update; one expressive hero. Confirm camp policy and available phase/message data before implementing. These are proposals, not changes to current behavior.

## Related

- [Feature: Readiness and member home](../../context/intent/feature-readiness-and-home.md)
- [Decision: Backend boundaries](../../context/decisions/002-auth-and-backend-boundaries.md)
- [Decision: Theme and components](../../context/decisions/005-theme-and-components.md)
- [Pattern: Query options and invalidation](../../context/knowledge/patterns/query-options-and-invalidation.md)
- [Migration ledger](../migrations/playaos-mobile.md)

## Implementation progress — 2026-10-11

[ADR 0012](../adr/0012-home-status-and-refresh.md) implements honest status, partial availability,
working shift/camp-info destinations, all-source refresh, and removal of guessed countdown dates.
Home retains its existing visual assets/card layout. Readiness requirements, phase selection,
organizer-message eligibility and the compact hierarchy remain unimplemented. This slice does not
claim that the separate readiness/onboarding definitions are reconciled or the aggregate is migrated.


### 2026-10-11 — Home briefing hierarchy
Implemented locally: one illustrated known next action, compact remaining preparation/resources,
a separate personal shift section, and expandable completed destinations. Camp greeting, configured
countdown/disco ball, and stamped surfaces remain. Unknown statuses and recovery remain visible.
No requirement policy, overall readiness score, phase inference, or backend aggregate migration changed.
Upcoming camp-date rows and organizer-update eligibility remain follow-up work.
See [ADR 0013](../adr/0013-home-briefing-hierarchy.md).


### 2026-10-11 — Upcoming camp dates on Home
Home now previews up to two visible, valid upcoming camp dates (including the member's local today)
alongside personal shifts. Each date opens Plan. Cached dates remain visible with refresh recovery.
When no upcoming Burn Week target exists, the hero labels that specific date as unconfirmed rather
than claiming all camp dates are unavailable. [ADR 0014](../adr/0014-home-upcoming-camp-dates.md)
records selection and navigation. Existing date fields have no authoritative phase/end boundaries;
at-camp/off-season priorities remain deferred. No backend cutover or deployment in this slice.


### 2026-10-11 — Member-shell identity separated from legacy preparation
Home greeting, Camp profile card, and Crew nearby-city filtering now read the existing API profile
query. Crew and Camp no longer request the legacy dashboard aggregate for identity alone. Home
keeps the aggregate only for preparation/shift status and its preparation timestamp; refresh still
settles dashboard/profile/dates/inbox reads. No fallback to stale legacy identity on profile failure.
The existing composite profile query includes topic/email preferences; separating those reads is
not part of this slice. Canonical dashboard parity and verified organizer-update priority remain
unimplemented. No endpoint, requirement policy, auth activation, push, or deployment changed.
