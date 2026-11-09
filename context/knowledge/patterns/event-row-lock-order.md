# Pattern: One lock order for member, event and participation rows

## Description

Every transaction that locks more than one of these rows takes them in one global order:

1. the org row, FOR KEY SHARE (`lockOrgKeyShare`): every writer that inserts a row with an `org_id` foreign key, or that can wait behind an org FOR UPDATE holder. Cap checkers and organizer decisions take it FOR UPDATE instead;
2. the **profile** rows: the member's, and every profile an insert in the transaction references through a foreign key, in ascending id order. Registration takes its member FOR UPDATE. Shelter writers take theirs FOR NO KEY UPDATE (`lockShelterProfiles`);
3. the member-year advisory lock, then the annual `member_camp_years` row;
4. the **event** row: FOR SHARE for a write (`assertEventWritable`), FOR UPDATE for an archive or a seat-taking registration. A writer that locks several events locks them in ascending id order, in one statement, before any participation (`lockMainEventsInOrder`);
5. the **participation** row, then its details row.

A writer may skip a step. It never takes a later step before an earlier one.

The short form: **org first, profiles before event, events in id order, event SHARE before participation.** Every profile an insert FKs to is locked before the event, in id order.

**Mode rule.** Profile serialization locks use NO KEY UPDATE, so that the FK KEY SHARE taken by fee and assignment inserts never blocks. NO KEY UPDATE still conflicts with registration's FOR UPDATE and with another writer's NO KEY UPDATE, so writers serialize in id order. It does not conflict with FOR KEY SHARE: a writer that already holds a shelter can still insert a fee row pointing at a locked profile.

## When to Use

Any new writer that locks an event row together with a member's profile, annual row or participation. That includes a new archived check: put `assertEventWritable` after the member's rows and before the participation.

## Pattern

Two transactions deadlock when each holds a row the other wants next. Postgres then aborts one with `40P01`. Taking shared rows in the same order removes the cycle.

| Writer | Order |
|---|---|
| Archive (`transitionOrgEvent`) | event FOR UPDATE only |
| Registration (`lockRegistration`) | org KEY SHARE, profile, member year, event (UPDATE or SHARE), participation |
| Participation write (`writeEventScope`) | org KEY SHARE, profile, member year, annual row, event SHARE, participation |
| Year-scope mirror (`writeYearScope`, full update, onboarding) | org KEY SHARE, profile, member year, annual row, event SHARE |
| History save (`updateMemberSelfProfile`) | org KEY SHARE, profile, member years ascending, annual rows, every main event SHARE in id order, then each mirror |
| Organizer decision (`decideEventParticipation`) | org FOR UPDATE, profile, event UPDATE (confirm), participation |
| Admin member edit (`runWithOrgLock`) | org FOR UPDATE, profiles in id order, member year, annual row, event SHARE, participation |
| Group leader edit (`updateGroupMemberProfile`), legacy admin full edit (`writeAdminFullProfile`) | org KEY SHARE (when a year field changes), profile update, then the participation or annual write |
| Annual payer request (`requestPayerShelter`) | org KEY SHARE, requester and payer profiles UPDATE in id order, payer request insert, annual row |
| Event payer request (`requestEventPayerShelter`) | org KEY SHARE, requester and payer profiles UPDATE in id order, event SHARE, participation SHARE (eligibility) |
| Owner shelter create (`createOwnedShelter`, portal `createShelter`) | org KEY SHARE, owner, mates and payer profiles NO KEY UPDATE in id order, event SHARE, participation SHARE (owner and invitees) |
| Owner shelter edit (`updateOwnedShelter`, portal `updateShelter`, REST `PATCH`) | org KEY SHARE, owner and separate RV payer profiles NO KEY UPDATE in id order, shelter UPDATE, event SHARE |
| Shelter join, invite, join request (`joinShelter`, `inviteToShelter`, `requestShelterJoin`) | org KEY SHARE, the referenced profiles NO KEY UPDATE in id order, shelter UPDATE, event SHARE, participation SHARE |
| Payer request decisions (`resolvePayerRequests`) | org KEY SHARE, payer and requester profiles NO KEY UPDATE in id order, shelter UPDATE, event SHARE, requests UPDATE, participation SHARE |
| Admin shelter edit (`updateShelter`) | org KEY SHARE and payer profile NO KEY UPDATE (only when it writes an add-on fee), shelter UPDATE, event SHARE |
| Admin shelter assign and placement (`adminAssignToShelter`, `applyAdminShelterOperation`) | org KEY SHARE, member profile NO KEY UPDATE, shelter NO KEY UPDATE (assign) or UPDATE (placement operation), event SHARE, then the eligibility participation SHARE |
| Admin shelter-first writers (approve, remove, placement, clear, `adminDeleteShelter`) | shelter NO KEY UPDATE (`adminDeleteShelter`: UPDATE), event SHARE |
| REST shelter writes (`shelters/api-writes.ts`: `updateShelterFields`, `assignMemberToShelterChecked`, `updateMemberShelterStatusChecked`) | org KEY SHARE, member profile NO KEY UPDATE (assign only), shelter or assignment NO KEY UPDATE, event SHARE, then the write |
| Source-event edit (`lockEventAndSource`) | event and source FOR UPDATE, in id order |
| Application transition (`transitionApplicationForOrg`) | org FOR UPDATE (approve) or KEY SHARE (other targets), applicant, actor and assigned-interviewer profiles NO KEY UPDATE in id order, application FOR NO KEY UPDATE (`lockApplicationProfiles`), event SHARE, then the application and profile UPDATEs, member-year and audit inserts |
| Admin application workflow phase and invitation record (`runApplicationWorkflow`) | org KEY SHARE, applicant and the referrer or interviewer it sets NO KEY UPDATE in id order, application FOR NO KEY UPDATE, event SHARE (phase only; the invitation record is exempt), the writes |
| Portal admin application actions (`assignInterviewer`, `sendInterviewInvite`, the legacy `POST /api/admin/applications/[id]`) | org KEY SHARE, the profiles each updates or points a key at NO KEY UPDATE in id order, application FOR NO KEY UPDATE (`lockApplicationProfilesForWrite`), event SHARE, the writes |
| Portal red flag and interview note (`writeUnlessArchived`) | org KEY SHARE, application FOR NO KEY UPDATE, event SHARE, the write |
| Promote-to-active (`promoteToActive`) | org KEY SHARE, the promoted profiles NO KEY UPDATE in id order, their active-year applications FOR UPDATE, the writes |
| Interview booking (`createInterviewBooking`, embed `bookSlot` / `rescheduleBooking`) | slot advisory lock (`orgId:interviewerId`), org KEY SHARE, applicant and interviewer profiles NO KEY UPDATE in id order, application FOR NO KEY UPDATE, event SHARE (`lockApplicationProfilesForWrite`, refuses an archived event), the conflict check, the replaced booking's cancel (reschedule), the writes (playa-0i3qp.11.2.39) |
| Interview cancellation (`cancelPublicInterview`, embed `cancelBooking`) | org KEY SHARE, applicant profile NO KEY UPDATE, application FOR NO KEY UPDATE (`lockApplicationProfiles`), the writes. No event check: interviewer time is org-wide, so a cancel stays allowed on an archived event (playa-0i3qp.11.2.39) |
| Booking token create (v1 and embed admin `POST /booking-tokens`) | org KEY SHARE, application FOR NO KEY UPDATE, event SHARE (`withWritableApplicationEvent`), the insert. The invitation link (`getInvitationBookingUrl`) is exempt: it records a link already delivered |
| Application annotation (`withWritableApplicationEvent`: notes, tags, scores) and MCP `playaos_update_application` | org KEY SHARE, application FOR NO KEY UPDATE (`lockApplicationForEventWrite`), event SHARE, the write |
| Fee tier edit (`updateFeeTier`, settings `fee_tier`) | fee tier NO KEY UPDATE, event SHARE, the update. No org or profile lock: the UPDATE changes no foreign-key column |
| Givebutter tier mapping (catalog `set_active_tier`) | org KEY SHARE, campaign advisory lock, the tier's event SHARE, mapping insert |
| Givebutter widget upsert (`upsertWidget`) | org KEY SHARE, event SHARE, insert or update |
| Givebutter widget delete and toggle (`changeWidget`) | widget NO KEY UPDATE, event SHARE, the delete or update. No table references `givebutter_widgets`, so the delete needs no FOR UPDATE |
| Admin fee assignment (`applyAdminPaymentOperation` `assign_fee`, portal admin payments, REST `POST /api/v1/admin/payments/operations`) | org KEY SHARE, the acting admin's and the member's profiles NO KEY UPDATE in one id-ordered statement (`lockShelterProfiles`; the fee row references both through `assigned_by` and `user_id`), then the tier read, the event participation read and the fee upsert. It serializes with a member's shelter create, which holds that profile across its add-on check and write, and with a profile delete of either |
| Manual dues create (`createDuesRecord`, REST `POST /dues`, embed admin dues) | org KEY SHARE, member profile NO KEY UPDATE, collection FOR KEY SHARE (referenced-row key share, before event), the collection's event SHARE, payment insert. No collection: no collection or event lock |
| Member dues tier choice (`selectMemberDuesTier`, `POST /api/member/dues`) | org KEY SHARE, member profile FOR UPDATE (annual: it writes `selected_dues_tier`) or KEY SHARE (event: the preference row references it), event SHARE and active participation SHARE (event only), then the preference upsert or the profile update |
| Dues update (`updateDuesRecord`, REST and embed `PATCH` dues) | payment FOR NO KEY UPDATE, collection FOR KEY SHARE (referenced-row key share, before event), then the events of the collection and the dues lines SHARE in id order (`assertEventsWritable`), the update. The event steps run only for a billing edit (new amount, back to `pending`). No org or profile lock: the UPDATE changes no foreign-key column. The payment lock does not block a concurrent dues-line insert (its FK takes KEY SHARE); only reconciliation writers insert lines, so the gap is accepted |
| Admin profile delete (`deleteOrgProfile`, REST `DELETE /api/admin/members/[id]`, admin member operation `delete`, camp profile merge, placeholder bulk delete) | org FOR UPDATE (member operation only), the deleted profiles FOR UPDATE and every profile they referred NO KEY UPDATE, in id order, with the merge survivor or acting admin in the same pass (`lockProfilesForDelete`), then the child rows and the profile. Platform admin removal (`removeAdmin`) and the invite rollback use the same pass; removal of a super_admin locks every super_admin FOR UPDATE in it (playa-0i3qp.11.2.48) |
| Platform super_admin demotion (`changeAdminRole`) | every super_admin of the org FOR UPDATE, ordered by id, for the last-super_admin count; then the target update. Unordered, two demotions or removals could deadlock each other (playa-0i3qp.11.2.48) |
| REST and MCP document create (`createDocumentChecked`) | org KEY SHARE, event SHARE, insert. A document references no profile, so there is no profile step |
| REST and MCP shelter create (`createShelterChecked`) | org KEY SHARE, owner profile NO KEY UPDATE (`lockShelterProfiles`), event SHARE (the row's event, or `writableEventId` for MCP's year-only annual row), insert |
| SAP allocation upsert (`updateSapAllocation`) | org KEY SHARE, event SHARE, insert or update |
| SAP day upsert and day delete (`upsertSapDayAllocation`, `deleteSapDayAllocation`, portal `deleteDayAllocation`) | org KEY SHARE (upsert only), day advisory key, event SHARE, day row UPDATE, the write. The delete makes no foreign-key check, so it skips the org |
| SAP assignment create (`createSapAssignment`) | org KEY SHARE, member profile NO KEY UPDATE, day advisory key (with an arrival date), event SHARE, participation KEY SHARE (event rows), day row UPDATE, insert. KEY SHARE is the lock the participant foreign key takes anyway; the check is existence only, so it need not block status changes |
| SAP assignment update and delete (`updateSapAssignment`, `deleteSapAssignment`) | assignment UPDATE, day advisory key (update moving the arrival date), the row's event SHARE, the write. No org or profile lock: neither changes a foreign-key column |
| Menu item create and daily notes save (`kitchen/writers.ts`: `createMenuItem`, `saveDailyNotes`) | org KEY SHARE, acting admin's profile NO KEY UPDATE (`created_by`), the day's notes row NO KEY UPDATE (notes only), event SHARE, insert or update |
| Menu item edit and soft delete (`updateMenuItem`, `deactivateMenuItem`) | menu item NO KEY UPDATE, the row's event SHARE, the update. NO KEY UPDATE so an ingredient insert's FOR KEY SHARE on the parent is not blocked; neither write changes a foreign-key column |
| Ingredient add (`addIngredient`) | org KEY SHARE, parent menu item FOR KEY SHARE (the lock the insert's foreign key takes anyway), the parent's event SHARE, insert with the parent's event |
| Ingredient remove (`removeIngredient`) | ingredient FOR UPDATE, its menu item's event SHARE, delete. A delete makes no foreign-key check, so no org lock |
| Shopping add (`shopping/writers.ts`: `addShoppingItem`) | org KEY SHARE, event SHARE, insert |
| Shopping edit (`updateShoppingItem`) | org KEY SHARE, assignee profile NO KEY UPDATE (when set), item NO KEY UPDATE, the row's event SHARE, assignee participation SHARE (event rows: confirmed and not `not_attending`; SHARE, not KEY SHARE, so an attendance answer's NO KEY UPDATE waits instead of flipping the row after the check), the update |
| Shopping toggle and delete (`toggleShoppingItem`, `deleteShoppingItem`) | item NO KEY UPDATE (delete: UPDATE), the row's event SHARE, the write |
| Shopping conversion to inventory (`convertShoppingItemInScope`; `convertPurchasedShoppingItem` from the inventory page) | org KEY SHARE, item NO KEY UPDATE, the row's event SHARE (scoped conversion only: the inventory page's conversion of a purchased, unlinked item is reconciliation and allowed on an archived event), inventory item FOR KEY SHARE or default location and inventory insert, the link update |
| Bike reservation (`bikes/writers.ts`: `reserveEventBike`) | org KEY SHARE, member profile NO KEY UPDATE (`lockShelterProfiles`), the member's active-rental check, event SHARE, participation SHARE (event rentals: confirmed and not `not_attending`, `lockActiveParticipation`; SHARE so an attendance answer in flight is waited for), insert |
| Annual bike reservation (`/api/v1` `reserveMemberFleetBike`, portal `POST /api/member/bikes`) | org FOR SHARE (`lockOrgShare`: the canonical-event backfill holds every org FOR NO KEY UPDATE, so a year it moves to an event is seen), member profile FOR UPDATE, the legacy-year check (`assertAnnualBikeYearOpen`), the active-rental check, insert. No event lock: the rental is annual and has no bike yet (playa-0i3qp.11.39) |
| Bike checkout (`checkoutBikeRental`: portal `checkoutBike`, `/api/v1` admin bike `checkout`) | org KEY SHARE, the rental's renter read without a lock, then the acting admin's and the renter's profiles NO KEY UPDATE in id order (`checked_out_by`, the bike's `current_renter_id`), rental NO KEY UPDATE with the renter rechecked, the rental's rules, the rental's event FOR UPDATE (the mode its window trigger takes; a legacy event-less rental through the portal's event scope holds that scope's event FOR SHARE), bike NO KEY UPDATE, the bike and rental updates. Checkouts on one event run one at a time |
| Bike return (portal `returnBike`) | rental NO KEY UPDATE, then the bike update and the rental update, the order checkout uses. No event lock: a return is reconciliation |
| Bike rental status (`/api/v1` admin bike `rental_status`) | org KEY SHARE, rental FOR UPDATE, the rental's event (FOR UPDATE when the rental has a bike, so the window trigger fires; SHARE otherwise), the transition. `mark_paid` and `return` take the same org and rental locks but no event lock: settling a deposit and taking a bike back are reconciliation, allowed on an archived event |

| Bike assign (`/api/v1` `/bikes/{id}/assign`, `assignBike`) | the member's reserved annual rental NO KEY UPDATE, then the guarded bike update, then the rental update or the new rental. Rental before bike, as in checkout and return. Annual only: no event lock |

**Triggers that lock the event.** `bike_rentals_event_window_guard` (`assert_bike_rental_window_available`) runs on a `bike_rentals` insert or an update of `org_id`, `event_id`, `bike_id` or `status` when the row has an event, a bike and an active status. It takes the event FOR UPDATE, then bumps the bike row. A writer that fires it must take the event FOR UPDATE itself, before the bike (`assertEventWritable(…, { lock: "update" })`): holding FOR SHARE and letting the trigger upgrade deadlocks two such writers. `event_phases_lock_bike_window` takes the event FOR UPDATE before a phase change. No other trigger locks or updates `events`.

Rows that only one writer family locks, such as a shelter or a bike rental, may come before the event, but after the profiles. Shelter writers take their profiles, then the shelter row, then the event SHARE, then participation SHARE.

**An application's row before its event, and its profiles before the row.** An id-keyed application writer takes the org, then every profile it updates or points a foreign key at (`applications` has five: `user_id`, `assigned_interviewer_id`, `decision_made_by_user_id`, `reviewed_by_user_id`, `referred_by_user_id`), then the application row, then the event (`lockApplicationProfiles` / `lockApplicationProfilesForWrite` in `applications/profile-write-lock.ts`). A writer that sets no profile key and updates no profile skips the profile step (`lockApplicationForEventWrite`). Only the new value of a key needs a lock; clearing one takes none. The member application routes and a profile delete hold the applicant's profile and then reach the application (`applications_user_id_fkey` cascades), so a writer that held the application before the profile deadlocked against them. Promote-to-active, the interview booking and the public cancellation follow the same order.

**A profile delete locks its referees with it.** `profiles_referred_by_user_id_fkey` is ON DELETE SET NULL, the only profile-to-profile foreign key, so deleting a profile updates every profile it referred, after the profile itself. `lockProfilesForDelete` reads the referees, locks them and the deleted profiles in one id-ordered pass, and re-reads them. A referee that appeared in that gap fails the delete with a conflict, without a retry.

A writer that learns the applicant from the application reads it unlocked, locks the profiles and the row, and re-checks it. If it changed, the writer refuses with a conflict and does not retry inside the transaction. `selectNextInterviewer` (`applications/next-interviewer.ts`) takes no row locks, so an auto-assigning writer calls it before the profile locks.

**A shelter's row before its add-on fee.** Every writer that changes both a shelter and its owner's or payer's add-on `fee_assignments` row locks the shelter first (`FOR UPDATE`), then writes or deletes the fee. That includes the admin delete (`adminDeleteShelter`), which takes the shelter lock even though it deletes the fee before the shelter.

**A shelter-first writer takes no profile lock, so it may skip the profile step.** That holds only while it inserts nothing and changes no profile foreign key. An UPDATE that leaves the FK columns unchanged runs no RI check, and a DELETE locks nothing upstream. The skip does not apply to a row inserted earlier in the same transaction: Postgres re-checks the FK on that row. The admin shelter writers (`lockShelterForWrite` in `admin/shelters/actions.ts`) and the REST shelter PATCH and assignment status writes (`shelters/api-writes.ts`) rely on this, and `shelters/archived-event-writers.test.ts` pins it. They lock the shelter FOR NO KEY UPDATE, which does not block an assignment or fee insert's FOR KEY SHARE. Only a delete, or a write that changes `shelters.id`, takes FOR UPDATE.

A writer that learns its profile ids only from the shelter or request row (`updateOwnedShelter`'s RV payer, `resolvePayerRequests`' requesters) reads them unlocked, locks the profiles, locks the row, and re-checks the ids. If they changed, it refuses with a conflict.

## Example

```ts
// packages/portal-data/src/participation/write.ts — writeEventScope
await lockProfileRow(tx, { orgId, profileId });
if (year !== null) await lockMemberYear(tx, { orgId, profileId, year });
const before = year === null ? undefined : await lockAnnualRow(tx, { orgId, profileId, year });
await assertEventWritable(tx, orgId, eventId); // event FOR SHARE, after the member's rows
const locked = await lockOrCreateParticipation(tx, target, options.create);
```

## Watch For

- **A join query that locks FOR SHARE without `OF`.** It locks every joined table's row, starting from the base table. `FROM event_participations JOIN events … FOR SHARE` takes the participation before the event. Run `assertEventWritable` first so the event lock already exists.
- **An insert with an `org_id` foreign key.** It takes FOR KEY SHARE on the org, late. A writer holding the profile or an event when it gets there closes a cycle with a decision or an admin edit holding the org FOR UPDATE. Take `lockOrgKeyShare` first.
- **A loop that mirrors several years.** Each mirror keeps its event FOR SHARE, so a loop in year order takes events out of id order. Lock them all first with `lockMainEventsInOrder`.
- **A profile update before the participation write.** `writeParticipation` takes the org first, but a caller that already updated the profile in the same transaction reaches it too late. Take `lockOrgKeyShare` before the profile update. `participation/org-lock-callers.test.ts` checks this textually for every caller.
- **Single-statement upserts depend on RI trigger name order.** An upsert with no transaction holds no lock before its own foreign-key checks, which run as triggers in name order. The org check sorts before the profile check (verified on prod 2026-11-08). Trigger names follow constraint oids, so dropping and re-adding an FK can flip that order.
- **An insert with a profile foreign key.** It takes FOR KEY SHARE on that profile, late. A registration holding the profile FOR UPDATE and waiting for the event closes a cycle with a writer that already holds the event. Lock every referenced profile before the shelter and the event. `shelters/archived-event-writers.test.ts` checks this textually for the shelter writers.
- **Deleting a child row before its parent's lock.** A DELETE locks the rows it removes. `adminDeleteShelter` deleted the add-on fee before it touched the shelter, while the member edit and delete lock the shelter and then write that fee. The two could deadlock (40P01). Lock the shelter first.
- **A lookup through the global client inside a transaction.** It needs a second pool connection while the transaction holds its own and its row locks (`anti-patterns/global-client-inside-transaction.md`). Pass `tx` (for fees, `calculateMemberFees(…, { client: tx })`).
- **Lock helpers return case-insensitive id sets.** Postgres prints uuids lowercase, but request schemas accept any case, so a plain `Set` of locked ids missed a client-sent uppercase id and refused a real member (playa-0i3qp.11.2.55). `lockShelterProfiles` (and every `lockApplicationProfiles*` helper built on it) and `lockProfilesForDelete` return a `ProfileIdSet` (`shared/profile-id-set.ts`), whose `has`/`add`/`delete` lowercase their argument, and `lockShelterFeeProfile` returns the lowercase id. Check membership with `.has()`, not by comparing a client id to an iterated id with `===`.
- **Writers whose order you only checked against archive.** Archive locks one row, so it can never form a cycle. Check a new writer against registration too.

## Instances

- playa-0i3qp.11.2.33 PR1: `writeEventScope` first took the event before the profile, which deadlocked against registration. It now follows the order above. `participation/archived-event-write.integration.test.ts` covers it.
- playa-0i3qp.11.2.33 PR1, second review round: the writers reached the org last, through their inserts' foreign keys. That deadlocked against an organizer decision holding the org and waiting for the event, and against an admin edit holding the org and waiting for the profile. The second cycle predates this PR. A history save also locked its events in year order, which deadlocked against a source-event edit. `participation/org-and-event-lock-order.integration.test.ts` covers all three.
- playa-0i3qp.11.2.33 PR1, third review round: the group leader's date edit (introduced by the round-two fix), the legacy admin full edit and the annual payer request each locked a profile before the org. The last two predate this PR. The same integration test reproduces each one, and `participation/org-lock-callers.test.ts` pins the caller set.
- playa-0i3qp.11.2.33 PR2: `createOwnedShelter` ran its eligibility join (`FOR SHARE` on the invitees' participations) before any event lock, which deadlocked against an invitee's registration. It and `requestEventPayerShelter` now take the org first and the event before the eligibility query. `shelters/archived-shelter-write.integration.test.ts` covers the invitee case.
- playa-0i3qp.11.2.33 PR2, RLS run: the create, join, invite, join request, payer decisions and owner edits each reached a profile through an insert's foreign key while holding the event. That deadlocked against the profile's registration. The create cycle predates this PR: the old eligibility join already held the event. Each writer now locks its profiles first, NO KEY UPDATE in id order. The same integration test reproduces the create and join cycles.
- playa-0i3qp.11.2.34 PR C: the transition checked the application's event before it reached the org, which deadlocked against participation confirmation (`R-approve`, `R-waitlist`). Then review found that a tag write held the event SHARE while it waited for the application row: a transition held the row and waited for the applicant profile, and registration held the profile and waited for the event FOR UPDATE (`R-tags`). Annotation writes and MCP `playaos_update_application` now lock the application row before the event. `applications/transition-lock-order.integration.test.ts` covers all three.
- playa-0i3qp.11.2.33 PR2, review: once the member edit and delete wrote the add-on fee in the shelter's transaction, `adminDeleteShelter` (fee first, then the shelter) could deadlock with them. It now locks the shelter first, and `admin/shelters/admin-delete-shelter.test.ts` pins the order. The same review moved the PATCH fee lookups onto `tx`.

- playa-0i3qp.11.2.33 PR3c: the eight admin shelter actions refused an archived event only through `requireOperationsScope`, outside the transaction, so an archive could commit between the check and the write. Each now asserts the event inside its transaction. `adminAssignToShelter` and the domain placement operation lock the org and the member first, because their inserts reach both foreign keys. `updateShelter` takes the org before the payer profile and moved its fee lookup onto `tx`. `shelters/archived-shelter-write.integration.test.ts` covers approve against a held profile lock and a placement racing an archive.
- playa-0i3qp.11.2.33 PR3a: the transition locked the application before the applicant's profile, and the workflow phase and invitation record locked the application before their referrer or interviewer profile. Either could deadlock against a profile-then-application writer (the member application routes, a profile delete), and the workflow against a transition. Review then found that promote-to-active, the interview booking and the public cancellation still locked the application first, so a transition, now profile-first, could deadlock with them; they now lock the org and the profiles first (`applications/application-writer-lock-order.integration.test.ts`). Admin `deleteProfile` deleted the applications before it locked the profile; it now locks the profile first. Every admin application writer now locks its profiles first. `applications/profile-lock-order.integration.test.ts` covers the transition (`R-profile-first`) and a workflow phase racing a transition (`R-workflow`); `applications/archived-event-writers.test.ts` pins the order textually.

## Related
- [Anti-pattern: archive check outside the write transaction](../anti-patterns/pre-transaction-archive-check.md)
- [Feature: Event operations](../../intent/feature-event-operations.md)
- [Anti-pattern: testing a stale workspace dist](../anti-patterns/testing-stale-workspace-dist.md): a stale `dist` once faked a 40P01 here

## Status
- **Created**: 2026-11-08
- **Status**: Active
