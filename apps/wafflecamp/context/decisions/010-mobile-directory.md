# Decision: Safe mobile directory adapter

## Context
Native directory reads cannot use legacy tables after canonical auth activation. Private member
profile endpoints cannot substitute for campmate detail reads.

## Decision
The member directory adapter delegates to PlayaOS `GET /members?directory=true`, with name/playa-name,
literal city, attendance, exact profile, shelter and active-year shift-type filters before pagination.
It returns a fixed allowlist, abbreviates non-admin real names as before, never exposes private contact
fields, and only returns opted-in socials. Detail uses the same directory query with `id`.

PlayaOS ADR-106 documents the canonical contract on the paired migration branch. SDK 0.56 serializes
additive list params unchanged; a tested bridge is retained until `members.directory` is published.
Canonical photo URLs pass through unchanged. Legacy URLs use the legacy storage normalizer;
legacy relationship filters use embedded joins, and attendance retains calendar-year behavior.
Legacy non-attending exclusion retains the existing annual-ID approach and fails errors explicitly.
Canonical authentication/upstream rejection never falls back to legacy data.

## Rationale
One safe projection prevents admin credentials widening native directory reads and preserves
pagination totals. Server-side name/playa-name search avoids an email-match oracle.

## Alternatives Considered
Private profile reads, whole-camp client filtering and cross-backend fallback were rejected.

## Outcomes
Verification is recorded in the changelog. Deploy the canonical directory mode before the companion
adapter, then the mobile client. No native OAuth activation or backend flip is included.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Auth and access](../intent/feature-auth-access.md)
- [Decision: Auth and access](002-auth-access.md)
- [API reference](../../docs/api/README.md)

## Status
- **Created:** 2026-10-10 (Phase: Build)
- **Status:** Accepted
