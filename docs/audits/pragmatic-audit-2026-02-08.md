# Pragmatic Programmer Audit — Waffles Admin

**Date:** 2026-02-08  
**Scope:** Sampled audit across all 8 parts (representative topics)  
**Output:** Finding / Gap / Suggestion per topic; summary and backlog-ready cards at end.

---

## Part 1. A Pragmatic Philosophy

### 1. The Cat Ate My Source Code
- **Finding:** Error handling is centralized: `withErrorHandling()`, typed `ActionError` (Auth, Forbidden, NotFound, Conflict, Validation), `Result<T>`, and `logError()` routing to Sentry in prod. CLAUDE.md and server-actions rule document the pattern. No blame-y or vague “system” messages in sampled code.
- **Gap:** No explicit runbook or post-mortem template in repo; README has auth hook steps but no “when things break” section.
- **Suggestion:** Add a short `docs/runbook.md` (or `docs/incidents.md`) with “when X fails, check Y” and link to Sentry; optionally add `.github/ISSUE_TEMPLATE/post_mortem.md` for learning-focused incident write-ups.
- **Evidence:** `src/lib/errors/`, CLAUDE.md, `.cursor/rules/server-actions.mdc`

### 2. Software Entropy
- **Finding:** Only 2 TODO/FIXME in `src/`. Lint (Biome) is run in CI; `pnpm lint` is documented as broken in favor of `npx biome check`. Naming and route conventions are consistent (admin/member/public).
- **Gap:** CI lint step uses `continue-on-error: true`, so broken-window lint failures can land on main. No policy for “temporary” hacks or TODOs.
- **Suggestion:** Make the Biome check job fail the workflow (remove `continue-on-error` or fix lint so it passes). Add a short “TODOs and tech debt” note to CONTRIBUTING or CLAUDE (e.g. “TODOs must have an issue or expiry”).
- **Evidence:** `.github/workflows/test.yml`, grep for TODO/FIXME in src

### 3. Stone Soup and Boiled Frogs
- **Finding:** Migrations are incremental (00001_…, 00125_…). Design docs in `docs/plans/` describe phased work (e.g. cache invalidation, error handling). No big-bang rewrites observed.
- **Gap:** No explicit “tech debt backlog” list or metric for gradual degradation (e.g. dependency freshness, test flakiness).
- **Suggestion:** Keep current incremental approach; consider a lightweight `docs/tech-debt.md` or a label in the issue tracker for tech-debt items so “frog” risks are visible.
- **Evidence:** `supabase/migrations/`, `docs/plans/`

### 4. Good Enough Software
- **Finding:** CLAUDE spells out “good enough” tradeoffs (e.g. E2E serial execution for magic link, IPv6 fix for Mailpit). Design docs often include scope and phases.
- **Gap:** No single “quality goals” or SLA doc (e.g. “we optimize for X over Y” for latency vs. features).
- **Suggestion:** Add 2–3 bullets to README or `docs/README.md`: “We optimize for: correctness of payments and auth; member-facing UX; admin efficiency. We accept: …”
- **Evidence:** CLAUDE.md, docs/plans

### 5. Your Knowledge Portfolio
- **Finding:** README, CLAUDE.md, and parent monorepo CLAUDE; design/plan docs in `docs/plans/`; orthogonality and structure analyses in `docs/`. Cursor rules cover server actions, cache, E2E, component-actions.
- **Gap:** No ADRs or `docs/decisions/`; no single “architecture overview” or “where to start” for new devs.
- **Suggestion:** Add `docs/decisions/` and record 1–2 ADRs for the biggest choices (e.g. Result type + withErrorHandling, Supabase + RLS). Add “Architecture” / “Where to start” to README linking to CLAUDE and key docs.
- **Evidence:** `docs/`, README.md, no ADR* files

### 6. Communicate
- **Finding:** Strong naming: `invalidate.*`, `withErrorHandling`, `requireAuth`, `unwrap`/`unwrapMutation`. Component-action pattern is documented and used. API route (booking) uses Zod and returns clear validation errors.
- **Gap:** CONTRIBUTING is not present; some areas use raw `revalidatePath` instead of `invalidate.*`, which contradicts CLAUDE’s “use invalidate.*” rule.
- **Suggestion:** Add CONTRIBUTING.md (or point to CLAUDE + Cursor rules). Extend `invalidate` to cover all paths that currently call `revalidatePath` and migrate those call sites.
- **Evidence:** CLAUDE.md, `src/lib/cache/invalidate.ts`, grep for revalidatePath outside invalidate.ts

---

## Part 2. A Pragmatic Approach

### 7. The Evils of Duplication
- **Finding:** Cache invalidation is centralized in `src/lib/cache/invalidate.ts` with a clear API. Query helpers (`getProfileById`, `PROFILE_FIELDS.*`) and error types are shared. Zod used at several API/form boundaries.
- **Gap:** Many features call `revalidatePath` directly (packing, packing-list, tasks, sap, budget, kitchen, inventory, caravans, waffolympics, rideshare, pay-dues, bikes, tickets, member-tags, checkin, scheduling, teams) instead of `invalidate.*`, duplicating path strings and bypassing the single place for cache rules.
- **Suggestion:** Add `invalidate.memberPacking`, `invalidate.adminPackingList`, `invalidate.adminTasks`, etc., to `invalidate.ts` and replace every direct `revalidatePath` call with the appropriate `invalidate.*` call. Document in CLAUDE that “all revalidation goes through invalidate.”
- **Evidence:** `src/lib/cache/invalidate.ts`, grep revalidatePath

### 8. Orthogonality
- **Finding:** Existing `docs/orthogonality-analysis.md` scores the codebase; route-based separation (admin/member/public), centralized Supabase clients, and service layer (fee-calculator, email, webhooks) are strengths. Component-action decoupling is documented.
- **Gap:** Some pages (e.g. tasks, sap, budget, inventory, member-tags) call `revalidatePath` from the page component instead of from actions, mixing view and cache concerns.
- **Suggestion:** Move revalidation into server actions (or shared helpers called by actions) and use `invalidate.*` there; keep pages as view-only for cache behavior.
- **Evidence:** `docs/orthogonality-analysis.md`, `src/app/(portal)/admin/tasks/page.tsx`, similar pages

### 9. Reversibility
- **Finding:** Migrations are versioned; feature flags or toggles not broadly present. Supabase and Next.js are abstracted behind clients and app structure.
- **Gap:** No documented rollback strategy for migrations; no explicit “we can switch X” for major dependencies.
- **Suggestion:** Add a short “Rollbacks” section to README or `docs/ops.md`: “To rollback a migration: …”. Optionally document reversibility for auth (Supabase) and key integrations in an ADR.
- **Evidence:** supabase/migrations/, no rollback docs

### 10. Tracer Bullets
- **Finding:** E2E tests (Playwright) cover public, applicant, member, admin, and super-admin flows; smoke and workflow tests exist. Booking API implements a full vertical slice (Zod, DB, calendar, email, push).
- **Gap:** None significant; vertical slices are present.
- **Suggestion:** When adding new domains, continue the pattern of one thin E2E path plus unit/integration tests.
- **Evidence:** `e2e/`, `src/app/api/booking/`

### 12. Domain Languages
- **Finding:** Domain-rich naming: profiles, shelters, shifts, applications, payments, booking_links, fee tiers. CLAUDE and docs use consistent terms (member, admin, applicant).
- **Gap:** No glossary or single “domain terms” doc; some API routes are generic (“route.ts”) but that’s normal for REST.
- **Suggestion:** Optional: add `docs/glossary.md` with 10–15 terms (member, profile, shelter, shift, application, etc.) for onboarding and agents.
- **Evidence:** Route and table naming, CLAUDE.md

---

## Part 3. The Basic Tools

### 14. The Power of Plain Text
- **Finding:** Config in env; migrations as SQL; docs in Markdown; scripts in TypeScript. All diff- and version-control friendly.
- **Gap:** None.
- **Suggestion:** Keep using plain text for config, migrations, and docs.
- **Evidence:** .env.example, supabase/migrations/*.sql, docs/*.md

### 15. Shell Games
- **Finding:** `package.json` has many scripts (dev, test, test:e2e, db:types, etc.). `.github/workflows` use pnpm and standard steps. Scripts in `scripts/` (e.g. import-ops-spreadsheet.ts, make-admin.ts).
- **Gap:** README doesn’t list all relevant scripts in one place (e.g. `pnpm run build` before deploy is in CLAUDE but could be in README).
- **Suggestion:** Add “Scripts” section to README: build, test, test:e2e, db:types, and link to CLAUDE for full list.
- **Evidence:** package.json scripts, scripts/, .github/workflows

### 16. Power Editing
- **Finding:** Biome for format/lint; no .editorconfig found.
- **Gap:** No .editorconfig for indentation/line endings across editors.
- **Suggestion:** Add a minimal `.editorconfig` (e.g. indent_style=space, indent_size=2, end_of_line=lf for *.ts, *.tsx, *.json, *.md).
- **Evidence:** No .editorconfig in repo

### 17. Source Code Control
- **Finding:** .gitignore covers node_modules, .env*.local, .mcp.json, Supabase secrets, coverage, playwright-report. Meaningful migration and file naming.
- **Gap:** Branch strategy and PR expectations not in repo (could be in CONTRIBUTING or GitHub docs).
- **Suggestion:** In CONTRIBUTING (or README), add one line: “We use main; feature branches and PRs for changes.”
- **Evidence:** .gitignore

### 18. Debugging
- **Finding:** Structured error handling and logging; Sentry in prod; logError for client. Booking API returns validation details on 400.
- **Gap:** No explicit “debug mode” or correlation IDs in logs documented.
- **Suggestion:** Optional: add request/correlation ID to server actions and log it with logError so traces can be followed in Sentry.
- **Evidence:** src/lib/errors/logger.ts, handler.ts

---

## Part 4. Pragmatic Paranoia

### 21. Design by Contract
- **Finding:** Zod at API boundaries (booking, member application, member profile, admin applications). Typed Result and ValidationError for server actions. DB types from Supabase.
- **Gap:** Not every API route uses Zod; some may parse manually. No single “contract” doc (e.g. “all POST bodies validated with Zod”).
- **Suggestion:** Audit all API routes (src/app/api/**/route.ts) and add Zod (or shared schema) for request bodies where missing. Document in server-actions or API rule: “All API request bodies validated with Zod.”
- **Evidence:** z. in booking, member/application, member/profile, admin/applications; other routes not all checked

### 22. Dead Programs Tell No Lies
- **Finding:** withErrorHandling returns Result; no silent catch-and-ignore in sampled code. Typed errors thrown and mapped to codes.
- **Gap:** A few places might still return null or empty on error; worth a quick scan.
- **Suggestion:** Grep for “return null” or “catch { return” in server code and replace with throw or Result.
- **Evidence:** handler.ts, result.ts, errors.ts

### 24. When to Use Exceptions
- **Finding:** Consistent: server actions throw typed errors; handler catches and returns Result. No exception-as-control-flow in sampled code.
- **Gap:** None significant.
- **Suggestion:** Keep current policy; document in error-handling design doc if not already.
- **Evidence:** src/lib/errors/

---

## Part 5. Bend or Break

### 26. Decoupling and the Law of Demeter
- **Finding:** Component-action pattern injects actions as props; queries and Supabase clients are the main data access. Orthogonality doc notes good boundaries.
- **Gap:** Some components may still reach deep (e.g. multiple .optional() or long chains); not fully audited.
- **Suggestion:** When touching modules, check for a.b.c.d-style chains and introduce a facade or action if needed.
- **Evidence:** docs/orthogonality-analysis.md, component-actions rule

### 29. It’s Just a View
- **Finding:** React components receive data and actions; server actions and loaders hold logic. Clear separation in most pages.
- **Gap:** Revalidation in page components (tasks, sap, budget, etc.) mixes view with cache policy.
- **Suggestion:** Same as Part 2 (8): move revalidation into actions and use invalidate.*.
- **Evidence:** admin/tasks/page.tsx, admin/sap/page.tsx, admin/budget/page.tsx

---

## Part 6. While You Are Coding

### 33. Refactoring
- **Finding:** Small, focused design docs (cache invalidation, error handling, component-action). TypeScript and Biome support safe renames.
- **Gap:** No explicit “refactor” vs “feature” policy (e.g. “refactor PRs don’t add features”).
- **Suggestion:** Optional: one line in CONTRIBUTING: “Keep refactors separate from feature changes when possible.”
- **Evidence:** docs/plans/

### 34. Code That’s Easy to Test
- **Finding:** Vitest for unit tests; actions and handlers are unit-tested with mocks (e.g. revalidatePath, Supabase). Component-action pattern allows injecting mock actions. E2E with Playwright.
- **Gap:** Coverage and “hard-to-test” hotspots not summarized in repo.
- **Suggestion:** Run `pnpm test:coverage` periodically and add a note to README or CI: “We aim for coverage on actions and lib.”
- **Evidence:** *.test.ts files, e2e/, CLAUDE.md

---

## Part 7. Before the Project

### 36. The Requirements Pit
- **Finding:** Design docs and plans in docs/plans/ with scope and phases; user_stories.md exists. Acceptance criteria appear in plans.
- **Gap:** No single “requirements” or “definition of done” doc; traceability (requirement → code → test) is implicit.
- **Suggestion:** Add “Definition of done” to CLAUDE or CONTRIBUTING (e.g. “AC in plan or ticket; relevant tests; CLAUDE patterns followed”).
- **Evidence:** docs/plans/, docs/user_stories.md

### 40. Circles and Arrows
- **Finding:** Orthogonality and structure analyses; many design docs. README and CLAUDE give high-level guidance.
- **Gap:** No single “architecture diagram” or “where to start” for new contributors.
- **Suggestion:** Add “Where to start” to README: link to CLAUDE, docs/plans, and “key entry points” (e.g. app routes, lib/errors, lib/cache).
- **Evidence:** docs/, README

---

## Part 8. Pragmatic Projects

### 41. Pragmatic Teams
- **Finding:** Cursor rules and CLAUDE encode standards (server actions, cache, E2E, component-actions, file conventions). Code review via PRs implied.
- **Gap:** CONTRIBUTING and explicit “code ownership” or “who reviews what” not in repo.
- **Suggestion:** Add CONTRIBUTING.md referencing CLAUDE and Cursor rules; optionally list areas (admin vs member vs public) and point to test users.
- **Evidence:** .cursor/rules/, CLAUDE.md

### 42. Ubiquitous Automation
- **Finding:** CI runs unit tests and build; E2E workflow runs Playwright with Supabase. Scripts for db reset, types, dev. Lint in CI (but currently non-blocking).
- **Gap:** Lint is continue-on-error; no “one-click” deploy doc in repo (likely in Vercel).
- **Suggestion:** Make Biome check fail the pipeline; document “Deploy” in README (e.g. “Vercel deploys main; run pnpm run build locally first”).
- **Evidence:** .github/workflows/test.yml, e2e.yml, package.json

### 43. Ruthless Testing
- **Finding:** 126 unit tests, 118 E2E tests; Vitest and Playwright; smoke and workflow tests. Serial E2E for magic link.
- **Gap:** Flaky-test policy and coverage gates not documented; lint not blocking.
- **Suggestion:** Document “If a test is flaky, fix or quarantine”; consider coverage gate in CI once baseline is set.
- **Evidence:** CLAUDE.md (test counts), e2e/, *.test.ts

### 44. It’s All Writing
- **Finding:** README, CLAUDE, design docs, Cursor rules, inline comments in key modules. Docs live in repo.
- **Gap:** No CONTRIBUTING; no changelog or release-notes process in repo.
- **Suggestion:** Add CONTRIBUTING.md; optionally add CHANGELOG.md or document “release notes” in README for maintainers.
- **Evidence:** README, docs/, .cursor/rules/

### 45. Great Expectations
- **Finding:** Definition of done and acceptance criteria appear in design docs and plans. Test users and roles are documented.
- **Gap:** No single “Definition of done” or “sign-off” checklist in repo.
- **Suggestion:** Add a short “Definition of done” to CLAUDE or CONTRIBUTING (AC met, tests updated, patterns followed, no known regressions).
- **Evidence:** docs/plans/, CLAUDE.md

---

## Summary

### Strengths
1. **Error handling and contracts:** Consistent Result type, withErrorHandling, typed errors, and Zod at key API boundaries.
2. **Orthogonality and structure:** Clear admin/member/public separation, centralized cache invalidation API, query helpers, and documented component-action pattern.
3. **Testing:** Solid unit and E2E coverage, Vitest/Playwright, and good use of mocks for actions and cache.
4. **Documentation:** CLAUDE, Cursor rules, and design/plan docs give agents and devs a clear playbook.
5. **Incremental delivery:** Phased plans and incremental migrations; no big-bang rewrites.

### Top 5 improvements
1. **Unify cache invalidation:** Add all revalidatePath paths to `invalidate.ts` and replace every direct `revalidatePath` call with `invalidate.*`; make CI lint job fail.
2. **Add CONTRIBUTING + “where to start”:** CONTRIBUTING.md pointing to CLAUDE and rules; README “Where to start” and optional glossary/ADRs.
3. **API contract consistency:** Ensure every API route validates request bodies with Zod (or shared schema) and document the policy.
4. **Make lint blocking:** Remove `continue-on-error` for Biome in `.github/workflows/test.yml` and fix any existing violations.
5. **Definition of done and runbook:** Short “Definition of done” in CLAUDE or CONTRIBUTING; `docs/runbook.md` for “when X fails, check Y.”

### Re-audit
- **After cache + lint changes:** Re-check Part 2 (Duplication, Orthogonality) and Part 8 (Automation).
- **After CONTRIBUTING + ADRs:** Re-check Part 1 (Knowledge Portfolio, Communicate) and Part 7 (Circles and Arrows).
- **After API Zod audit:** Re-check Part 4 (Design by Contract).

---

## Backlog Cards (Trello-ready)

The following are refined backlog items derived from the audit. Each has a **Title**, **Description**, and **Acceptance Criteria** suitable for a Trello card (or any backlog tool).

---

### Card 1: Unify cache invalidation (use invalidate.* everywhere)
**Description:**  
CLAUDE says “use invalidate.* from @/lib/cache”; many features still call `revalidatePath` directly (packing, packing-list, tasks, sap, budget, kitchen, inventory, caravans, waffolympics, rideshare, pay-dues, bikes, tickets, member-tags, checkin, scheduling, teams). This duplicates path strings and bypasses the single place for cache rules.

**Acceptance criteria:**
- [ ] Add missing entries to `src/lib/cache/invalidate.ts` for every path currently passed to `revalidatePath` (e.g. memberPacking, adminPackingList, adminTasks, adminSap, adminBudget, adminKitchen, adminInventory, adminCaravans, adminWaffolympics, memberRideshare, memberPayDues, memberBikes, adminBikes, adminTickets, adminMemberTags, adminCheckin, settingsScheduling, settingsTeams).
- [ ] Replace every direct `revalidatePath(...)` call in the codebase with the corresponding `invalidate.*()` call.
- [ ] Update CLAUDE (or cache rule) to state that all revalidation must go through `invalidate` and that new features must add an `invalidate.*` entry if they need revalidation.
- [ ] No remaining `revalidatePath` imports outside `src/lib/cache/invalidate.ts` (except in tests that mock it).

**Evidence:** `src/lib/cache/invalidate.ts`, grep for revalidatePath.

---

### Card 2: Make CI lint job block the pipeline
**Description:**  
In `.github/workflows/test.yml`, the Lint step uses `continue-on-error: true`, so lint failures do not fail the workflow. That allows “broken windows” (format/lint violations) to land on main.

**Acceptance criteria:**
- [ ] Remove `continue-on-error: true` (and any `|| echo "::warning::..."`) from the Lint step so that Biome check failures fail the workflow.
- [ ] Fix any existing Biome violations so the main branch is green (run `npx biome check src/` locally and fix or adjust config).
- [ ] Document in README or CONTRIBUTING that “Lint must pass before merge.”

**Evidence:** `.github/workflows/test.yml`.

---

### Card 3: Add CONTRIBUTING and “Where to start”
**Description:**  
New contributors and agents need a single entry point. CONTRIBUTING is missing; README doesn’t have a “Where to start” or “Architecture” section.

**Acceptance criteria:**
- [ ] Add `CONTRIBUTING.md` that points to CLAUDE.md and `.cursor/rules/` for patterns, and briefly states branch/PR expectations (e.g. feature branches, PRs for changes).
- [ ] Add a “Where to start” (or “Architecture”) section to README linking to CLAUDE, `docs/plans/`, and key entry points (e.g. `src/app/` structure, `src/lib/errors`, `src/lib/cache`).
- [ ] Optionally add 1–2 ADRs in `docs/decisions/` for the biggest technical choices (e.g. Result + withErrorHandling; Supabase + RLS).

**Evidence:** README.md, no CONTRIBUTING.md, no docs/decisions/.

---

### Card 4: API request validation policy (Zod everywhere)
**Description:**  
Some API routes use Zod for request bodies (booking, member application/profile, admin applications); others may not. Design-by-contract means all boundaries validate inputs.

**Acceptance criteria:**
- [ ] Audit every POST/PUT/PATCH handler in `src/app/api/**/route.ts` and list which ones parse JSON/body without Zod (or with ad-hoc checks).
- [ ] Add Zod (or shared schema) validation for request body for each route that accepts JSON and does not yet validate with Zod.
- [ ] Document in `.cursor/rules` or CLAUDE: “All API request bodies that accept JSON must be validated with Zod; return 400 with structured error details on failure.”

**Evidence:** `src/app/api/booking/[slug]/route.ts`, `src/app/api/member/profile/route.ts`, other route.ts files.

---

### Card 5: Definition of done and runbook
**Description:**  
“Great expectations” and “the cat ate my source code” both benefit from a clear definition of done and a minimal runbook for when things break.

**Acceptance criteria:**
- [ ] Add a short “Definition of done” to CLAUDE or CONTRIBUTING (e.g. acceptance criteria met, relevant tests added/updated, CLAUDE patterns followed, no known regressions).
- [ ] Add `docs/runbook.md` (or `docs/incidents.md`) with a few “When X fails, check Y” bullets (e.g. auth failures, payment webhooks, Sentry) and link to Sentry/dashboard where applicable.
- [ ] Optionally add `.github/ISSUE_TEMPLATE/post_mortem.md` for incident write-ups focused on learning, not blame.

**Evidence:** CLAUDE.md, README (auth hook section).

---

### Card 6: Add .editorconfig for consistent editing
**Description:**  
No .editorconfig exists; indentation and line endings could vary across editors.

**Acceptance criteria:**
- [ ] Add `.editorconfig` at repo root with at least: indent_style=space, indent_size=2, end_of_line=lf for *.ts, *.tsx, *.json, *.md, *.yml.
- [ ] Verify Biome and existing code align (no mass reformat if not).

**Evidence:** No .editorconfig in repo.

---

### Card 7: Document migration rollback and reversibility
**Description:**  
Migrations are sequential and versioned; there is no documented rollback strategy or “we can switch X” for major dependencies.

**Acceptance criteria:**
- [ ] Add a short “Rollbacks” or “Migrations” section to README or `docs/ops.md`: how to rollback a Supabase migration locally and in production (if applicable), and any caveats.
- [ ] Optionally document in an ADR or doc: “Reversibility: we can switch auth provider / DB / key integration by …” for the main stack choices.

**Evidence:** supabase/migrations/, README.

---

### Card 8: Move revalidation out of page components into actions
**Description:**  
Some admin pages (tasks, sap, budget, inventory, member-tags) call `revalidatePath` from the page component, mixing view and cache policy. Best practice is to revalidate only inside server actions using `invalidate.*`.

**Acceptance criteria:**
- [ ] Identify every page component that imports and calls `revalidatePath` (e.g. tasks, sap, budget, inventory, member-tags).
- [ ] Move those revalidation calls into the relevant server actions (or shared helpers called by actions) and use `invalidate.*` instead.
- [ ] Remove `revalidatePath` (and next/cache) imports from those page components so they are view-only for cache behavior.

**Evidence:** `src/app/(portal)/admin/tasks/page.tsx`, sap, budget, inventory, member-tags.

---

*End of audit and backlog cards.*
