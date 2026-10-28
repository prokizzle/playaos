# Feature: App navigation and appearance

## What
Members navigate Home, Crew, Plan, and Camp, with detail pages for individual tasks. The interface adapts to light and dark appearance and shows consistent loading, error, and toast feedback.

## Why
Make common camp tasks easy to find and keep the app legible across device preferences.

## Acceptance Criteria
- [x] The four member tabs remain reachable along with supported detail links.
- [x] Light and dark appearance use the shared visual system.
- [x] Forms and feedback use consistent controls.
- [x] Old discovery detail links explain retirement and offer a return to Camp.

## Related
- [Project Intent](project-intent.md)
- [Decision: Mobile stack and project layout](../decisions/001-tech-stack.md)
- [Decision: Shared MD3 theme and form components](../decisions/005-theme-and-components.md)
- [Decision: Existing migration boundary and discovery retirement](../decisions/009-migration-and-discovery-retirement.md)
- [Pattern: Theme-aware style factory](../knowledge/patterns/theme-style-factory.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
