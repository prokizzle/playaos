# Pattern: Field Allowlist Authorization

## Description

When one user may edit *some* of another user's fields, the permitted set is an explicit
allowlist in the domain layer that **rejects** anything outside it, rather than silently dropping
unknown keys.

## When to Use

Any delegated-edit capability — one person editing another's record with less-than-full authority.
Currently: group leaders editing their members.

## Pattern

1. Declare the allowlists as exported `const` arrays, plus an explicit forbidden list for the
   identity/authorization fields, so both are testable.
2. Run the **relationship check first** — never touch data before authorization.
3. Build the update by picking allowed keys. An unknown key **throws**; it is not ignored.
4. Resolve everything that can fail *before* the first write, so a later validation error cannot
   leave a partial write behind.
5. Keep the allowlist in the domain function, not the form handler, so every surface inherits it.

Rejecting rather than dropping is the point: a caller can never quietly believe it changed
something it did not.

## Example

```ts
// packages/portal-data/src/queries/member-groups-edit.ts
export const LEADER_EDITABLE_PROFILE_FIELDS = [
  "phone", "dietaryRestrictions", "hasEpipen", "tshirtSize",
  "emergencyContactName", "emergencyContactRelationship", "emergencyContactPhone",
] as const;
export const LEADER_EDITABLE_CAMP_YEAR_FIELDS = ["arrivalDate", "departureDate"] as const;
export const LEADER_FORBIDDEN_FIELDS = [
  "role", "status", "email", "supabaseUserId", "referralCode",
  "adminRoles", "isDeveloper", "orgId", "id",
] as const;

// 1. Relationship gate first — never touch data before authorization.
const groupId = await assertLeadsGroupContaining(leaderProfileId, targetProfileId, orgId);

// 2. Reject anything outside the allowlist, before building any update.
for (const [key, value] of Object.entries(fields)) {
  if (value === undefined) continue;          // absent = "don't touch"
  if (PROFILE_FIELD_SET.has(key)) profileUpdate[key] = value;
  else if (CAMP_YEAR_FIELD_SET.has(key)) campYearUpdate[key] = value;
  else throw new ValidationError(`Field "${key}" can't be edited by a group leader.`);
}
```

A test asserts the allowlists stay disjoint and contain no forbidden field, so adding a column
cannot silently widen leader authority.

## Files Using This Pattern

- `packages/portal-data/src/queries/member-groups-edit.ts` — the allowlist and enforcement
- `apps/portal/src/app/member/group/actions.ts` — form parse kept narrow; domain is the real gate

## Related

- [Decision: Member Groups and Leader Authority](../../decisions/007-member-groups.md)
- [Feature: Member Groups](../../intent/feature-member-groups.md)
- [Anti-Pattern: Silent Partial Write](../anti-patterns/silent-partial-write.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
