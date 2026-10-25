# Feature: Member documents and agreements

## What
Members review the camp's published agreements and resources, sign required documents, and retrieve their signed copies from the club portal. The existing documents and waivers destinations remain available.

## Why
Members need a reliable record of their agreements without leaving the club experience or being asked to repeat a saved signature after an unavailable status read.

## Acceptance Criteria
- Only the acting member's authorized camp documents and signature receipts are available.
- Current resources follow the configured camp year; past resources remain accessible.
- Publication, signing eligibility, signature status and preparation gates remain service-owned.
- Read failures remain visibly unavailable rather than appearing unsigned, complete or empty.
- A saved signature is retained while canonical status refresh is retried without another signing write.
- Existing waiver and document links remain local and usable.

## Related
- [Camp websites](../../../../context/intent/feature-camp-websites.md)
- [Shared workflows decision](../../../../docs/decisions/122-shared-camp-portal-components.md)
- [Member document visibility](../../../../context/knowledge/patterns/member-visible-documents.md)

## Status
- Created: 2026-10-24
- Status: Active
