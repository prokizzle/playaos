# ADR 0008: Read shifts through the member API

## Status
Accepted — 2026-10-09

## Context
Available and assigned shifts still use direct legacy database reads. Both views already have a
member API contract that selects the acting profile and supports canonical tenant-scoped reads.

## Decision
Read both views from `/api/member/shifts`, with an explicit view and device-local date cutoff.
Keep identity-scoped query keys and disable both queries without a signed-in account. Preserve
server IDs, counts, capacity, signup state and eligibility; do not recompute them from legacy rows.
Normalize nullable API fields at the request boundary. Missing times stay blank, and untimed shifts
are excluded from device calendar synchronization instead of receiving invented times.

Requests fail through the shared authenticated API client; there is no legacy query fallback.
The adapter must report failed profile, annual-travel or signup reads instead of presenting
incomplete eligibility or signup state as successful data. Existing shift writes/offline entries
are unchanged; their account/backend binding remains a migration gate.

## Alternatives
Keeping direct reads would send future canonical credentials to legacy storage. Guessing missing
shift times could create incorrect reminders. Silently ignoring adapter read errors could allow
members to mistake a failed signup lookup for not being signed up.

## Consequences
This removes the live available/assigned-shift database boundary without activating native OAuth.
The canonical backend chooses its active year for eligibility. Native calendar identifiers and
remaining queued-shift identity migration still need separate verification.

## Related
- [Backend boundary decision](../../context/decisions/002-auth-and-backend-boundaries.md)
- [Migration ledger](../migrations/playaos-mobile.md)
