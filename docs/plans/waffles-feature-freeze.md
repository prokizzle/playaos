# Waffles ↔ PlayaOS feature freeze

**Status**: frozen 2026-09-11 · PLA-1176
**Sources**: `feeling-mindful/waffles-admin` @ `cada2f3` (origin/main) · playa-os @ `6342bce` — enumerated with `git ls-tree -r origin/main`, not by hand

This is the row-per-route freeze that later phases execute against. The domain-level
analysis lives in [`waffles-api-coverage.md`](waffles-api-coverage.md) (PLA-1194); this file is
the exhaustive route list, so nobody has to re-derive "what does Waffles actually have" again.

## Status vocabulary

PLA-1176 asks for `parity | gap | defer | drop`. That is the primary column, because it is what
Phases 1–6 key on. The **Basis** column keeps the finer verdict from the coverage audit (the
`G1`–`G15` gap ids, "served", "partial") so the detail is not flattened away.

| Status | Means | Who acts |
|---|---|---|
| **parity** | A PlayaOS endpoint already serves this route's data | PLA-1189 swaps the call site |
| **gap** | Implemented in PlayaOS, not reachable from a camp-facing app | Phase 1 (PLA-1168) exposes it |
| **defer** | No PlayaOS implementation; port-or-drop call not yet made | PLA-1198 / named ticket |
| **drop** | Waffles stops owning this after the cut | Phase 5/6 (PLA-1172/1173) |

## Counts

| Surface | Routes |
|---|---|
| `(portal)/admin/**/page.tsx` | 66 |
| `(portal)/member/**/page.tsx` | 27 |
| `src/app/api/**/route.ts` | 78 |
| Other page groups (`(public)`, `(auth)`, `(marketing)`, `(embed)`, `(external)`, `oauth`) | 23 |
| **Total** | **194** |

| Status | Routes |
|---|---|
| parity | 95 |
| gap | 46 |
| defer | 15 |
| drop | 38 |

### Two corrections to the coverage audit

Freezing per-route surfaced two things the domain-level audit missed, both **gaps** rather than
parity:

- **`/admin/sap`** (Secure Access Pass allocation — overall, per-day, per-member assignments).
  PlayaOS has the whole feature (`packages/db/src/schema/sap.ts`, `apps/portal/src/app/admin/sap/`)
  and no `/api/v1` router. Filed as **G14**.
- **`/admin/contacts-sync`** (Google contacts sync). `apps/portal/src/app/admin/contacts-sync/`
  exists; only `GET /contacts` is published. Filed as **G15**.

The audit's member-page count was also wrong: **27**, not 31. `waffles-api-coverage.md`
is corrected in the same commit.

## Admin routes (`src/app/(portal)/admin/`)

| Route | Status | Basis |
|---|---|---|
| `/admin/accounts` | parity | served: GET /accounts, POST /accounts/bulk-invite |
| `/admin/applications` | parity | served: GET /applications(/{id}); transitions on embed-admin |
| `/admin/applications/[id]` | parity | served: GET /applications(/{id}); transitions on embed-admin |
| `/admin/audit` | parity | served: GET /audit/{application,email,webhook}-logs |
| `/admin/bikes` | parity | served: GET/POST /bikes, PATCH /bikes/{id}, assign |
| `/admin/bikes/all-responses` | parity | served: GET/POST /bikes, PATCH /bikes/{id}, assign |
| `/admin/bookkeeping/active-year` | parity | served: GET /bookkeeping/summary, /budget/items |
| `/admin/bookkeeping/archive` | parity | served: GET /bookkeeping/summary, /budget/items |
| `/admin/bookkeeping/archive/[year]` | parity | served: GET /bookkeeping/summary, /budget/items |
| `/admin/bookkeeping/exports` | parity | served: GET /bookkeeping/summary, /budget/items |
| `/admin/calendar` | parity | served: embed-admin scheduling calendar |
| `/admin/contacts` | parity | served: GET /contacts |
| `/admin/contacts-sync` | parity | **G15 resolved, no code** — the sync trigger uses a per-person Google OAuth token (`getValidGoogleAccessToken(profileId)`), the exact anti-pattern in [`context/knowledge/anti-patterns/personal-oauth-via-org-api-key.md`](../../context/knowledge/anti-patterns/personal-oauth-via-org-api-key.md) (a camp API key has no user identity). Stays portal-only admin action; not exposed on `/api/v1` |
| `/admin/dashboard` | parity | served: GET /reports/dashboard |
| `/admin/documents` | parity | served: GET/POST /documents, PATCH/DELETE /documents/{id}, publish |
| `/admin/documents/[id]` | parity | served: GET/POST /documents, PATCH/DELETE /documents/{id}, publish |
| `/admin/documents/signatures` | gap | G2 — document signing |
| `/admin/dues` | parity | served: GET /dues; writes on embed-admin |
| `/admin/email` | parity | send served: POST embed-admin announcements/send |
| `/admin/email/delivery` | gap | G9 — email_retries state unexposed |
| `/admin/email/history` | parity | served: GET /audit/email-logs |
| `/admin/email/preview/[templateId]` | gap | G9 — preview unexposed |
| `/admin/email/templates` | gap | G9 — templates unexposed |
| `/admin/export` | parity | served: GET /export/members, /export/shifts |
| `/admin/headcounts` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/arrivals` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/build-week` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/[date]` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/dietary` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/strike` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/headcounts/tshirts` | parity | served: GET /logistics/headcount + /reports/dashboard — cuts need shape check |
| `/admin/logistics` | parity | served: GET /logistics/summary, /headcount, /unsure-dates |
| `/admin/logistics/unsure-dates` | parity | served: GET /logistics/summary, /headcount, /unsure-dates |
| `/admin/meetings` | parity | read served: GET /meetings(/{id}); writes G11 |
| `/admin/members` | parity | served: GET /members, /members/{id}; writes on embed-admin |
| `/admin/members/[id]` | parity | served: GET /members, /members/{id}; writes on embed-admin |
| `/admin/members/photos` | gap | G7 bulk photo ZIP export — kept (WaffleCamp uses it); port tracked in [decision](waffles-photo-export-decision.md) (PLA-1217) |
| `/admin/member-tags` | parity | served: GET/POST /tags, PATCH/DELETE /tags/{id}, member tags |
| `/admin/notifications` | parity | served: GET/POST /notifications, GET /notifications/{id} |
| `/admin/packing-list` | gap | G1 — camp packing list not on camp API |
| `/admin/payments` | parity | served: GET /payments(/{id}), POST /payments/page |
| `/admin/reports` | parity | served: GET /reports/dashboard — four Waffles pages vs one rollup, shape check |
| `/admin/reports/build-strike` | parity | served: GET /reports/dashboard — four Waffles pages vs one rollup, shape check |
| `/admin/reports/engagement` | parity | served: GET /reports/dashboard — four Waffles pages vs one rollup, shape check |
| `/admin/reports/meals` | parity | served: GET /reports/dashboard — four Waffles pages vs one rollup, shape check |
| `/admin/reports/readiness` | parity | served: GET /reports/dashboard — four Waffles pages vs one rollup, shape check |
| `/admin/sap` | parity | **G14 resolved (PLA-1202)** — served: GET/PUT /sap/allocation, GET/PUT /sap/day-allocations, GET/POST/PATCH/DELETE /sap/assignments (`sap:read`/`sap:write` scopes, admin-only) |
| `/admin/scholarships` | parity | read served: GET /scholarships(/{id}); writes G11 |
| `/admin/settings` | gap | G8 — org settings writes |
| `/admin/settings/contracts` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/settings/cron` | drop | `drop` because Waffles stops owning this page at the cut (see the legend); the PlayaOS portal settings page replaces it. Reminder toggles: Waffles switches seven reminder types on and off; PlayaOS has one toggle, which resolves the org through `getDefaultOrgId`. That throws when more than one org exists and `DEFAULT_ORG_ID` is unset, and otherwise pins every camp to one org's toggle. Per-camp, per-type toggles come with **PLA-1214** (ADR-089) |
| `/admin/settings/dates` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/settings/fees` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/settings/givebutter` | gap | `embedAdminGivebutter` exists but is **not mounted** in the pinned snapshot, so its handlers 404. PLA-1199 (unmerged at freeze time) mounts it; re-verify and move to parity once that lands |
| `/admin/settings/givebutter-widgets` | gap | `embedAdminGivebutter` exists but is **not mounted** in the pinned snapshot, so its handlers 404. PLA-1199 (unmerged at freeze time) mounts it; re-verify and move to parity once that lands |
| `/admin/settings/integrations` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/settings/notifications` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/settings/scheduling` | parity | served: embed-admin scheduling availability |
| `/admin/settings/theme` | defer | appearance tokens — PLA-1190 |
| `/admin/settings/years` | gap | G8 — org settings writes beyond PATCH embed-admin/org |
| `/admin/shelters` | parity | served: GET/POST /shelters, GET/PATCH /shelters/{id}, assign |
| `/admin/shelters/map` | parity | presentation over served shelter data |
| `/admin/shifts` | parity | served: GET/POST /shifts, PATCH/DELETE, publish, assign, roster |
| `/admin/studio/[[...tool]]` | drop | Sanity Studio — marketing CMS stays in waffles-admin (PLA-1171) |
| `/admin/tickets` | parity | read served: GET /tickets(/{id}); writes G11 |
| `/admin/webhooks` | drop | webhooks move to playa-os server-side (PLA-1185/1186) |

## Member routes (`src/app/(portal)/member/`)

| Route | Status | Basis |
|---|---|---|
| `/member/account` | gap | account deletion/self-service — no v1 equivalent; see `(public)/account/delete` |
| `/member/bike-interest` | parity | served: POST /members/bikes/interest, GET /members/bikes/status; cancel is G10. **Semantics differ (found in PLA-1180, not fixed there):** Waffles writes the survey fields `member_camp_years.wants_bike_rental` / `bike_type_preference`, but v1 POST /members/bikes/interest inserts an in-house `bike_rentals` row keyed by a `bike_types` uuid, and no v1 route writes the survey fields — a straight swap changes behaviour |
| `/member/bikes` | parity | DustJunkie, not the in-house fleet — served by /api/v1/bike-rentals (PLA-1180): GET /bike-rentals/catalog, GET /bike-rentals/waiver, POST /bike-rentals/requests, GET /bike-rentals/reservations. DustJunkie exposes no cancel; in-house cancel is G10 |
| `/member/checklist` | parity | read served: GET /onboarding/checklist, /progress; completion write is G3 |
| `/member/dashboard` | parity | served: GET /reports/dashboard + member reads |
| `/member/directory` | parity | served: GET /members; embed `/directory`, `/directory/{memberId}` |
| `/member/directory/[id]` | parity | served: GET /members; embed `/directory`, `/directory/{memberId}` |
| `/member/documents` | parity | view served: GET /members/documents(/{id}); signing is G2 |
| `/member/important-dates` | gap | G13 — `GET /org` returns settings/features/branding, not date rows |
| `/member/meetings` | parity | served: GET /meetings |
| `/member/packing` | gap | G1 — camp-scoped packing |
| `/member/pack-organizer` | gap | G1 — organizer exists in playa (`dashboard/packing/organizer`), not on camp API |
| `/member/pack-organizer/[id]` | gap | G1 — organizer exists in playa (`dashboard/packing/organizer`), not on camp API |
| `/member/pay-dues` | parity | served: GET /dues, GET /payments, POST /payments/page |
| `/member/payments` | parity | served: GET /dues, GET /payments, POST /payments/page |
| `/member/pay-rv-fees` | gap | RV fees — `rv_dues_payer` exists in schema; no v1 surface |
| `/member/playa` | parity | browsing served: GET /api/public/playa/events, /art; RSVP is summer-camp (PLA-1270) |
| `/member/profile` | parity | served: `GET /members/me` (the `{id}` param accepts literal `me`, PLA-1195); `PUT` embed `/members/self`; photo is G7 |
| `/member/referrals` | parity | served: GET /referrals, POST /members/referrals |
| `/member/rideshare` | defer | no PlayaOS implementation — PLA-1198 |
| `/member/settings` | gap | G6 — member settings root |
| `/member/settings/preferences` | gap | G6 — member preferences |
| `/member/settings/theme` | defer | appearance tokens — PLA-1190 |
| `/member/shelter` | parity | view served: GET/PATCH /members/{id}/shelter; social flow is G4 |
| `/member/shifts` | parity | served: GET /shifts; cancel served on embed. **Signup is broken at the pinned sources** — `routes/embed/shifts.ts` registers `POST /signup` while `client.members.shifts.signup()` sends `PUT`. PLA-1199 (unmerged at freeze time) fixes the verb |
| `/member/shopping` | parity | packing personal layer, served by `/api/v1/packing/personal-items` (PLA-1271) |
| `/member/summer-camp` | parity | events + RSVP served: `/api/v1/summer-camp/events` + `…/rsvp` (PLA-1270) |

## API routes (`src/app/api/`)

| Route | Status | Basis |
|---|---|---|
| `/api/admin/applications` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/applications/[id]` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/bikes` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/bikes/[id]` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/contacts` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/interviews/[bookingId]/ical` | parity | served: embed-admin scheduling calendar + booking feeds |
| `/api/admin/interviews/feed/all` | parity | served: embed-admin scheduling calendar + booking feeds |
| `/api/admin/interviews/feed/[interviewerId]` | parity | served: embed-admin scheduling calendar + booking feeds |
| `/api/admin/members` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/members/[id]` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/admin/members/photos/jobs` | gap | G7 bulk photo ZIP export — kept; port tracked in [decision](waffles-photo-export-decision.md) (PLA-1217) |
| `/api/admin/members/photos/jobs/[jobId]` | gap | G7 bulk photo ZIP export — kept; port tracked in [decision](waffles-photo-export-decision.md) (PLA-1217) |
| `/api/admin/members/photos/jobs/[jobId]/download` | gap | G7 bulk photo ZIP export — kept; port tracked in [decision](waffles-photo-export-decision.md) (PLA-1217) |
| `/api/admin/members/photos/jobs/[jobId]/download-url` | gap | G7 bulk photo ZIP export — kept; port tracked in [decision](waffles-photo-export-decision.md) (PLA-1217) |
| `/api/admin/members/photos/[memberId]` | gap | G7 single member photo — served by `/api/v1` presigned photo (PLA-1263) |
| `/api/admin/notifications` | parity | served on v1 (reads) / embed-admin (writes) |
| `/api/auth/google/callback` | defer | Google OAuth for contacts sync — personal account, not camp credential (ADR anti-pattern) |
| `/api/auth/google/disconnect` | defer | Google OAuth for contacts sync — personal account, not camp credential (ADR anti-pattern) |
| `/api/booking/[slug]` | parity | served: embed `/schedule/{token}` booking routes |
| `/api/booking/[slug]/[bookingId]/cancel` | parity | served: embed `/schedule/{token}` booking routes |
| `/api/booking/[slug]/slots` | parity | served: embed `/schedule/{token}` booking routes |
| `/api/cron/application-audit` | drop | already pg_cron (`cron_application_audit()`), but **reduced: log-only until PLA-1218** — Waffles emailed admins a digest. Per-camp warnings: PR #1957 (ADR-089) |
| `/api/cron/draft-cleanup` | drop | already pg_cron: `cron_draft_cleanup()` (ADR-083, ADR-089) |
| `/api/cron/email-retry` | drop | executor `processDueRetries` exists, nothing schedules it; moves to the ADR-089 Node path (PLA-1185), armed by **PLA-1211**. Cutover blocker |
| `/api/cron/givebutter-catalog-sync` | drop | no local catalog to sync; campaigns are read live (ADR-089) |
| `/api/cron/givebutter-tier-drift-check` | drop | watched Waffles-only `givebutter_active_tier` and catalog sync age; the inactive-campaign check moves into PLA-1212 (ADR-089) |
| `/api/cron/givebutter-transaction-reconciliation` | drop | port on the ADR-089 Node path — **PLA-1212**, cutover blocker. Alerts once on unmatched transactions and never creates payments |
| `/api/cron/givebutter-webhook-activities` | drop | port on the ADR-089 Node path, with the replay-routing fix — **PLA-1213** |
| `/api/cron/kitchen-briefing` | drop | port on the ADR-089 Node path, with a per-camp opt-in and recipient instead of `KITCHEN_LEAD_EMAIL` — **PLA-1215** |
| `/api/cron/reminders` | drop | port on the ADR-089 Node path, with per-camp, per-type toggles — **PLA-1214** |
| `/api/cron/stale-bookings` | drop | already pg_cron: `cron_stale_bookings()` (ADR-083, ADR-089) |
| `/api/cron/token-expiry` | drop | unscheduled until the calendar integration has its first admin (ADR-083), then the ADR-089 Node path — **PLA-1216**, which decides whether Waffles' `admin_google_tokens` rows make it a cutover blocker |
| `/api/cron/webhook-alerts` | drop | already pg_cron (`cron_webhook_alerts()`), but **reduced: log-only until PLA-1218** — Waffles raised one Sentry issue per provider. Per-camp, per-provider warnings: PR #1957 (ADR-089) |
| `/api/mcp` | done | camp packing and bins over OAuth via `playaos_camp_packing_list` / `playaos_camp_bins` (PLA-1209 / ADR-092); same per-call `orgSlug` + membership pattern as other camp tools |
| `/api/member/application` | parity | served: POST embed `/applications`, GET /applications |
| `/api/member/bikes` | parity | served: POST /members/bikes/interest, GET /members/bikes/status |
| `/api/member/bikes/[id]` | gap | G10 — member bike cancel |
| `/api/member/dashboard` | parity | served: GET /reports/dashboard + member reads |
| `/api/member/devices` | gap | G5 — push device registration |
| `/api/member/directory` | parity | served: GET /members; embed `/directory` |
| `/api/member/documents` | parity | served: GET /members/documents |
| `/api/member/documents/download-url` | gap | G2 — signed download URL |
| `/api/member/documents/sign` | gap | G2 — document signing |
| `/api/member/dues` | parity | served: GET /dues, embed `/dues/me` |
| `/api/member/events` | parity | browsing served: GET /api/public/playa/events |
| `/api/member/events/rsvp` | parity | `PUT /api/v1/summer-camp/events/{id}/rsvp` (PLA-1270) |
| `/api/member/events/rsvp/[id]` | parity | `DELETE /api/v1/summer-camp/events/{id}/rsvp` (PLA-1270) |
| `/api/member/gates` | gap | `portal-data/gates` + portal route exist; no v1 equivalent (PLA-1198) |
| `/api/member/notifications` | gap | G5 — read-state; playa derives unread from `notifications_last_seen_at` |
| `/api/member/packing` | gap | G1 — camp-scoped packing |
| `/api/member/packing/[id]` | gap | G1 — camp-scoped packing |
| `/api/member/payments` | parity | served: GET /payments, POST /payments/page |
| `/api/member/playa/art` | parity | served: GET /api/public/playa/events, /art |
| `/api/member/playa/events` | parity | served: GET /api/public/playa/events, /art |
| `/api/member/preferences` | gap | G6 — member preferences |
| `/api/member/profile` | parity | served: `GET /members/me`; `PUT` embed `/members/self` |
| `/api/member/profile/photo` | gap | G7 — member profile photo (256 KiB body cap; needs presigned flow) |
| `/api/member/rideshare` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/rideshare/join` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/rideshare/offer` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/rideshare/offer/[id]` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/rideshare/request` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/rideshare/request/[id]` | defer | no PlayaOS implementation — PLA-1198 |
| `/api/member/shelter` | parity | view served: GET/PATCH /members/{id}/shelter |
| `/api/member/shelter/generate-name` | drop | naming nicety; no PlayaOS equivalent and no data operation (G4) |
| `/api/member/shelter/invite` | gap | G4 — shelter social flow |
| `/api/member/shelter/join` | gap | G4 — shelter social flow |
| `/api/member/shelter/leave` | gap | G4 — shelter social flow |
| `/api/member/shelter/respond` | gap | G4 — shelter social flow |
| `/api/member/shifts` | parity | served: GET /shifts; signup/cancel on embed |
| `/api/member/whoami` | parity | served: `GET /members/me` resolves the acting member from the token |
| `/api/sanity/disable-draft` | drop | marketing CMS stays in waffles-admin (PLA-1171) |
| `/api/sanity/preview` | drop | marketing CMS stays in waffles-admin (PLA-1171) |
| `/api/sanity/revalidate` | drop | marketing CMS stays in waffles-admin (PLA-1171) |
| `/api/unsubscribe` | drop | email-provider surface, not app data |
| `/api/webhooks/givebutter` | drop | move to playa-os server-side (PLA-1185/1186) |
| `/api/webhooks/resend` | drop | move to playa-os server-side (PLA-1185/1186) |
| `/api/webhooks/ses` | drop | move to playa-os server-side (PLA-1185/1186) |

## Other page groups

Not named in PLA-1176's wording, but they are live Waffles surfaces and the production switch
(PLA-1172) has to account for them — the apply funnel and interview booking links in particular.

| Route | Status | Basis |
|---|---|---|
| `/(auth)/auth/forgot-password` | drop | login delegated to `auth.playaos.app` (ADR-085) |
| `/(auth)/auth/not-registered` | drop | login delegated to `auth.playaos.app` (ADR-085) |
| `/(auth)/auth/reset-password` | drop | login delegated to `auth.playaos.app` (ADR-085) |
| `/(auth)/auth/verify` | drop | login delegated to `auth.playaos.app` (ADR-085) |
| `/(auth)/login` | drop | login delegated to `auth.playaos.app` (ADR-085) |
| `/(embed)/checkout` | parity | Givebutter checkout. The embed-admin Givebutter router is **not mounted** at the pinned sources; PLA-1199 (unmerged at freeze time) mounts it |
| `/(external)` | drop | Sanity marketing site stays in waffles-admin (PLA-1171) |
| `/(marketing)/about` | drop | Sanity marketing site stays in waffles-admin (PLA-1171) |
| `/(marketing)/events` | drop | Sanity marketing site stays in waffles-admin (PLA-1171) |
| `/(marketing)/gallery` | drop | Sanity marketing site stays in waffles-admin (PLA-1171) |
| `/(marketing)/join` | drop | Sanity marketing site stays in waffles-admin (PLA-1171) |
| `/oauth/consent` | drop | consent delegated to `auth.playaos.app` (ADR-085); its only live consumer is `/api/mcp` (PLA-1209). Camp List has not used it since 2026-04-06 and is decommissioned — PLA-1181 |
| `/(public)/account/delete` | gap | account deletion — no v1 equivalent |
| `/(public)/apply` | parity | served: POST embed `/applications`, GET `/commitments`, waiver sign |
| `/(public)/apply/status` | parity | served: POST embed `/applications`, GET `/commitments`, waiver sign |
| `/(public)/apply/submitted` | parity | served: POST embed `/applications`, GET `/commitments`, waiver sign |
| `/(public)/book/[slug]` | parity | served: embed `/schedule/{token}` |
| `/(public)/confirm/shelter/[token]` | gap | G4 — shelter invite confirmation by token |
| `/(public)/delete-account` | gap | account deletion — no v1 equivalent |
| `/(public)/privacy` | drop | static/legal pages; playa-os serves its own |
| `/(public)/support` | drop | static/legal pages; playa-os serves its own |
| `/(public)/terms` | drop | static/legal pages; playa-os serves its own |
| `/(public)/unsubscribed` | drop | static/legal pages; playa-os serves its own |

## Defer / drop rows, named

PLA-1176 asks for these explicitly.

| Item | Status | Note |
|---|---|---|
| Rideshare | defer | `/member/rideshare` + 7 API routes. No PlayaOS implementation — **PLA-1198** |
| Sanity → canvas | drop | `studio/[[...tool]]`, `sanity/*` routes, `(marketing)`/`(external)` pages stay in waffles-admin — **PLA-1171**. PlayaOS direction is block-canvas (`@playaos/ui-kit` `<Canvas>` + `page_blocks`); no third-party CMS is coming back |
| PowerSync | drop | **Not present in waffles-admin @ `cada2f3`** — `git grep -i powersync` returns nothing. Historical plan, never built; no migration work |
| Crowded | drop | **Not present in waffles-admin @ `cada2f3`** — same check, no hits. The Linear project "Crowded Financial Integration" is PlayaOS-side and unrelated to this cut |
| WAFW-224 behaviour-as-is | defer | Carried forward as-is per the ticket; no route of its own in this freeze |
| SMS phone verification | defer | `src/lib/sms` — **PLA-1198** |
| Shopping (member) | keep | packing personal layer; served by `/api/v1/packing/personal-items` — **PLA-1271** |
| Event RSVP | keep | Served by `/api/v1/summer-camp/events/{id}/rsvp` — **PLA-1270** |
| Shelter `generate-name` | drop | Naming nicety, no data operation, no PlayaOS equivalent |
| Google contacts OAuth | defer | `auth/google/*` authenticates a *person's* Google account; a camp API key identifies a camp, so this cannot move to `/api/v1` as-is |

## Phase 1 deferral sign-off (PLA-1168)

Phase 1's AC needs explicit deferral, not inference. Items with a ticket are already tracked; the
`Nick` column is the sign-off for the rest. Full reconciliation:
[`waffles-phase-1-closure.md`](waffles-phase-1-closure.md).

| Item | Disposition | Ticket | Nick |
|---|---|---|---|
| Admin member photo ZIP export | resolved | PLA-1217 | |
| Events + RSVP port | resolved | PLA-1270 | |
| Member shopping / wanted-items port | resolved (parity) | PLA-1271 | |
| SMS phone verification port | deferred | PLA-1272 | |
| Summer camp `/api/v1` exposure | resolved | PLA-1270 | |
| Gates `/api/v1` exposure | deferred (portal-only; no second mechanism) | — | |
| Account deletion / member account | deferred (portal-only) | — | |
| Member RV fees (`/member/pay-rv-fees`) | deferred | — | |
| Camp List surface removal | deferred to cutover | PLA-1210 | |
| waffles-admin cron-route shim + delete | deferred to cutover | PLA-1219 | |

## What this unblocks

1. **PLA-1189** can be sliced per domain without re-listing routes — every call site has a row.
2. **PLA-1168** (Phase 1) has its full gap set: G1–G13 from the audit, plus G14/G15 here.
3. **PLA-1172** (production switch) has the non-portal surfaces it must keep alive.
4. **PLA-1198**'s port-or-drop list is complete and each entry names its route.

## Related

- [Waffles ↔ PlayaOS API coverage](waffles-api-coverage.md)
- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
- [ADR-054: REST is canonical, tRPC frozen](../decisions/054-api-paradigm-rest-canonical-trpc-frozen.md)
- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md) — per-job mapping behind the `/api/cron/*` rows. Each Waffles cron route is shimmed in the release that arms its PlayaOS counterpart or records its drop, at the earliest the Phase 3 cutover, and deleted in Phase 6 (PLA-1219)
