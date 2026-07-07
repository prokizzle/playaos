# 050. Camp year and timezone basis for dashboard aggregates

**Status:** Accepted

**Date:** 2026-07-07

## Context

Admin dashboard hub tiles (PLA-781) and several drill-down pages (build-week roster, strike roster, important dates) all surface year-keyed counts, but they disagreed on two inputs:

1. **Year** — hub tiles and legacy `build_week_headcount` / `strike_crew_headcount` pgViews keyed on `EXTRACT(year FROM CURRENT_DATE)` (server calendar year). Drill-downs and most portal writes use the org's **active camp year** via `getActiveCampYear(orgId)` (PLA-681).
2. **Today** — the important-dates hub tile used the server's local calendar date. The important-dates page derives "today" in the **camp timezone** (`currentDateInTz`) so active/upcoming buckets stay correct around midnight.

When the active camp year differs from the calendar year (common during planning season) or when UTC midnight does not align with camp-local midnight, tile counts and titles no longer matched the pages they link to.

Org-wide camp timezone is not stored yet; `camp_settings.timezone` is optional and falls back to `America/Los_Angeles`.

## Decision

**Canonical basis for admin hub aggregates and matching drill-downs:**

| Input | Source |
|-------|--------|
| Year | `getActiveCampYear(orgId)` — active `camp_years` row, else calendar year fallback |
| Today | `currentDateInTz(resolveTimeZone(campSettings.timezone, DEFAULT_CAMP_TZ))` |

**Per surface:**

- **Build week / strike crew hub tiles** — count `member_camp_years` rows for the active camp year where `is_build_week` / `is_strike` is true (same query shape as the roster drill-downs). Do not use the broader SAP/strike pgView predicates for hub tiles.
- **Important dates hub tile** — load dates for the active camp year, bucket with camp-tz today; tile count = not-past dates (`endDate ?? date >= today`), next title = earliest not-past row in date order.
- **`build_week_headcount` / `strike_crew_headcount` pgViews** — join `camp_years` where `status = 'active'` instead of `CURRENT_DATE`; parameterize event-phase cutoffs with `make_date(active_cy.year, …)`. These views still use the broader operational predicates for `/admin/headcounts` and logistics; hub tiles intentionally use the narrower roster flags.

Application code must not use `new Date().getFullYear()` or server-local `today` for camp-scoped admin aggregates.

## Consequences

- **+** Hub tiles and drill-down pages stay consistent across planning season and timezone boundaries.
- **+** Shared pgViews used by headcounts/logistics also respect the active camp year per org.
- **−** Orgs with no active `camp_years` row fall back to calendar year in app code and produce empty pgView rows (inner join on active year).
- **−** Camp timezone remains a settings fallback until a first-class org timezone exists; document the default in call sites.
- Future work: extend the same active-year join pattern to `daily_headcount` and other `CURRENT_DATE`-keyed views (out of PLA-827 scope).
