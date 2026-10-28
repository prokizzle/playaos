# ADR 0009: Directory reads through a safe member API

Date: 2026-10-10
Status: accepted

## Context
Crew and shelter-invite lists search campmates and open their details. Canonical authentication
cannot query legacy profile tables. General admin profile APIs are not directory-safe.

## Decision
Read list/detail data from `/api/member/directory`, with an optional verified profile ID for detail.
The companion delegates to PlayaOS's explicit directory mode (ADR-106), preserving name/playa-name,
city, attendance and relationship filters before pagination. Member names follow the companion's
existing abbreviation convention; private contacts are not part of the directory contract.

Use server totals for next-page decisions, preserve server IDs and photo origins, and propagate
errors without direct-storage fallback. Use new account/API-host-scoped keys so legacy cached rows
cannot satisfy these queries. Native sign-in activation and remaining cache/queue migration are
separate. Retained unused shelter/shift-type filter helpers stay legacy until independently migrated.

## Alternatives
Full private profiles over-fetch; client-side filtering miscounts pages; fallback risks cross-backend
identities. None is used. Backend deployment must precede mobile release.

## Verification
Test filters and encoding, exact-full last pages, detail not-found, privacy/null normalization,
non-UUID disabling, account/host cache isolation, and propagated failures. Verify full mobile
coverage gates, lint, types, Context Mesh and an iOS export without claiming device acceptance.

## Related
- [Decision](../../context/decisions/002-auth-and-backend-boundaries.md)
- [Migration ledger](../migrations/playaos-mobile.md)
