# Agent Instructions — PlayaOS

Scoped guides: **[.cursor/rules/](./.cursor/rules/)**.
Top-level orientation for AI assistants: **[llms.txt](./llms.txt)** (architecture, anti-patterns, common code patterns).
Architecture decisions: **[docs/decisions/](./docs/decisions/)** (ADRs — read before changing established conventions).
**Context Mesh:** **[context/](./context/)** — load before implementing; update after changes. Rules: **[.cursor/rules/context-mesh.mdc](./.cursor/rules/context-mesh.mdc)**. Supplement: **[context/AGENTS.md](./context/AGENTS.md)**.

## Glossary

- Use **[docs/glossary.md](docs/glossary.md)** for domain terms. Use them consistently in code, UI, and docs. Add new concepts there.

## Monorepo Structure

pnpm workspace with three package groups:

| Directory | Packages | Purpose |
|-----------|----------|---------|
| `apps/` | `auth`, `platform`, `portal`, `status`, `wafflecamp`, `brc-pickleball-club`, `wafflecamp-mobile`, `camp-site-template`, `camp-mobile-template` | Deployable web apps, the independently released Expo companion, and two reference camp templates — `apps/portal` is the live camp portal |
| `packages/` | `api-client`, `auth`, `casl`, `db`, `embed-sdk`, `mcp`, `portal-auth`, `portal-data`, `portal-infra`, `portal-ui`, `queue`, `react`, `sdk`, `shared`, `ui`, `ui-default`, `ui-kit` | Shared libraries |
| `services/` | `ai`, `api` | Backend services |

If you see `apps/marketing/` or `packages/auth-ui/` in your working tree, they are **untracked build leftovers** from earlier work — zero files in git, absent from a clean checkout. Ignore them; don't add to them.

The root `src/` hosts the **marketing/public** site (`playaos.app`) plus shared libs. `src/app/` contains only `(marketing)/*`, `(dashboard)/dashboard/*`, `(app)/(public)/{privacy,terms,support,unsubscribed}`, and `api/draft-mode` — everything else moved out. The **portal was extracted to `apps/portal`** (T66/T67, PR #491) and the **platform console to `apps/platform`**. **Portal admin/member work happens in `apps/portal`, NOT root `src/components`** — much of `src/components/{admin,dashboard,member,shelters,…}` is now dead/removed; verify a root component is still imported by a live route before touching it. `apps/auth` (pnpm package `@playa-os/auth-app`) is the Supabase-Auth sign-in app.

**Namespace rule:** the hyphen encodes **publishability**, not domain. `@playaos/*` (no hyphen) is publishable to npm; `@playa-os/*` (hyphen) is internal-only (`private: true`). Every workspace package follows it, and `src/__tests__/package-namespace-convention.test.ts` fails the build if a new one does not.

So the question to ask is "is this package published?", not "is this UI or data?" — `api-client`, `mcp` and `sdk` are all no-hyphen despite not being UI.

- `@playaos/*` (no hyphen): `api-client`, `embed-sdk`, `mcp`, `react`, `sdk`, `ui`, `ui-default`, `ui-kit`
- `@playa-os/*` (hyphen): `auth`, `casl`, `db`, `portal-auth`, `portal-data`, `portal-infra`, `portal-ui`, `queue`, `shared`, plus every app and service (`@playa-os/portal`, `@playa-os/auth-app`, `@playa-os/api`, …)
- `@prokizzle/*` libraries are **not** workspace packages. General-purpose code extracted from PlayaOS lives in its own repo (`github.com/prokizzle/<name>`), is MIT, publishes to npm from there, and PlayaOS depends on the published version like any third-party package ([ADR-140](docs/decisions/140-extracted-libraries-prokizzle-scope.md)). Change the library in its repo, release, then bump the dependency here.

Note `@playaos/api-client` is the **no-hyphen** form — it is a common mis-import.

Workspace commands: `pnpm build:packages`, `pnpm build:services`, `pnpm typecheck:all`.

Camp website work lives in `apps/wafflecamp` and `apps/brc-pickleball-club`; load their scoped `AGENTS.md`. They consume `@playaos/*` public contracts, never internal DB/domain packages. Run their tests from their own package context; root Vitest deliberately excludes them. ADR-120 documents migration and independent deployment ownership.

`apps/camp-site-template` (Next.js) and `apps/camp-mobile-template` (Expo) are generic, rebrandable "Example Camp" reference apps under the same boundary; they replace the real camp apps in the open-source repo, which a filter builds without `apps/wafflecamp*` and `apps/brc-pickleball-club`. They have no Vercel or EAS project and must contain no real camp names. Camp apps are **discovered, not listed** (ADR-139): each marks itself with `"playaos": {"campConsumer": {"scope", "kind"}}` in its `package.json`, and CI and `local-verify.sh` run them through `node scripts/ci/camp-suites.mjs <phase>` (`CAMPS=ALL` = every camp app on disk). Never name a camp app in `ci.yml`; a checkout without any of them must still pass.

On the dev laptop, run heavy installs/builds/tests through `~/.local/bin/playa-validate`, one at a time. Use Vitest `--maxWorkers=2`; never overlap heavy validation jobs across worktrees. The wrapper enforces aggregate memory/CPU limits so the desktop stays responsive.

**`pnpm typecheck:all`** runs `pnpm -r typecheck`, which is also what CI's Type Check job runs (plus `pnpm exec tsc --noEmit` for root `src/`, which is not a workspace package). It covers every package; none is exempt (`apps/docs` is no longer a package — it holds only the generated OpenAPI specs and MDX sources).

The catch: `pnpm -r` **silently skips** any package that declares no `typecheck` script, exiting 0 either way. That blind spot is what PLA-1022 was. `src/__tests__/no-untypechecked-packages.test.ts` fails if a package with a `tsconfig.json` ships without the script, so a new package cannot quietly rejoin it — add `"typecheck": "tsc --noEmit"` when you create one.

## Behavioral Guidelines

- **Think before coding.** State assumptions explicitly. If multiple interpretations exist, present them — don't pick silently. Push back when a simpler approach exists.
- **Simplicity first.** No features beyond what was asked. No abstractions for single-use code. No error handling for impossible scenarios. If you wrote 200 lines and it could be 50, rewrite it.
- **Surgical changes.** Touch only what you must. Don't "improve" adjacent code, comments, or formatting. Match existing style. Every changed line should trace directly to the request. Remove imports/variables YOUR changes made unused — don't remove pre-existing dead code unless asked.
- **Goal-driven execution.** Transform tasks into verifiable goals with success criteria. For multi-step tasks, state a brief plan with verification checks before implementing.

## Codebase Search (SocratiCode)

This project is indexed with SocratiCode (MCP plugin). **Search before reading** — a single `codebase_search` call maps the codebase in milliseconds at negligible token cost.

Full agent instructions: **[.cursor/rules/socraticode.mdc](./.cursor/rules/socraticode.mdc)**.

| Goal | Tool |
|------|------|
| Understand a feature / where something lives | `codebase_search` (broad query) |
| Find a specific function, type, or constant | `codebase_search` (exact name) or grep if you already know the string |
| Exact error messages, log strings, regex patterns | grep / ripgrep |
| See what a file imports or what depends on it | `codebase_graph_query` |
| Blast radius before modifying/deleting a file | `codebase_impact` (symbol-level) or `codebase_graph_query` (file-level) |
| What breaks if I change function X? | `codebase_impact target=X` |
| What does this entry point actually do? | `codebase_flow entrypoint=X` |
| Who calls this function and what does it call? | `codebase_symbol name=X` |
| Functions/classes in a file | `codebase_symbols file=path` |
| Spot circular dependencies / arch problems | `codebase_graph_circular`, `codebase_graph_stats` |
| Verify index is current | `codebase_status` |
| Database schemas, API specs, infra configs | `codebase_context_search` |

## Quality Standards

**Fix everything, not just what changed.** When lint, type checks, or tests fail — even in files unrelated to the current PR — fix them. No "not my problem" attitude. The codebase should always be in a fully passing state.

**Build affected Next.js apps locally before opening a PR.** `pnpm test` + `tsc` + `biome` aren't enough — they don't catch RSC boundary errors, missing `"use client"` directives, or client-bundle bloat. Vercel uses Turbopack which is stricter than the dev-server compiler, and `playa-os-portal`/`-platform`/`-api` Vercel previews are disabled (cost). CI no longer builds on PRs (ADR-134): `pnpm verify:local` builds platform, portal, auth-app, the apex, api and ai on your machine, and its `Local verify` status is a required check. For a quick single-app check while iterating:

| Touched | Run |
|---|---|
| `packages/ui*`, `packages/sdk` | `pnpm --filter @playa-os/portal run build` (and `@playa-os/platform` if reused there) |
| `apps/portal/**` | `pnpm --filter @playa-os/portal run build` |
| `apps/wafflecamp/**` | `pnpm --filter @playa-os/wafflecamp run build` |
| `apps/brc-pickleball-club/**` | `pnpm --filter @playa-os/brc-pickleball-club run build` |
| `apps/camp-site-template/**` | `pnpm --filter @playa-os/camp-site-template run build` |
| `apps/camp-mobile-template/**` | `pnpm --filter @playa-os/camp-mobile-template run build` (`expo export`) |
| `apps/platform/**` | `pnpm --filter @playa-os/platform run build` |
| `src/app/(marketing)/**`, root marketing libs | `pnpm run build` |
| `services/api/**` | `pnpm --filter @playa-os/api run build` |

**Vercel project ↔ app mapping** (for `npx vercel logs <project>` / `vercel inspect`):

| App | Vercel project |
|---|---|
| root `src/` | `playa-os` |
| `apps/portal/` | `playa-os-portal` |
| `apps/platform/` | `playa-os-platform` |
| `apps/auth/` | `playa-os-auth` |
| `services/api/` | `playa-os-api` |
| `apps/wafflecamp/` | `waffles-admin` |
| `apps/brc-pickleball-club/` | `brcpickleballclub-com` |
| `apps/camp-site-template/`, `apps/camp-mobile-template/` | none (reference templates, CI-built only) |

**App-URL env (gotcha):** `getAppUrl()` / `getMarketingAppUrl()` silently fall back to `VERCEL_URL` (the internal `*.vercel.app`) when `NEXT_PUBLIC_APP_URL` is unset — leaking internal URLs into links/redirects. **There are two independent copies of this fallback** — `src/lib/app-url.ts` and `packages/portal-data/src/config/app-url.ts` — so fixing one does not fix the other. Each prod project needs `NEXT_PUBLIC_BASE_DOMAIN=playaos.app`; the marketing project (`playa-os`) also needs `NEXT_PUBLIC_APP_URL=https://app.playaos.app` + `NEXT_PUBLIC_SITE_URL=https://playaos.app`. `NEXT_PUBLIC_*` are inlined at **build time** → redeploy after changing them.

Workspace packages must be built before consumer typechecks resolve their types — run `pnpm build:packages` once per fresh checkout, then iterate.

## Commands

| Purpose | Command |
|--------|--------|
| Dev | `pnpm dev` — **root marketing/public site** on :3000. Per-app: `pnpm --filter @playa-os/portal dev` (:3001), `@playa-os/platform` (:3100), `@playa-os/auth-app` (:3002) |
| Dev (SSL) | `pnpm dev:local` for `*.playaos.local` (Caddy wildcard via hostctl + dnsmasq; setup with `pnpm dev:setup`). **Caveat:** `.local-dev/Caddyfile` predates the portal/platform extraction and proxies everything to :3000, so `app.`/`{slug}.playaos.local` serve the root app, not the extracted ones — despite what `start.sh` prints |
| Build | `pnpm run build` |
| Lint | `npx biome check` (not `pnpm lint`); `npx biome check --write` to fix |
| Unit tests | `pnpm test`, `pnpm test -- <pattern>`, `pnpm test:watch` |
| E2E | `pnpm test:e2e`; `workers: 1` for auth flows. **Not a PR gate** — `.github/workflows/e2e.yml` is `workflow_dispatch` only (PLA-1046; no nightly since ADR-134, a run costs up to 90 hosted minutes). Failures show in that workflow's Actions runs; they do not block merges. |
| Runtime RLS | `pnpm test:rls` — starts local Supabase, applies migrations, evaluates real policies. Needs Docker; **not in CI** (kept on the pre-push hook for Actions-minute cost). `--keep` leaves the stack up for faster reruns. |
| DB schema | `pnpm db:pull` after migrations; apply post-pull fixes (see below) |
| UI kit dist | `pnpm --filter @playaos/ui --filter @playaos/ui-default --filter @playaos/ui-kit build` after editing kit source so tsc sees new types |
| Workspace deps | After adding `@playaos/*` to root `package.json`: `pnpm install` + add to `transpilePackages` in `next.config.mjs` |
| PR triage | `npx agent-reviews -p <num> -u` (unresolved); `--reply <id> "msg" --resolve` (reply + resolve); `--bots-only` / `--humans-only` filters. Better than raw `gh api` for thread state. |

## Worktrees

Parallel branch work goes in `.worktrees/<short-slug>/`. `git worktree list` shows the active ones. Each worktree gets its own checkout of CLAUDE.md (tracked in git, so they stay in sync via merges). Prefer a worktree per active PR so simultaneous CI debugging doesn't clobber the working tree.

**Nothing prunes these.** The list currently sits around 55 worktrees, and roughly 30 `pr-*` entries are in **detached HEAD** — commits there don't advance any branch, so a later `git push` ships a stale ref. Check `git branch --show-current` (empty means detached) before pushing from one, and clean up with `git worktree remove <path>` / `git worktree prune`.

## Linear CLI

**Always use `linear-cli` (binary: `linear-cli`) for all Linear operations** — not `linear-sprint`, not `linear-list`, not any other shorthand. The binary is at `~/.cargo/bin/linear-cli` and is on PATH.

Key subcommands (most accept `--team PLA`; add `--output json` for machine-readable output):

| Purpose | Command |
|--------|--------|
| Current sprint | `linear-cli cycles current --team PLA` |
| List cycles | `linear-cli cycles list --team PLA` |
| List issues by state | `linear-cli issues list --team PLA --state "In Progress"` |
| Get issue | `linear-cli issues get PLA-123` |
| Update issue | `linear-cli issues update PLA-123 --state done` |
| Create issue | `linear-cli issues create --team PLA "Title here" -d "markdown body"` (title is **positional** — there is no `--title` flag) |
| List projects | `linear-cli projects list --team PLA` |
| Triage | `linear-cli triage --team PLA` |
| Search | `linear-cli search "query" --team PLA` |
| Metrics | `linear-cli metrics --team PLA` |

For agent workflows, pair `--output json` with a Python one-liner to extract the fields you need rather than parsing table output.

## Git

- **No Co-Authored-By lines** in commit messages. Do not add Claude attribution to commits.
- **Before pushing**, use `sequential-thinking` MCP to verify ALL of these pass: `npx biome check src/` (0 errors), `pnpm run build` (TypeScript + Next.js), `pnpm test --run --pool=forks --maxWorkers=2` (all tests). Fix any failures before pushing. No whack-a-mole — fix all issues across the entire codebase at once, not one file at a time.
- **Runtime RLS tests are enforced by a pre-push hook, not CI.** `.husky/pre-push` runs `pnpm test:rls` when the commits being pushed touch `supabase/migrations/`, `packages/db/`, `supabase/config.toml`, `scripts/test-rls.sh`, or the email retry executor (`packages/portal-data/src/email/{retry-executor,circuit-breaker}*`). For a new branch or a rebased/force push it diffs the whole branch against its merge-base with `origin/main`, not just old-head..new-head. **Not a trigger:** the other `packages/portal-data` integration suites that `scripts/test-rls.sh` runs — a push that changes only those (or the SQL they exercise) skips the hook, so run `pnpm test:rls` by hand. They are the only tests that *evaluate* an RLS policy rather than inspecting its definition — the static audit reads `supabase/rls-snapshot.json` (generated from the database, ADR-082) and so knows the real policy set, but it still cannot tell a working policy from one keyed on a JWT claim browser sessions never send, which is how three deny-all policies shipped (PLA-977/978, ADR-061). `pnpm test:rls` also fails when that snapshot has drifted from the migrations — regenerate with `pnpm rls:snapshot`. They stay off PR CI for Actions-minute cost (a GitHub-hosted trial measured ~4,810 minutes/month against a 3,000-minute allowance).
 - Escape hatch when Docker is down or you're pushing a WIP branch: `SKIP_RLS_TESTS=1 git push`. Use it knowingly — nothing downstream re-checks these.
 - The hook fails loudly rather than skipping when Docker is unavailable. A guard that quietly no-ops reads as coverage and is worse than none.
- **Playwright e2e is manual, not a PR gate (PLA-1046, ADR-134).** `.github/workflows/e2e.yml` runs only on `workflow_dispatch`; run `pnpm test:e2e` locally. Specs under `e2e/` look like coverage but do not block merges — `ci.yml` does. Read failures in that workflow's Actions history (artifacts: `playwright-report` / `test-results`). Do not assume a green PR means Playwright ran.

## Pull Requests

**Never open a PR as a draft.** The review bots (Copilot, Seer) do not run on drafts, so drafting only delays the first review round — open every PR ready for review (`gh pr create` without `--draft`; if something did get opened as a draft, `gh pr ready <num>` immediately).

**CI runs on GitHub-hosted runners with a 3,000-minute monthly cap (ADR-134).** There are no self-hosted runners any more; a `runs-on: self-hosted` job queues forever, and Lint fails on one. On a PR, GitHub runs only `CI gate` and `Lint`. `Type Check`, `Unit Tests` and `Build` are skipped there and report success. The heavy suites run on your machine:

```bash
git push                # CI gate + Lint run on GitHub
pnpm verify:local       # typecheck, affected tests, app builds; posts the required `Local verify` status
```

`verify:local` needs a clean tree and a pushed HEAD, and it attests to that exact commit, so re-run it after every push. `LOCAL_VERIFY_FULL=1` runs the whole unit suite. Never run two at once on one machine. `main` gets the full suite nightly at 09:00 UTC (coverage gate on Sundays only), not on every merge. Do not add CI jobs that run on every PR; put new checks in `scripts/ci/local-verify.sh`.

Use `git push` + `gh pr create` for all PRs. Once `Local verify` is green and review threads are resolved, arm GitHub auto-merge:

```bash
gh pr merge <num> --auto --squash
```

Repo settings: `allow_auto_merge: true`; squash and rebase allowed, merge commits disabled.

**Merge queue (ADR-131).** First check which mode `main` is in: `gh api repos/prokizzle/playa-os/rules/branches/main --jq '[.[].type]'`.

- **The output includes `merge_queue`:** once the PR's checks pass, `gh pr merge --auto --squash` enqueues it. The queue re-runs the full `ci.yml` suite against the queued `main` (`merge_group` event) before merging. `strict` is off then, so **do not run `gh pr update-branch` just because a PR is BEHIND**.
- **It does not include `merge_queue`:** strict up-to-date checks are still on, so update a BEHIND PR with `gh pr update-branch <num>` and let CI re-run.

In queue mode, merge `main` into a PR only to resolve a real conflict. A PR that fails in the queue is removed from it. Fix the failure and re-arm.

**Graphite is no longer used** (as of 2026-08-04). The old `merge-queue` label does nothing — don't add it, and ignore any `gt submit` / stacked-PR instructions left in older plan docs under `docs/superpowers/plans/`. Docs-only CI short-circuit is owned in-repo (`ci_gate` in `.github/workflows/ci.yml`, ADR-056) — not a third-party optimizer.

Auto-merge only waits on branch-protection **required** checks. Copilot's review is not one, and it can post findings minutes after CI greens — on a substantive PR, give it a chance to comment before arming.

## Code Style

- **Biome:** 2 spaces, 120 cols, double quotes, semicolons, trailing commas. `@/*` path aliases.
- **TypeScript:** No `any`; prefer `interface` for objects; avoid `!`; use proper null checks.
- **Naming:** PascalCase components, camelCase functions/vars, UPPER_SNAKE for real constants, kebab-case for util files.
- **React:** Default to Server Components; `"use client"` only when needed. Use `className`, not inline styles. Zustand for client state, React Query for server state, React Form for forms.
- **`"use no memo"`**: Opt-out directive for React Compiler auto-memoization. Used in files where memoization causes issues (e.g., data tables with dynamic columns). Place at top of file before `"use client"`.

## State Management

Use **`useState`** when:

- State is fully contained within one component (loading, error, open/close, controlled form fields)
- State doesn't need to survive parent re-renders or unmounts
- Nothing outside the component reads the state

Use **Zustand** when:

- Two or more sibling (or distant) components need the same state
- State must survive re-renders triggered by other state changes (e.g., row-level edit state when filters change above it)
- Prop drilling would pass the state through 2+ intermediate components
- Feature-scoped filter/selection state for a data-driven list page

**Don't move to Zustand:** URL-synced filters (use search params instead), trivially local state (loading/error/submitting flags), modal open/close.

**Canonical example:** `apps/portal/src/app/admin/members/use-members-filters.ts` — feature-scoped store with default-aware reset (`useHasActiveFilters()` helper). Mirror this shape: state + setters + DEFAULTS constant + `resetFilters`.

## Middleware

- **Middleware lives per-app:** `apps/platform/src/middleware.ts` and `apps/portal/src/middleware.ts` (standard `middleware.ts`). The old root `src/proxy.ts` is disabled (kept as `src/proxy.disabled.ts` — rename to re-enable) since the portal extraction. This is where Supabase-session validation and subdomain routing live; the portal middleware resolves the org from the subdomain host and forwards the authenticated Supabase user id as `x-playaos-supabase-user-id` to server components.
- To forward headers to server components, use `NextResponse.next({ request: { headers: requestHeaders } })` — setting headers on the response only sends them to the browser, not to server components.

## Auth

- **Runtime auth is Supabase Auth.** `apps/auth` (`auth.playaos.app`) creates and signs in human accounts with Supabase Auth. `profiles.supabase_user_id` links a Supabase `auth.users.id` to a per-org profile. **Clerk has been fully removed from runtime** (portal, platform, API), and the legacy `profiles.clerk_user_id` / `organizations.clerk_org_id` / `owner_clerk_user_id` columns were dropped (PLA-926) — don't reintroduce `@clerk/*`.
- **Supabase Auth cookies:** `apps/auth` uses `@supabase/ssr`; in production-shaped environments the auth cookie domain is `.{NEXT_PUBLIC_BASE_DOMAIN}` so `auth.playaos.app`, `app.playaos.app`, and `{slug}.playaos.app` share the session. Localhost dev omits the domain option.
- **Supabase OAuth client provisioning:** `apps/auth` exposes `POST /api/admin/oauth/clients` for server-to-server provisioning of Supabase OAuth Server clients. It requires `Authorization: Bearer ${AUTH_ADMIN_API_TOKEN}` and uses `SUPABASE_SECRET_KEY` only server-side. Local mappings live in `oauth_clients.client_id` plus `oauth_clients.supabase_client_id`; confidential clients must store a `client_secret_ref`, never the raw secret.
- **Server actions & pages:** use `requireOrgContext()` from `@playa-os/portal-auth` — returns `{ orgId, profileId, userId, supabaseUserId, role, email, ability }`. The profile is resolved by `(orgId, supabaseUserId)`. Platform uses `requirePlatformUser()` / `requireOrgAccess()` from `apps/platform/src/lib/platform-auth.ts`.
- **API routes** use `getAuthenticatedUser(request)` from `@playa-os/portal-infra/api/auth` — validates the Supabase JWT from the `Authorization: Bearer` header and resolves the profile by `supabaseUserId`; returns `{ user: profile, error }`.
- **Roles** live in `profile.role` (DB). A Supabase auth hook syncs role/org into the access-token JWT claims (the same claims RLS reads — see `public.current_supabase_user_id()`).
- **Don't reintroduce `@clerk/nextjs`** in server actions or routes — use `requireOrgContext()`.
- **Admin-only server actions** use `requireAdminContext()` from `@playa-os/portal-auth` — throws `ForbiddenError` for non-admins. Use for exported server action functions that should only be callable by admins (e.g., admin portal data queries).
- **Canonical login surface** is `apps/auth/` (`auth.playaos.app`). The in-repo `/login`, `/sign-up`, and `/login/sso-callback` routes are thin server-side redirects that 302 to `auth.playaos.app/c/{slug}/...` (portal hosts) or `auth.playaos.app/...` (platform host) with a path-only `return_to`; the auth app's `complete` page bounces signed-in users back to `https://{slug}.{BASE_DOMAIN}{return_to}`. Direct `auth.playaos.app` login sends platform-capable users to `app.{BASE_DOMAIN}`, member-only users with one camp to that camp, and member-only users with multiple camps to `/camps` for camp selection.
- **Cross-subdomain session requirements** (cause of multiple prod redirect loops): the shared session relies on the `@supabase/ssr` cookie being scoped to `.{NEXT_PUBLIC_BASE_DOMAIN}` in production-shaped envs. Every Vercel project (`playa-os-auth`, `playa-os-portal`, `playa-os-platform`, `playa-os-api`) MUST point at the same Supabase project (`NEXT_PUBLIC_SUPABASE_URL` + matching publishable/secret keys) so `<slug>.playaos.app` can read the session set by `auth.playaos.app`; otherwise the loop-breaker in `apps/auth/src/lib/loop-counter.ts` catches the redirect ping-pong after 2 bounces. The Supabase Dashboard (project `exampleprojectrefaaa`) **Site URL** and **redirect allowlist** govern where auth emails/redirects land — keep `auth.playaos.app` + the callback routes allowlisted.
- **Reserved subdomain list** lives in three places (until centralized): `packages/portal-auth/src/org-context.ts`, `apps/platform/src/app/orgs/new/actions.ts` (the `RESERVED` set), `apps/portal/src/lib/login-redirect.ts`. If you add or remove an entry, update all three.

## Org Context (Multi-Tenancy)

- **Platform** (`app.playaos.app` / `localhost`): Manages organizations. Uses `requirePlatformUser()` / `requireOrgAccess()` (Supabase session) from `apps/platform/src/lib/platform-auth.ts`.
- **Portal** (`{slug}.playaos.app`): Per-camp portal. Uses `requireOrgContext()` → `requirePortalAuth()` which resolves the org from the subdomain host and finds the user's profile by `(orgId, supabaseUserId)` (header `x-playaos-supabase-user-id`).
- **Org resolution**: The **portal** middleware (`apps/portal/src/middleware.ts`) resolves the org from the subdomain via `resolveOrgFromHost()` (`@playa-os/portal-auth`) → hostname → org row. The **platform** middleware (`apps/platform/src/middleware.ts`) only enforces the Supabase session — platform is the single `app.` host with no per-camp subdomain to resolve.
- **Profiles are per-org**: A Supabase user can have one profile per org. The auth-link unique index is `(supabase_user_id, org_id)` (`profiles_supabase_user_id_org_id_key`).
- **Org creation** (`apps/platform/src/app/orgs/new/actions.ts`): creates the DB org row, seeds CASL abilities, and provisions a `super_admin` profile linked to the owner's `supabaseUserId` (no Clerk org). Wrap both writes in `db.transaction` (see the `profiles.org_id` FK quirk below).

## Error Handling

- **Server actions:** Wrap with `withErrorHandling()`, return `Result<T>`, call `requireOrgContext()`. Throw `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError` when appropriate. Read-only query functions called from components may return raw data (not `Result<T>`) when the component handles errors.
  - **`"use server"` in split files:** When splitting a server action file, each new file needs its own `"use server"` directive — it's not inherited from the barrel.
  - **Fire-and-forget calls:** `async` functions called without `await` need `.catch(pushNoop)` to prevent unhandled promise rejections: `void notifyMember(...).catch(pushNoop);`
- **API routes:** Validate all JSON bodies with Zod; no manual `if (!field)`. Use `schema.safeParse` → `apiError()` on failure. `z.discriminatedUnion("action", [...])` for multi-action routes. Webhooks use signature validation, not Zod.
- **Client:** `logError()` from `@playa-os/portal-infra/errors/logger` (not Sentry directly). `withErrorHandling`, `Result<T>` and the error classes all live in `@playa-os/portal-infra/errors` (`packages/portal-infra/src/errors/`) — there is no `src/lib/errors/`.
- **apps/auth specifically:** uses `@sentry/nextjs` (ADR-034) — client (`src/instrumentation-client.ts`) + server (`sentry.server.config.ts` via `src/instrumentation.ts`), `withSentryConfig` in `next.config.ts`, Sentry project `playa-os-auth`. **No session replay** (login screens carry credentials) and `sendDefaultPii: false`. Auth failures call `Sentry.captureException(err, { tags: { area: "auth", flow } })` with `addBreadcrumb` at each flow start. Still also emits tagged `console.error` (e.g., `[auth-app][loop-detected]`) to `playa-os-auth` Vercel runtime logs. Events need `NEXT_PUBLIC_SENTRY_DSN` set in the Vercel project (build-time-inlined → redeploy after change).

## Database

- **Drizzle** (`dbAdmin` / `dbRls` from `@playa-os/db/client`): All queries use Drizzle ORM against Supabase Postgres. All fields are **camelCase** (Drizzle convention). Always filter by `orgId` for tenant-scoped tables. There is no `@/lib/drizzle`.
- **Supabase project**: `playa-os`. Migrations in `supabase/migrations/`.
- **Query helpers:** `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@playa-os/db` (`packages/db/src/queries/profiles.ts`, re-exported via `export * from "./queries"`) — use Drizzle, accept `orgId`. **Same-named helpers also exist in `packages/portal-data/src/queries/profiles.ts`** — portal/server-action code goes through `@playa-os/portal-data`, while `services/api` and `packages/mcp` use the `@playa-os/db` set. Check which one you want.
- **Migrations:** Use Supabase CLI — `supabase migration new <name>` to create, `supabase db push` to apply. After applying, run `pnpm db:pull` to regenerate Drizzle schema. Apply post-pull fixes: (1) `.default(')` → `.default('')`; (2) Remove `pgStatStatements`/`pgStatStatementsInfo` system views if pulled; (3) Add `orgId: uuid("org_id")` back to any views that lost it; (4) Replace `unknown("email")` (with the "failed to parse database type 'citext'" TODO comment) using `citext("email")` from `./citext` — drizzle-kit doesn't recognize the citext type; (5) **Drop operator classes on composite indexes.** The pull emits `.op("…_ops")` per column and regularly gets them wrong — `int4_ops` on a `uuid` column, or the classes transposed between two columns (see `idx_audit_logs_item_audited`, fixed in PR #1687). Prod uses the type defaults, so the correct declaration is no `.op()` at all. Canonical examples with rationale: `packages/db/src/schema/payments.ts`. Review bots will suggest *adding* explicit opclasses for consistency — don't; asserting a non-default class that prod doesn't have is the drift this rule exists to prevent. Full steps: `.claude/skills/db-regen/SKILL.md`.
- **Multi-tenancy:** Every tenant-scoped table has `orgId`. Always include `eq(table.orgId, orgId)` in queries. Common pitfalls:
  - Scope **JOIN conditions** to `orgId`, not just the `WHERE` clause — e.g., `leftJoin(shelterAssignments, and(eq(...shelterId), eq(...orgId)))`.
  - Internal helpers (notifications, lookups) must also scope to `orgId` — don't assume the caller's `orgId` is implicit.
  - Derive `year` from data (e.g., `Number(shiftDate.slice(0, 4))`) not `new Date().getFullYear()` — server clock ≠ data year.
- **`profiles.org_id` FK quirk:** `profiles_org_id_organizations_id_fk` declares **no ON DELETE action** (verified in prod), so it defaults to `NO ACTION` — deleting an org that still has profile rows raises a *foreign-key violation* and aborts the delete. (The `ON DELETE SET NULL` on this table is on `referred_by_user_id`, not `org_id` — don't confuse the two.) Use `dbAdmin.transaction(async (tx) => …)` for any provisioning flow that writes both rows (canonical example: `apps/platform/src/app/orgs/new/actions.ts`). Pass `tx` into helpers like `seedOrgAbilities(orgId, tx)` — the `Tx` type is exported from `@playa-os/db`.
- **RLS-enforced queries (ADR-013, PLA-326/475/476):** Two clients exist. `dbAdmin` connects as the privileged role and bypasses RLS — use it for webhooks, cron, system jobs, migrations, and privileged helpers like `getProfileById(id, orgId)`. `dbRls` connects as the restricted `rls_client` role; call `dbRls.rls(buildRlsToken({ supabaseUserId, orgId }), async (tx) => …)` to run an authenticated query inside a transaction with Supabase JWT claims injected (`sub` = `supabaseUserId`, `org_id`) so Postgres RLS policies fire. The legacy `db` export was removed in PLA-476 — import `dbAdmin` explicitly for every privileged path (`grep "dbAdmin"` audits bypass usage).
- **Packing list is composed at read time, not copied at seed time (ADR-071).** The curated global base lives in `packing_template_items` (no `org_id`) and is merged with the camp layer (`packing_list_items`) and personal layer (`personal_items`) by `packages/db/src/queries/packing-resolver.ts` / `packing-composition.ts` — one resolver serves the MCP tools, `/dashboard/packing`, and `/member/packing`. `seedDefaultPackingList` no longer exists; new orgs start with an empty camp layer. Item identity is a `slug` (e.g. `shelter/rebar-caps`), not the row uuid — hides (`packing_template_hides_org`/`_user`), overrides (`packing_list_items.overrides_slug` / `personal_items.overrides_slug`), and status (`packing_item_status`) all key on slug because the base is regenerated wholesale and uuids don't survive that. New packing items go in `packages/db/src/seed/packing-template/source.ts` and must cite anything numeric, safety-relevant, or contested. `member_packing_items` and `member_custom_packing_items` still exist until a follow-up drop (PLA-1071). Portal member/admin packing now reads `getResolvedPackingList` and writes `packing_item_status` (member notes on that row). A caller can also join the opt-in `'community'` source (`packing_template_source_joins_user`) to add a second, less rigorously cited list on top of the curated base — `playaos_list_packing_sources` / `playaos_join_packing_source` / `playaos_leave_packing_source`.

## Cache

Never call `revalidatePath()` directly — use the `invalidate.*` helper for your app:

| App | Import |
|---|---|
| Portal / shared (**canonical**) | `@playa-os/portal-infra/cache` — `packages/portal-infra/src/cache/invalidate.ts` |
| Platform | `apps/platform/src/lib/cache/invalidate.ts` |
| Root marketing / dashboard | `@/lib/cache` — `src/lib/cache/invalidate.ts` (only knows `/dashboard*` paths) |

**Known violations, don't copy:** seven `apps/platform/src/app/orgs/[orgId]/**/actions.ts` files still import `revalidatePath` from `next/cache` directly. The hookify guard's allowlist still names only the old root path.

## Component-Action Pattern

- **Prefer** passing actions as props for components needing isolated unit tests. Define `FooActions` interfaces; parent wires `<Component actions={{ doThing: myAction }} />`; tests use `actions={{ doThing: vi.fn() }}`. Where actions are imported directly, mock the module with `vi.mock("../actions", () => ({ ... }))`.

## Testing

- **Vitest:** `vi.mock`, `vi.fn`, `vi.spyOn`; tests next to source (`Component.test.tsx`); `@testing-library/react`.
- **Vitest environments per package:** root `src/` + most workspace packages run jsdom by default. `apps/auth/vitest.config.ts` sets `environment: "node"` — any test touching `window` / `sessionStorage` / `document` in apps/auth needs `// @vitest-environment jsdom` at the file top (see `apps/auth/src/lib/loop-counter.test.ts`).
- **Auth mock pattern:** Mock both `requireOrgContext` and `requireAdminContext` — admin action tests need both or Vitest calls through to the real function:
  ```ts
  vi.mock("@playa-os/portal-auth", () => {
    const ctx = { orgId: "org-1", profileId: "user-1", userId: "user-1", supabaseUserId: "sb-1", role: "admin", email: "test@example.com" };
    return { requireOrgContext: vi.fn().mockResolvedValue(ctx), requireAdminContext: vi.fn().mockResolvedValue(ctx) };
  });
  ```
- **Fake timers:** Components with auto-dismiss timers (e.g., `ToastProvider`) leak pending timers across tests. Use `vi.useFakeTimers({ shouldAdvanceTime: true })` in `beforeEach` + `vi.clearAllTimers()` **and** `vi.useRealTimers()` in `afterEach`. Leaving fake timers armed leaks into later files in the same worker (PLA-1201).
- **`mockResolvedValueOnce` queues:** `vi.clearAllMocks()` does **not** clear Once queues. Prefer `mockReset()` in `beforeEach` before re-queuing, or use persistent `mockResolvedValue`. A prior test that consumes only the first Once leaves a stale head that makes the next test fail under `--sequence.shuffle` (PLA-1201).
- **API route auth mock:** `vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: { id: "user-1", role: "admin", orgId: "org-1", email: "test@example.com" } as any, error: null })`
- **Drizzle mock:** mock `@playa-os/db/client` with a `dbAdmin` object exposing `query.*`, `select`, `insert`, `update`, `delete`. Use `vi.hoisted()` for variables referenced inside `vi.mock()` factories.
- **`tx.execute(sql\`...\`)` mock shape:** `drizzle-orm/postgres-js` returns rows as a **plain array** indexed via `result[0]?.col` — not `{ rows: [...] }`. Push to mock queues as `[{ col: "val" }]`, default to `[]` (not `{ rows: [] }`). Three files historically got this wrong, masking auto-assignment + auto-fallback bugs; all are fixed now and two carry inline warning comments. Keep the shape right in new tests.
- **Playwright:** Scoped selectors (`page.locator("nav")`, `getByRole("main")`); `{ exact: true }` when needed.
- **Playwright project discovery:** files MUST end in `.public.spec.ts` / `.owner.spec.ts` / `.admin.spec.ts` / `.member.spec.ts` to be picked up by the matching project in `playwright.config.ts` (plus the `supabase-setup` project, which matches only `supabase-auth.setup.ts`). Files without one of these suffixes are silently ignored — no error, just zero discovered tests.
- **`vi.resetModules()` cost:** calling it per-test (e.g. to re-import a module with a different env stub) is expensive and causes a 10 s timeout on the first test in the file. Load the module once in `beforeAll` and only call `vi.resetModules()` again when the env var genuinely differs between tests.

## Storage

- **Supabase Storage** for files. Use `@playa-os/portal-infra/storage` (`packages/portal-infra/src/storage/client.ts`) — `uploadFile`, `deleteFile`, `getSignedDownloadUrl`, `getPublicUrl`, `createSignedUploadUrl`, `getTransformedUrl`. (Migrated from Cloudflare R2 on 2026-03-28; there is no `src/lib/storage/`.)
- Client-side uploads use presigned PUT URLs from `POST /api/storage/upload-url` (`apps/portal/src/app/api/storage/upload-url/route.ts`).

## Real-time

- **Supabase Realtime** for live updates. Hooks live in `packages/portal-infra/src/realtime/` (barrel: `@playa-os/portal-infra/realtime`) and subscribe to Supabase channels. There are no realtime hooks in root `src/hooks/`.
- Available hooks: `use-realtime-shifts`, `use-realtime-checkin`, `use-realtime-payments`, `use-realtime-notifications`, `use-realtime-table` (generic), and `use-realtime-refresh` — the last is the `router.refresh()` wrapper the others build on, so it's the only one that calls `router.refresh()` itself.

## services/api architecture

- **API paradigm — REST `/api/v1` is canonical; tRPC is removed ([ADR-054](docs/decisions/054-api-paradigm-rest-canonical-trpc-frozen.md), PLA-1004/1005).** `services/api` exposes REST `/api/v1` (the published `@playaos/api-client` SDK + OpenAPI — for first-party *and* external) and `/api/embed/v1` (cross-origin iframe widgets). **Add new endpoints to `/api/v1`** (or `/api/embed/v1` for iframes) — **do not add a tRPC tree or `/trpc` mount** (`services/api/src/__tests__/no-trpc.test.ts` guards this). Domain logic lives in `@playa-os/portal-data`; REST/embed and portal Server Actions are thin adapters over it. New Server Actions must call `portal-data` — do not re-embed org-scoped Drizzle in Actions (PLA-903 / PLA-1003).

- **Vercel project**: `playa-os-api`. **Next.js App Router shell** — `services/api` is a Next.js app, not a standalone bundle. Vercel auto-detects Next.js from `next` in `dependencies` and `next.config.mjs`; there is no `vercel.json`. Dashboard Framework Preset must be `Next.js`.
- **Function entry**: `services/api/app/[[...route]]/route.ts` is a root-level optional catch-all Route Handler that passes every request to `handle(app)` from `hono/vercel`. Named HTTP exports (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`/`OPTIONS`) are required for App Router. The Hono `app` exported from `src/index.ts` registers routes at root (`/health`, `/status`, `/api/v1/*`, `/api/embed/v1/*`, `/api/public/*`) — **do not add a `basePath`**.
- **Sentry boot**: `services/api/instrumentation.ts` `register()` hook side-effect imports `./src/lib/sentry` on cold start (gated on `NEXT_RUNTIME === "nodejs"`). Replaces the previous top-of-file import in `handler-entry.ts`.
- **Native deps**: `next.config.mjs` `serverExternalPackages: ["@sentry/node", "postgres"]` keeps native modules out of the webpack/turbopack bundle. Eight workspace packages (`@playa-os/{db,shared,auth,portal-data,portal-infra,queue}`, `@playaos/{api-client,mcp}`) are in `transpilePackages` so Next compiles their TypeScript source directly — no `pnpm build:packages` prerequisite for `services/api`.
- **Build**: `pnpm --filter @playa-os/api run build` runs `next build`. There is no `dist/`, no `tsup`, no standalone server entry, and no Docker/Railway path — Vercel is the only deploy target.
- **OpenAPI export**: `scripts/export-openapi.ts` (root `pnpm export-openapi`) imports `src/routes/v1/index.ts` directly via `tsx`. Requires `pnpm build:packages` first (workspace `dist` types) and Node >=22.15 (synchronous module hooks); verify without writing via `pnpm export-openapi --check`.

### API observability

- **Request ID middleware** (`src/middleware/request-id.ts`) is registered first. `c.set("requestId", id)` is typed via `src/types/hono-env.ts` augmentation; every log line includes it. Uses `c.header()` not `c.res.headers.set()` so streaming responses don't throw.
- **Structured logging** (`src/middleware/logging.ts`) replaces `hono/logger`: one JSON line per request with `method/path/status/durationMs/requestId/orgId/keyId` — the emitted key is **`durationMs`** (camelCase), which is what to grep for in production logs. Wraps `next()` in try/finally so 5xx + thrown errors still get a log line. Slow requests (>1000ms) get an extra `event: "slow_request"` warn line.
- **Sentry init** lives in `src/lib/sentry.ts`, triggered by `instrumentation.ts`. `environment` resolves `VERCEL_ENV → NODE_ENV`; `release` resolves `VERCEL_GIT_COMMIT_SHA → RAILWAY_GIT_COMMIT_SHA → GIT_COMMIT_SHA → APP_VERSION` (the Railway step is a leftover — Vercel is the only deploy target). Call `captureException(err, extra)` for unknown errors; expected `ApiError` 4xx are skipped to avoid noise.
- **Production detection** in `src/middleware/error-log-lines.ts` (not `error-handler.ts`): `VERCEL_ENV === "production" || (!VERCEL_ENV && NODE_ENV === "production")`. Vercel sets `NODE_ENV=production` on preview deploys too, so `NODE_ENV` alone redacts preview logs.
- **Rate-limit hits** (`TooManyRequestsError`) emit a structured `event: "rate_limit_hit"` warn line in the error handler before returning 429.
- **Per-key limit** (ADR-136): `/api/v1` counts per API key (`rateLimitByKey`, table `api_key_rate_limits`), 600/min unless `api_keys.rate_limit_per_minute` overrides it. A key's first denial per window sends a Sentry message `api_key_rate_limited`. A limiter DB failure fails open and logs `rate_limit_check_failed` (error).
- **Failed-auth throttle** (ADR-136): each failed API key auth logs `event: "api_key_auth_failed"` (warn; `reason`, `ip`, `path`, `failures`; never the key). 20 failures per IP in 5 minutes logs `api_key_auth_throttled` with `phase: "tripped"` and sends a Sentry message of the same name; later refusals (429, no DB lookup) log `phase: "rejecting"` on the first and every 100th. Per-IP limiters read the client IP via `src/lib/client-ip.ts` (`x-vercel-forwarded-for` first).

## File Conventions

Routes are split **per app** — the old single `src/app/(app)/` tree with `(auth)`/`(platform)`/`(portal)` groups no longer exists.

| Route surface | Where it lives |
|---|---|
| Camp admin portal (role required, profile in org) | `apps/portal/src/app/admin/*` |
| Camp member portal (auth required, profile in org) | `apps/portal/src/app/member/*` |
| Platform console (org management, Supabase session) | `apps/platform/src/app/*` |
| Authentication (sign-in, callbacks) | `apps/auth/src/app/*` |
| Marketing site | `src/app/(marketing)/*` |
| Public dashboard | `src/app/(dashboard)/dashboard/*` |
| Public, no auth | `src/app/(app)/(public)/*` — only `privacy`, `terms`, `support`, `unsubscribed` |

SQL migrations live in `supabase/migrations/`. The legacy root `migrations/` directory is gone.

## Admin Settings Layout

`/admin/settings` uses a **two-pane layout** inside the admin shell — the outer admin sidebar collapses all settings pages into a single "Settings" link; entering any `/admin/settings/*` route renders `apps/portal/src/app/admin/settings/layout.tsx` which adds a grouped settings sidebar (Members / Finance / Camp / Appearance / Integrations) and a main content area.

- **Add a new settings page:** create `apps/portal/src/app/admin/settings/<slug>/page.tsx` and add an entry to `apps/portal/src/app/admin/settings/settings-nav-data.ts` (the nav sections; `settings-nav.tsx` is just the rendering component).
- **`/admin/settings` index** serves as the General settings landing page (no redirect).

## CMS / Content

- **No third-party CMS, and none planned.** Do not reintroduce Storyblok / Payload / Sanity / Contentful as npm deps. Storyblok scaffolding was fully removed in PLA-443/444/445. Marketing direction is block-canvas (`@playaos/ui-kit` `<Canvas>` + `page_blocks` table — see PLA-436); product flows use plain React; email uses typed React + Resend.

## Email

- **Resend:** 1:1 triggered, batch personalized, or attachments → `sendEmail()` / `sendBulkEmails()`.
- **Brevo:** Same content to many (campaign) or automated sequences (e.g. onboarding); trigger via `sendBrevoEvent(email, eventName)`. Contact props UPPER_CASE. Current trigger: `member_approved` on approve.

## Tailwind / UI

- Tailwind + DaisyUI. Fields: `<fieldset className="fieldset">`, `<label className="fieldset-legend">`. Use `cn()` / clsx for conditional classes.

## UI kit (@playaos/ui-kit)

Three-tier kit: `@playaos/ui` (headless) → `@playaos/ui-default` (DaisyUI base) → `@playaos/ui-kit` (PlayaOS branded). **Portal code imports from `@playaos/ui-kit`.**

Primitives so far: `Button`, `Field`, `Input`, `Select`, `Checkbox`, `Textarea`, `Badge`, `AlertTile`, `StatCard`, `StepIndicator`, `PageHeader`, `Card`, `DataTable`, `DirectoryProfileCard`, `AuditTimeline`, `InterviewScheduler`. Also re-exported: `AdminShellLayout`, `MemberShellLayout`, `SidebarNav`, `DraggableRow`, `EditableRow`, `cn`, and the block-canvas surface (`Canvas`, `Editable`, `EditModeProvider`, `defineBlock`, `defineRegistry`, `marketingRegistry`, `heroBlock`/`ctaBlock`/`featureGridBlock`). **Check `packages/ui-kit/src/index.ts` before hand-rolling a component** — this list has run behind the kit before. Critical contracts: `Field`'s `htmlFor` is required at the type level; `PageHeader` wraps `title` in `<h1>` (don't pass an `<h1>` yourself); `Card` has per-slot className props (`titleClassName`, `subtitleClassName`, `actionsClassName`) that match `PageHeader`'s shape.

Full reference + anti-patterns: **[llms.txt](./llms.txt)** and **[.cursor/rules/ui-kit.mdc](./.cursor/rules/ui-kit.mdc)**. Adding a new primitive or migrating a page: **[ADR-005](./docs/decisions/005-ui-kit-three-tier-architecture.md)** + **[ADR-006](./docs/decisions/006-ui-kit-dogfooding-strategy.md)**.

## Parity Port Context

- **PlayaOS** is a port of the **waffles-admin** app. Many Linear issues are "Parity" tasks that reference specific waffles-admin PRs and commits.
- **Parity issue format:** "Parity: <description>" with description referencing `PR #NNN, ref <commit-hash>`.
- **Sentry bugs from waffles-admin** should be investigated in PlayaOS — the same bugs likely exist since the codebase was ported. Even issues auto-created by Cursor bot with empty descriptions are real bugs to investigate; the bot simply lacked environment setup.
- **When triaging parity items:** Check the referenced PR description for context, then verify whether the feature/fix already exists in PlayaOS or still needs porting.

## Automated Guardrails (Hookify)

Local hookify rules live in `.claude/hookify.<name>.local.md` (frontmatter: `event: file|bash`, `action: warn`, a regex `pattern`). All are **warn-only** — none blocks a tool call. The eleven that exist:

| Rule | Fires on |
|---|---|
| `dogfood-portal-ui` | portal `.tsx` edits → consider `@playaos/ui-kit` (ADR-006) |
| `reuse-email-templates` | email work → reuse existing templates |
| `verify-pnpm-add` / `verify-new-dep-mention` | adding a dependency → check for an existing equivalent |
| `warn-npm-package-version-bump` / `warn-unstaged-package-changes` | package.json version + staging hygiene |
| `warn-lucide-deprecated-icons` | deprecated lucide icon names |
| `subprocess-env-clobber` | subprocess calls that clobber env |
| `gh-pr-checks-no-conclusion` | `gh pr checks` output with no conclusion field |
| `deferred-needs-linear-issue` | deferring work without filing an issue |
| `stale-ck-skill-path` | stale `ck` skill paths |

`dogfood-portal-ui` currently matches `src/app/\(app\)/\(portal\)/` — a path deleted in the portal extraction — so it never fires. Repoint it at `apps/portal/` when convenient.

**The only wired hooks** (`.claude/settings.json`) are a PostToolUse `biome check --write` on Edit/Write, and a PreToolUse block on editing `.env*` / `pnpm-lock.yaml`. Hookify `*.local.md` files are warn-only and **gitignored** — Context Mesh prompts live in tracked `.cursor/rules/context-mesh.mdc`; install local copies from `context/agents/context-mesh-hooks.md`. There is **no** automatic `/simplify`.

## Code review — which agents to trust

Reviewer-prioritization guidance based on direct evidence from PRs #154–#163: **[.claude/rules/code-review-toolkit-priority.md](./.claude/rules/code-review-toolkit-priority.md)** (mirror at `.cursor/rules/code-review-toolkit-priority.mdc`). TL;DR — Cursor Bugbot ~zero false positives; Copilot best on API design and latent bugs; Greptile best on architectural asymmetry; CodeRabbit's "Major" tier is solid but skip "Low value". Run the `simplify` skill BEFORE opening the PR (cheaper than discovering the same finding via CI bot).

## Context Mesh — keep it current

`context/` documents what the product *is* (intent), *how we chose to build it* (decisions), and *how to implement it* (patterns). It indexes — it does not replace — this file, `docs/decisions/`, `llms.txt`, and `.cursor/rules/`.

**Hard gate before implementing:** load `@context/.context-mesh-framework.md`, `@context/intent/project-intent.md`, and the matching `feature-*.md` for the area (path→feature map in **[.cursor/rules/context-mesh.mdc](./.cursor/rules/context-mesh.mdc)**). Name those files in the plan. Do not jump to code or only to `docs/decisions/` and skip the mesh.

**Hard gate before done / PR:** changelog-only is incomplete when behaviour changed. Update matching feature intent, decision index + bidirectional links, patterns/anti-patterns when warranted, and a changelog fragment in `context/evolution/changelog.d/` (one file per change; `changelog.md` is a frozen archive). Full checklist: **[.cursor/rules/context-mesh.mdc](./.cursor/rules/context-mesh.mdc)**. Supplement: **[context/AGENTS.md](./context/AGENTS.md)**. Local hookify install: **[context/agents/context-mesh-hooks.md](./context/agents/context-mesh-hooks.md)**.

New architectural decisions still go in `docs/decisions/NNN-slug.md` first; `context/decisions/` only indexes them.

## ADRs — when to write one

When you change `package.json` deps, `next.config.*`, `tailwind.config.*`, `drizzle.config.*`, per-app middleware (`apps/{portal,platform}/src/middleware.ts`), `@playa-os/portal-auth` / `apps/platform/src/lib/platform-auth.ts`, `packages/portal-infra/src/errors/**` top-level patterns, schema-shape decisions (jsonb/array columns, new RLS policy patterns, `DROP TABLE/COLUMN`), or add a new `packages/*` or `services/*` directory — **stop and check whether an ADR is warranted**. The full trigger list and ADR format live in **[.cursor/rules/auto-adr.mdc](./.cursor/rules/auto-adr.mdc)**. ADRs go in `docs/decisions/NNN-slug.md` (no `ADR-` prefix on the filename); match the existing 001–006 format. Ship the ADR in the same PR as the change. If a change looks ADR-shaped but isn't, add `[no-adr]` to the commit message body with a one-line reason.

---

For per-topic rules (server actions, API, cache, tests, email, schema regen), see **.cursor/rules/*.mdc**.

## Cursor Cloud specific instructions

### Environment setup

The update script runs `pnpm install --frozen-lockfile` and `pnpm build:packages` on every session start. After that, the environment is ready for lint, test, build, and dev commands.

### Running the dev server

- `pnpm dev` starts the root **marketing/public** app on `localhost:3000` — not the camp portal (that's `pnpm --filter @playa-os/portal dev`, :3001).
- Auth has migrated from Clerk to Supabase Auth. The per-app middleware (`apps/{portal,platform}/src/middleware.ts`), `/login`, and other server-side Supabase usage require `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (legacy fallback: `NEXT_PUBLIC_SUPABASE_ANON_KEY`). Without these, affected routes throw at runtime.
- Copy `.env.example` to `.env.local` to provide missing local-dev vars. In Cursor Cloud, set or adjust injected values such as `DATABASE_URL` through Cursor Cloud secrets; `.env.local` is for local development and does not override already-injected process env vars.

### Key commands (reference)

| Task | Command |
|------|---------|
| Lint | `npx biome check src/` |
| Tests | `pnpm test --run --pool=forks --maxWorkers=2` |
| Build | `pnpm run build` (runs `pnpm build:packages` as prebuild) |
| Dev | `pnpm dev` |

### Known pre-existing test failures

**None.** `pnpm test` is expected to be fully green — treat any failure as real and fix it.

(This section previously listed three; all were verified stale on 2026-08-04. `src/lib/drizzle/__tests__/dues-views.integration.test.ts` and `src/lib/email/client.test.ts` no longer exist; `packages/db/src/rate-limits.integration.test.ts` is `describe.skipIf(!process.env.DATABASE_URL)` so it skips cleanly rather than failing; `packages/portal-data/src/email/client.test.ts` passes with `.env.local` present and contains no `EMAIL_FROM` references.)

### Gotchas

- `pnpm build:packages` must be run after a fresh checkout before typecheck or build can resolve workspace package types. The update script handles this.
- The `packageManager` field enforces `pnpm@10.28.0` via corepack.
