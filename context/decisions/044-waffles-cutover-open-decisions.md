# Decision: Waffles cutover open decisions (D1, D4, D5, D6)

## Context

The Waffles flip was blocked on four decisions that had been named but never written down. Full record: [ADR-103](../../docs/decisions/103-waffles-cutover-open-decisions.md).

## Decision

- **Rule:** after the flip, no waffles-admin path touches the legacy database. Every feature is swapped onto PlayaOS, linked out to the PlayaOS portal, or hidden. A guard test enforces this.
- **D1 packing bins:** they become PlayaOS containers and placements, served on `/api/v1`. The import keeps each bin's name and each placement's year; transport type and sort order are dropped. Containers are account-global, so bin year-scoped visibility is lost, including for empty bins. The v1 adapter, import and organizer swap are flip prerequisites.
- **D4 Google tokens:** they are not imported. Admins and interviewers reconnect in PlayaOS and the interviewer-token health cron is armed and verified before the flip; the camp-calendar token refreshes on demand and is not covered by that cron.
- **D5 contacts sync on approval:** wanted, deferred past the flip (PLA-1390). It is to be rebuilt on a camp-level credential as a background job; manual portal sync covers the gap.
- **D6 features with no endpoint:** each one gets a swap, link-out or hide entry in ADR-103's table. The D1 organizer adapter/import/swap, D4 Google reconnect/monitoring, self-service account deletion, the seven-tab SheetDB trigger, and resolution of realtime PLA-1383 remain explicit flip prerequisites.

## Implementation amendment

Legacy undecided packing progress keeps the supported `need` status and prefixes a member-visible
`not yet reviewed` annotation without replacing existing notes. Source status snapshots remain
private migration evidence; reruns do not overwrite already imported or member-edited progress.

The final web implementation uses 15-second visible-page polling and immediate successful-write
refresh, an auth-owned global deletion retry surface, and explicit retained legacy mobile deployment
routing. Production acceptance remains evidence-gated; no installed-mobile hostname or 72-hour
watch is inferred from source. The [readiness runbook](../../docs/runbooks/waffles-final-cutover-readiness.md)
records the live checks separately from code validation.

## Outcomes — 2026-10-18 candidate gate audit

Member bootstrap and dashboard reminders now apply the same published/active document boundary
as member signing and document pages. Drafts must not become unsignable onboarding gates.
Read-only target checks found existing Wafflecamp imports with null publication/content fields.
A separate guarded operational repair backfilled only content, published_at and requires_esignature
for the two mapped active required agreements, using 6 and 12 original sections respectively.
Whole-row/map/org CAS checks protected target edits; immediate source fingerprints were unchanged;
all 99 existing signatures per document were preserved. Canonical schema validation and local PDF
rendering passed (2 and 3 pages), without creating member signatures. Final frozen reconciliation
and actual signed-document browser acceptance remain prerequisites to the cutover.

The same publication/active/org predicate applies to portal document lists, camp preparation,
reminders, mobile counts and bike waiver readiness. Portal signing validates the document before
any upload/signature insertion; source downloads use the existing authenticated member-scoped
operation. Administrative draft setup/editing is unchanged.

Generated legacy contract sections retain the source document name and `generated` provenance
so both PDF engines select content rendering instead of attempting a missing uploaded file. The
candidate's two existing generated agreements receive the same guarded provenance repair.

Explicit portal document creation, activation and waiver publication establish the publication
timestamp used by member reads. API draft creation without explicit activation remains a draft;
ordinary content edits do not silently publish it. Deactivation retains existing portal history.

## Related
- [Pattern: Member-visible documents](../knowledge/patterns/member-visible-documents.md)

- [042 Waffles cutover compatibility](042-waffles-cutover-compatibility.md)
- [043 Waffles sign-in through PlayaOS OAuth](043-waffles-playaos-oauth-sign-in.md)

- [Feature: Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Feature: Camp logistics](../intent/feature-camp-logistics.md)

- [Feature: Communications](../intent/feature-communications.md)
- [Feature: Reporting and audit](../intent/feature-reporting-and-audit.md)

## Status

- **Created**: 2026-10-08 (Phase: Build)
- **Status**: Accepted
