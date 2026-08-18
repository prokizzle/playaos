# Feature: Reporting and Audit

## What

Operational visibility for camp leadership: dashboards summarising readiness, reports across
members, finance, labor, and logistics, data export, and a history of significant changes.

## Why

Camp leadership makes irreversible commitments — food orders, infrastructure rental, land
allocation — against numbers that shift as members come and go. Those decisions need a current
picture, not a stale spreadsheet.

Audit history exists because camps are volunteer organizations with rotating leadership and real
money. When something is wrong, being able to see what changed and who changed it resolves
questions that would otherwise become interpersonal disputes.

## Acceptance Criteria

- [ ] Leadership can see current camp status at a glance
- [ ] Long operational dashboards start collapsed, with a sticky in-page index and per-section alert counts
- [ ] Reports are available across members, finance, labor, and logistics
- [ ] Data can be exported for outside use
- [ ] Significant changes are recorded with who made them
- [ ] Figures reflect the correct camp year

## Related

- [Project Intent](project-intent.md)
- [Feature: Multi-Tenancy and Org Context](feature-multi-tenancy.md)
- [Feature: Camp Logistics](feature-camp-logistics.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Pattern: CSS Motion Variants](../knowledge/patterns/css-motion-variants.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-18 (collapsed drill tables + sticky section index)
- **Status**: Active (already implemented)
