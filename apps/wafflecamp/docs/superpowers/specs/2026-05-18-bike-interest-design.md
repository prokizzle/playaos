# Bike Interest Survey — Design Spec

**Date:** 2026-05-18
**Status:** Approved design, ready for plan
**Author:** brainstorming session, Nick Prokesch

## Summary

Surface camper bike-rental interest to admins on `/admin/bikes` and drive completion among RSVP'd members via a modal-on-login plus a shareable dedicated survey page. Reuse the existing `member_camp_years.wants_bike_rental` and `bike_type_preference` columns — no schema changes.

## Problem

The admin bike fleet page today only shows members already in the rental funnel (`pending_waiver` → `checked_out`). Admins have no visibility into demand before members start the rental flow. The data signal exists on `member_camp_years.wants_bike_rental` and `bike_type_preference`, set via the member profile form, but only 26 of 50 RSVP'd 2026 members have answered (5 = `true`). Profile-form burial is the root cause.

## Goals

- Admins see at-a-glance bike-interest counts and the names behind them on `/admin/bikes`.
- Members who've RSVP'd for the current year get prompted to answer once per year via a modal that stays until they say yes or no.
- A shareable `/member/bike-interest` link works as a survey surface (in reminder emails, pushes, or admin-initiated nudges).
- Admins can nudge unanswered members in one click.

## Non-goals

- **No schema changes.** Reuse existing columns. The fact that `bike_type_preference` is free-form text (`"ebike"` / `"pedal"`) rather than an FK to `bike_types` is acknowledged debt; addressing it is a separate follow-up if the simple split proves too coarse.
- **No fleet capacity planning UI.** This spec surfaces demand only. Matching demand to inventory (e.g. "you have 12 ebikes, 18 wanted") is a follow-up.
- **No public/unauthenticated survey.** The shareable link requires login. Inviting non-members is out of scope.
- **No cleanup of dead `profiles.bike_rental_interest` column.** 0 of 308 rows populated; harmless to leave for this PR. Drop in a follow-up.

## Architecture

### Data model — no migration

| Table | Field | Purpose |
|---|---|---|
| `member_camp_years` | `wants_bike_rental` (boolean) | Primary signal, year-scoped. `NULL` = unanswered. `true` = wants bike. `false` = explicit no. |
| `member_camp_years` | `bike_type_preference` (text) | `"ebike"` or `"pedal"` when `wants_bike_rental = true`. Cleared to `NULL` if `wants` is set to `false`. |

`profiles.bike_rental_interest` is treated as dead; we neither read nor write it.

### Three new UI surfaces

1. **`/member/bike-interest`** — focused survey page, auth required. The shareable link target.
2. **Bike-interest modal** — rendered in the member portal layout when the current-year answer is missing. Soft-block: user can navigate but the modal returns on next page load.
3. **Admin section on `/admin/bikes`** — new section card showing summary stats (interested / ebike / pedal / unanswered), legend bar, top 5 interested members, and a "Nudge unanswered" CTA.

### One new server action

- `nudgeUnansweredBikeInterest()` — admin-only. Sends Resend transactional emails and Expo pushes to every member with `wants_bike_rental IS NULL` for the current year, linking to `/member/bike-interest`.

### Modal trigger logic

The modal renders only when **both** conditions hold:

- A `member_camp_years` row exists for `(user_id, current_year)`.
- `wants_bike_rental IS NULL`.

Members without a `member_camp_years` row for the current year (= no RSVP yet) **do not** see the modal — asking about bikes before they've committed to attending is premature.

`wants_bike_rental = false` is a permanent answer; the modal does not return for that member that year.

## Components

### Member-side (new files)

| File | Purpose |
|---|---|
| `src/app/(portal)/member/bike-interest/page.tsx` | Server component. Fetches member's current-year `member_camp_years` row via `requireAuth()` + service client. Renders `<BikeInterestForm>` with current values and the action prop. |
| `src/app/(portal)/member/bike-interest/bike-interest-form.tsx` | Client component. Three controls: "Will you want a camp bike?" (yes/no), conditional ebike/pedal radio, optional notes textarea. Submit calls injected `submitBikeInterest` action (component-action pattern per `CLAUDE.md`). |
| `src/app/(portal)/member/bike-interest/actions.ts` | `submitBikeInterest()` server action wrapped with `withErrorHandling()`. Uses `requireAuth()` + Zod. Upserts into `member_camp_years` on `(user_id, year)`. Calls `invalidate.bikeInterest()`. |
| `src/components/bike-interest-modal/bike-interest-modal.tsx` | Client component. Same three controls as the page, inside a DaisyUI `<dialog>`. "Not now" button closes for the session (in-memory only). Submit calls the same action. |
| `src/components/bike-interest-modal/index.tsx` | Server wrapper. Reads current-year row server-side, decides whether to render the modal, passes the action and current values down. Imported once in the portal layout. |

### Admin-side (changes to existing files)

| File | Change |
|---|---|
| `src/app/(portal)/admin/bikes/page.tsx` | Add a query joining `member_camp_years` to `profiles` for the current year. Pass to a new `<BikeInterestSection>`. |
| `src/app/(portal)/admin/bikes/bike-interest-section.tsx` | New. Renders the "section card" layout (summary stats, legend bar, top 5 inline names with type pills, "See all responses" link, "Nudge unanswered" button). |
| `src/app/(portal)/admin/bikes/actions.ts` | Add `nudgeUnansweredBikeInterest()`. Fetches unanswered list for current year, enqueues Resend emails via `enqueueResend()` + Expo pushes via `send-expo-notification`. Returns `{ sent, failed }`. |
| `src/app/(portal)/admin/bikes/all-responses/page.tsx` | New. Full sortable table of every current-year member with their answer plus cross-signals (arrival_date, dues status, in-flight rental). Linked from the section card. |

### Cache + queries

| File | Change |
|---|---|
| `src/lib/cache/invalidate.ts` | Add `invalidate.bikeInterest()` → revalidates `/admin/bikes`, `/admin/bikes/all-responses`, `/member/bike-interest`, `/member`. |
| `src/lib/queries/member-camp-years.ts` (new) | Typed helpers: `getCurrentYearBikeInterest(userId)`, `listBikeInterestForYear(year)`. |

### Portal layout integration

`src/app/(portal)/member/layout.tsx` — render `<BikeInterestModalGate />` once. It self-fetches and decides whether to display the modal.

## Data flow

### Member answering for the first time (modal-on-login)

1. Member loads any `/member/*` route.
2. Portal layout RSC fetches the current-year `member_camp_years` row.
3. If the row exists and `wants_bike_rental IS NULL`, layout renders `<BikeInterestModal isOpen>` alongside the page content.
4. Member clicks Yes + ebike + Submit. `submitBikeInterest` upserts the row, calls `invalidate.bikeInterest()`, returns `{ ok: true }`. Modal dismisses, toast appears.
5. Next request: modal not rendered (`wants_bike_rental` is no longer `NULL`).

### Member visiting the shareable link

1. `GET /member/bike-interest`.
2. Page RSC fetches the current-year `member_camp_years` row if it exists. If it doesn't, the form renders empty (no row creation on read).
3. Renders `<BikeInterestForm>` with current values.
4. Submit calls the same `submitBikeInterest` action — which upserts the row, creating it if missing. A member can therefore answer via the survey page even before any other `member_camp_years` fields are set (the row is created with only the bike fields populated; other fields stay `NULL`).

### Admin viewing the section

1. `GET /admin/bikes` runs existing queries plus a new join: `member_camp_years` ⋈ `profiles` for `year = current_year`.
2. Page derives counts (`interested`, `ebike`, `pedal`, `unanswered`) and a sorted top-5 of interested members.
3. `<BikeInterestSection>` renders the option B layout.

### Admin nudging unanswered

1. Admin clicks "Nudge unanswered (21)" → confirm dialog.
2. `nudgeUnansweredBikeInterest()` re-fetches the unanswered list at call time (so concurrent answers aren't nudged), enqueues Resend emails and Expo pushes in parallel.
3. Returns `{ sent, failed, errors }`. UI shows a toast with both counts; individual failures are logged via `logError()`.

## Error handling

### `submitBikeInterest()` failure modes

| Condition | Response | UI |
|---|---|---|
| Not authenticated | `requireAuth()` throws `AuthError` | redirected to login by middleware |
| Schema validation fails | Zod parse → `Result.error('VALIDATION', ...)` | Inline form error |
| No `member_camp_years` row + current year not yet seeded | Action creates the row with sensible defaults | Member sees success; row is implicitly opened |
| Concurrent edit (member in two tabs) | Upsert idempotent on `(user_id, year)` — last write wins | None visible |
| Supabase down / network failure | `unwrap()` returns `Result.error('DATABASE', ...)` | Toast: "Couldn't save — try again". Modal stays open. |

### Validation rules (Zod)

```ts
{
  wants_bike_rental: boolean,
  bike_type_preference: z.enum(["ebike","pedal"]).optional(),
}
// invariant: wants=false REQUIRES type pref null/undefined (action clears it)
// invariant: wants=true REQUIRES type pref present
```

Both the modal and survey page enforce these client-side; the server action re-validates.

### Modal specifics

- **"Not now" is in-memory only.** No DB write, no cookie. Reload returns the modal until answered. Intentional given the hard-gate UX choice.
- **Modal does not scroll-lock the page.** Member can navigate underneath; modal re-evaluates on next page load.
- **Trigger query failure** logs and renders the page without the modal. Never blocks the dashboard on a query error.

### Admin section

| Condition | Response |
|---|---|
| `member_camp_years` query fails | Section renders empty state with retry; rest of `/admin/bikes` works. |
| `nudgeUnansweredBikeInterest` partial failure | Action returns `{ sent, failed, errors }`. Toast shows both. Failed sends logged via `logError()`. |
| Admin clicks nudge twice quickly | Each call re-fetches the unanswered list, so already-answered members are skipped. Acceptable; add 5-min debounce only if complaints surface. |

## Testing

### Unit tests (Vitest, next to source)

| File | Coverage |
|---|---|
| `member/bike-interest/actions.test.ts` | Happy path (yes+ebike, yes+pedal, no); auth required; Zod rejects type-pref-without-wants; Zod rejects wants-true-without-type; upsert creates missing row; idempotent on repeated submit; supabase failure path. |
| `member/bike-interest/bike-interest-form.test.tsx` | "yes" reveals type radio; "no" hides + clears type; submit disabled until valid; calls injected action with right payload. |
| `components/bike-interest-modal/bike-interest-modal.test.tsx` | Renders when `isOpen=true`; "Not now" closes without DB call; submit calls action; error toast on failure. |
| `components/bike-interest-modal/gate.test.tsx` | Renders modal only when current-year row exists AND `wants_bike_rental IS NULL`; not rendered when no row, answered yes, or answered no. |
| `admin/bikes/bike-interest-section.test.tsx` | Stat math from a fixture; "top 5" sort order (`arrival_date NULLS LAST, name`); empty state when 0 RSVPs. |
| `admin/bikes/actions.test.ts` (extend) | `nudgeUnansweredBikeInterest`: admin required; queries unanswered list; mocks Resend + Expo calls; returns `{ sent, failed }`; handles partial failure. |

### Integration tests

| File | Coverage |
|---|---|
| `member/bike-interest/page.test.tsx` | Stub Supabase; existing yes-ebike row → form pre-filled; no row → empty form. |
| `admin/bikes/page.test.tsx` (extend) | Section renders right counts from fixture; "Nudge" button shows unanswered count from data. |

### E2E (Playwright)

| Spec | Scenario |
|---|---|
| `tests/e2e/bike-interest-modal.spec.ts` | Sign in as seeded member with `wants_bike_rental=null`. Modal appears on `/member`. Pick Yes + ebike + Submit. Reload — modal does not return. |
| `tests/e2e/bike-interest-survey-page.spec.ts` | Sign in as the same member. Visit `/member/bike-interest`. Form shows saved values. Change to "no". Submit. |
| `tests/e2e/admin-bike-interest-nudge.spec.ts` | Sign in as admin. Visit `/admin/bikes`. Section renders. Click Nudge. Confirm. Check Mailpit at `http://127.0.0.1:54324` for reminder emails. |

### Out of scope for tests

- Resend / Expo delivery itself — mocked at the boundary.
- Modal visual polish beyond render/no-render — manual review.

### Test data

Add seeded `member_camp_years` rows for the current year with explicit values (`null`, `true`+`ebike`, `true`+`pedal`, `false`) so all branches are exercised by integration tests.

## Open follow-ups (not in this PR)

- Normalize `bike_type_preference` to FK against `bike_types` if the ebike/pedal split proves too coarse.
- Drop dead `profiles.bike_rental_interest` column.
- Demand-vs-supply view on `/admin/bikes` (e.g. "you have 12 ebikes, 18 wanted").
- Public/tokenized survey for non-members (e.g. campers invited via personal links).
