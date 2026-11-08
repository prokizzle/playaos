# Pattern: One lock order for member, event and participation rows

## Description

Every transaction that locks more than one of these rows takes them in one global order:

1. the org row, FOR KEY SHARE (`lockOrgKeyShare`): every writer that inserts a row with an `org_id` foreign key, or that can wait behind an org FOR UPDATE holder. Cap checkers and organizer decisions take it FOR UPDATE instead;
2. the member's **profile** row, FOR UPDATE;
3. the member-year advisory lock, then the annual `member_camp_years` row;
4. the **event** row: FOR SHARE for a write (`assertEventWritable`), FOR UPDATE for an archive or a seat-taking registration. A writer that locks several events locks them in ascending id order, in one statement, before any participation (`lockMainEventsInOrder`);
5. the **participation** row, then its details row.

A writer may skip a step. It never takes a later step before an earlier one.

The short form: **org first, profile before event, events in id order, event SHARE before participation.**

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
| Source-event edit (`lockEventAndSource`) | event and source FOR UPDATE, in id order |

Rows that only one writer family locks, such as a shelter or a bike rental, may come before the event. Shelter writers take the shelter row, then the event SHARE, then participation SHARE. Nothing else locks shelter rows on these paths.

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
- **Writers whose order you only checked against archive.** Archive locks one row, so it can never form a cycle. Check a new writer against registration too.

## Instances

- playa-0i3qp.11.2.33 PR1: `writeEventScope` first took the event before the profile, which deadlocked against registration. It now follows the order above. `participation/archived-event-write.integration.test.ts` covers it.
- playa-0i3qp.11.2.33 PR1, second review round: the writers reached the org last, through their inserts' foreign keys. That deadlocked against an organizer decision holding the org and waiting for the event, and against an admin edit holding the org and waiting for the profile. The second cycle predates this PR. A history save also locked its events in year order, which deadlocked against a source-event edit. `participation/org-and-event-lock-order.integration.test.ts` covers all three.
- playa-0i3qp.11.2.33 PR1, third review round: the group leader's date edit (introduced by the round-two fix), the legacy admin full edit and the annual payer request each locked a profile before the org. The last two predate this PR. The same integration test reproduces each one, and `participation/org-lock-callers.test.ts` pins the caller set.

## Related
- [Anti-pattern: archive check outside the write transaction](../anti-patterns/pre-transaction-archive-check.md)
- [Feature: Event operations](../../intent/feature-event-operations.md)

## Status
- **Created**: 2026-11-08
- **Status**: Active
