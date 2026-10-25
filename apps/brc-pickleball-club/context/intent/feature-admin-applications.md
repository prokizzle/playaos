# Feature: Administrator application review

## What
Club administrators review applicants for the configured camp year, record internal assessments and make supported application decisions from the club portal.

## Why
Camp organizers need current applicant information and reliable decision history without switching systems or accidentally repeating an uncertain operation.

## Acceptance Criteria
- Only verified camp administrators can read or change applications and private assessments.
- Applicant identity and enriched contact details come from the camp service, without additional private member lookups.
- Current camp-year selection, transition permissions, capacity and invitation delivery remain service-owned.
- Missing capabilities disable writes; unavailable data never appears as an empty queue or empty activity history.
- Triage and annotations serialize changes for each application and remain read-only until saved state is reloaded.
- The club's application list and detail URLs, triage vocabulary and internal history remain available.
- Legacy import is visibly unavailable until its supported migration is configured; public interest submissions are unchanged.

## Related
- [Membership lifecycle](../../../../context/intent/feature-membership-lifecycle.md)
- [Camp websites](../../../../context/intent/feature-camp-websites.md)
- [Shared workflow boundaries](../../../../docs/decisions/122-shared-camp-portal-components.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
