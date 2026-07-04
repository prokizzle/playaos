# Email delivery-analytics dashboard design

**Date:** 2026-07-03
**Issue:** [PLA-799](https://linear.app/feelingmindful/issue/PLA-799) — repurposed from "Pinpoint tracking for delivery analytics"
**Status:** Approved — ready for implementation plan.
**Related:** PLA-798 (SES event ingestion — merged `354d6ccd`, populates the columns this reads), PLA-739 (email retry + observability), ADR-049.

## Problem

PLA-798 delivered the **ingestion** half of the delivery dashboard: `email_logs` now carries
live `status` / `delivered_at` / `bounced_at` / `complained_at` / `bounce_type` (fed by the
`process-ses-events` edge fn + `apply_ses_event` RPC), and `suppressed_addresses` is upserted
on permanent bounce / complaint. **Nothing reads any of it.**

PLA-799 was titled "Pinpoint tracking" but **Amazon Pinpoint is not needed** — the data is
already in `email_logs`. The gap is purely the read/aggregation/UI layer: a delivery-rate
view over the columns PLA-798 shipped.

## Current state (what exists — do not rebuild)

| Surface | What it is | Feeds it |
|---|---|---|
| `admin/email/delivery/page.tsx` | The PLA-739 **retry queue** (per-recipient) | `email_retries` — **not** rate analytics |
| `admin/email/history/page.tsx` | Broadcast history + open/click rate cards | `email_broadcast_stats` pgView — **dead**: nothing feeds `email_broadcast_recipients` timestamps → rates always 0 |
| `admin/email/page.tsx` | Static landing (links only) | — |
| `observability.ts` | `RetryMetrics` + bounce-rate thresholds (2% warn / 5% critical) | log-only; **no live caller** |
| `email_logs` new status columns | populated by PLA-798 | **no reader/aggregation** — only audit timelines list raw rows |

So: no `email_logs`-based delivery-rate aggregation or UI exists. That is this ticket.

## Goals / Non-goals

**Goals**
- Aggregate `email_logs` delivery outcomes (org- + date-scoped) into rates.
- A new admin surface showing delivery / bounce / complaint rates, a per-type breakdown,
  a sender-reputation bounce-rate warning, and a recent-suppressions list.

**Non-goals (deferred)**
- Amazon Pinpoint.
- Open / Click tracking (SES engagement events are dropped; needs config-set engagement +
  a privacy decision).
- Feeding `email_broadcast_recipients` / fixing the dead `email_broadcast_stats` view.
- A recipient column on `email_logs` (the recent-bounce **address** comes from
  `suppressed_addresses`, which has it).
- Time-series charts (summary cards + tables only).

## Architecture / data flow

```
email_logs (status/*_at/bounce_type, fed by PLA-798) ─┐
                                                       ├─▶ getEmailDeliveryStats(orgId, {from,to})
suppressed_addresses (address, reason, suppressed_at) ─┘        │  (org + date scoped, GROUP BY)
                                                                ▼
                                    admin/email/analytics/page.tsx (server component, admin-only)
                                      KPI cards · bounce-rate warning · per-type table · recent suppressions
```

## Aggregation queries

New read-only query module `packages/portal-data/src/email/delivery-stats.ts` (plain async
query functions, **not** `"use server"` actions — called from the server component). Uses the
Drizzle `db` client with explicit `eq(emailLogs.orgId, orgId)` scoping, mirroring
`admin/email/history/page.tsx`. The rate math is split into a **pure** `computeDeliveryStats(rows)`
so it is unit-testable without a db mock.

**`getEmailDeliveryStats(orgId, { from, to })`**
- Converts the `{from,to}` `YYYY-MM-DD` params to inclusive UTC ISO boundaries via the existing
  `delivery-filters-helpers.ts` boundary helper; default window = last 30 days when unset.
- One grouped query over `email_logs`:
  ```ts
  db.select({
      emailType: emailLogs.emailType,
      status: emailLogs.status,
      count: sql<number>`count(*)::int`,
    })
    .from(emailLogs)
    .where(and(
      eq(emailLogs.orgId, orgId),
      gte(emailLogs.sentAt, fromIso),   // sent_at is nullable — rows with null sent_at are excluded
      lte(emailLogs.sentAt, toIso),
    ))
    .groupBy(emailLogs.emailType, emailLogs.status);
  ```
- Passes the rows to the pure `computeDeliveryStats(rows)` → `{ total, delivered, bounced,
  complained, deferred, deliveryRate, bounceRate, complaintRate, byType: [{ emailType, sent,
  delivered, bounced, complained }] }`.
- **Rate definitions** (denominator = `total` logged sends in window): `deliveryRate =
  delivered/total`, `bounceRate = bounced/total` (only `status='bounced'` = permanent, per the
  PLA-798 model; `deferred`/transient is not a hard bounce), `complaintRate = complained/total`.
  Guard `total === 0` → rates `0`.

**`getRecentSuppressions(orgId, limit = 20)`**
- `db.select({ address, reason, suppressedAt }).from(suppressedAddresses)
     .where(eq(suppressedAddresses.orgId, orgId)).orderBy(desc(suppressedAddresses.suppressedAt)).limit(limit)`
- This is where the recipient **address** lives (email_logs has none), powering the
  recent-hard-bounces / complaints list.

## UI — `apps/portal/src/app/admin/email/analytics/page.tsx`

Server component, admin-only (`const { orgId } = await requireAdminContext()`), linked from the
`admin/email` landing (`page.tsx`) alongside the existing Delivery / History links.

- **KPI cards** (`@playaos/ui-kit` `Card`, mirroring `admin/email/history`): Delivered % ·
  Bounce % · Complaint % · Total sent — for the selected window.
- **Bounce-rate warning banner:** reuse the `observability.ts` thresholds — `bounceRate > 0.05`
  → critical, `> 0.02` → warning, else none. Copy references AWS SES reputation limits.
- **Per-type table:** one row per `email_type` present (labels from `EMAIL_TYPES`): sent /
  delivered / bounced / complained + delivered%.
- **Recent suppressions list:** address · reason (`hard_bounce`/`complaint`) · date.
- **Date-range filter:** reuse the existing `delivery-filters.tsx` `?from=&to=` client component
  (already used by the retry page); the server reads `from`/`to` from `searchParams`.

## Auth

Admin-only, mirroring `admin/email/*`: `requireAdminContext()` in the page + a `page-auth.test.tsx`
asserting non-admins are rejected (match the existing `admin/email/*/page-auth.test.tsx` pattern).
All queries are org-scoped; `email_logs` + `suppressed_addresses` already have org-scoped SELECT
RLS, and the admin `db` reads scope explicitly by `orgId`.

## Testing

- **Unit** (`delivery-stats.test.ts`): `computeDeliveryStats(rows)` — pure, no db mock — rate math
  (incl. `total=0` guard, permanent-vs-transient bounce distinction, per-type reduction).
  `getEmailDeliveryStats` / `getRecentSuppressions` — date-boundary filtering + org scoping
  (mock `db` per the repo's Drizzle-mock pattern), ordering + limit.
- **Page auth** (`analytics/page-auth.test.tsx`): admin gate, matching siblings.

## Acceptance criteria

- [ ] `getEmailDeliveryStats(orgId, {from,to})` aggregates `email_logs` by `email_type` + `status`,
  org- + date-scoped (default 30d), returning totals + delivery/bounce/complaint rates + per-type
  breakdown; `total=0` yields zero rates.
- [ ] `getRecentSuppressions(orgId, limit)` returns recent `suppressed_addresses` (address/reason/date), org-scoped.
- [ ] New admin-only `admin/email/analytics` page: KPI cards, bounce-rate warning (2%/5% per SES),
  per-type table, recent-suppressions list, `?from=&to=` filter reusing `delivery-filters`.
- [ ] Linked from the `admin/email` landing.
- [ ] Unit tests (rate math + scoping) + page-auth test pass; `pnpm --filter @playa-os/portal build` clean.

## Out of scope

Pinpoint · open/click · broadcast-stats fix · email_logs recipient column · charts (see Non-goals).
