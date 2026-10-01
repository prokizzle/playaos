# Waffles tenant merge — Phase 1 closure (PLA-1168)

**Status**: every P1 gap is landed or explicitly deferred; deferrals need Nick's initials.
**Date**: 2026-09-28.
**Inputs**: [`waffles-feature-freeze.md`](waffles-feature-freeze.md) (PLA-1176), [`waffles-api-coverage.md`](waffles-api-coverage.md) (PLA-1194), [`waffles-tenant-schema-diff.md`](waffles-tenant-schema-diff.md) (PLA-1177).

Phase 1 closes Waffles-unique behavior **upstream** in `@playa-os/portal-data` / `/api/v1`, so
waffles-admin swaps clients rather than re-implements. The frozen inventory labelled 46 routes
`gap`; this reconciles each gap with its closing ticket and status.

## Gap reconciliation (G1–G15)

| Gap | Closing ticket | Status |
|---|---|---|
| G1 camp-scoped packing | PLA-1197, PLA-1204 | landed |
| G2 document signing | PLA-1258 | landed |
| G3 onboarding completion writes | PLA-1259 | landed |
| G4 shelter social flow | PLA-1260 | landed |
| G5 notification read-state + member devices | PLA-1261 | landed |
| G6 member preferences | PLA-1262 | landed |
| G7 member profile photo (presigned) | PLA-1263 | landed; **admin photo jobs → PLA-1217** (resolved) |
| G8 org settings writes | PLA-1264 | landed |
| G9 email templates / preview / retry state | PLA-1265 | landed |
| G10 member bike-rental cancel | PLA-1232 | landed |
| G11 meetings / scholarships / tickets / vehicle-passes writes | PLA-1266 | landed |
| G12 realtime | PLA-1267 | landed (wire-or-decide; decision recorded on the ticket) |
| G13 camp important dates | PLA-1268 | landed |
| G14 SAP allocation | PLA-1202 | landed (Google contacts G15 resolved portal-only) |
| G15 Google contacts sync | PLA-1202 | resolved — portal-only, not exposed (per-person OAuth) |
| `/admin/settings/givebutter(-widgets)` | PLA-1199 | landed — embed-admin router mounted |

## PLA-1198 port-or-drop outcomes

| Feature | Outcome |
|---|---|
| Rideshare | **drop** — `rideshare_*` tables empty; Phase 0 mesh already marked drop |
| Events + RSVP | **keep** — ported to `/api/v1/summer-camp` (PLA-1270, resolved) |
| Member shopping / wanted-items | **parity** — packing personal layer, served by `/api/v1/packing/personal-items` (PLA-1271, resolved) |
| SMS phone verification | **keep/port** → PLA-1272 (Backlog; provider decision) |
| Summer camp | **resolved** — events + RSVP on `/api/v1/summer-camp` (PLA-1270) |
| Gates | PlayaOS has `portal-data/gates` + a portal route; do not add a second mechanism — **proposed defer** |
| Account deletion / member account | no `/api/v1` equivalent — **proposed defer** |
| Member RV fees (`/member/pay-rv-fees`) | no v1 surface (`rv_dues_payer` schema exists) — **proposed defer** |

## Cross-cutting ACs

| AC | Status |
|---|---|
| DustJunkie landed | landed — PLA-1180 (ADR-088) |
| Camp List landed or deferred | **dropped** — decommissioned 2026-06-29; waffles-admin surfaces removed at cutover (PLA-1210) |
| crons → pg_cron landed or deferred | landed — PLA-1185 / ADR-089 map; waffles-admin cron-route shim + delete is PLA-1219 (Backlog, cutover) |
| Givebutter idempotency landed | landed — PLA-1186 |
| Expo push landed/stubbed | landed — PLA-1182 |
| Burn-data sync landed/stubbed | landed — PLA-1183 |
| Apple auth webhook landed/stubbed | landed — PLA-1184 |
| SheetDB landed | ported — PLA-1187 (seed waits on Phase 3 PLA-1170) |
| New tables via forward migrations + RLS snapshot | Phase 1 added tables through forward migrations with the RLS snapshot regenerated (ADR-003 / ADR-082). The 16 Waffles-only tables from the schema diff are Phase 3 (PLA-1170), not Phase 1 |
| Ported waffles unit tests pass against playa-os | Ported suites ship with their features (packing, shelters, bike rentals, givebutter, scheduled jobs); the pinned snapshot is waffles-admin `cada2f3` |

## What Phase 1 still needs from Nick

The AC requires explicit deferral, not inference, for anything not landed. After the
PLA-1217 / 1270 / 1271 ports, the remaining deferrals are:

1. **SMS phone verification** — PLA-1272 (Backlog; needs a provider decision — the flow is off today).
2. **Gates, account deletion, member RV fees** — no camp surface; keep portal-only until a port ticket exists.
3. **Camp List removal** — PLA-1210 (cutover), **crons shim/delete** — PLA-1219 (cutover).

Phase 1 exits green when these deferrals carry Nick's initials on the checklist in
[`waffles-feature-freeze.md`](waffles-feature-freeze.md), or the items are ticketed.

## Related

- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) (PLA-1176)
- [Waffles ↔ PlayaOS API coverage](waffles-api-coverage.md) (PLA-1194)
- [Waffles Phase 0 gate](waffles-phase-0-gate.md) (PLA-1167)
- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
- [ADR-089: node scheduled jobs invoked by pg_cron](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md)
