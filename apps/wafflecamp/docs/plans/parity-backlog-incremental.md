# Parity backlog — incremental runs

## Incremental run: 2026-10-18 (4f483fb6..1f9d6398)

**Range:** `4f483fb6` → `1f9d6398` (new commits since last run).

### Changelog

```changelog
## [1f9d63985d4e6ad53f177e4f5a11810e8003e20a] - 2026-10-18

### Fixed

- **onboarding**: keep admin navigation during attendance takeover (PLA-1442) (1f9d6398)

### Documentation

- record CI fixture parity disposition (0b5645f4)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| keep admin navigation during attendance takeover (PLA-1442) | **onboarding**: keep admin navigation during attendance takeover (PLA-1442) (1f9d6398) | 1f9d6398 |
| record CI fixture parity disposition | record CI fixture parity disposition (0b5645f4) | 0b5645f4 |

**Disposition:** Attendance-stage staff navigation is part of **PLA-1442**; metadata-only parity commits require no separate issue.

---

## Incremental run: 2026-10-18 (9326481c..4f483fb6)

**Range:** `9326481c` → `4f483fb6` (new commits since last run).

### Changelog

```changelog
## [4f483fb604aea79d0fd10a57ae4431eafe480f45] - 2026-10-18

### Documentation

- record super admin onboarding parity (6a575851)

### Tests

- keep cold bike fixture loading outside checkout timeout (4f483fb6)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| record super admin onboarding parity | record super admin onboarding parity (6a575851) | 6a575851 |
| keep cold bike fixture loading outside checkout timeout | keep cold bike fixture loading outside checkout timeout (4f483fb6) | 4f483fb6 |

**Disposition:** Test collection timing only, tracked by **PLA-1442**; no changed product behavior or new parity feature.

---

## Incremental run: 2026-10-18 (c8bfa650..9326481c)

**Range:** `c8bfa650` → `9326481c` (new commits since last run).

### Changelog

```changelog
## [9326481ca07f689eef25890eb498e4aa9f540d18] - 2026-10-18

### Fixed

- **onboarding**: retain super admin dashboard navigation (PLA-1442) (9326481c)

### Documentation

- record onboarding parity disposition (f20c1901)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| retain super admin dashboard navigation (PLA-1442) | **onboarding**: retain super admin dashboard navigation (PLA-1442) (9326481c) | 9326481c |
| record onboarding parity disposition | record onboarding parity disposition (f20c1901) | f20c1901 |

**Disposition:** Admin navigation regression is covered by **PLA-1442**; the parity disposition commit is documentation only. No duplicate issues.

---

## Incremental run: 2026-10-18 (a167589d..c8bfa650)

**Range:** `a167589d` → `c8bfa650` (new commits since last run).

### Changelog

```changelog
## [c8bfa6502e59090767fd15e08fa9db7abe496a82] - 2026-10-18

### Fixed

- **onboarding**: hand OAuth password management to PlayaOS (PLA-1442) (c8bfa650)

### Other

- Quarantine retired legacy Edge Function routes (#660) (430ec4cb)
- Pause privileged legacy workers before cutover writes (#659) (f8bb1d42)
- Freeze legacy client writes safely during Waffles cutover (#658) (7a924304)
- Document same-host Waffles cutover and legacy write freeze (#657) (230c24b2)
- Fix cutover broadcast feedback and live roster refresh (#656) (383c76f3)
- Disable Sentry Session Replay (#655) (9d8ada2b)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| hand OAuth password management to PlayaOS (PLA-1442) | **onboarding**: hand OAuth password management to PlayaOS (PLA-1442) (c8bfa650) | c8bfa650 |
| Quarantine retired legacy Edge Function routes | Quarantine retired legacy Edge Function routes (#660) (430ec4cb) | 430ec4cb |
| Pause privileged legacy workers before cutover writes | Pause privileged legacy workers before cutover writes (#659) (f8bb1d42) | f8bb1d42 |
| Freeze legacy client writes safely during Waffles cutover | Freeze legacy client writes safely during Waffles cutover (#658) (7a924304) | 7a924304 |
| Document same-host Waffles cutover and legacy write freeze | Document same-host Waffles cutover and legacy write freeze (#657) (230c24b2) | 230c24b2 |
| Fix cutover broadcast feedback and live roster refresh | Fix cutover broadcast feedback and live roster refresh (#656) (383c76f3) | 383c76f3 |
| Disable Sentry Session Replay | Disable Sentry Session Replay (#655) (9d8ada2b) | 9d8ada2b |

### Disposition

- `c8bfa650`: tracked in **PLA-1442**, including the companion PlayaOS document-boundary fix.
- `430ec4cb`, `f8bb1d42`, `7a924304`, `230c24b2`, `383c76f3`: already tracked by
  **PLA-1172** cutover acceptance and the existing migration PRs; no duplicate parity backlog.
- `9d8ada2b`: Waffles-only removal of browser Session Replay, as requested; no new PlayaOS feature.


---

## Incremental run: 2026-10-12 (965b3cbe..a167589d)

**Range:** `965b3cbe` → `a167589d` (new commits since last run).

### Changelog

```changelog

```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|

---

## Sentry WAFFLES-ADMIN-9Z follow-up (2026-10-08)

- [PLA-1398](https://linear.app/feelingmindful/issue/PLA-1398/parity-verify-application-submission-can-update-protected-profile): verify application submission performs its protected profile status transition on the server, validates before saving, and cannot use caller-supplied status or user IDs.
- The incremental generator was run; its historical range included unrelated work. The watermark is preserved until those entries are reconciled, so none are silently skipped.

## Incremental run: 2026-07-09 (c4712b55..965b3cbe)

**Range:** `c4712b55` → `965b3cbe` (new commits since last run).

### Changelog

```changelog
## [965b3cbec38512cd8f11fe1f3f6cd92360c11a4a] - 2026-07-09

### Fixed

- **review**: persist forgot password cooldown (965b3cbe)
- **review**: handle auth cooldown followups (68e31d16)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| persist forgot password cooldown | **review**: persist forgot password cooldown (965b3cbe) | 965b3cbe |
| handle auth cooldown followups | **review**: handle auth cooldown followups (68e31d16) | 68e31d16 |

---

## Incremental run: 2026-07-09 (ffb04e5e..c4712b55)

**Range:** `ffb04e5e` → `c4712b55` (new commits since last run).

### Changelog

```changelog
## [c4712b5542eb8883b3324adf1ca3c75cbb94b80a] - 2026-07-09

### Fixed

- **ci**: preserve magic link action result contract (c4712b55)
- **review**: align auth cooldown messaging (6b70a6ac)
- **review**: classify thrown captcha errors as warnings (31728200)
- **auth**: lower client cooldown to 15s, add missing error classifiers, add cooldown to forgot-password (44999308)
- **powersync**: alias explicit id in burn sync-config queries (#554) (d1b61937)
- **notifications**: add timeout and error logging for broadcastNotification (#551) (500d455b)

### Other

- Fix DustJunkie bike availability (#552) (82f86ba8)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| preserve magic link action result contract | **ci**: preserve magic link action result contract (c4712b55) | c4712b55 |
| align auth cooldown messaging | **review**: align auth cooldown messaging (6b70a6ac) | 6b70a6ac |
| classify thrown captcha errors as warnings | **review**: classify thrown captcha errors as warnings (31728200) | 31728200 |
| lower client cooldown to 15s, add missing error classifiers, add cooldown to ... | **auth**: lower client cooldown to 15s, add missing error classifiers, add cooldown to forgot-password (44999308) | 44999308 |
| alias explicit id in burn sync-config queries | **powersync**: alias explicit id in burn sync-config queries (#554) (d1b61937) | d1b61937 |
| add timeout and error logging for broadcastNotification | **notifications**: add timeout and error logging for broadcastNotification (#551) (500d455b) | 500d455b |
| Fix DustJunkie bike availability | Fix DustJunkie bike availability (#552) (82f86ba8) | 82f86ba8 |

---

## Incremental run: 2026-07-07 (d4dc7017..ffb04e5e)

**Range:** `d4dc7017` → `ffb04e5e` (new commits since last run).

### Changelog

```changelog
## [ffb04e5e07ebac37129c0f6f2f7484447414f5fa] - 2026-07-07

### Added

- **apply**: Continue with Google on the apply page (#546) (7e4705d8)
- **auth**: not-registered page for unregistered sign-ins + PKCE errors to Sentry (#538) (133992ae)
- **member/bikes**: image catalog + self-serve booking with embedded checkout (#526) (04b21c74)
- **member/bikes**: DustJunkie catalog + booking + reservation on the member page (#524) (bab55e0f)
- **admin/bikes**: DustJunkie reservations + interested-not-reserved (#522) (759600ca)
- **documents**: downloadable reference docs + desktop-only viewer (#518) (1e2576fb)
- surface pending payment state on pay-dues (WAFW-432) (#510) (58cee91c)
- **admin**: humanize dashboard activity feed + add Application Started column (#484) (c4185d6c)
- **dashboard**: add Goals card with budget progress bars (#483) (df9f59cd)

### Fixed

- stop transient self-healing conditions paging Sentry (WAFFLES-ADMIN-81/87/8A) (#549) (ffb04e5e)
- **auth**: don't divert applicants to not-registered; only true orphans (#545) (e503d6d8)
- **auth**: clear message for cross-device PKCE sign-in (WAFFLES-ADMIN-8D / WAFW-441) (#542) (4d057ffa)
- **global-errors**: reload on stale server action errors (#534) (b7d73a0c)
- **givebutter**: resolve payer via payment row when email drifted (WAFFLES-ADMIN-84) (#535) (9426651c)
- **scholarships**: campaign-scope Givebutter discount-code endpoints (404 on refresh) (#532) (89c7ca1b)
- **meetings**: store + display meeting times in camp (Pacific) time (#530) (2bfa6d02)
- invite marked sent without email + scholarship config error surfacing (#527) (0833ec0f)
- **documents**: mobile-responsive page + centered chooser modal (#520) (8e7ae3d0)
- **marketing**: make EventList synchronous to avoid async client component error (#513) (d0d613d5)
- **ci**: remove unused formatDate (unblocks all PRs on biome 2.4.15) (#514) (35232379)
- reconcile pending ACH payments that settle without a webhook (#509) (31191e4b)
- silence Supabase SMTP-bounce email errors in Sentry (#507) (430d7ffa)
- remove stale FK references from profile cleanup (#505) (56c2ef28)
- **db**: drop+recreate user_payment_status view to fix column reorder (#487) (a686887a)
- **givebutter**: accept numeric fee_covered and space-separated refund timestamps (#482) (63fd8e69)
- **givebutter**: handle deleted discount codes gracefully in payment webhook (#480) (74df6c66)

### Maintenance

- **context**: initialize Context Mesh (intent, decisions, patterns) (#541) (d2a94756)
- **migrations**: add squawk-cli postgres linter on PR migration changes (#485) (e85ad609)

### Other

- Stabilize webhook match modal test (#504) (b19e211c)
- Admin webhook match modal (#491) (#501) (177891bb)
- Split shelter wizard into focused components (#492) (1ff44a2b)
- Split shopping list into selectors, utils, and components (#489) (a6bce8a0)
- Split member profile form into section components (#490) (fa884a86)
- Split packing list into selectors, utils, and components (#488) (73280247)
- Refactor pack organizer into focused modules (#486) (f73ba4a5)
- Fix Sentry production issues (#478) (3f1d9d3a)
- Refactor shift travel date lookups (#476) (c9f0b272)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Continue with Google on the apply page | **apply**: Continue with Google on the apply page (#546) (7e4705d8) | 7e4705d8 |
| not-registered page for unregistered sign-ins + PKCE errors to Sentry | **auth**: not-registered page for unregistered sign-ins + PKCE errors to Sentry (#538) (133992ae) | 133992ae |
| image catalog + self-serve booking with embedded checkout | **member/bikes**: image catalog + self-serve booking with embedded checkout (#526) (04b21c74) | 04b21c74 |
| DustJunkie catalog + booking + reservation on the member page | **member/bikes**: DustJunkie catalog + booking + reservation on the member page (#524) (bab55e0f) | bab55e0f |
| DustJunkie reservations + interested-not-reserved | **admin/bikes**: DustJunkie reservations + interested-not-reserved (#522) (759600ca) | 759600ca |
| downloadable reference docs + desktop-only viewer | **documents**: downloadable reference docs + desktop-only viewer (#518) (1e2576fb) | 1e2576fb |
| surface pending payment state on pay-dues (WAFW-432) | surface pending payment state on pay-dues (WAFW-432) (#510) (58cee91c) | 58cee91c |
| humanize dashboard activity feed + add Application Started column | **admin**: humanize dashboard activity feed + add Application Started column (#484) (c4185d6c) | c4185d6c |
| add Goals card with budget progress bars | **dashboard**: add Goals card with budget progress bars (#483) (df9f59cd) | df9f59cd |
| stop transient self-healing conditions paging Sentry (WAFFLES-ADMIN-81/87/8A) | stop transient self-healing conditions paging Sentry (WAFFLES-ADMIN-81/87/8A) (#549) (ffb04e5e) | ffb04e5e |
| don't divert applicants to not-registered; only true orphans | **auth**: don't divert applicants to not-registered; only true orphans (#545) (e503d6d8) | e503d6d8 |
| clear message for cross-device PKCE sign-in (WAFFLES-ADMIN-8D / WAFW-441) | **auth**: clear message for cross-device PKCE sign-in (WAFFLES-ADMIN-8D / WAFW-441) (#542) (4d057ffa) | 4d057ffa |
| reload on stale server action errors | **global-errors**: reload on stale server action errors (#534) (b7d73a0c) | b7d73a0c |
| resolve payer via payment row when email drifted (WAFFLES-ADMIN-84) | **givebutter**: resolve payer via payment row when email drifted (WAFFLES-ADMIN-84) (#535) (9426651c) | 9426651c |
| campaign-scope Givebutter discount-code endpoints (404 on refresh) | **scholarships**: campaign-scope Givebutter discount-code endpoints (404 on refresh) (#532) (89c7ca1b) | 89c7ca1b |
| store + display meeting times in camp (Pacific) time | **meetings**: store + display meeting times in camp (Pacific) time (#530) (2bfa6d02) | 2bfa6d02 |
| invite marked sent without email + scholarship config error surfacing | invite marked sent without email + scholarship config error surfacing (#527) (0833ec0f) | 0833ec0f |
| mobile-responsive page + centered chooser modal | **documents**: mobile-responsive page + centered chooser modal (#520) (8e7ae3d0) | 8e7ae3d0 |
| make EventList synchronous to avoid async client component error | **marketing**: make EventList synchronous to avoid async client component error (#513) (d0d613d5) | d0d613d5 |
| remove unused formatDate (unblocks all PRs on biome 2.4.15) | **ci**: remove unused formatDate (unblocks all PRs on biome 2.4.15) (#514) (35232379) | 35232379 |
| reconcile pending ACH payments that settle without a webhook | reconcile pending ACH payments that settle without a webhook (#509) (31191e4b) | 31191e4b |
| silence Supabase SMTP-bounce email errors in Sentry | silence Supabase SMTP-bounce email errors in Sentry (#507) (430d7ffa) | 430d7ffa |
| remove stale FK references from profile cleanup | remove stale FK references from profile cleanup (#505) (56c2ef28) | 56c2ef28 |
| drop+recreate user_payment_status view to fix column reorder | **db**: drop+recreate user_payment_status view to fix column reorder (#487) (a686887a) | a686887a |
| accept numeric fee_covered and space-separated refund timestamps | **givebutter**: accept numeric fee_covered and space-separated refund timestamps (#482) (63fd8e69) | 63fd8e69 |
| handle deleted discount codes gracefully in payment webhook | **givebutter**: handle deleted discount codes gracefully in payment webhook (#480) (74df6c66) | 74df6c66 |
| initialize Context Mesh (intent, decisions, patterns) | **context**: initialize Context Mesh (intent, decisions, patterns) (#541) (d2a94756) | d2a94756 |
| add squawk-cli postgres linter on PR migration changes | **migrations**: add squawk-cli postgres linter on PR migration changes (#485) (e85ad609) | e85ad609 |
| Stabilize webhook match modal test | Stabilize webhook match modal test (#504) (b19e211c) | b19e211c |
| Admin webhook match modal (#491) | Admin webhook match modal (#491) (#501) (177891bb) | 177891bb |
| Split shelter wizard into focused components | Split shelter wizard into focused components (#492) (1ff44a2b) | 1ff44a2b |
| Split shopping list into selectors, utils, and components | Split shopping list into selectors, utils, and components (#489) (a6bce8a0) | a6bce8a0 |
| Split member profile form into section components | Split member profile form into section components (#490) (fa884a86) | fa884a86 |
| Split packing list into selectors, utils, and components | Split packing list into selectors, utils, and components (#488) (73280247) | 73280247 |
| Refactor pack organizer into focused modules | Refactor pack organizer into focused modules (#486) (f73ba4a5) | f73ba4a5 |
| Fix Sentry production issues | Fix Sentry production issues (#478) (3f1d9d3a) | 3f1d9d3a |
| Refactor shift travel date lookups | Refactor shift travel date lookups (#476) (c9f0b272) | c9f0b272 |

---

## Incremental run: 2026-06-11 (ce905f2b..d4dc7017)

**Range:** `ce905f2b` → `d4dc7017` (new commits since last run).

### Changelog

```changelog
## [d4dc7017c355cb40112dc5d9fb70976bbbdfe6a5] - 2026-06-11

### Added

- **reports**: add Build & Strike Availability report (#474) (49ff0709)
- **dates**: add meeting/burn/on_playa categories (WAFW-410) (#470) (6299783a)
- **mcp**: V2 — bulk_assign + delete/rename/merge bin tools (#469) (c0186f62)
- **mcp**: ChatGPT App MCP server for member packing list (#466) (78c2e08e)
- **pack-organizer**: add pack organizer with bin management and shopping list (#461) (4f6822ee)
- **shopping**: sort incomplete items on top, priority as secondary sort (#459) (58561a13)
- **shopping**: add Shopping List page with checkbox todo list (#458) (f7f93c0a)
- **packing**: add "nope" status for irrelevant items (#453) (dea3f812)
- expandable notes on member packing list (#451) (22812ff6)
- **givebutter**: process refund queue (#429) (c2e2a039)
- **webhooks**: show Givebutter queue status (#428) (1adc7421)
- **givebutter**: process orphan cleanup queue (#427) (5e33d4d7)
- **webhooks**: enqueue failed replay batch (#426) (9c8fe413)
- **givebutter**: add queue archive rpc (#424) (7a863d18)
- **scholarships**: add per-row refresh button (#417) (9e719196)
- **scholarships**: update delete and refresh via Givebutter (#416) (82a5f735)
- **scholarships**: create and expire via Givebutter (#415) (342ee6fe)
- **givebutter**: hourly transaction reconciliation (#414) (95c4705f)
- **givebutter**: sync failed webhook activities (#413) (545c5ec8)
- **webhooks**: persist Givebutter activity ids (#412) (61a9a5de)
- **givebutter**: API-verified scholarship webhook flip (#410) (de6824da)
- scholarships maintenance-mode helper (#407) (15dda082)

### Fixed

- **attendance**: undecided/not_attending cripple member portal (#475) (d4dc7017)
- **applications**: copy applicant answers into member_camp_years on approve (#473) (85a179a9)
- **ci**: bump mcp route test timeout to 30s (#472) (a222e004)
- **dues**: sync member_camp_years on dues payment (WAFW-422) (#471) (2fe9f1a6)
- **mcp**: expose OAuth Protected Resource Metadata for ChatGPT discovery (#468) (c628ba95)
- **pay-dues**: prevent PGRST116 from multiple dues payments (#467) (6217c392)
- **pack-organizer**: scroll-cap unassigned items list at 480px (#464) (b874d49d)
- **packing**: replace table with condensed card layout to eliminate layout jank (#455) (cf282681)
- **givebutter**: replace broken upsert with insert, add push fetch retry (#449) (eb4d7055)
- **givebutter**: graceful cron response + set GIVEBUTTER_WEBHOOK_ID (#446) (24dc6396)
- **givebutter**: preserve queued work in idle consumer (#425) (3f271420)
- **givebutter**: claim refunds atomically (#411) (8a88951b)

### Changed

- replace 9-category budget with 17-category percentage-based breakdown (#457) (eeb53c51)

### Documentation

- **givebutter**: add queue operations runbook (#423) (d19b4975)
- Phase 2 backfill runbook (#409) (9514ec5b)

### Maintenance

- **ci**: remove Claude CI workflows (#444) (c21f8b4e)
- **givebutter**: drop legacy discount schema types (#422) (b8a5817f)
- **givebutter**: remove discount codes from rollover (#421) (07d210cf)
- **givebutter**: remove legacy admin discount action (#420) (d470baa2)
- **givebutter**: remove legacy discounts from fee calculator (#419) (fb7f9eb1)
- **givebutter**: remove legacy scholarship sync service (#418) (bf449e69)
- document SCHOLARSHIPS_MAINTENANCE_MODE (#408) (248641e5)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add Build & Strike Availability report | **reports**: add Build & Strike Availability report (#474) (49ff0709) | 49ff0709 |
| add meeting/burn/on_playa categories (WAFW-410) | **dates**: add meeting/burn/on_playa categories (WAFW-410) (#470) (6299783a) | 6299783a |
| V2 — bulk_assign + delete/rename/merge bin tools | **mcp**: V2 — bulk_assign + delete/rename/merge bin tools (#469) (c0186f62) | c0186f62 |
| ChatGPT App MCP server for member packing list | **mcp**: ChatGPT App MCP server for member packing list (#466) (78c2e08e) | 78c2e08e |
| add pack organizer with bin management and shopping list | **pack-organizer**: add pack organizer with bin management and shopping list (#461) (4f6822ee) | 4f6822ee |
| sort incomplete items on top, priority as secondary sort | **shopping**: sort incomplete items on top, priority as secondary sort (#459) (58561a13) | 58561a13 |
| add Shopping List page with checkbox todo list | **shopping**: add Shopping List page with checkbox todo list (#458) (f7f93c0a) | f7f93c0a |
| add "nope" status for irrelevant items | **packing**: add "nope" status for irrelevant items (#453) (dea3f812) | dea3f812 |
| expandable notes on member packing list | expandable notes on member packing list (#451) (22812ff6) | 22812ff6 |
| process refund queue | **givebutter**: process refund queue (#429) (c2e2a039) | c2e2a039 |
| show Givebutter queue status | **webhooks**: show Givebutter queue status (#428) (1adc7421) | 1adc7421 |
| process orphan cleanup queue | **givebutter**: process orphan cleanup queue (#427) (5e33d4d7) | 5e33d4d7 |
| enqueue failed replay batch | **webhooks**: enqueue failed replay batch (#426) (9c8fe413) | 9c8fe413 |
| add queue archive rpc | **givebutter**: add queue archive rpc (#424) (7a863d18) | 7a863d18 |
| add per-row refresh button | **scholarships**: add per-row refresh button (#417) (9e719196) | 9e719196 |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (#416) (82a5f735) | 82a5f735 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (#415) (342ee6fe) | 342ee6fe |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (#414) (95c4705f) | 95c4705f |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (#413) (545c5ec8) | 545c5ec8 |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (#412) (61a9a5de) | 61a9a5de |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (#410) (de6824da) | de6824da |
| scholarships maintenance-mode helper | scholarships maintenance-mode helper (#407) (15dda082) | 15dda082 |
| undecided/not_attending cripple member portal | **attendance**: undecided/not_attending cripple member portal (#475) (d4dc7017) | d4dc7017 |
| copy applicant answers into member_camp_years on approve | **applications**: copy applicant answers into member_camp_years on approve (#473) (85a179a9) | 85a179a9 |
| bump mcp route test timeout to 30s | **ci**: bump mcp route test timeout to 30s (#472) (a222e004) | a222e004 |
| sync member_camp_years on dues payment (WAFW-422) | **dues**: sync member_camp_years on dues payment (WAFW-422) (#471) (2fe9f1a6) | 2fe9f1a6 |
| expose OAuth Protected Resource Metadata for ChatGPT discovery | **mcp**: expose OAuth Protected Resource Metadata for ChatGPT discovery (#468) (c628ba95) | c628ba95 |
| prevent PGRST116 from multiple dues payments | **pay-dues**: prevent PGRST116 from multiple dues payments (#467) (6217c392) | 6217c392 |
| scroll-cap unassigned items list at 480px | **pack-organizer**: scroll-cap unassigned items list at 480px (#464) (b874d49d) | b874d49d |
| replace table with condensed card layout to eliminate layout jank | **packing**: replace table with condensed card layout to eliminate layout jank (#455) (cf282681) | cf282681 |
| replace broken upsert with insert, add push fetch retry | **givebutter**: replace broken upsert with insert, add push fetch retry (#449) (eb4d7055) | eb4d7055 |
| graceful cron response + set GIVEBUTTER_WEBHOOK_ID | **givebutter**: graceful cron response + set GIVEBUTTER_WEBHOOK_ID (#446) (24dc6396) | 24dc6396 |
| preserve queued work in idle consumer | **givebutter**: preserve queued work in idle consumer (#425) (3f271420) | 3f271420 |
| claim refunds atomically | **givebutter**: claim refunds atomically (#411) (8a88951b) | 8a88951b |
| replace 9-category budget with 17-category percentage-based breakdown | replace 9-category budget with 17-category percentage-based breakdown (#457) (eeb53c51) | eeb53c51 |
| add queue operations runbook | **givebutter**: add queue operations runbook (#423) (d19b4975) | d19b4975 |
| Phase 2 backfill runbook | Phase 2 backfill runbook (#409) (9514ec5b) | 9514ec5b |
| remove Claude CI workflows | **ci**: remove Claude CI workflows (#444) (c21f8b4e) | c21f8b4e |
| drop legacy discount schema types | **givebutter**: drop legacy discount schema types (#422) (b8a5817f) | b8a5817f |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (#421) (07d210cf) | 07d210cf |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (#420) (d470baa2) | d470baa2 |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (#419) (fb7f9eb1) | fb7f9eb1 |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (#418) (bf449e69) | bf449e69 |
| document SCHOLARSHIPS_MAINTENANCE_MODE | document SCHOLARSHIPS_MAINTENANCE_MODE (#408) (248641e5) | 248641e5 |

---

## Incremental run: 2026-06-05 (b43b928b..ce905f2b)

**Range:** `b43b928b` → `ce905f2b` (new commits since last run).

### Changelog

```changelog
## [ce905f2b6bab10dbb043e023db270537c12bdd19] - 2026-06-05

### Maintenance

- **givebutter**: record phase 3 verification (ce905f2b)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| record phase 3 verification | **givebutter**: record phase 3 verification (ce905f2b) | ce905f2b |

---

## Incremental run: 2026-06-05 (5aac3256..b43b928b)

**Range:** `5aac3256` → `b43b928b` (new commits since last run).

### Changelog

```changelog
## [b43b928b4482cb1e8c5b864aff4b3060288ad79f] - 2026-06-05

### Added

- **givebutter**: process webhook replay queue (b43b928b)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| process webhook replay queue | **givebutter**: process webhook replay queue (b43b928b) | b43b928b |

---

## Incremental run: 2026-06-05 (3e57e1f5..5aac3256)

**Range:** `3e57e1f5` → `5aac3256` (new commits since last run).

### Changelog

```changelog
## [5aac32565427e98aeb7bce0b4f28c63618b57eb7] - 2026-06-05

### Added

- **givebutter**: process refund queue (5aac3256)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| process refund queue | **givebutter**: process refund queue (5aac3256) | 5aac3256 |

---

## Incremental run: 2026-06-05 (0c8b20f2..3e57e1f5)

**Range:** `0c8b20f2` → `3e57e1f5` (new commits since last run).

### Changelog

```changelog
## [3e57e1f5c2f789e42ae51bd76bc4867e1d1bda5e] - 2026-06-05

### Added

- **webhooks**: show Givebutter queue status (3e57e1f5)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| show Givebutter queue status | **webhooks**: show Givebutter queue status (3e57e1f5) | 3e57e1f5 |

---

## Incremental run: 2026-06-05 (42b69bb2..0c8b20f2)

**Range:** `42b69bb2` → `0c8b20f2` (new commits since last run).

### Changelog

```changelog
## [0c8b20f28418e99ecc3e4b8187ea689d2ad3b868] - 2026-06-05

### Added

- **givebutter**: process orphan cleanup queue (0c8b20f2)
- **webhooks**: enqueue failed replay batch (b0cb8b2b)
- **givebutter**: add queue archive rpc (ba3ea658)
- **scholarships**: add per-row refresh button (c993ed6e)
- **scholarships**: update delete and refresh via Givebutter (93ad0585)
- **scholarships**: create and expire via Givebutter (68f220fd)
- **givebutter**: hourly transaction reconciliation (ebd58675)
- **givebutter**: sync failed webhook activities (aa6d7a70)
- **webhooks**: persist Givebutter activity ids (ba44b0b3)
- **givebutter**: API-verified scholarship webhook flip (2ad32be6)

### Fixed

- **givebutter**: preserve queued work in idle consumer (319f6d79)
- **givebutter**: guard expired scholarships before legacy drop (f4d48eb7)
- **scholarships**: queue remote cleanup after local delete (6f922bda)
- **scholarships**: verify refresh update persists (099ee9f1)
- **scholarships**: guard manual used transitions (f8cbeecd)
- **scholarships**: block refresh during maintenance (e29c574d)
- **givebutter**: enqueue pending refunds during reconciliation (f5c7a19f)
- **givebutter**: count missing reconciliation payments on record failure (86bc0af6)
- **givebutter**: warn on missing reconciliation payments (834db44c)
- **givebutter**: log webhook sync watermark errors (50ab8aa3)
- **givebutter**: queue synced webhook activities (24f45a43)
- **givebutter**: claim pending payments during refund apply (d0c6e9a3)
- **givebutter**: claim refunds atomically (9e8242ae)
- **givebutter**: clarify scholarship discount log context (84879f9f)
- **givebutter**: ignore replayed used scholarship discounts (1439b8ca)
- **givebutter**: retry scholarship sync failures (e32c82fb)

### Changed

- **givebutter**: share activity id helper (3a643554)

### Documentation

- **givebutter**: add queue operations runbook (e2e7164a)
- **givebutter**: align backfill verification with legacy drop guard (437286ad)
- **givebutter**: note psql syntax in backfill runbook (04add96c)

### Tests

- **givebutter**: claim pending refund rows in mocks (434b8bd3)
- **givebutter**: remove unused refund client mock (10d98ea8)

### Maintenance

- **givebutter**: drop legacy discount schema types (e774e5e2)
- **givebutter**: remove discount codes from rollover (659c5d47)
- **givebutter**: remove legacy admin discount action (c9f2d810)
- **givebutter**: remove legacy discounts from fee calculator (5855dab8)
- **givebutter**: remove legacy scholarship sync service (699095bf)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| process orphan cleanup queue | **givebutter**: process orphan cleanup queue (0c8b20f2) | 0c8b20f2 |
| enqueue failed replay batch | **webhooks**: enqueue failed replay batch (b0cb8b2b) | b0cb8b2b |
| add queue archive rpc | **givebutter**: add queue archive rpc (ba3ea658) | ba3ea658 |
| add per-row refresh button | **scholarships**: add per-row refresh button (c993ed6e) | c993ed6e |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (93ad0585) | 93ad0585 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (68f220fd) | 68f220fd |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (ebd58675) | ebd58675 |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (aa6d7a70) | aa6d7a70 |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (ba44b0b3) | ba44b0b3 |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (2ad32be6) | 2ad32be6 |
| preserve queued work in idle consumer | **givebutter**: preserve queued work in idle consumer (319f6d79) | 319f6d79 |
| guard expired scholarships before legacy drop | **givebutter**: guard expired scholarships before legacy drop (f4d48eb7) | f4d48eb7 |
| queue remote cleanup after local delete | **scholarships**: queue remote cleanup after local delete (6f922bda) | 6f922bda |
| verify refresh update persists | **scholarships**: verify refresh update persists (099ee9f1) | 099ee9f1 |
| guard manual used transitions | **scholarships**: guard manual used transitions (f8cbeecd) | f8cbeecd |
| block refresh during maintenance | **scholarships**: block refresh during maintenance (e29c574d) | e29c574d |
| enqueue pending refunds during reconciliation | **givebutter**: enqueue pending refunds during reconciliation (f5c7a19f) | f5c7a19f |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (86bc0af6) | 86bc0af6 |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (834db44c) | 834db44c |
| log webhook sync watermark errors | **givebutter**: log webhook sync watermark errors (50ab8aa3) | 50ab8aa3 |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (24f45a43) | 24f45a43 |
| claim pending payments during refund apply | **givebutter**: claim pending payments during refund apply (d0c6e9a3) | d0c6e9a3 |
| claim refunds atomically | **givebutter**: claim refunds atomically (9e8242ae) | 9e8242ae |
| clarify scholarship discount log context | **givebutter**: clarify scholarship discount log context (84879f9f) | 84879f9f |
| ignore replayed used scholarship discounts | **givebutter**: ignore replayed used scholarship discounts (1439b8ca) | 1439b8ca |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (e32c82fb) | e32c82fb |
| share activity id helper | **givebutter**: share activity id helper (3a643554) | 3a643554 |
| add queue operations runbook | **givebutter**: add queue operations runbook (e2e7164a) | e2e7164a |
| align backfill verification with legacy drop guard | **givebutter**: align backfill verification with legacy drop guard (437286ad) | 437286ad |
| note psql syntax in backfill runbook | **givebutter**: note psql syntax in backfill runbook (04add96c) | 04add96c |
| claim pending refund rows in mocks | **givebutter**: claim pending refund rows in mocks (434b8bd3) | 434b8bd3 |
| remove unused refund client mock | **givebutter**: remove unused refund client mock (10d98ea8) | 10d98ea8 |
| drop legacy discount schema types | **givebutter**: drop legacy discount schema types (e774e5e2) | e774e5e2 |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (659c5d47) | 659c5d47 |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (c9f2d810) | c9f2d810 |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (5855dab8) | 5855dab8 |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (699095bf) | 699095bf |

---

## Incremental run: 2026-06-05 (ccb06e72..42b69bb2)

**Range:** `ccb06e72` → `42b69bb2` (new commits since last run).

### Changelog

```changelog
## [42b69bb2f52dafaa8916c94a9811844f30909a1a] - 2026-06-05

### Added

- **webhooks**: enqueue failed replay batch (42b69bb2)
- **givebutter**: add queue archive rpc (91c7f2c2)

### Fixed

- **givebutter**: preserve queued work in idle consumer (418aca7d)
- **givebutter**: guard expired scholarships before legacy drop (8e955376)

### Documentation

- **givebutter**: add queue operations runbook (22d22248)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| enqueue failed replay batch | **webhooks**: enqueue failed replay batch (42b69bb2) | 42b69bb2 |
| add queue archive rpc | **givebutter**: add queue archive rpc (91c7f2c2) | 91c7f2c2 |
| preserve queued work in idle consumer | **givebutter**: preserve queued work in idle consumer (418aca7d) | 418aca7d |
| guard expired scholarships before legacy drop | **givebutter**: guard expired scholarships before legacy drop (8e955376) | 8e955376 |
| add queue operations runbook | **givebutter**: add queue operations runbook (22d22248) | 22d22248 |

---

## Incremental run: 2026-06-05 (6ff7e36e..ccb06e72)

**Range:** `6ff7e36e` → `ccb06e72` (new commits since last run).

### Changelog

```changelog
## [ccb06e7268c7b6edf2c53c5dc10af87c4b5a0d5c] - 2026-06-05

### Fixed

- **givebutter**: preserve queued work in idle consumer (ccb06e72)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| preserve queued work in idle consumer | **givebutter**: preserve queued work in idle consumer (ccb06e72) | ccb06e72 |

---

## Incremental run: 2026-06-05 (108ea91c..6ff7e36e)

**Range:** `108ea91c` → `6ff7e36e` (new commits since last run).

### Changelog

```changelog
## [6ff7e36e9788cb8555e103dff371cdf077ae76fa] - 2026-06-05

### Added

- **givebutter**: add queue archive rpc (6ff7e36e)
- **scholarships**: add per-row refresh button (25f9f3ed)

### Fixed

- **scholarships**: verify refresh update persists (4a72a6f7)

### Documentation

- **givebutter**: add queue operations runbook (06aba160)

### Maintenance

- **givebutter**: drop legacy discount schema types (ec0ab0f5)
- **givebutter**: remove discount codes from rollover (f74578dc)
- **givebutter**: remove legacy admin discount action (c7c869c0)
- **givebutter**: remove legacy discounts from fee calculator (9d96734c)
- **givebutter**: remove legacy scholarship sync service (67bca9d6)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add queue archive rpc | **givebutter**: add queue archive rpc (6ff7e36e) | 6ff7e36e |
| add per-row refresh button | **scholarships**: add per-row refresh button (25f9f3ed) | 25f9f3ed |
| verify refresh update persists | **scholarships**: verify refresh update persists (4a72a6f7) | 4a72a6f7 |
| add queue operations runbook | **givebutter**: add queue operations runbook (06aba160) | 06aba160 |
| drop legacy discount schema types | **givebutter**: drop legacy discount schema types (ec0ab0f5) | ec0ab0f5 |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (f74578dc) | f74578dc |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (c7c869c0) | c7c869c0 |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (9d96734c) | 9d96734c |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (67bca9d6) | 67bca9d6 |

---

## Incremental run: 2026-06-05 (a4456430..108ea91c)

**Range:** `a4456430` → `108ea91c` (new commits since last run).

### Changelog

```changelog
## [108ea91c7b4d471ed529f80a9797179947f08e95] - 2026-06-05

### Added

- **scholarships**: add per-row refresh button (67e8930a)
- **scholarships**: update delete and refresh via Givebutter (ae91105e)
- **scholarships**: create and expire via Givebutter (cc7af7c0)
- **givebutter**: hourly transaction reconciliation (6185597f)
- **givebutter**: sync failed webhook activities (6e8a0bfa)
- **webhooks**: persist Givebutter activity ids (48df1cfd)
- **givebutter**: API-verified scholarship webhook flip (c2b1e4d0)

### Fixed

- **scholarships**: guard manual used transitions (13056a23)
- **scholarships**: block refresh during maintenance (8c704048)
- **givebutter**: count missing reconciliation payments on record failure (2264339f)
- **givebutter**: warn on missing reconciliation payments (e86f5298)
- **givebutter**: log webhook sync watermark errors (46b09856)
- **givebutter**: queue synced webhook activities (6f4e9227)
- **givebutter**: claim pending payments during refund apply (b0b0da18)
- **givebutter**: claim refunds atomically (1294808f)
- **givebutter**: clarify scholarship discount log context (66033e46)
- **givebutter**: ignore replayed used scholarship discounts (cd6a25e5)
- **givebutter**: retry scholarship sync failures (7496f306)

### Changed

- **givebutter**: share activity id helper (1156b77e)

### Documentation

- **givebutter**: add queue operations runbook (108ea91c)
- **givebutter**: document backfill used-at timestamp (f2d67387)

### Tests

- **givebutter**: remove unused refund client mock (d83ced12)

### Maintenance

- **givebutter**: drop legacy discount schema types (80af3e4d)
- **givebutter**: remove discount codes from rollover (406cb253)
- **givebutter**: remove legacy admin discount action (cee9227f)
- **givebutter**: remove legacy discounts from fee calculator (baaa516d)
- **givebutter**: remove legacy scholarship sync service (d6cf0a21)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add per-row refresh button | **scholarships**: add per-row refresh button (67e8930a) | 67e8930a |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (ae91105e) | ae91105e |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (cc7af7c0) | cc7af7c0 |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (6185597f) | 6185597f |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (6e8a0bfa) | 6e8a0bfa |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (48df1cfd) | 48df1cfd |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (c2b1e4d0) | c2b1e4d0 |
| guard manual used transitions | **scholarships**: guard manual used transitions (13056a23) | 13056a23 |
| block refresh during maintenance | **scholarships**: block refresh during maintenance (8c704048) | 8c704048 |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (2264339f) | 2264339f |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (e86f5298) | e86f5298 |
| log webhook sync watermark errors | **givebutter**: log webhook sync watermark errors (46b09856) | 46b09856 |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (6f4e9227) | 6f4e9227 |
| claim pending payments during refund apply | **givebutter**: claim pending payments during refund apply (b0b0da18) | b0b0da18 |
| claim refunds atomically | **givebutter**: claim refunds atomically (1294808f) | 1294808f |
| clarify scholarship discount log context | **givebutter**: clarify scholarship discount log context (66033e46) | 66033e46 |
| ignore replayed used scholarship discounts | **givebutter**: ignore replayed used scholarship discounts (cd6a25e5) | cd6a25e5 |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (7496f306) | 7496f306 |
| share activity id helper | **givebutter**: share activity id helper (1156b77e) | 1156b77e |
| add queue operations runbook | **givebutter**: add queue operations runbook (108ea91c) | 108ea91c |
| document backfill used-at timestamp | **givebutter**: document backfill used-at timestamp (f2d67387) | f2d67387 |
| remove unused refund client mock | **givebutter**: remove unused refund client mock (d83ced12) | d83ced12 |
| drop legacy discount schema types | **givebutter**: drop legacy discount schema types (80af3e4d) | 80af3e4d |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (406cb253) | 406cb253 |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (cee9227f) | cee9227f |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (baaa516d) | baaa516d |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (d6cf0a21) | d6cf0a21 |

---

## Incremental run: 2026-06-05 (cedb1ad5..a4456430)

**Range:** `cedb1ad5` → `a4456430` (new commits since last run).

### Changelog

```changelog
## [a445643062af72440dce93fd893dd5b03dcdd57a] - 2026-06-05

### Added

- **scholarships**: add per-row refresh button (65edc5f7)
- **scholarships**: update delete and refresh via Givebutter (ce7ebeba)
- **scholarships**: create and expire via Givebutter (308c6a04)
- **givebutter**: hourly transaction reconciliation (8614b3d4)
- **givebutter**: sync failed webhook activities (dca9cab7)
- **webhooks**: persist Givebutter activity ids (9f3cbdc5)
- **givebutter**: API-verified scholarship webhook flip (c2859561)

### Fixed

- **scholarships**: guard manual used transitions (02fb8e5f)
- **scholarships**: block refresh during maintenance (e01a9767)
- **givebutter**: count missing reconciliation payments on record failure (f52d91ae)
- **givebutter**: warn on missing reconciliation payments (5176d8be)
- **givebutter**: log webhook sync watermark errors (98514a29)
- **givebutter**: queue synced webhook activities (62711ce8)
- **givebutter**: claim pending payments during refund apply (c3e35432)
- **givebutter**: claim refunds atomically (26aa6a36)
- **givebutter**: clarify scholarship discount log context (a9e747ad)
- **givebutter**: ignore replayed used scholarship discounts (d4d8f590)
- **givebutter**: retry scholarship sync failures (d1a0d7c6)

### Changed

- **givebutter**: share activity id helper (97bce5f2)

### Documentation

- **givebutter**: clarify backfill cutover verification (b0d175fc)

### Tests

- **givebutter**: remove unused refund client mock (86351972)

### Maintenance

- **givebutter**: drop legacy discount schema types (a4456430)
- **givebutter**: remove discount codes from rollover (9169b18c)
- **givebutter**: remove legacy admin discount action (2a4fa8e5)
- **givebutter**: remove legacy discounts from fee calculator (2497e1d1)
- **givebutter**: remove legacy scholarship sync service (b2c57ea8)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add per-row refresh button | **scholarships**: add per-row refresh button (65edc5f7) | 65edc5f7 |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (ce7ebeba) | ce7ebeba |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (308c6a04) | 308c6a04 |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (8614b3d4) | 8614b3d4 |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (dca9cab7) | dca9cab7 |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (9f3cbdc5) | 9f3cbdc5 |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (c2859561) | c2859561 |
| guard manual used transitions | **scholarships**: guard manual used transitions (02fb8e5f) | 02fb8e5f |
| block refresh during maintenance | **scholarships**: block refresh during maintenance (e01a9767) | e01a9767 |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (f52d91ae) | f52d91ae |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (5176d8be) | 5176d8be |
| log webhook sync watermark errors | **givebutter**: log webhook sync watermark errors (98514a29) | 98514a29 |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (62711ce8) | 62711ce8 |
| claim pending payments during refund apply | **givebutter**: claim pending payments during refund apply (c3e35432) | c3e35432 |
| claim refunds atomically | **givebutter**: claim refunds atomically (26aa6a36) | 26aa6a36 |
| clarify scholarship discount log context | **givebutter**: clarify scholarship discount log context (a9e747ad) | a9e747ad |
| ignore replayed used scholarship discounts | **givebutter**: ignore replayed used scholarship discounts (d4d8f590) | d4d8f590 |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (d1a0d7c6) | d1a0d7c6 |
| share activity id helper | **givebutter**: share activity id helper (97bce5f2) | 97bce5f2 |
| clarify backfill cutover verification | **givebutter**: clarify backfill cutover verification (b0d175fc) | b0d175fc |
| remove unused refund client mock | **givebutter**: remove unused refund client mock (86351972) | 86351972 |
| drop legacy discount schema types | **givebutter**: drop legacy discount schema types (a4456430) | a4456430 |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (9169b18c) | 9169b18c |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (2a4fa8e5) | 2a4fa8e5 |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (2497e1d1) | 2497e1d1 |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (b2c57ea8) | b2c57ea8 |

---

## Incremental run: 2026-06-05 (961d6ccb..cedb1ad5)

**Range:** `961d6ccb` → `cedb1ad5` (new commits since last run).

### Changelog

```changelog
## [cedb1ad5a569b4e99e73fad0e55c6adf78a1b44d] - 2026-06-05

### Added

- **scholarships**: add per-row refresh button (e05c9cdd)
- **scholarships**: update delete and refresh via Givebutter (72ee8bd7)
- **scholarships**: create and expire via Givebutter (7487cd30)
- **givebutter**: hourly transaction reconciliation (88e28021)

### Fixed

- **scholarships**: block refresh during maintenance (75d0117d)
- **givebutter**: count missing reconciliation payments on record failure (cfc869f9)
- **givebutter**: warn on missing reconciliation payments (454454e8)
- **givebutter**: log webhook sync watermark errors (dd84133e)

### Maintenance

- **givebutter**: remove discount codes from rollover (cedb1ad5)
- **givebutter**: remove legacy admin discount action (fc44738f)
- **givebutter**: remove legacy discounts from fee calculator (92aa303e)
- **givebutter**: remove legacy scholarship sync service (a68fd62c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add per-row refresh button | **scholarships**: add per-row refresh button (e05c9cdd) | e05c9cdd |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (72ee8bd7) | 72ee8bd7 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (7487cd30) | 7487cd30 |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (88e28021) | 88e28021 |
| block refresh during maintenance | **scholarships**: block refresh during maintenance (75d0117d) | 75d0117d |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (cfc869f9) | cfc869f9 |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (454454e8) | 454454e8 |
| log webhook sync watermark errors | **givebutter**: log webhook sync watermark errors (dd84133e) | dd84133e |
| remove discount codes from rollover | **givebutter**: remove discount codes from rollover (cedb1ad5) | cedb1ad5 |
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (fc44738f) | fc44738f |
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (92aa303e) | 92aa303e |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (a68fd62c) | a68fd62c |

---

## Incremental run: 2026-06-05 (066e18ee..961d6ccb)

**Range:** `066e18ee` → `961d6ccb` (new commits since last run).

### Changelog

```changelog
## [961d6ccb26031bc51be9ae83c3c6decd5cd4f7ae] - 2026-06-05

### Maintenance

- **givebutter**: remove legacy admin discount action (961d6ccb)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| remove legacy admin discount action | **givebutter**: remove legacy admin discount action (961d6ccb) | 961d6ccb |

---

## Incremental run: 2026-06-05 (d6291c6f..066e18ee)

**Range:** `d6291c6f` → `066e18ee` (new commits since last run).

### Changelog

```changelog
## [066e18ee31eb5426a54c25727e51fa5acb5fa813] - 2026-06-05

### Maintenance

- **givebutter**: remove legacy discounts from fee calculator (066e18ee)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| remove legacy discounts from fee calculator | **givebutter**: remove legacy discounts from fee calculator (066e18ee) | 066e18ee |

---

## Incremental run: 2026-06-05 (876da006..d6291c6f)

**Range:** `876da006` → `d6291c6f` (new commits since last run).

### Changelog

```changelog
## [d6291c6f64ec22c3946dfb377f78923dd592b487] - 2026-06-05

### Added

- **scholarships**: add per-row refresh button (3a79c42b)
- **scholarships**: update delete and refresh via Givebutter (48906059)
- **scholarships**: create and expire via Givebutter (1e3ed557)
- **givebutter**: hourly transaction reconciliation (56561a79)
- **givebutter**: sync failed webhook activities (4034750d)
- **webhooks**: persist Givebutter activity ids (c66a35a2)
- **givebutter**: API-verified scholarship webhook flip (4e924f4f)

### Fixed

- **scholarships**: block refresh during maintenance (146e57e8)
- **givebutter**: count missing reconciliation payments on record failure (dd634f20)
- **givebutter**: warn on missing reconciliation payments (4ecff02b)
- **givebutter**: queue synced webhook activities (5380a2d8)
- **givebutter**: claim pending payments during refund apply (864087eb)
- **givebutter**: claim refunds atomically (4c613042)
- **givebutter**: ignore replayed used scholarship discounts (c51fbb85)
- **givebutter**: retry scholarship sync failures (dae5d80f)

### Changed

- **givebutter**: share activity id helper (00f89d00)

### Documentation

- **givebutter**: preflight used scholarship backfill state (e77eaaa6)

### Tests

- **givebutter**: remove unused refund client mock (7e759c42)

### Maintenance

- **givebutter**: remove legacy scholarship sync service (d6291c6f)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add per-row refresh button | **scholarships**: add per-row refresh button (3a79c42b) | 3a79c42b |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (48906059) | 48906059 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (1e3ed557) | 1e3ed557 |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (56561a79) | 56561a79 |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (4034750d) | 4034750d |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (c66a35a2) | c66a35a2 |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (4e924f4f) | 4e924f4f |
| block refresh during maintenance | **scholarships**: block refresh during maintenance (146e57e8) | 146e57e8 |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (dd634f20) | dd634f20 |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (4ecff02b) | 4ecff02b |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (5380a2d8) | 5380a2d8 |
| claim pending payments during refund apply | **givebutter**: claim pending payments during refund apply (864087eb) | 864087eb |
| claim refunds atomically | **givebutter**: claim refunds atomically (4c613042) | 4c613042 |
| ignore replayed used scholarship discounts | **givebutter**: ignore replayed used scholarship discounts (c51fbb85) | c51fbb85 |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (dae5d80f) | dae5d80f |
| share activity id helper | **givebutter**: share activity id helper (00f89d00) | 00f89d00 |
| preflight used scholarship backfill state | **givebutter**: preflight used scholarship backfill state (e77eaaa6) | e77eaaa6 |
| remove unused refund client mock | **givebutter**: remove unused refund client mock (7e759c42) | 7e759c42 |
| remove legacy scholarship sync service | **givebutter**: remove legacy scholarship sync service (d6291c6f) | d6291c6f |

---

## Incremental run: 2026-06-05 (e7369164..876da006)

**Range:** `e7369164` → `876da006` (new commits since last run).

### Changelog

```changelog
## [876da00646b39a452acd8a2435efc0a3b6e336d1] - 2026-06-05

### Added

- **scholarships**: add per-row refresh button (876da006)
- **scholarships**: update delete and refresh via Givebutter (0d438f79)
- **scholarships**: create and expire via Givebutter (358fa3bd)
- **givebutter**: hourly transaction reconciliation (318eb56c)
- **givebutter**: sync failed webhook activities (c3f20f63)
- **webhooks**: persist Givebutter activity ids (fbdb4d6a)
- **givebutter**: API-verified scholarship webhook flip (e2ba42ca)

### Fixed

- **givebutter**: count missing reconciliation payments on record failure (f5216671)
- **givebutter**: warn on missing reconciliation payments (7b610cee)
- **givebutter**: queue synced webhook activities (9030f2f7)
- **givebutter**: claim refunds atomically (a530d5cb)
- **givebutter**: retry scholarship sync failures (de6ef638)

### Changed

- **givebutter**: share activity id helper (2d236496)

### Documentation

- **givebutter**: remove unused readonly env var (2936a247)
- **givebutter**: parameterize backfill year examples (3c33c918)
- **givebutter**: clarify backfill resolution steps (72e2583f)

### Tests

- **givebutter**: remove unused refund client mock (0782562c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add per-row refresh button | **scholarships**: add per-row refresh button (876da006) | 876da006 |
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (0d438f79) | 0d438f79 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (358fa3bd) | 358fa3bd |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (318eb56c) | 318eb56c |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (c3f20f63) | c3f20f63 |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (fbdb4d6a) | fbdb4d6a |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (e2ba42ca) | e2ba42ca |
| count missing reconciliation payments on record failure | **givebutter**: count missing reconciliation payments on record failure (f5216671) | f5216671 |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (7b610cee) | 7b610cee |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (9030f2f7) | 9030f2f7 |
| claim refunds atomically | **givebutter**: claim refunds atomically (a530d5cb) | a530d5cb |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (de6ef638) | de6ef638 |
| share activity id helper | **givebutter**: share activity id helper (2d236496) | 2d236496 |
| remove unused readonly env var | **givebutter**: remove unused readonly env var (2936a247) | 2936a247 |
| parameterize backfill year examples | **givebutter**: parameterize backfill year examples (3c33c918) | 3c33c918 |
| clarify backfill resolution steps | **givebutter**: clarify backfill resolution steps (72e2583f) | 72e2583f |
| remove unused refund client mock | **givebutter**: remove unused refund client mock (0782562c) | 0782562c |

---

## Incremental run: 2026-06-05 (c843991b..e7369164)

**Range:** `c843991b` → `e7369164` (new commits since last run).

### Changelog

```changelog
## [e7369164283324eb28bf777835597bcdcb5a306a] - 2026-06-05

### Added

- **scholarships**: update delete and refresh via Givebutter (e7369164)
- **scholarships**: create and expire via Givebutter (bf01dad5)
- **givebutter**: hourly transaction reconciliation (b5594e40)
- **givebutter**: sync failed webhook activities (6019da90)
- **webhooks**: persist Givebutter activity ids (2458eec8)
- **givebutter**: API-verified scholarship webhook flip (c21b3251)
- **scripts**: backfill scholarship Givebutter code ids (1a58edae)
- **admin**: maintenance banner on scholarships page (935e9cae)
- **scholarships**: block CRUD during maintenance mode (58cb28f8)
- scholarships maintenance-mode helper (bfee4669)
- **givebutter**: idle queue consumer (#405) (d13863c4)
- **givebutter**: processor Deps interface (#404) (c9f82aa6)
- **givebutter**: daily catalog sync + tier drift cron (#403) (b90d4793)
- **admin**: Givebutter settings page with sync + tier picker (#402) (3cf39ae6)
- **givebutter**: discount-codes client methods + Zod validation (#400) (59583dc4)
- **givebutter**: schema + pgmq queues for direct API integration (#399) (b4ff9faa)

### Fixed

- **givebutter**: warn on missing reconciliation payments (d40c3a24)
- **givebutter**: queue synced webhook activities (6bae2003)
- **givebutter**: claim refunds atomically (34c08fbd)
- **givebutter**: retry scholarship sync failures (b4324464)
- **scripts**: type backfill CSV writer (63547b16)
- **scripts**: sync scholarship status during backfill (02869b83)
- **scripts**: defer scholarship backfill updates until conflict scan (07ca0402)
- **scripts**: require maintenance for backfill (8886bf91)
- **scripts**: fail on duplicate scholarship promo codes (ef06cd68)
- **givebutter**: avoid datetime parser false positive (703541d2)
- **givebutter**: normalize API timestamps to UTC (9fb192f1)
- **scripts**: preserve backfill report artifacts (2f9a882d)
- **givebutter**: accept API timestamp format (47ddc18b)
- **scripts**: harden Givebutter backfill reports (952f2270)
- **admin**: type maintenance banner component (9a7c9d16)

### Documentation

- use pnpm tsx for Givebutter backfill (491d0913)
- scope Givebutter backfill verification by year (082c3040)
- include maintenance flag for backfill (435e1231)
- harden backfill credential cleanup (1b9d0908)
- keep backfill env file gitignored (3065c7ba)
- harden backfill credential handling (deb7464a)
- add backfill execution prerequisites (e9fa8c4b)
- clarify Phase 3 deployment step (c28eda0b)
- document Givebutter backfill target year (466aace6)
- Phase 2 backfill runbook (e2f7d975)
- **givebutter**: record phase 1 completion checklist (#406) (20d27264)

### Tests

- **givebutter**: 429 retry + 4xx/5xx error mapping (#401) (43c60a24)

### Maintenance

- document SCHOLARSHIPS_MAINTENANCE_MODE (227f79ed)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| update delete and refresh via Givebutter | **scholarships**: update delete and refresh via Givebutter (e7369164) | e7369164 |
| create and expire via Givebutter | **scholarships**: create and expire via Givebutter (bf01dad5) | bf01dad5 |
| hourly transaction reconciliation | **givebutter**: hourly transaction reconciliation (b5594e40) | b5594e40 |
| sync failed webhook activities | **givebutter**: sync failed webhook activities (6019da90) | 6019da90 |
| persist Givebutter activity ids | **webhooks**: persist Givebutter activity ids (2458eec8) | 2458eec8 |
| API-verified scholarship webhook flip | **givebutter**: API-verified scholarship webhook flip (c21b3251) | c21b3251 |
| backfill scholarship Givebutter code ids | **scripts**: backfill scholarship Givebutter code ids (1a58edae) | 1a58edae |
| maintenance banner on scholarships page | **admin**: maintenance banner on scholarships page (935e9cae) | 935e9cae |
| block CRUD during maintenance mode | **scholarships**: block CRUD during maintenance mode (58cb28f8) | 58cb28f8 |
| scholarships maintenance-mode helper | scholarships maintenance-mode helper (bfee4669) | bfee4669 |
| idle queue consumer | **givebutter**: idle queue consumer (#405) (d13863c4) | d13863c4 |
| processor Deps interface | **givebutter**: processor Deps interface (#404) (c9f82aa6) | c9f82aa6 |
| daily catalog sync + tier drift cron | **givebutter**: daily catalog sync + tier drift cron (#403) (b90d4793) | b90d4793 |
| Givebutter settings page with sync + tier picker | **admin**: Givebutter settings page with sync + tier picker (#402) (3cf39ae6) | 3cf39ae6 |
| discount-codes client methods + Zod validation | **givebutter**: discount-codes client methods + Zod validation (#400) (59583dc4) | 59583dc4 |
| schema + pgmq queues for direct API integration | **givebutter**: schema + pgmq queues for direct API integration (#399) (b4ff9faa) | b4ff9faa |
| warn on missing reconciliation payments | **givebutter**: warn on missing reconciliation payments (d40c3a24) | d40c3a24 |
| queue synced webhook activities | **givebutter**: queue synced webhook activities (6bae2003) | 6bae2003 |
| claim refunds atomically | **givebutter**: claim refunds atomically (34c08fbd) | 34c08fbd |
| retry scholarship sync failures | **givebutter**: retry scholarship sync failures (b4324464) | b4324464 |
| type backfill CSV writer | **scripts**: type backfill CSV writer (63547b16) | 63547b16 |
| sync scholarship status during backfill | **scripts**: sync scholarship status during backfill (02869b83) | 02869b83 |
| defer scholarship backfill updates until conflict scan | **scripts**: defer scholarship backfill updates until conflict scan (07ca0402) | 07ca0402 |
| require maintenance for backfill | **scripts**: require maintenance for backfill (8886bf91) | 8886bf91 |
| fail on duplicate scholarship promo codes | **scripts**: fail on duplicate scholarship promo codes (ef06cd68) | ef06cd68 |
| avoid datetime parser false positive | **givebutter**: avoid datetime parser false positive (703541d2) | 703541d2 |
| normalize API timestamps to UTC | **givebutter**: normalize API timestamps to UTC (9fb192f1) | 9fb192f1 |
| preserve backfill report artifacts | **scripts**: preserve backfill report artifacts (2f9a882d) | 2f9a882d |
| accept API timestamp format | **givebutter**: accept API timestamp format (47ddc18b) | 47ddc18b |
| harden Givebutter backfill reports | **scripts**: harden Givebutter backfill reports (952f2270) | 952f2270 |
| type maintenance banner component | **admin**: type maintenance banner component (9a7c9d16) | 9a7c9d16 |
| use pnpm tsx for Givebutter backfill | use pnpm tsx for Givebutter backfill (491d0913) | 491d0913 |
| scope Givebutter backfill verification by year | scope Givebutter backfill verification by year (082c3040) | 082c3040 |
| include maintenance flag for backfill | include maintenance flag for backfill (435e1231) | 435e1231 |
| harden backfill credential cleanup | harden backfill credential cleanup (1b9d0908) | 1b9d0908 |
| keep backfill env file gitignored | keep backfill env file gitignored (3065c7ba) | 3065c7ba |
| harden backfill credential handling | harden backfill credential handling (deb7464a) | deb7464a |
| add backfill execution prerequisites | add backfill execution prerequisites (e9fa8c4b) | e9fa8c4b |
| clarify Phase 3 deployment step | clarify Phase 3 deployment step (c28eda0b) | c28eda0b |
| document Givebutter backfill target year | document Givebutter backfill target year (466aace6) | 466aace6 |
| Phase 2 backfill runbook | Phase 2 backfill runbook (e2f7d975) | e2f7d975 |
| record phase 1 completion checklist | **givebutter**: record phase 1 completion checklist (#406) (20d27264) | 20d27264 |
| 429 retry + 4xx/5xx error mapping | **givebutter**: 429 retry + 4xx/5xx error mapping (#401) (43c60a24) | 43c60a24 |
| document SCHOLARSHIPS_MAINTENANCE_MODE | document SCHOLARSHIPS_MAINTENANCE_MODE (227f79ed) | 227f79ed |

---

## Incremental run: 2026-06-03 (4af5ceb5..c843991b)

**Range:** `4af5ceb5` → `c843991b` (new commits since last run).

### Changelog

```changelog
## [c843991b567c6f8f126b1a401a9c56904c88b1cc] - 2026-06-03

### Fixed

- **givebutter**: address completion review findings (c843991b)

### Documentation

- **givebutter**: record phase 1 completion checklist (3fc799c4)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| address completion review findings | **givebutter**: address completion review findings (c843991b) | c843991b |
| record phase 1 completion checklist | **givebutter**: record phase 1 completion checklist (3fc799c4) | 3fc799c4 |

---

## Incremental run: 2026-06-03 (9b3ce086..4af5ceb5)

**Range:** `9b3ce086` → `4af5ceb5` (new commits since last run).

### Changelog

```changelog
## [4af5ceb5a6a6080531061f88c07afc3c0bf4eedb] - 2026-06-03

### Added

- **givebutter**: idle queue consumer (8a7f18a3)

### Fixed

- **givebutter**: address queue batch review findings (4af5ceb5)

### Maintenance

- keep generated DB types out of Biome checks (facea584)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| idle queue consumer | **givebutter**: idle queue consumer (8a7f18a3) | 8a7f18a3 |
| address queue batch review findings | **givebutter**: address queue batch review findings (4af5ceb5) | 4af5ceb5 |
| keep generated DB types out of Biome checks | keep generated DB types out of Biome checks (facea584) | facea584 |

---

## Incremental run: 2026-06-03 (dd302bba..9b3ce086)

**Range:** `dd302bba` → `9b3ce086` (new commits since last run).

### Changelog

```changelog
## [9b3ce0860a8b4cda542af487f0b35b0b232746e8] - 2026-06-03

### Added

- **givebutter**: processor Deps interface (119259fb)

### Fixed

- **givebutter**: address processor batch CodeRabbit findings (9b3ce086)

### Changed

- **givebutter**: webhook route delegates to extracted processors (13735db9)
- **givebutter**: extract processGivebutterTicket with deps injection (267fae1f)
- **givebutter**: extract processGivebutterPayment with deps injection (c640d3eb)
- **givebutter**: extract applyRefundToPayment with deps injection (0e8a5ddd)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| processor Deps interface | **givebutter**: processor Deps interface (119259fb) | 119259fb |
| address processor batch CodeRabbit findings | **givebutter**: address processor batch CodeRabbit findings (9b3ce086) | 9b3ce086 |
| webhook route delegates to extracted processors | **givebutter**: webhook route delegates to extracted processors (13735db9) | 13735db9 |
| extract processGivebutterTicket with deps injection | **givebutter**: extract processGivebutterTicket with deps injection (267fae1f) | 267fae1f |
| extract processGivebutterPayment with deps injection | **givebutter**: extract processGivebutterPayment with deps injection (c640d3eb) | c640d3eb |
| extract applyRefundToPayment with deps injection | **givebutter**: extract applyRefundToPayment with deps injection (0e8a5ddd) | 0e8a5ddd |

---

## Incremental run: 2026-06-03 (ecfaf834..dd302bba)

**Range:** `ecfaf834` → `dd302bba` (new commits since last run).

### Changelog

```changelog
## [dd302bba4a126cca5130ccb232043cf1e7a77eb4] - 2026-06-03

### Added

- **givebutter**: daily catalog sync + tier drift cron (886d484f)
- **admin**: Givebutter settings page with sync + tier picker (3b4239ef)
- **cache**: invalidate.settingsGivebutter helper (ed8c014d)
- **givebutter**: catalog sync load-then-upsert via RPC (43b8df08)
- **givebutter**: webhook-activities + transactions client methods (afd98d33)
- **givebutter**: campaigns + items client methods (a2e1e581)
- **givebutter**: discount-codes client methods + Zod validation (8051da36)
- **givebutter**: Zod schemas for API responses (0c54a1f7)
- **givebutter**: client base class with auth + 429/5xx retry (ef307fd6)
- **givebutter**: schema + pgmq queues for direct API integration (cc1a29ca)
- per-type reminder toggles + Thursday cron (#394) (d08dc37c)

### Fixed

- **givebutter**: address batch 5 CodeRabbit findings (dd302bba)
- **admin**: guard Givebutter settings async actions (11a8ea9e)
- **givebutter**: clamp retry-after and tidy invalidation helper (c00ce26e)
- **givebutter**: tighten client query and error logging (43c36833)
- **webhooks**: accept Givebutter quirks (numeric fee_covered, null phone) (#397) (ecb99c4e)
- **shelter**: use correct gateway model slug + guard empty name (#396) (440fb67b)
- **reminder-settings**: RLS accepts pre- and post-CASL super_admin (#395) (2f8ff493)
- **webhooks**: accept null/empty-array in Givebutter Zod schemas (#393) (3b54bbe1)

### Changed

- **givebutter**: simplify client and schemas (c52d0caa)

### Documentation

- Givebutter direct API integration — spec + 3-phase implementation plans (#398) (d54a9983)

### Tests

- **givebutter**: 429 retry + 4xx/5xx error mapping (6355b9bb)

### Maintenance

- **givebutter**: Deno React Email render POC + decision recorded (060e85ba)
- add Givebutter env vars to .env.example (2ed9db2d)

### Other

- [WAFFLES-ADMIN-7J] Add payment success polling fallback (#392) (73f30de0)
- Add AASA, Android assetlinks, and App Store badges (#391) (1cf3bf1a)
- [WAFW-287] Document marketing accountLabel removal (#390) (e8552db0)
- [WAFW-288] Add pay-dues budget transparency step (#389) (d5d48bb5)
- [WAFW-291] Show tier tax-deductible amounts (#388) (b2d8858b)
- [WAFW-294] Rename member-facing dues copy (#387) (0c6ff8e3)
- [WAFW-295] Add camp budget transparency data (#386) (4ce29351)
- [WAFW-398] Add admin bike action branch coverage (#385) (2bc7a8be)
- [WAFW-398] Add admin bike action branch coverage (fe14dbbc)
- [WAFW-398] Add admin bike action branch coverage (4e0a7ede)
- [WAFW-397] Refresh secondary dependency set (#384) (678cfbed)
- [WAFW-397] Refresh secondary dependency set (0f45e8b2)
- [WAFW-390] Refresh safe patch and minor dependencies (#383) (65350c0b)
- [WAFW-390] Refresh safe patch and minor dependencies (27118600)
- [WAFW-390] Refresh safe patch and minor dependencies (f5800a13)
- [WAFW-389] Add LinkRefundDialog branch coverage (#382) (eb4ced02)
- [WAFW-389] Add LinkRefundDialog branch coverage (58440ff3)
- [WAFW-389] Add LinkRefundDialog branch coverage (a712580a)
- [WAFW-308] Add apply wizard navigation feedback (#381) (b460f554)
- [WAFW-308] Add apply wizard navigation feedback (2d6eb259)
- [WAFW-308] Add apply wizard navigation feedback (fc7991a2)
- [WAFW-363] Document OAuth URL helper boundary (#380) (4a218d31)
- [WAFW-363] Document OAuth URL helper boundary (39a265a2)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| daily catalog sync + tier drift cron | **givebutter**: daily catalog sync + tier drift cron (886d484f) | 886d484f |
| Givebutter settings page with sync + tier picker | **admin**: Givebutter settings page with sync + tier picker (3b4239ef) | 3b4239ef |
| invalidate.settingsGivebutter helper | **cache**: invalidate.settingsGivebutter helper (ed8c014d) | ed8c014d |
| catalog sync load-then-upsert via RPC | **givebutter**: catalog sync load-then-upsert via RPC (43b8df08) | 43b8df08 |
| webhook-activities + transactions client methods | **givebutter**: webhook-activities + transactions client methods (afd98d33) | afd98d33 |
| campaigns + items client methods | **givebutter**: campaigns + items client methods (a2e1e581) | a2e1e581 |
| discount-codes client methods + Zod validation | **givebutter**: discount-codes client methods + Zod validation (8051da36) | 8051da36 |
| Zod schemas for API responses | **givebutter**: Zod schemas for API responses (0c54a1f7) | 0c54a1f7 |
| client base class with auth + 429/5xx retry | **givebutter**: client base class with auth + 429/5xx retry (ef307fd6) | ef307fd6 |
| schema + pgmq queues for direct API integration | **givebutter**: schema + pgmq queues for direct API integration (cc1a29ca) | cc1a29ca |
| per-type reminder toggles + Thursday cron | per-type reminder toggles + Thursday cron (#394) (d08dc37c) | d08dc37c |
| address batch 5 CodeRabbit findings | **givebutter**: address batch 5 CodeRabbit findings (dd302bba) | dd302bba |
| guard Givebutter settings async actions | **admin**: guard Givebutter settings async actions (11a8ea9e) | 11a8ea9e |
| clamp retry-after and tidy invalidation helper | **givebutter**: clamp retry-after and tidy invalidation helper (c00ce26e) | c00ce26e |
| tighten client query and error logging | **givebutter**: tighten client query and error logging (43c36833) | 43c36833 |
| accept Givebutter quirks (numeric fee_covered, null phone) | **webhooks**: accept Givebutter quirks (numeric fee_covered, null phone) (#397) (ecb99c4e) | ecb99c4e |
| use correct gateway model slug + guard empty name | **shelter**: use correct gateway model slug + guard empty name (#396) (440fb67b) | 440fb67b |
| RLS accepts pre- and post-CASL super_admin | **reminder-settings**: RLS accepts pre- and post-CASL super_admin (#395) (2f8ff493) | 2f8ff493 |
| accept null/empty-array in Givebutter Zod schemas | **webhooks**: accept null/empty-array in Givebutter Zod schemas (#393) (3b54bbe1) | 3b54bbe1 |
| simplify client and schemas | **givebutter**: simplify client and schemas (c52d0caa) | c52d0caa |
| Givebutter direct API integration — spec + 3-phase implementation plans | Givebutter direct API integration — spec + 3-phase implementation plans (#398) (d54a9983) | d54a9983 |
| 429 retry + 4xx/5xx error mapping | **givebutter**: 429 retry + 4xx/5xx error mapping (6355b9bb) | 6355b9bb |
| Deno React Email render POC + decision recorded | **givebutter**: Deno React Email render POC + decision recorded (060e85ba) | 060e85ba |
| add Givebutter env vars to .env.example | add Givebutter env vars to .env.example (2ed9db2d) | 2ed9db2d |
| [WAFFLES-ADMIN-7J] Add payment success polling fallback | [WAFFLES-ADMIN-7J] Add payment success polling fallback (#392) (73f30de0) | 73f30de0 |
| Add AASA, Android assetlinks, and App Store badges | Add AASA, Android assetlinks, and App Store badges (#391) (1cf3bf1a) | 1cf3bf1a |
| [WAFW-287] Document marketing accountLabel removal | [WAFW-287] Document marketing accountLabel removal (#390) (e8552db0) | e8552db0 |
| [WAFW-288] Add pay-dues budget transparency step | [WAFW-288] Add pay-dues budget transparency step (#389) (d5d48bb5) | d5d48bb5 |
| [WAFW-291] Show tier tax-deductible amounts | [WAFW-291] Show tier tax-deductible amounts (#388) (b2d8858b) | b2d8858b |
| [WAFW-294] Rename member-facing dues copy | [WAFW-294] Rename member-facing dues copy (#387) (0c6ff8e3) | 0c6ff8e3 |
| [WAFW-295] Add camp budget transparency data | [WAFW-295] Add camp budget transparency data (#386) (4ce29351) | 4ce29351 |
| [WAFW-398] Add admin bike action branch coverage | [WAFW-398] Add admin bike action branch coverage (#385) (2bc7a8be) | 2bc7a8be |
| [WAFW-398] Add admin bike action branch coverage | [WAFW-398] Add admin bike action branch coverage (fe14dbbc) | fe14dbbc |
| [WAFW-398] Add admin bike action branch coverage | [WAFW-398] Add admin bike action branch coverage (4e0a7ede) | 4e0a7ede |
| [WAFW-397] Refresh secondary dependency set | [WAFW-397] Refresh secondary dependency set (#384) (678cfbed) | 678cfbed |
| [WAFW-397] Refresh secondary dependency set | [WAFW-397] Refresh secondary dependency set (0f45e8b2) | 0f45e8b2 |
| [WAFW-390] Refresh safe patch and minor dependencies | [WAFW-390] Refresh safe patch and minor dependencies (#383) (65350c0b) | 65350c0b |
| [WAFW-390] Refresh safe patch and minor dependencies | [WAFW-390] Refresh safe patch and minor dependencies (27118600) | 27118600 |
| [WAFW-390] Refresh safe patch and minor dependencies | [WAFW-390] Refresh safe patch and minor dependencies (f5800a13) | f5800a13 |
| [WAFW-389] Add LinkRefundDialog branch coverage | [WAFW-389] Add LinkRefundDialog branch coverage (#382) (eb4ced02) | eb4ced02 |
| [WAFW-389] Add LinkRefundDialog branch coverage | [WAFW-389] Add LinkRefundDialog branch coverage (58440ff3) | 58440ff3 |
| [WAFW-389] Add LinkRefundDialog branch coverage | [WAFW-389] Add LinkRefundDialog branch coverage (a712580a) | a712580a |
| [WAFW-308] Add apply wizard navigation feedback | [WAFW-308] Add apply wizard navigation feedback (#381) (b460f554) | b460f554 |
| [WAFW-308] Add apply wizard navigation feedback | [WAFW-308] Add apply wizard navigation feedback (2d6eb259) | 2d6eb259 |
| [WAFW-308] Add apply wizard navigation feedback | [WAFW-308] Add apply wizard navigation feedback (fc7991a2) | fc7991a2 |
| [WAFW-363] Document OAuth URL helper boundary | [WAFW-363] Document OAuth URL helper boundary (#380) (4a218d31) | 4a218d31 |
| [WAFW-363] Document OAuth URL helper boundary | [WAFW-363] Document OAuth URL helper boundary (39a265a2) | 39a265a2 |

---

## Incremental run: 2026-05-24 (ca87d4a4..ecfaf834)

**Range:** `ca87d4a4` → `ecfaf834` (new commits since last run).

### Changelog

```changelog
## [ecfaf834dd55c3bc86d0804c837c4105c4700229] - 2026-05-24

### Other

- [WAFW-198] Add interview calendar feed subscription UI (#379) (ecfaf834)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-198] Add interview calendar feed subscription UI | [WAFW-198] Add interview calendar feed subscription UI (#379) (ecfaf834) | ecfaf834 |

---

## Incremental run: 2026-05-24 (e72c3584..ca87d4a4)

**Range:** `e72c3584` → `ca87d4a4` (new commits since last run).

### Changelog

```changelog
## [ca87d4a487269a860bda54f8702a32aa8d455c30] - 2026-05-24

### Other

- [WAFW-151] Warm public E2E routes before smoke tests (#378) (ca87d4a4)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-151] Warm public E2E routes before smoke tests | [WAFW-151] Warm public E2E routes before smoke tests (#378) (ca87d4a4) | ca87d4a4 |

---

## Incremental run: 2026-05-24 (9f6105d4..e72c3584)

**Range:** `9f6105d4` → `e72c3584` (new commits since last run).

### Changelog

```changelog
## [e72c3584d0e7286d8426981b8bd83df6a6de9c04] - 2026-05-24

### Other

- [WAFW-150] Harden E2E auth setup navigation (#377) (e72c3584)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-150] Harden E2E auth setup navigation | [WAFW-150] Harden E2E auth setup navigation (#377) (e72c3584) | e72c3584 |

---

## Incremental run: 2026-05-24 (51d8f72f..9f6105d4)

**Range:** `51d8f72f` → `9f6105d4` (new commits since last run).

### Changelog

```changelog
## [9f6105d48e7ab6dfbe484dffb41b8980cdf7da9c] - 2026-05-24

### Other

- [WAFW-149] Update Sanity CMS documentation (#376) (9f6105d4)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-149] Update Sanity CMS documentation | [WAFW-149] Update Sanity CMS documentation (#376) (9f6105d4) | 9f6105d4 |

---

## Incremental run: 2026-05-24 (ea01e23e..51d8f72f)

**Range:** `ea01e23e` → `51d8f72f` (new commits since last run).

### Changelog

```changelog
## [51d8f72f55140eadd9e28ec0c350d94bd1fe3e24] - 2026-05-24

### Other

- [WAFW-269] Document admin stakeholder Q&A (#375) (51d8f72f)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-269] Document admin stakeholder Q&A | [WAFW-269] Document admin stakeholder Q&A (#375) (51d8f72f) | 51d8f72f |

---

## Incremental run: 2026-05-24 (f6d5400c..ea01e23e)

**Range:** `f6d5400c` → `ea01e23e` (new commits since last run).

### Changelog

```changelog
## [ea01e23ed3f6786023797963578143e549f09b51] - 2026-05-24

### Other

- [WAFW-354] Handle expired auth flow state (#374) (ea01e23e)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-354] Handle expired auth flow state | [WAFW-354] Handle expired auth flow state (#374) (ea01e23e) | ea01e23e |

---

## Incremental run: 2026-05-24 (be91c5e1..f6d5400c)

**Range:** `be91c5e1` → `f6d5400c` (new commits since last run).

### Changelog

```changelog
## [f6d5400c049aea675045bbf564cc02f26ce5cd6b] - 2026-05-24

### Other

- [WAFW-367] Add webhook signature diagnostics (#373) (f6d5400c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-367] Add webhook signature diagnostics | [WAFW-367] Add webhook signature diagnostics (#373) (f6d5400c) | f6d5400c |

---

## Incremental run: 2026-05-24 (62e39d28..be91c5e1)

**Range:** `62e39d28` → `be91c5e1` (new commits since last run).

### Changelog

```changelog
## [be91c5e16084b1bef0be0597b4dd9c5a8c9977b9] - 2026-05-24

### Other

- [WAFW-265] Show shelter capacity limits in distribution (#372) (be91c5e1)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-265] Show shelter capacity limits in distribution | [WAFW-265] Show shelter capacity limits in distribution (#372) (be91c5e1) | be91c5e1 |

---

## Incremental run: 2026-05-23 (739eeb24..62e39d28)

**Range:** `739eeb24` → `62e39d28` (new commits since last run).

### Changelog

```changelog
## [62e39d286e23fc49b7f4f9151aaadc7a8e67a75d] - 2026-05-23

### Other

- [WAFW-378] Tighten admin payments finance query typing (#371) (62e39d28)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-378] Tighten admin payments finance query typing | [WAFW-378] Tighten admin payments finance query typing (#371) (62e39d28) | 62e39d28 |

---

## Incremental run: 2026-05-23 (61fc447c..739eeb24)

**Range:** `61fc447c` → `739eeb24` (new commits since last run).

### Changelog

```changelog
## [739eeb244e89fd09d804e99486e262a4133da93a] - 2026-05-23

### Other

- [WAFW-377] Clear onboarding never casts (#370) (739eeb24)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-377] Clear onboarding never casts | [WAFW-377] Clear onboarding never casts (#370) (739eeb24) | 739eeb24 |

---

## Incremental run: 2026-05-23 (8d658c30..61fc447c)

**Range:** `8d658c30` → `61fc447c` (new commits since last run).

### Changelog

```changelog
## [61fc447c00182e2c200895247e4c27980c8af4ea] - 2026-05-23

### Other

- [WAFW-362] Return Result from Google auth URL action (#369) (61fc447c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-362] Return Result from Google auth URL action | [WAFW-362] Return Result from Google auth URL action (#369) (61fc447c) | 61fc447c |

---

## Incremental run: 2026-05-23 (9d7c983e..8d658c30)

**Range:** `9d7c983e` → `8d658c30` (new commits since last run).

### Changelog

```changelog
## [8d658c3077c29d3e219d5c1d99ab4424f832d595] - 2026-05-23

### Other

- [WAFW-350] Split profile form helpers (#368) (8d658c30)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-350] Split profile form helpers | [WAFW-350] Split profile form helpers (#368) (8d658c30) | 8d658c30 |

---

## Incremental run: 2026-05-23 (a68f7629..9d7c983e)

**Range:** `a68f7629` → `9d7c983e` (new commits since last run).

### Changelog

```changelog
## [9d7c983e1171a2e5a7bc0b26e038ee120a5b71cf] - 2026-05-23

### Other

- [WAFW-350] Split profile form helpers (9d7c983e)
- WAFW-387 Mark failed email enqueues retryable (#367) (ea8a2cff)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| [WAFW-350] Split profile form helpers | [WAFW-350] Split profile form helpers (9d7c983e) | 9d7c983e |
| WAFW-387 Mark failed email enqueues retryable | WAFW-387 Mark failed email enqueues retryable (#367) (ea8a2cff) | ea8a2cff |

---

## Incremental run: 2026-05-23 (e1c35806..a68f7629)

**Range:** `e1c35806` → `a68f7629` (new commits since last run).

### Changelog

```changelog
## [a68f7629514499a0be6b805bd462a35e1ac20a4e] - 2026-05-23

### Other

- WAFW-387 Mark failed email enqueues retryable (a68f7629)
- WAFW-394 Lead dashboard headcount with attending count (#366) (f59af419)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| WAFW-387 Mark failed email enqueues retryable | WAFW-387 Mark failed email enqueues retryable (a68f7629) | a68f7629 |
| WAFW-394 Lead dashboard headcount with attending count | WAFW-394 Lead dashboard headcount with attending count (#366) (f59af419) | f59af419 |

---

## Incremental run: 2026-05-23 (f7c47392..e1c35806)

**Range:** `f7c47392` → `e1c35806` (new commits since last run).

### Changelog

```changelog
## [e1c358062cb68ed69a8627e3af193e8f55d95961] - 2026-05-23

### Other

- WAFW-394 Lead dashboard headcount with attending count (e1c35806)
- WAFW-384 Extract admin SAP and tag data loaders (#365) (be84bc15)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| WAFW-394 Lead dashboard headcount with attending count | WAFW-394 Lead dashboard headcount with attending count (e1c35806) | e1c35806 |
| WAFW-384 Extract admin SAP and tag data loaders | WAFW-384 Extract admin SAP and tag data loaders (#365) (be84bc15) | be84bc15 |

---

## Incremental run: 2026-05-23 (efa39945..f7c47392)

**Range:** `efa39945` → `f7c47392` (new commits since last run).

### Changelog

```changelog
## [f7c47392786a6f0045eb0a6c1eace3975dfc44e5] - 2026-05-23

### Other

- WAFW-384 Extract admin SAP and tag data loaders (f7c47392)
- WAFW-383 Track incomplete integrations (#364) (5dc85b13)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| WAFW-384 Extract admin SAP and tag data loaders | WAFW-384 Extract admin SAP and tag data loaders (f7c47392) | f7c47392 |
| WAFW-383 Track incomplete integrations | WAFW-383 Track incomplete integrations (#364) (5dc85b13) | 5dc85b13 |

---

## Incremental run: 2026-05-23 (e605d478..efa39945)

**Range:** `e605d478` → `efa39945` (new commits since last run).

### Changelog

```changelog
## [efa39945fea82eb2f68b2be442082308d4d71863] - 2026-05-23

### Other

- Address WAFW-383 doc coverage review (efa39945)
- Address WAFW-383 review follow-ups (68c46e46)
- Address WAFW-383 follow-up review (b2195959)
- Expand WAFW-383 retry eligibility coverage (87913a25)
- Address WAFW-383 review comments (be60bf3a)
- WAFW-383 track incomplete integrations (e772d31b)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Address WAFW-383 doc coverage review | Address WAFW-383 doc coverage review (efa39945) | efa39945 |
| Address WAFW-383 review follow-ups | Address WAFW-383 review follow-ups (68c46e46) | 68c46e46 |
| Address WAFW-383 follow-up review | Address WAFW-383 follow-up review (b2195959) | b2195959 |
| Expand WAFW-383 retry eligibility coverage | Expand WAFW-383 retry eligibility coverage (87913a25) | 87913a25 |
| Address WAFW-383 review comments | Address WAFW-383 review comments (be60bf3a) | be60bf3a |
| WAFW-383 track incomplete integrations | WAFW-383 track incomplete integrations (e772d31b) | e772d31b |

---

## Incremental run: 2026-05-23 (c614372e..e605d478)

**Range:** `c614372e` → `e605d478` (new commits since last run).

### Changelog

```changelog
## [e605d47874cd85c3ba18a38f2992f9cf5171698e] - 2026-05-23

### Other

- WAFW-382 Remove fixed contacts sync delay (#363) (e605d478)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| WAFW-382 Remove fixed contacts sync delay | WAFW-382 Remove fixed contacts sync delay (#363) (e605d478) | e605d478 |

---

## Incremental run: 2026-05-23 (79dbe8bd..c614372e)

**Range:** `79dbe8bd` → `c614372e` (new commits since last run).

### Changelog

```changelog
## [c614372ec9283bac1b5dbcf92befb424cc177707] - 2026-05-23

### Other

- Address contacts retry review comments (c614372e)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Address contacts retry review comments | Address contacts retry review comments (c614372e) | c614372e |

---

## Incremental run: 2026-05-22 (c3a0f10a..79dbe8bd)

**Range:** `c3a0f10a` → `79dbe8bd` (new commits since last run).

### Changelog

```changelog
## [79dbe8bd6732fd2febcef338a20b3a1e72a835f8] - 2026-05-22

### Other

- Remove fixed contacts sync delay (79dbe8bd)
- WAFW-381 Handle theme boot localStorage errors (#362) (d2771132)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Remove fixed contacts sync delay | Remove fixed contacts sync delay (79dbe8bd) | 79dbe8bd |
| WAFW-381 Handle theme boot localStorage errors | WAFW-381 Handle theme boot localStorage errors (#362) (d2771132) | d2771132 |

---

## Incremental run: 2026-05-22 (aa5c0853..c3a0f10a)

**Range:** `aa5c0853` → `c3a0f10a` (new commits since last run).

### Changelog

```changelog
## [c3a0f10a842914c64edaf293098f5a3cb3284249] - 2026-05-22

### Other

- Handle theme boot localStorage errors (c3a0f10a)
- WAFW-380 Audit raw HTML injection call sites (#361) (48b8a0eb)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Handle theme boot localStorage errors | Handle theme boot localStorage errors (c3a0f10a) | c3a0f10a |
| WAFW-380 Audit raw HTML injection call sites | WAFW-380 Audit raw HTML injection call sites (#361) (48b8a0eb) | 48b8a0eb |

---

## Incremental run: 2026-05-22 (bef919ea..aa5c0853)

**Range:** `bef919ea` → `aa5c0853` (new commits since last run).

### Changelog

```changelog
## [aa5c085364ea6f2ad8fac71834b7fc74e239bcc1] - 2026-05-22

### Other

- Address raw HTML audit review comments (aa5c0853)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Address raw HTML audit review comments | Address raw HTML audit review comments (aa5c0853) | aa5c0853 |

---

## Incremental run: 2026-05-22 (d1eaffcc..bef919ea)

**Range:** `d1eaffcc` → `bef919ea` (new commits since last run).

### Changelog

```changelog
## [bef919ead0b11c8d16bc8c6e3c18f2c4378bf8b8] - 2026-05-22

### Other

- Audit raw HTML injection call sites (bef919ea)
- WAFW-379 Zod-validate Givebutter webhook payloads (#360) (5cd120d2)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Audit raw HTML injection call sites | Audit raw HTML injection call sites (bef919ea) | bef919ea |
| WAFW-379 Zod-validate Givebutter webhook payloads | WAFW-379 Zod-validate Givebutter webhook payloads (#360) (5cd120d2) | 5cd120d2 |

---

## Incremental run: 2026-05-22 (c53f110c..d1eaffcc)

**Range:** `c53f110c` → `d1eaffcc` (new commits since last run).

### Changelog

```changelog
## [d1eaffcc365e280aad58819135ca99f71ebe7573] - 2026-05-22

### Other

- Hide Givebutter processor errors (d1eaffcc)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Hide Givebutter processor errors | Hide Givebutter processor errors (d1eaffcc) | d1eaffcc |

---

## Incremental run: 2026-05-22 (9fcc82aa..c53f110c)

**Range:** `9fcc82aa` → `c53f110c` (new commits since last run).

### Changelog

```changelog
## [c53f110c34215dd74b58e69f05ae3600efddd15f] - 2026-05-22

### Other

- Restore webhook secret test env (c53f110c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Restore webhook secret test env | Restore webhook secret test env (c53f110c) | c53f110c |

---

## Incremental run: 2026-05-22 (c95c057d..9fcc82aa)

**Range:** `c95c057d` → `9fcc82aa` (new commits since last run).

### Changelog

```changelog
## [9fcc82aad0650a1c314fa6f3c9e0b389c6e1b226] - 2026-05-22

### Other

- Stabilize tests and name webhook event constants (9fcc82aa)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Stabilize tests and name webhook event constants | Stabilize tests and name webhook event constants (9fcc82aa) | 9fcc82aa |

---

## Incremental run: 2026-05-22 (be38112a..c95c057d)

**Range:** `be38112a` → `c95c057d` (new commits since last run).

### Changelog

```changelog
## [c95c057d40c220f253e06f0a0f7b5c46d15cc9bf] - 2026-05-22

### Other

- Validate Givebutter webhook timestamps (c95c057d)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| Validate Givebutter webhook timestamps | Validate Givebutter webhook timestamps (c95c057d) | c95c057d |

---

## Incremental run: 2026-05-22 (9be53a80..be38112a)

**Range:** `9be53a80` → `be38112a` (new commits since last run).

### Changelog

```changelog
## [be38112aa83a1ffaf65a3ffac653627080a72f6e] - 2026-05-22

### Fixed

- **photos**: backfill stale URLs + retain originals for export (#358) (d5e4b31f)

### Other

- Address Givebutter webhook review feedback (be38112a)
- WAFW-379 Zod-validate Givebutter webhook payloads (c4a1f09a)
- WAFW-359 Snapshot signed contract HTML (#359) (450c22cc)
- WAFW-396 Admin member photo exports (#357) (49c84414)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| backfill stale URLs + retain originals for export | **photos**: backfill stale URLs + retain originals for export (#358) (d5e4b31f) | d5e4b31f |
| Address Givebutter webhook review feedback | Address Givebutter webhook review feedback (be38112a) | be38112a |
| WAFW-379 Zod-validate Givebutter webhook payloads | WAFW-379 Zod-validate Givebutter webhook payloads (c4a1f09a) | c4a1f09a |
| WAFW-359 Snapshot signed contract HTML | WAFW-359 Snapshot signed contract HTML (#359) (450c22cc) | 450c22cc |
| WAFW-396 Admin member photo exports | WAFW-396 Admin member photo exports (#357) (49c84414) | 49c84414 |

---

## Incremental run: 2026-05-20 (72f1c61d..9be53a80)

**Range:** `72f1c61d` → `9be53a80` (new commits since last run).

### Changelog

```changelog
## [9be53a8036df1e2773d747d9235b60a2359339f8] - 2026-05-20

### Other

- WAFW-392 Fix generated profile name updates (#356) (9be53a80)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| WAFW-392 Fix generated profile name updates | WAFW-392 Fix generated profile name updates (#356) (9be53a80) | 9be53a80 |

---

## Incremental run: 2026-05-20 (91d5c468..72f1c61d)

**Range:** `91d5c468` → `72f1c61d` (new commits since last run).

### Changelog

```changelog
## [72f1c61d390392e75965a764cac8e2b520019911] - 2026-05-20

### Tests

- **db**: add contract sections RLS regression coverage (#354) (dce70ee6)

### Other

- Add birthday capture to application flow (#355) (72f1c61d)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add contract sections RLS regression coverage | **db**: add contract sections RLS regression coverage (#354) (dce70ee6) | dce70ee6 |
| Add birthday capture to application flow | Add birthday capture to application flow (#355) (72f1c61d) | 72f1c61d |

---

## Incremental run: 2026-05-20 (a8f27a9c..91d5c468)

**Range:** `a8f27a9c` → `91d5c468` (new commits since last run).

### Changelog

```changelog
## [91d5c468bd121b85a30bfe43a66fbdc72f49d24a] - 2026-05-20

### Added

- **admin**: attendance response control on member profile + fix bike nudge label (#353) (91d5c468)
- **sync-burn-data**: push notify when new current-year burn data appears (#350) (41d6c8f3)
- **bike-interest**: admin demand visibility + member survey + modal-on-login gate (#352) (3bcd072f)
- **api**: accept homeCity + 6-step wizard on member application route (#349) (d4ef6a6a)

### Other

- [WAFFLES-ADMIN-7F] Fix: Improve login network error handling for 'Failed to fetch' (#348) (0439ed58)
- [admin] Fix application profile name writes (#351) (0c3651de)
- [WAFFLES-ADMIN-7E] Fix: Race condition in application save via atomic upsert (#347) (df74fc0e)
- [WAFFLES-ADMIN-76] Fix: SQS client authentication for email queue (#344) (0193caa8)
- Validate Google OAuth scopes against an allowlist (#346) (af5f4c06)
- Drop Firebase/feature-flags and filter Sentry script-load noise (#345) (5a612af1)
- [WAFW-375] Audit: SAP server actions — surface errors and avoid invalidate on failure (#341) (b8679e17)
- Admin notification preferences and opt-in shift coverage alerts (#340) (ac9f153f)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| attendance response control on member profile + fix bike nudge label | **admin**: attendance response control on member profile + fix bike nudge label (#353) (91d5c468) | 91d5c468 |
| push notify when new current-year burn data appears | **sync-burn-data**: push notify when new current-year burn data appears (#350) (41d6c8f3) | 41d6c8f3 |
| admin demand visibility + member survey + modal-on-login gate | **bike-interest**: admin demand visibility + member survey + modal-on-login gate (#352) (3bcd072f) | 3bcd072f |
| accept homeCity + 6-step wizard on member application route | **api**: accept homeCity + 6-step wizard on member application route (#349) (d4ef6a6a) | d4ef6a6a |
| [WAFFLES-ADMIN-7F] Fix: Improve login network error handling for 'Failed to f... | [WAFFLES-ADMIN-7F] Fix: Improve login network error handling for 'Failed to fetch' (#348) (0439ed58) | 0439ed58 |
| [admin] Fix application profile name writes | [admin] Fix application profile name writes (#351) (0c3651de) | 0c3651de |
| [WAFFLES-ADMIN-7E] Fix: Race condition in application save via atomic upsert | [WAFFLES-ADMIN-7E] Fix: Race condition in application save via atomic upsert (#347) (df74fc0e) | df74fc0e |
| [WAFFLES-ADMIN-76] Fix: SQS client authentication for email queue | [WAFFLES-ADMIN-76] Fix: SQS client authentication for email queue (#344) (0193caa8) | 0193caa8 |
| Validate Google OAuth scopes against an allowlist | Validate Google OAuth scopes against an allowlist (#346) (af5f4c06) | af5f4c06 |
| Drop Firebase/feature-flags and filter Sentry script-load noise | Drop Firebase/feature-flags and filter Sentry script-load noise (#345) (5a612af1) | 5a612af1 |
| [WAFW-375] Audit: SAP server actions — surface errors and avoid invalidate on... | [WAFW-375] Audit: SAP server actions — surface errors and avoid invalidate on failure (#341) (b8679e17) | b8679e17 |
| Admin notification preferences and opt-in shift coverage alerts | Admin notification preferences and opt-in shift coverage alerts (#340) (ac9f153f) | ac9f153f |

---

## Incremental run: 2026-05-15 (b7383971..a8f27a9c)

**Range:** `b7383971` → `a8f27a9c` (new commits since last run).

### Changelog

```changelog
## [a8f27a9c6b5bcf9d6457fee92b9c892ad115b196] - 2026-05-15

### Added

- add public support request page (#333) (b4a08343)
- **email**: email retry system — registry, bulk retry, auto-retry cron (#331) (927215c7)
- **email**: replace QStash with Supabase Queue Worker (pgmq) (#330) (6b51bed7)
- capture and link unmatched Givebutter refund events (#316) (a450ef12)

### Fixed

- address new review feedback (fcfdbe9b)
- add refund dialog close icon (#336) (823c9950)
- triage Sentry prod issues — migration drift, scholarship UX, layout resilience (#328) (4cf7976f)
- **contracts**: members couldn't see (or sign meaningful PDFs of) section-based contracts (#324) (3fb7f2ea)
- **user-menu**: add tabIndex so dropdown opens in DaisyUI v5 (#322) (7b752a5f)

### Changed

- align preferences route style (a8f27a9c)
- **google**: extract pure OAuth-URL helper, drop fast-check from tests (#326) (19b4f640)

### Tests

- extend slow regression test timeouts (163a42ed)
- **flake-risk**: tame fast-check numRuns + drop weak property test (#327) (30381726)
- **coverage**: expand unit test coverage across all modules (#317) (bcb46331)

### Maintenance

- **sonar**: switch to CI-driven SonarCloud analysis (#325) (5e2f5bef)
- remove unused Brevo and Segment integrations (#319) (666d6fa8)

### Other

- Avoid mutating PATCH update payload; move AdminNotificationPrefs import to top (f13cea25)
- Cover admin portal access when admin_roles lists only unknown entries (2bc26d22)
- Address CodeRabbit on admin prefs: types in lib, safe PATCH errors, page UX (28f7dff0)
- Lower PATCH cognitive complexity for Sonar and cover admin read failures (52b6607a)
- Harden preferences API and expand admin portal role tests (5a633ef7)
- Add admin notification settings with opt-in shift coverage alerts (205617de)
- [WAFW-345] Propagate query errors in computeDuesStatusFromTables fallback path (#339) (a5277100)
- Add unit tests for linkRefundToPayment and processGivebutterRefundCreated (#338) (2fb19553)
- Avoid serializing refund members when unmatched refunds are empty (#337) (8dc421bc)
- [WAFW-373] Audit: require auth in admin server actions using service role (#334) (54b4a3bc)
- Email drain cron fix + tabbed delivery page (#332) (d74f543d)
- Confirm application decisions in modals (#323) (af751c86)
- Handle Sanity Live unauthorized responses (#321) (ce684ae8)
- Add avatar fallbacks on member dashboard (3b6f31fe)
- WAFW-267 Bike fleet admin workflow (#315) (da76f139)
- [admin] Retire legacy APNs push edge function (#318) (235f47a3)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add public support request page | add public support request page (#333) (b4a08343) | b4a08343 |
| email retry system — registry, bulk retry, auto-retry cron | **email**: email retry system — registry, bulk retry, auto-retry cron (#331) (927215c7) | 927215c7 |
| replace QStash with Supabase Queue Worker (pgmq) | **email**: replace QStash with Supabase Queue Worker (pgmq) (#330) (6b51bed7) | 6b51bed7 |
| capture and link unmatched Givebutter refund events | capture and link unmatched Givebutter refund events (#316) (a450ef12) | a450ef12 |
| address new review feedback | address new review feedback (fcfdbe9b) | fcfdbe9b |
| add refund dialog close icon | add refund dialog close icon (#336) (823c9950) | 823c9950 |
| triage Sentry prod issues — migration drift, scholarship UX, layout resilience | triage Sentry prod issues — migration drift, scholarship UX, layout resilience (#328) (4cf7976f) | 4cf7976f |
| members couldn't see (or sign meaningful PDFs of) section-based contracts | **contracts**: members couldn't see (or sign meaningful PDFs of) section-based contracts (#324) (3fb7f2ea) | 3fb7f2ea |
| add tabIndex so dropdown opens in DaisyUI v5 | **user-menu**: add tabIndex so dropdown opens in DaisyUI v5 (#322) (7b752a5f) | 7b752a5f |
| align preferences route style | align preferences route style (a8f27a9c) | a8f27a9c |
| extract pure OAuth-URL helper, drop fast-check from tests | **google**: extract pure OAuth-URL helper, drop fast-check from tests (#326) (19b4f640) | 19b4f640 |
| extend slow regression test timeouts | extend slow regression test timeouts (163a42ed) | 163a42ed |
| tame fast-check numRuns + drop weak property test | **flake-risk**: tame fast-check numRuns + drop weak property test (#327) (30381726) | 30381726 |
| expand unit test coverage across all modules | **coverage**: expand unit test coverage across all modules (#317) (bcb46331) | bcb46331 |
| switch to CI-driven SonarCloud analysis | **sonar**: switch to CI-driven SonarCloud analysis (#325) (5e2f5bef) | 5e2f5bef |
| remove unused Brevo and Segment integrations | remove unused Brevo and Segment integrations (#319) (666d6fa8) | 666d6fa8 |
| Avoid mutating PATCH update payload; move AdminNotificationPrefs import to top | Avoid mutating PATCH update payload; move AdminNotificationPrefs import to top (f13cea25) | f13cea25 |
| Cover admin portal access when admin_roles lists only unknown entries | Cover admin portal access when admin_roles lists only unknown entries (2bc26d22) | 2bc26d22 |
| Address CodeRabbit on admin prefs: types in lib, safe PATCH errors, page UX | Address CodeRabbit on admin prefs: types in lib, safe PATCH errors, page UX (28f7dff0) | 28f7dff0 |
| Lower PATCH cognitive complexity for Sonar and cover admin read failures | Lower PATCH cognitive complexity for Sonar and cover admin read failures (52b6607a) | 52b6607a |
| Harden preferences API and expand admin portal role tests | Harden preferences API and expand admin portal role tests (5a633ef7) | 5a633ef7 |
| Add admin notification settings with opt-in shift coverage alerts | Add admin notification settings with opt-in shift coverage alerts (205617de) | 205617de |
| [WAFW-345] Propagate query errors in computeDuesStatusFromTables fallback path | [WAFW-345] Propagate query errors in computeDuesStatusFromTables fallback path (#339) (a5277100) | a5277100 |
| Add unit tests for linkRefundToPayment and processGivebutterRefundCreated | Add unit tests for linkRefundToPayment and processGivebutterRefundCreated (#338) (2fb19553) | 2fb19553 |
| Avoid serializing refund members when unmatched refunds are empty | Avoid serializing refund members when unmatched refunds are empty (#337) (8dc421bc) | 8dc421bc |
| [WAFW-373] Audit: require auth in admin server actions using service role | [WAFW-373] Audit: require auth in admin server actions using service role (#334) (54b4a3bc) | 54b4a3bc |
| Email drain cron fix + tabbed delivery page | Email drain cron fix + tabbed delivery page (#332) (d74f543d) | d74f543d |
| Confirm application decisions in modals | Confirm application decisions in modals (#323) (af751c86) | af751c86 |
| Handle Sanity Live unauthorized responses | Handle Sanity Live unauthorized responses (#321) (ce684ae8) | ce684ae8 |
| Add avatar fallbacks on member dashboard | Add avatar fallbacks on member dashboard (3b6f31fe) | 3b6f31fe |
| WAFW-267 Bike fleet admin workflow | WAFW-267 Bike fleet admin workflow (#315) (da76f139) | da76f139 |
| [admin] Retire legacy APNs push edge function | [admin] Retire legacy APNs push edge function (#318) (235f47a3) | 235f47a3 |

---

## Incremental run: 2026-05-01 (19f22b70..b7383971)

**Range:** `19f22b70` → `b7383971` (new commits since last run).

### Changelog

```changelog
## [b7383971eee2b5407ec4d03a6cd01cdf4890f45c] - 2026-05-01

### Added

- centralize profile query helpers (WAFW-238) (#289) (44d7e641)
- add donation button to member payments page (#278) (8010e741)

### Fixed

- **lint**: suppress biome lint violations from PR 312 coverage files (f2b00669)
- invite banner dismiss, name sanitization, and CSV BOM stripping (WAFW-259) (#287) (653612be)
- security hardening from Supabase linter audit (#284) (05e4ac79)
- ticket.created webhook no longer overwrites succeeded payment status (#286) (5b00d647)
- auto-create member and send invite on Givebutter ticket.created for unknown emails (#283) (d85fb4c9)
- Sentry noise filters and production issue cleanup (#281) (d46ffb1f)
- session expiry redirect, Sentry noise filters, and OneSignal removal (#280) (c94953f9)

### Changed

- component-action prop pattern batch 4 - bookkeeping/exports + members/[id] (WAFW-323) (#294) (76676e82)
- component-action prop pattern batch 3 - admin/calendar (WAFW-322) (#293) (a45c9f3b)
- component-action prop pattern batch 2 - admin meetings and related admin modules (WAFW-321) (#292) (9fb12be4)
- component-action prop pattern batch 1 - email delivery, payments, webhooks, logistics (WAFW-320) (#291) (3f10b961)

### Performance

- non-blocking application emails and increased apply page duration (#299) (45a11be2)

### Tests

- **coverage**: WAFW-340 raise branch coverage 78.19% → 80.64% (#312) (6b20e149)

### Maintenance

- apply biome formatting to generated database types (b7383971)
- regenerate database types after onesignal column drop (a0be7686)
- component-action pattern — member/misc batch 8 (WAFW-327) (#298) (78d0bf76)
- component-action pattern — member/rideshare (WAFW-326) (#297) (3e813f0b)
- component-action pattern — member/profile (WAFW-325) (#296) (57e18b4b)
- component-action pattern — admin/settings/scheduling (WAFW-324) (#295) (1d4ebf00)

### Other

- Retire APNs send-push-notification edge function (df0bc108)
- Automate feature demo video generation (#314) (6eff9511)
- Complete Google Drive integration for shared camp documents (#313) (b0f846b5)
- Add dashboard milestone celebrations and contributor recognition (#311) (e952f4f2)
- Handle unauthorized Sanity responses without noisy error reporting (#310) (2b5f066b)
- [WAFW-317] Add unit tests for retry-registry edge cases (#309) (ab187a3b)
- [WAFW-318] Add admin role check to email retry and dismiss actions (#308) (125b2517)
- [WAFW-336] Fix router-state header parsing in middleware (#307) (46c8efee)
- [WAFW-337] Fix email retry for legacy interview_invite template IDs (#306) (182c4b6d)
- [WAFW-335] Dependency refresh track E slice 1: Segment and Brevo major upgrades (#305) (69bde0c5)
- [WAFW-334] Dependency refresh track D: Sanity ecosystem updates (#304) (6c3555c9)
- [WAFW-333] Dependency refresh track C: framework core (Next/React) (#303) (ceafb8b3)
- [WAFW-332] Dependency refresh track B: tooling and test stack (#302) (1fc1708c)
- [WAFW-331] Dependency refresh track A: safe patch/minor runtime libraries (#301) (a7a91c52)
- [WAFW-122] Refactor directory API to use server-side join for attendance filter (#290) (d36e3940)
- [WAFW-268] Bookkeeping: year-close and fresh start workflow (#288) (e5480eab)
- Register the Expo push function for application notifications (#276) (9d63d044)
- Admin payments dashboard: realtime updates, stats, and searchable transactions (#285) (cf37de00)
- Revert "feat: rename tiers to functional names with waffle subtitles (#267)" (#282) (108f5139)
- Add Cursor Cloud specific instructions to AGENTS.md (#277) (475e3230)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| centralize profile query helpers (WAFW-238) | centralize profile query helpers (WAFW-238) (#289) (44d7e641) | 44d7e641 |
| add donation button to member payments page | add donation button to member payments page (#278) (8010e741) | 8010e741 |
| suppress biome lint violations from PR 312 coverage files | **lint**: suppress biome lint violations from PR 312 coverage files (f2b00669) | f2b00669 |
| invite banner dismiss, name sanitization, and CSV BOM stripping (WAFW-259) | invite banner dismiss, name sanitization, and CSV BOM stripping (WAFW-259) (#287) (653612be) | 653612be |
| security hardening from Supabase linter audit | security hardening from Supabase linter audit (#284) (05e4ac79) | 05e4ac79 |
| ticket.created webhook no longer overwrites succeeded payment status | ticket.created webhook no longer overwrites succeeded payment status (#286) (5b00d647) | 5b00d647 |
| auto-create member and send invite on Givebutter ticket.created for unknown e... | auto-create member and send invite on Givebutter ticket.created for unknown emails (#283) (d85fb4c9) | d85fb4c9 |
| Sentry noise filters and production issue cleanup | Sentry noise filters and production issue cleanup (#281) (d46ffb1f) | d46ffb1f |
| session expiry redirect, Sentry noise filters, and OneSignal removal | session expiry redirect, Sentry noise filters, and OneSignal removal (#280) (c94953f9) | c94953f9 |
| component-action prop pattern batch 4 - bookkeeping/exports + members/[id] (W... | component-action prop pattern batch 4 - bookkeeping/exports + members/[id] (WAFW-323) (#294) (76676e82) | 76676e82 |
| component-action prop pattern batch 3 - admin/calendar (WAFW-322) | component-action prop pattern batch 3 - admin/calendar (WAFW-322) (#293) (a45c9f3b) | a45c9f3b |
| component-action prop pattern batch 2 - admin meetings and related admin modu... | component-action prop pattern batch 2 - admin meetings and related admin modules (WAFW-321) (#292) (9fb12be4) | 9fb12be4 |
| component-action prop pattern batch 1 - email delivery, payments, webhooks, l... | component-action prop pattern batch 1 - email delivery, payments, webhooks, logistics (WAFW-320) (#291) (3f10b961) | 3f10b961 |
| non-blocking application emails and increased apply page duration | non-blocking application emails and increased apply page duration (#299) (45a11be2) | 45a11be2 |
| WAFW-340 raise branch coverage 78.19% → 80.64% | **coverage**: WAFW-340 raise branch coverage 78.19% → 80.64% (#312) (6b20e149) | 6b20e149 |
| apply biome formatting to generated database types | apply biome formatting to generated database types (b7383971) | b7383971 |
| regenerate database types after onesignal column drop | regenerate database types after onesignal column drop (a0be7686) | a0be7686 |
| component-action pattern — member/misc batch 8 (WAFW-327) | component-action pattern — member/misc batch 8 (WAFW-327) (#298) (78d0bf76) | 78d0bf76 |
| component-action pattern — member/rideshare (WAFW-326) | component-action pattern — member/rideshare (WAFW-326) (#297) (3e813f0b) | 3e813f0b |
| component-action pattern — member/profile (WAFW-325) | component-action pattern — member/profile (WAFW-325) (#296) (57e18b4b) | 57e18b4b |
| component-action pattern — admin/settings/scheduling (WAFW-324) | component-action pattern — admin/settings/scheduling (WAFW-324) (#295) (1d4ebf00) | 1d4ebf00 |
| Retire APNs send-push-notification edge function | Retire APNs send-push-notification edge function (df0bc108) | df0bc108 |
| Automate feature demo video generation | Automate feature demo video generation (#314) (6eff9511) | 6eff9511 |
| Complete Google Drive integration for shared camp documents | Complete Google Drive integration for shared camp documents (#313) (b0f846b5) | b0f846b5 |
| Add dashboard milestone celebrations and contributor recognition | Add dashboard milestone celebrations and contributor recognition (#311) (e952f4f2) | e952f4f2 |
| Handle unauthorized Sanity responses without noisy error reporting | Handle unauthorized Sanity responses without noisy error reporting (#310) (2b5f066b) | 2b5f066b |
| [WAFW-317] Add unit tests for retry-registry edge cases | [WAFW-317] Add unit tests for retry-registry edge cases (#309) (ab187a3b) | ab187a3b |
| [WAFW-318] Add admin role check to email retry and dismiss actions | [WAFW-318] Add admin role check to email retry and dismiss actions (#308) (125b2517) | 125b2517 |
| [WAFW-336] Fix router-state header parsing in middleware | [WAFW-336] Fix router-state header parsing in middleware (#307) (46c8efee) | 46c8efee |
| [WAFW-337] Fix email retry for legacy interview_invite template IDs | [WAFW-337] Fix email retry for legacy interview_invite template IDs (#306) (182c4b6d) | 182c4b6d |
| [WAFW-335] Dependency refresh track E slice 1: Segment and Brevo major upgrades | [WAFW-335] Dependency refresh track E slice 1: Segment and Brevo major upgrades (#305) (69bde0c5) | 69bde0c5 |
| [WAFW-334] Dependency refresh track D: Sanity ecosystem updates | [WAFW-334] Dependency refresh track D: Sanity ecosystem updates (#304) (6c3555c9) | 6c3555c9 |
| [WAFW-333] Dependency refresh track C: framework core (Next/React) | [WAFW-333] Dependency refresh track C: framework core (Next/React) (#303) (ceafb8b3) | ceafb8b3 |
| [WAFW-332] Dependency refresh track B: tooling and test stack | [WAFW-332] Dependency refresh track B: tooling and test stack (#302) (1fc1708c) | 1fc1708c |
| [WAFW-331] Dependency refresh track A: safe patch/minor runtime libraries | [WAFW-331] Dependency refresh track A: safe patch/minor runtime libraries (#301) (a7a91c52) | a7a91c52 |
| [WAFW-122] Refactor directory API to use server-side join for attendance filter | [WAFW-122] Refactor directory API to use server-side join for attendance filter (#290) (d36e3940) | d36e3940 |
| [WAFW-268] Bookkeeping: year-close and fresh start workflow | [WAFW-268] Bookkeeping: year-close and fresh start workflow (#288) (e5480eab) | e5480eab |
| Register the Expo push function for application notifications | Register the Expo push function for application notifications (#276) (9d63d044) | 9d63d044 |
| Admin payments dashboard: realtime updates, stats, and searchable transactions | Admin payments dashboard: realtime updates, stats, and searchable transactions (#285) (cf37de00) | cf37de00 |
| Revert "feat: rename tiers to functional names with waffle subtitles (#267)" | Revert "feat: rename tiers to functional names with waffle subtitles (#267)" (#282) (108f5139) | 108f5139 |
| Add Cursor Cloud specific instructions to AGENTS.md | Add Cursor Cloud specific instructions to AGENTS.md (#277) (475e3230) | 475e3230 |

---

## Incremental run: 2026-04-17 (ebf61519..19f22b70)

**Range:** `ebf61519` → `19f22b70` (new commits since last run).

### Changelog

```changelog
## [19f22b7009056c006829c9b8642da291617c6418] - 2026-04-17

### Added

- rename "dues" to "camp investment" in all user-facing text (WAFW-294) (b5ebaa56)
- rename tiers to functional names with waffle subtitles (#267) (abb0f381)
- BM data tables and sync-burn-data Edge Function for PowerSync (#264) (595d3088)
- default-select Fair Share tier and add Most Popular badge (WAFW-290) (#260) (6f40d587)
- nonprofit footer disclosure + fix: catch network errors in apply wizard (#259) (152b722c)
- member signing UX — pre-fill name, success confirmation, signed copy download, progress bar (#254) (452b829f)
- section-based contract editor with letterhead template and 3-tab detail page (#253) (b0833404)
- add download-url API and return document fields for mobile preview (#251) (1cb04f2e)

### Fixed

- apply CodeRabbit auto-fixes (19f22b70)
- reactivate deactivated discount codes when re-creating scholarships (#270) (f260d696)
- align playa API routes with bm_* table schema (#268) (c6a875f0)
- use full FK constraint name for shelter_assignments query (#266) (f201e838)
- pin @tanstack/react-store to 0.7.7 to resolve type mismatch (#269) (b839da90)
- BM sync API fixes, daily cron, and PowerSync config (#265) (40eaf991)
- handle missing sheet tabs gracefully on first-time SheetDB sync (#263) (eede6a9a)
- resolve infinite loop on invalid refresh token (#261) (4778daaf)
- resolve ambiguous join for profiles and shelter_assignments (#262) (aec0d558)
- clean marketing nav, embed checkout, SES lambda + misc fixes (#258) (1987d053)
- remove username badge and signed-in banner from marketing site (#256) (59de00b6)
- render section-based contracts for member signing flow (#255) (4feecd62)

### Changed

- unify contract signing system with discriminated unions and Zod validation (#252) (17c8f037)

### Other

- Document pg_cron Supabase settings and refresh member pay-dues experience (#272) (8d08f49f)
- Handle missing member dues status rows (#271) (f2cddbef)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| rename "dues" to "camp investment" in all user-facing text (WAFW-294) | rename "dues" to "camp investment" in all user-facing text (WAFW-294) (b5ebaa56) | b5ebaa56 |
| rename tiers to functional names with waffle subtitles | rename tiers to functional names with waffle subtitles (#267) (abb0f381) | abb0f381 |
| BM data tables and sync-burn-data Edge Function for PowerSync | BM data tables and sync-burn-data Edge Function for PowerSync (#264) (595d3088) | 595d3088 |
| default-select Fair Share tier and add Most Popular badge (WAFW-290) | default-select Fair Share tier and add Most Popular badge (WAFW-290) (#260) (6f40d587) | 6f40d587 |
| nonprofit footer disclosure + fix: catch network errors in apply wizard | nonprofit footer disclosure + fix: catch network errors in apply wizard (#259) (152b722c) | 152b722c |
| member signing UX — pre-fill name, success confirmation, signed copy download... | member signing UX — pre-fill name, success confirmation, signed copy download, progress bar (#254) (452b829f) | 452b829f |
| section-based contract editor with letterhead template and 3-tab detail page | section-based contract editor with letterhead template and 3-tab detail page (#253) (b0833404) | b0833404 |
| add download-url API and return document fields for mobile preview | add download-url API and return document fields for mobile preview (#251) (1cb04f2e) | 1cb04f2e |
| apply CodeRabbit auto-fixes | apply CodeRabbit auto-fixes (19f22b70) | 19f22b70 |
| reactivate deactivated discount codes when re-creating scholarships | reactivate deactivated discount codes when re-creating scholarships (#270) (f260d696) | f260d696 |
| align playa API routes with bm_* table schema | align playa API routes with bm_* table schema (#268) (c6a875f0) | c6a875f0 |
| use full FK constraint name for shelter_assignments query | use full FK constraint name for shelter_assignments query (#266) (f201e838) | f201e838 |
| pin @tanstack/react-store to 0.7.7 to resolve type mismatch | pin @tanstack/react-store to 0.7.7 to resolve type mismatch (#269) (b839da90) | b839da90 |
| BM sync API fixes, daily cron, and PowerSync config | BM sync API fixes, daily cron, and PowerSync config (#265) (40eaf991) | 40eaf991 |
| handle missing sheet tabs gracefully on first-time SheetDB sync | handle missing sheet tabs gracefully on first-time SheetDB sync (#263) (eede6a9a) | eede6a9a |
| resolve infinite loop on invalid refresh token | resolve infinite loop on invalid refresh token (#261) (4778daaf) | 4778daaf |
| resolve ambiguous join for profiles and shelter_assignments | resolve ambiguous join for profiles and shelter_assignments (#262) (aec0d558) | aec0d558 |
| clean marketing nav, embed checkout, SES lambda + misc fixes | clean marketing nav, embed checkout, SES lambda + misc fixes (#258) (1987d053) | 1987d053 |
| remove username badge and signed-in banner from marketing site | remove username badge and signed-in banner from marketing site (#256) (59de00b6) | 59de00b6 |
| render section-based contracts for member signing flow | render section-based contracts for member signing flow (#255) (4feecd62) | 4feecd62 |
| unify contract signing system with discriminated unions and Zod validation | unify contract signing system with discriminated unions and Zod validation (#252) (17c8f037) | 17c8f037 |
| Document pg_cron Supabase settings and refresh member pay-dues experience | Document pg_cron Supabase settings and refresh member pay-dues experience (#272) (8d08f49f) | 8d08f49f |
| Handle missing member dues status rows | Handle missing member dues status rows (#271) (f2cddbef) | f2cddbef |

---

## Incremental run: 2026-04-09 (d3af26a3..ebf61519)

**Range:** `d3af26a3` → `ebf61519` (new commits since last run).

### Changelog

```changelog
## [ebf61519d11e0771ed84f14234d235a75fb9e27b] - 2026-04-09

### Added

- add download-url API and return document fields (167ded4b)

### Fixed

- address final pr review comments for download-url and tests (ebf61519)
- add @tailwindcss/typography for proper prose styling (681fe36b)

### Other

- Harden download-url with Zod and document lookup; use camelCase in documents list API (8fe73998)
- Preview waivers before signing and seed HTML waiver contracts (#250) (7272b8ae)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add download-url API and return document fields | add download-url API and return document fields (167ded4b) | 167ded4b |
| address final pr review comments for download-url and tests | address final pr review comments for download-url and tests (ebf61519) | ebf61519 |
| add @tailwindcss/typography for proper prose styling | add @tailwindcss/typography for proper prose styling (681fe36b) | 681fe36b |
| Harden download-url with Zod and document lookup; use camelCase in documents ... | Harden download-url with Zod and document lookup; use camelCase in documents list API (8fe73998) | 8fe73998 |
| Preview waivers before signing and seed HTML waiver contracts | Preview waivers before signing and seed HTML waiver contracts (#250) (7272b8ae) | 7272b8ae |

---

## Incremental run: 2026-04-09 (f6996ae6..d3af26a3)

**Range:** `f6996ae6` → `d3af26a3` (new commits since last run).

### Changelog

```changelog
## [d3af26a316c815882f2669ec1ee71d82ac61fc33] - 2026-04-09

### Fixed

- harden signed document storage and viewer a11y (d3af26a3)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| harden signed document storage and viewer a11y | harden signed document storage and viewer a11y (d3af26a3) | d3af26a3 |

---

## Incremental run: 2026-04-09 (8086ec99..f6996ae6)

**Range:** `8086ec99` → `f6996ae6` (new commits since last run).

### Changelog

```changelog
## [f6996ae6d6d485267cd2ce6ece788c9b67dc0a8f] - 2026-04-09

### Added

- seed HTML waivers and generate signed PDFs (f6996ae6)

### Other

- Preview waivers before signing and enable admin signature downloads (238330c1)
- Replace Documenso with self-hosted signature pad and HTML contracts (#249) (dcc07886)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| seed HTML waivers and generate signed PDFs | seed HTML waivers and generate signed PDFs (f6996ae6) | f6996ae6 |
| Preview waivers before signing and enable admin signature downloads | Preview waivers before signing and enable admin signature downloads (238330c1) | 238330c1 |
| Replace Documenso with self-hosted signature pad and HTML contracts | Replace Documenso with self-hosted signature pad and HTML contracts (#249) (dcc07886) | dcc07886 |

---

## Incremental run: 2026-04-08 (7371f715..8086ec99)

**Range:** `7371f715` → `8086ec99` (new commits since last run).

### Changelog

```changelog
## [8086ec999e496fb56126b4acb8b8cb02fb54bbf4] - 2026-04-08

### Fixed

- enforce rls for member signature uploads (8086ec99)
- address remaining review feedback (90e14580)
- harden signature pad document signing (7c77873e)
- resolve second round PR review — API validation, RLS, a11y, sanitize, cleanup (7f931ec7)
- test mock for orphaned signature cleanup + lint formatting (d0184dfe)
- resolve PR review feedback — XSS, validation, orphan cleanup, a11y, migration idempotency (1d00d9a6)

### Other

- Replace Documenso with self-hosted signature pad and HTML contracts (53b35c0e)
- Admin dashboard activity feed and celebrations (#248) (e893c768)
- Upgrade Supabase client and typed PostgREST usage (#247) (33984c81)
- Filter summer camp RSVP segment counts by event year and type shelter updates (#246) (7d715ba4)
- Fix apply E2E for first/last name + email (WAFW-152) (#245) (3f75818c)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| enforce rls for member signature uploads | enforce rls for member signature uploads (8086ec99) | 8086ec99 |
| address remaining review feedback | address remaining review feedback (90e14580) | 90e14580 |
| harden signature pad document signing | harden signature pad document signing (7c77873e) | 7c77873e |
| resolve second round PR review — API validation, RLS, a11y, sanitize, cleanup | resolve second round PR review — API validation, RLS, a11y, sanitize, cleanup (7f931ec7) | 7f931ec7 |
| test mock for orphaned signature cleanup + lint formatting | test mock for orphaned signature cleanup + lint formatting (d0184dfe) | d0184dfe |
| resolve PR review feedback — XSS, validation, orphan cleanup, a11y, migration... | resolve PR review feedback — XSS, validation, orphan cleanup, a11y, migration idempotency (1d00d9a6) | 1d00d9a6 |
| Replace Documenso with self-hosted signature pad and HTML contracts | Replace Documenso with self-hosted signature pad and HTML contracts (53b35c0e) | 53b35c0e |
| Admin dashboard activity feed and celebrations | Admin dashboard activity feed and celebrations (#248) (e893c768) | e893c768 |
| Upgrade Supabase client and typed PostgREST usage | Upgrade Supabase client and typed PostgREST usage (#247) (33984c81) | 33984c81 |
| Filter summer camp RSVP segment counts by event year and type shelter updates | Filter summer camp RSVP segment counts by event year and type shelter updates (#246) (7d715ba4) | 7d715ba4 |
| Fix apply E2E for first/last name + email (WAFW-152) | Fix apply E2E for first/last name + email (WAFW-152) (#245) (3f75818c) | 3f75818c |

---

## Incremental run: 2026-04-07 (8aa744f1..7371f715)

**Range:** `8aa744f1` → `7371f715` (new commits since last run).

### Changelog

```changelog
## [7371f715e70ebf16d3cdfb48f1951c6007f140f0] - 2026-04-07

### Fixed

- add profiles FK to dues_payments to resolve PGRST200 (WAFW-274) (#236) (7371f715)

### Other

- Gitignore local parity backlog output (#244) (2ec9c623)
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

| Title | Description | Ref |
|-------|-------------|-----|
| add profiles FK to dues_payments to resolve PGRST200 (WAFW-274) | add profiles FK to dues_payments to resolve PGRST200 (WAFW-274) (#236) (7371f715) | 7371f715 |
| Gitignore local parity backlog output | Gitignore local parity backlog output (#244) (2ec9c623) | 2ec9c623 |

---
