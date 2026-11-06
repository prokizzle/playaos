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

- [x] Members can report a portal bug and describe a crash from a visible, styled action on the crash screen; crash reporting requires an enabled SDK and an exception accepted by browser filters
- [ ] Leadership can see current camp status at a glance
- [ ] Long operational dashboards start collapsed, with a sticky in-page index and per-section alert counts
- [ ] Reports are available across members, finance, labor, and logistics
- [ ] Data can be exported for outside use
  - SheetDB is the one-way DB→Google-Sheets surface. All seven Waffles tabs are mapped in
    `packages/portal-data/src/sheetdb/unified-export.ts` and synced by `service.ts` (PLA-1187);
    the camp's SheetDB config is an `org_integrations` row with the API ID in Vault
    ([decision 030](../decisions/030-per-org-integration-config-without-credentials.md)). The
    admin export page and member-admin `POST /api/v1/admin/bookkeeping/sheets/sync` use the
    seven-tab Vault-backed service. The API sync can export one selected event instead of the
    active year. With no event chosen, both triggers resolve the active year to its single event and
    refuse a year with several, so two events in the same year never share a sheet. Waffles uses the same trigger. Production integration
    configuration and a real seven-tab rehearsal remain pending; see the
    [cutover evidence runbook](../../docs/runbooks/waffles-final-cutover-readiness.md).
- [ ] Significant changes are recorded with who made them
- [ ] Operators can verify database-change audit metadata without exposing credentials or query values
- [ ] Audit delivery and retention are verified independently of event generation
- [ ] Figures reflect the correct camp year
- [x] Logistics, dashboard, build/strike and bookkeeping reports can be read for one selected event, and a year with several events is refused rather than combined
- [ ] Application-audit findings reach each camp's admins (digest), and webhook / scheduled-job failures reach a watched ops channel (Sentry)

## Related
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)

- [Anti-pattern: Extension presence is not coverage](../knowledge/anti-patterns/installed-extension-is-not-audit-coverage.md)

- [Decision: Safe database audit metadata](../decisions/049-pgaudit-metadata.md)

- [Decision: Waffles cutover open decisions](../decisions/044-waffles-cutover-open-decisions.md)

- [Project Intent](project-intent.md)
- [Feature: Multi-Tenancy and Org Context](feature-multi-tenancy.md)
- [Feature: Camp Logistics](feature-camp-logistics.md)
- [Feature: Communications](feature-communications.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Pattern: CSS Motion Variants](../knowledge/patterns/css-motion-variants.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-11-05 (event-scoped logistics, reports, bookkeeping summary and sheet sync over the API)
- **Status**: Active (already implemented)
