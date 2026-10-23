# Parity Backlog: Prod Changes Since Fork (Feb 25, 2026) → PLA Team

**Purpose:** This repo is in production. A forked, productized multi-tenant version is unused. This document captures every change in prod from the fork point (Feb 25–26, 2026) so you can create Linear issues in the **PLA team backlog** and achieve feature and functional parity (including bug fixes). Prod data and behavior should inform the product.

**Fork ref:** `05aa30b8` (last commit on/before 2026-02-26)  
**Changelog range:** `05aa30b8..HEAD`  
**Generated:** 2026-03-09

---

## How to use this doc

1. **Full changelog** is in [Appendix: Full changelog](#appendix-full-changelog) for reference.
2. **Suggested Linear issues** are in [PLA backlog — suggested Linear issues](#pla-backlog--suggested-linear-issues). Each item has a title and description you can paste into Linear (PLA team). Create one issue per bullet; group or split as your process prefers.
3. Re-run the changelog generator after more prod work:  
   `python3 scripts/changelog-generator/generate_changelog.py --from 05aa30b8 --to HEAD --format keepachangelog`

### Incremental runs (each time you add to the changelog)

Each time new commits land in prod, run the **incremental** script from repo root. It:

- Generates the changelog only for commits **since the last run**
- Appends a new section to `docs/plans/parity-backlog-incremental.md` (**tracked in git**) with that changelog and a **Suggested Linear issues** table for the PLA team
- Updates the stored ref (`docs/plans/.parity-last-ref`, **also tracked**) so the next run is again only new commits

**Command (from repo root):**

```bash
python3 scripts/changelog-generator/parity_backlog_incremental.py
```

- **State:** `docs/plans/.parity-last-ref` (one line: last commit hash we processed). **Tracked** — it is a watermark, so commit it in the same change as filing the PLA issues, or the range between the old and new ref is silently skipped.
- **Output:** `docs/plans/parity-backlog-incremental.md` (one section per run: date, range, changelog, suggested PLA issues). **Tracked** — create PLA issues from the table, then commit the output and the ref together.

If there are no new commits since last run, the script exits with a short message and does nothing.

---

## PLA backlog — suggested Linear issues

Create these in the **PLA** team backlog. Order and sizing are suggestions; adjust for your sprint capacity.

### Account & member management

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Account management page: duplicates, merge, orphans** | Add `/admin/accounts` (or equivalent) with duplicate detection, account merging (auth.identities handling), and orphan handling. Members page shows only actual members. | #124, cc91d677, #127, 3aaaeb8c, #125, 5d008c9a |
| **Member account settings and user menu** | Member-facing account settings and a user menu dropdown (e.g. profile, logout). | #128, 7c0ffa4f |
| **Bulk import: first/last name support and broadcast fix** | CSV importer supports first_name/last_name; fix broadcast bug in import flow. Remove attending_this_year from bulk import profile update. | #136, #137, 1e31bed0, 2990c8a5 |
| **Import rollback and invite UX** | Ability to rollback an import; approved-member login redirect; invite flow UX improvements. | #138, 442cec7a |

### Applications & interviews

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Application detail: answers redesign, interview details, polling** | Redesign application answers section; show interview details on detail page; add polling for live updates. | a072adb0, 0e062dea, 6183586f |
| **Application actions and invite feedback** | Require assigned interviewer; invite feedback; refresh page after application actions. | 6183586f, d2647ca6 |
| **Apply wizard and status page** | Wizard UX improvements, public layout redesign, DB name sync. Show booking link on status page for invite_sent applicants. | #134, 780ec477, 7f61fb6c |
| **Apply: collect name at email gate** | Prevent "New User" placeholder by collecting name at email gate. | 617cb11e |
| **Contract actions from registered status** | Allow admin contract actions from registered profile status (not only approved). | 84f9baa7 |

### Invites & communications

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Send All Invites: client queue and live progress** | Client-side queue with live progress for "Send All Invites"; poll for uninvited count so banner shows/hides dynamically. | #110, #111, 6c8eba22, 8ea04b61 |
| **Invites: individual emails per segment** | Send individual emails instead of one broadcast to whole segment. | #109, 423262d6 |
| **Broadcasts: Resend fixes (from field, personalization, text, audience)** | Use plain email for from field; correct Resend personalization syntax; add required text field; use segmentId not audienceId; persistent audience and missing name field; trim trailing whitespace from env IDs; display name in from field. | #101–#107, 2a396379, a67e4e2a |
| **Broadcasts: diagnostic logging and SDK update** | Diagnostic logging for broadcast creation; Resend SDK update. | #104, e9802ce4, 27207cc7 |

### Auth & OAuth

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **OAuth consent flow and redirect handling** | Supabase OAuth Server consent UI; redirect to consent page after login during OAuth flow; store authorization_id in cookie; double-encode consent redirect URL; 303 redirect from decision handler; preserve query params in middleware login redirect; guard missing client and redirect_url. | #89, #92, #95, 6fbacdcc, e3292921, 9d5d42f8, 755cad4f, 5eee5e17, 697e1fe1, cc31ece2 |
| **Auth: public Supabase URL for cookie clients, recovery, redirects** | Use public Supabase URL for cookie-based clients; recovery flow detection and domain redirect; wafflecamp.com in allowed redirect origins. | 074833cc, #114, dd263a8a |
| **Auth: CASL admin_roles (replace super_admin)** | Replace super_admin role with CASL admin_roles. | #121, 494642dc |
| **Refund UX, contract transition, auth routes** | Refund flow UX; contract state transition; auth route fixes. | #113, 3201bfd9 |

### Payments & transactions

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Manual refund button on transactions page** | Add manual refund button to admin transactions page. | #112, 1728e72d |
| **Admin transactions: Drizzle query to bypass RLS** | Use Drizzle for admin transactions query where RLS would block. | fd0996cf |

### Integrations & calendar

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Camp calendar config and lock** | app_config singleton for org-wide settings; Camp Calendar panel in integrations settings; lock calendar page to configured camp calendar; createCalendar API. | 95d936bd, a96a0989, 162dad97, 4060d44e, c3f15139, 8cd8e62d, 291df917 |
| **Google: drop Drive scope, remove Drive browser** | Drop drive.readonly scope and remove Drive browser. | 9ca7417c |
| **Calendar: refresh event list after create** | Refresh event list after creating an event. | 7a19a649 |

### Marketing, Sanity, landing

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Sanity CMS and marketing theme** | Sanity CMS integration and marketing theme; ISR revalidation for sanityFetch. | e813ab74, 0953df7b |
| **Marketing site and Sanity Studio** | Marketing pages; embedded Sanity Studio; preview; fit Studio in admin drawer; SEO metadata from Sanity; footer social icons; replace lucide social icons with react-icons brand icons. | 6e115593, 777a1304, 6e2291fb, e5d8ba19, 8c18c2d4, 56c62421 |
| **Landing for logged-in users and PR review fixes** | Show landing to logged-in users with dashboard link; address PR #98 review findings. | e4812773, dbee9813 |
| **Config: domain references** | Update app.wafflecamp.com / hardcoded fallbacks to wafflecamp.com (WAFW-129, WAFW-135, WAFW-136). | d96c209e, 044434eb |

### Important dates & system events

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **System event dates and dynamic date views** | DB: system event dates and dynamic date views; replace hardcoded dates with data-driven event phases; separate system dates in admin. | 72a2bff4, a48feb55, 0a1fefa3 |
| **Important dates: inline editing, remove visibility toggle** | Inline editing for important dates; remove visibility toggle. | cc816574 |
| **Admin: Sanity Studio link in sidebar** | Add Sanity Studio link to admin sidebar. | 792b1b3a |

### UI, mobile, and UX

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **UI consistency across admin pages** | Standardize UI consistency across admin pages. | #126, 89ccaa80 |
| **Accounts and members pages: mobile improvements** | Improve accounts and members pages for mobile. | #133, 936d8fc4 |
| **Userback: all users, hide on mobile** | Userback for all users; hide feedback widget on mobile. | bfbf9f81, #119, e054b302 |
| **Login page redesign** | Redesign login page with centered card layout. | #129, a827f590 |
| **Sidebar accordion nav; remove discount codes page** | Sidebar accordion navigation; remove discount codes page. | #131, 2ee31e6b |
| **Members modal z-index and admin roles** | Fix members modal z-index; add missing admin roles. | #130, 1760a538 |
| **Notifications: replace OneSignal custom link with native UI** | Replace OneSignal custom link widget with native UI. | #135, cc09bc64 |

### Documents & signing

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Documenso: full-screen on mobile, agreements only when e-sign configured** | Documenso signing modal full-screen on mobile; treat documents as agreements only when e-signing is configured. | e5e66ab2, c982a11f |
| **Documents: remove date from Signed badge** | Remove date from Signed badge to prevent overflow. | 60d27494 |

### Scheduling & settings

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Upcoming interviews on settings page** | Show upcoming interviews on settings page. | 28951a4d |

### Profiles, images, and config

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **is_test_account for Apple reviewer accounts** | Add is_test_account flag for Apple reviewer accounts. | 99e27b4c |
| **Profile photo: body size limit and validation** | Increase body size limit and validate photo size. | 5f7ce53b |
| **Images: allow auth.wafflecamp.com in Next.js image optimization** | Allow auth.wafflecamp.com in Next.js image optimization. | #108, 4176efc3 |
| **Delete-account function** | Add delete-account function (OAuth consent redirect, Userback, delete-account). | bfbf9f81 |

### Errors, Sentry, middleware, infra

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **Resolve Sentry issues (status desync, FK cleanup, JWT, teams, OAuth, burn dates)** | Resolve 6 Sentry issues: status desync, FK cleanup, expired JWT, teams, OAuth, burn dates. | #132, 8fe18dc9 |
| **Error handling and auth in server actions** | Improve error handling and auth across server actions. | 0655329a |
| **Feature-flags: race condition in Remote Config fetch** | Resolve race condition in Remote Config fetch. | 0743a7ea |
| **Middleware: public routes for _axiom, monitoring, sign** | Add /_axiom, /monitoring to public routes; add /sign for mobile WebView. | 279297b2, 51c1cc4b |
| **Queries: getYearsAttended non-throwing** | Make getYearsAttended non-throwing to avoid rejecting Promise.all callers. | 52e88342 |
| **Silent failures and role enforcement** | Address silent failures and missing role enforcement from PR review. | 7f8ae210 |
| **PR #97 review findings (17 issues)** | Address all PR #97 review findings. | 0b288431 |

### DB, lint, tooling (maintenance / tech debt)

| Title | Description | Ref commits |
|-------|-------------|-------------|
| **DB: CASL migration types regen** | Regenerate types after CASL migration. | #122, 94452d8c |
| **DB: drop search_vector, regen types/schema** | Drop listings search_vector column and index; regenerate types and Drizzle schema. | b9c20807, 92400b6b, a5e6caa0 |
| **Env and secrets** | Remove accidentally committed .env.vercel; add to gitignore. | a18e01bf |
| **Biome lint and formatting** | Fix Biome lint and formatting in schema, types, oauth route, camp calendar, Google calendar. | d672b71e, 8c0c6328, 7c9d2793, 9d6f6309, b98d0b55, 1699a468 |
| **Trunk-based workflow and docs** | Add trunk-based git workflow to CLAUDE.md; camp calendar implementation and configuration design docs. | 49bf6623, 495fd567, adc45a32 |
| **E2E: SES DNS verification smoke test** | Add SES DNS verification smoke test. | 2325bdce |
| **Local SMTP dev helper, Storyblok→Sanity migration design** | Add local SMTP dev helper; Storyblok→Sanity migration design. | 53240562 |
| **fast-check for property-based testing** | Add fast-check for property-based testing. | 11443b77 |
| **.local-dev config tracked** | Track .local-dev config files in repo. | 2435df73 |

---

## Appendix: Full changelog

Changelog from `05aa30b8` to `HEAD` (Keep a Changelog format). Use this to double-check nothing was missed when creating or grouping Linear issues.

```
## [HEAD] - 2026-03-09

### Added
- **apply**: wizard UX improvements, public layout redesign, and DB name sync (#134) (780ec477)
- member account settings with user menu dropdown (#128) (7c0ffa4f)
- UI consistency standardization across admin pages (#126) (89ccaa80)
- account management page with duplicate detection & merging (#124) (cc91d677)
- Google Contacts sync, OAuth fixes, apply form fixes (#123) (9775b14b)
- **calendar**: lock page to configured camp calendar (291df917)
- **integrations**: add Camp Calendar panel to integrations settings (a96a0989)
- **integrations**: add CampCalendarPanel component with state-based tests (162dad97)
- **integrations**: add camp calendar config server actions (4060d44e)
- **cache**: add adminIntegrations invalidation key (c3f15139)
- **google**: add createCalendar API function (8cd8e62d)
- **db**: add app_config singleton table for org-wide settings (95d936bd)
- **applications**: redesign application answers section on detail page (a072adb0)
- **applications**: show interview details and add polling on detail page (0e062dea)
- **applications**: add invite feedback and require assigned interviewer (6183586f)
- **apply**: show booking link on status page for invite_sent applicants (7f61fb6c)
- **scheduling**: show upcoming interviews on settings page (28951a4d)
- **payments**: add manual refund button to transactions page (#112) (1728e72d)
- **invites**: poll for uninvited count — banner shows/hides dynamically (#111) (8ea04b61)
- **invites**: client-side queue with live progress for Send All Invites (#110) (6c8eba22)
- **landing**: show landing page to logged-in users with dashboard link (e4812773)
- **dates**: add inline editing and remove visibility toggle (cc816574)
- **admin**: add Sanity Studio link to admin sidebar (792b1b3a)
- **marketing**: redesign marketing site with vibrant brand identity (777a1304)
- **marketing**: add custom camp artwork for marketing site (6e2291fb)
- **marketing**: add marketing pages, embedded Sanity Studio, and preview (6e115593)
- **sanity**: add Sanity CMS integration and marketing theme (e813ab74)
- **admin**: separate system dates into their own section (0a1fefa3)
- **events**: replace hardcoded dates with data-driven event phases (a48feb55)
- **db**: add system event dates and dynamic date views (72a2bff4)
- **profiles**: add is_test_account flag for Apple reviewer accounts (99e27b4c)
- OAuth consent redirect, Userback for all users, delete-account function, DNS test (#90) (bfbf9f81)
- **auth**: add Supabase OAuth Server consent UI (6fbacdcc)

### Fixed
- import rollback, approved-member login redirect, and invite UX (#138) (442cec7a)
- **members**: remove attending_this_year from bulk import profile update (#137) (2990c8a5)
- **members**: support first_name/last_name in CSV importer and fix broadcast bug (#136) (1e31bed0)
- **notifications**: replace OneSignal custom link widget with native UI (#135) (cc09bc64)
- **ui**: improve accounts and members pages for mobile (#133) (936d8fc4)
- resolve 6 Sentry issues (status desync, FK cleanup, expired JWT, teams, OAuth, burn dates) (#132) (8fe18dc9)
- **accounts**: clean up FK references before deleting profile (#127) (3aaaeb8c)
- **accounts**: reorder promote action to satisfy DB trigger (#125) (5d008c9a)
- **auth**: use public Supabase URL for cookie-based clients (074833cc)
- **ui**: hide Userback feedback widget on mobile devices (#119) (e054b302)
- **errors**: improve error handling and auth across server actions (0655329a)
- **apply**: collect name at email gate to prevent New User placeholder (617cb11e)
- **contracts**: allow admin actions from registered profile status (84f9baa7)
- **calendar**: refresh event list after creating an event (7a19a649)
- **feature-flags**: resolve race condition in Remote Config fetch (0743a7ea)
- remove accidentally committed .env.vercel, add to gitignore (a18e01bf)
- **broadcasts**: add diagnostic logging to broadcast creation (e9802ce4)
- photo upload cache, broadcast logging, env cleanup (#115) (27207cc7)
- **auth**: recovery flow detection and domain redirect (#114) (4e83384a)
- refund UX, contract transition, auth routes (#113) (3201bfd9)
- **invites**: send individual emails instead of broadcast to whole segment (#109) (423262d6)
- **images**: allow auth.wafflecamp.com in Next.js image optimization (#108) (4176efc3)
- **broadcasts**: show display name in from field (#107) (e53a299e)
- **broadcasts**: trim trailing whitespace from Resend env var IDs (#106) (1a256442)
- **broadcasts**: use correct Resend personalization syntax (#105) (22ab1e74)
- **broadcasts**: diagnostic logging + resend SDK update (#104) (8441fc77)
- **broadcasts**: use segmentId instead of deprecated audienceId (#103) (1461986e)
- **broadcasts**: add required text field to Resend broadcasts API (#102) (228e0df2)
- **broadcasts**: use plain email for broadcast from field (#101) (3deb01b9)
- **middleware**: add /_axiom and /monitoring to public routes (279297b2)
- **lint**: sort imports and format LegacyLandingShell in page.tsx (7db0b2c9)
- **broadcasts**: use persistent audience and add missing name field (2a396379)
- **landing**: address PR #98 review findings (dbee9813)
- **config**: update remaining app.wafflecamp.com references (WAFW-129, WAFW-135, WAFW-136) (d96c209e)
- **config**: update hardcoded app.wafflecamp.com fallbacks to wafflecamp.com (044434eb)
- **marketing**: replace lucide social icons with react-icons brand icons (56c62421)
- **auth**: add wafflecamp.com to allowed redirect origins (dd263a8a)
- address all PR #97 review findings (17 issues) (0b288431)
- **payments**: use Drizzle for admin transactions query to bypass RLS (fd0996cf)
- **applications**: refresh page after application actions (d2647ca6)
- **profile**: increase body size limit and validate photo size (5f7ce53b)
- **email**: use persistent audience for invite broadcasts (a67e4e2a)
- **documents**: make Documenso signing modal full-screen on mobile (e5e66ab2)
- **marketing**: pull SEO metadata from Sanity and fix footer social icons (8c18c2d4)
- **studio**: fit Sanity Studio within admin drawer layout (e5d8ba19)
- **sanity**: add ISR revalidation to sanityFetch (0953df7b)
- **documents**: only treat documents as agreements when e-signing is configured (c982a11f)
- **middleware**: add /sign to public routes for mobile WebView (51c1cc4b)
- **oauth**: guard against missing client in stale authorization details (cc31ece2)
- **oauth**: use 303 redirect from decision handler (#95) (755cad4f)
- **oauth**: use 303 redirect from decision handler to fix blank page (ed93ff28)
- **oauth**: preserve query params in middleware login redirect (5eee5e17)
- **oauth**: store authorization_id in cookie to survive login redirect (#92) (e3292921)
- **oauth**: double-encode consent redirect URL to preserve authorization_id (9d5d42f8)
- **auth**: redirect to OAuth consent page after login during OAuth flow (#89) (0f5eab5a)
- **queries**: make getYearsAttended non-throwing to avoid rejecting Promise.all callers (52e88342)
- **oauth**: validate decision input and guard redirect_url in decision route (697e1fe1)
- **documents**: remove date from Signed badge to prevent overflow (60d27494)
- address silent failures and missing role enforcement from PR review (7f8ae210)

### Changed
- **login**: redesign login page with centered card layout (#129) (a827f590)
- **auth**: replace super_admin role with CASL admin_roles (#121) (494642dc)
- **google**: drop drive.readonly scope and remove Drive browser (9ca7417c)
- fix biome lint and formatting issues (d672b71e)
- fix biome formatting in generated schema and type files (8c0c6328)
- fix biome formatting in oauth decision route (7c9d2793)

### Documentation
- add trunk-based git workflow to CLAUDE.md, remove duplicate CMS section (49bf6623)
- add camp calendar implementation plan (495fd567)
- add camp calendar configuration design (adc45a32)

### Tests
- **e2e**: add SES DNS verification smoke test (2325bdce)

### Maintenance
- **db**: regenerate types after CASL migration (#122) (94452d8c)
- fix formatting in generated database types file (b98d0b55)
- fix lint errors and disable auto claude-code-review (1699a468)
- add local SMTP dev helper and Storyblok→Sanity migration design (53240562)
- apply Biome lint formatting to camp calendar and Google calendar files (9d6f6309)
- add fast-check for property-based testing (11443b77)
- track .local-dev config files in repo (2435df73)
- **db**: regenerate types and drizzle schema (a5e6caa0)
- **db**: regenerate types and Drizzle schema after search_vector drop (92400b6b)
- **db**: drop listings search_vector column and index (b9c20807)

### Other (merge commits / non-conventional — use for context only)
- Sidebar accordion nav + remove discount codes page (#131) (2ee31e6b)
- Fix members modal z-index and add missing admin roles (#130) (1760a538)
- Merge pull request #118 from feeling-mindful/develop (c3d84b75)
- Merge pull request #100 from feeling-mindful/develop (1ecf6c99)
- Merge pull request #99 from feeling-mindful/develop (154e7c6a)
- Merge pull request #98 from feeling-mindful/develop (68aac50b)
- Merge pull request #97 from feeling-mindful/develop (118da115)
- Update marketing components, portal profile and payments, and refresh schema and database types (95231661)
- Merge pull request #96 from feeling-mindful/develop (f38c65f6)
- "Update Claude Code Review workflow" (d1d1055f)
- "Update Claude PR Assistant workflow" (352e32b8)
- Merge pull request #93 from feeling-mindful/develop (f7778592)
- Merge pull request #91 from feeling-mindful/develop (a58aeb9b)
- Improve important dates visibility and filtering for members (WAFW-121) (#87) (2f997140)
- Merge pull request #86 from feeling-mindful/develop (c7f7dbce)
- Merge main into develop, resolve workflow permissions conflict (35902857)
- Fix Claude workflow permissions to allow posting PR comments (2346e8df)
- Update @sentry/nextjs to 10.40.0 and fix Dependabot vulnerabilities (22900598)
- Simplify auto-rebase workflow and fix Claude workflow runners (063ed36e)
```

---

## Regenerating this changelog

From repo root:

```bash
python3 scripts/changelog-generator/generate_changelog.py \
  --from 05aa30b8544a18e11e6a7e2ced3a471c61f2c8bc \
  --to HEAD \
  --format keepachangelog
```

Pipe to a file or copy into this doc’s appendix when you refresh the parity backlog.
