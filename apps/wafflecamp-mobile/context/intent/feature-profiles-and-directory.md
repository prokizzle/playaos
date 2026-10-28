# Feature: Member profiles and crew directory

## What
Members maintain their profile, photo, social information, and attendance history. The crew directory supports finding campmates and opening member details.

## Why
Help people recognize, contact, and coordinate with their campmates while keeping their own information up to date.

## Acceptance Criteria
- [x] Directory failures offer retry and distinguish unavailable information from an empty result; saved campmates remain visible after refresh failures.
- [x] Members can edit profile information and upload or remove a photo.
- [x] Directory search and filters narrow the member list.
- [x] Member details show shared campmate information without private contact information.
- [x] Real or playa names can find campmates, including beyond the first page.
- [x] Nearby and attendance filters narrow the full roster before showing pages.
- [x] Members see shortened real names where required by directory privacy conventions.
- [x] Profile saves report failure instead of presenting an unsuccessful save as complete.

- [x] Clearing an optional profile value removes it on save.
- [x] New offline profile saves retain attendance edits together with profile changes.

- [x] Member identity remains available independently of preparation information.

## Related
- [Decision: Remaining member API boundaries](../decisions/015-remaining-member-api-boundaries.md)
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Application wizard and city input](../decisions/004-application-and-city-input.md)
- [Decision: Existing migration boundary and discovery retirement](../decisions/009-migration-and-discovery-retirement.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
