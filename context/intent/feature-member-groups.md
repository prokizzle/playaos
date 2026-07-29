# Feature: Member Groups

## What

Households, RVs, and crews that join camp as a unit rather than as unrelated individuals.

A group has a leader who acts as the single point of contact for their people. The leader can bring
members into the group directly, and maintain their logistics and contact details — phone,
dietary needs, EpiPen status, shirt size, emergency contact, and arrival/departure dates — without
each person completing onboarding independently.

Leaders cannot change identity or permissions. Members keep full self-service on their own profile;
leader edits are additive.

## Why

Camps do not join as atomised individuals. Couples, families, and RV crews arrive together, and
one person in that unit is already doing the coordination informally.

Requiring every individual to onboard separately produces incomplete rosters — the partner who
never made an account, the friend whose dietary restriction nobody recorded. Letting the person who
already has the information enter it directly is faster and produces better data, provided it
cannot become a backdoor to escalate access.

## Acceptance Criteria

- [ ] A group leader can see the members of the group they lead
- [ ] A leader can add a new member to their group
- [ ] A newly added member is invited to claim their account
- [ ] A leader can maintain their members' logistics and contact details
- [ ] A leader cannot change any member's identity, role, or permissions
- [ ] A leader cannot reach members outside their own group
- [ ] Members retain full control of their own profile

## Related

- [Project Intent](project-intent.md)
- [Decision: Member Groups and Leader Authority](../decisions/007-member-groups.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Feature: Camp Logistics](feature-camp-logistics.md)
- [Pattern: Field Allowlist Authorization](../knowledge/patterns/field-allowlist-authorization.md)
- [Anti-Pattern: Silent Partial Write](../knowledge/anti-patterns/silent-partial-write.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
