# ADR-005: Self-Hosted Document Signatures

**Status**: Accepted
**Date**: 2026-04-09
**Context**: The Documenso integration added an external dependency, separate credential surface, and operational overhead for a signing flow that only requires camp members to review HTML contracts and draw a simple signature.

## Decision

Replace Documenso with a self-hosted signing flow built on:

- HTML contract content stored in `documents.html_content`
- `react-signature-canvas` for captured drawn signatures
- Supabase storage for signature PNGs and generated signed PDFs
- Supabase-backed audit metadata in `document_signatures`

## Rationale

- Reduces third-party operational risk and credential management
- Keeps signing data inside the existing Supabase security boundary
- Simplifies contract authoring by editing HTML directly in the admin UI
- Matches the current product need without introducing vendor-specific workflows

## Alternatives considered

1. **Keep Documenso**
   - Pros: dedicated signing product, existing external workflow
   - Cons: extra dependency, separate data flow, more migration and support overhead
2. **Adopt another hosted e-sign vendor**
   - Pros: mature vendor feature set
   - Cons: same external dependency class, plus new procurement/integration work

## Tradeoffs

**Positive**:
- Lower operational complexity
- Faster admin editing and contract rollout
- Easier local development and preview testing

**Negative**:
- We own more of the signing UX and evidence capture logic
- Legal/compliance scope must remain limited to the camp's internal acknowledgment workflow
- Future advanced e-sign needs may require revisiting a hosted provider

## Migration and rollback

- Forward migration: add HTML contracts, signature storage/RLS, and generated PDF support
- Backfill: migrate legacy signed PDFs from Documenso into Supabase storage
- Rollback: keep legacy Documenso identifiers and write a new forward migration if a hosted provider must be restored later

## Validation

- Unit tests for signature validation and signing flows
- API tests for success, validation, upload failure, and insert-cleanup paths
- Production build, lint, and CI verification on PR #249

## Files

- `src/components/documents/signature-pad.tsx`
- `src/lib/documents/signatures.ts`
- `src/app/(portal)/member/documents/actions.ts`
- `src/app/api/member/documents/sign/route.ts`
- `supabase/migrations/00229_replace_documenso_with_signature_pad.sql`