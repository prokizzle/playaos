# Agent Instructions — Waffles Admin

Canonical reference: **[CLAUDE.md](./CLAUDE.md)**. Scoped guides: **[.cursor/rules/](./.cursor/rules/)**. Intent, decisions, and knowledge: **[Context Mesh](context/.context-mesh-framework.md)** under [`context/`](./context/) — see [Context Mesh](#context-mesh) below.

## Glossary

- Use **[docs/glossary.md](docs/glossary.md)** for domain terms. Use them consistently in code, UI, and docs. Add new concepts there.

## Commands

| Purpose | Command |
|--------|--------|
| Dev | `pnpm dev` (localhost:3000); `pnpm dev:local` for SSL (local.wafflecamp.com) |
| Build | `pnpm run build` |
| Lint | `npx biome check` (not `pnpm lint`); `npx biome check --write` to fix |
| Unit tests | `pnpm test`, `pnpm test -- <pattern>`, `pnpm test:watch` |
| E2E | `pnpm test:e2e` (requires `supabase start`); `workers: 1` for magic-link auth |
| DB types | `pnpm db:types` after migrations to regenerate TypeScript types |

**Supabase:** Never push DB to remote — `supabase db push --local` only. Ports: API 54321, Studio 54323, Inbucket 54324.

## Code Style

- **Biome:** 2 spaces, 120 cols, double quotes, semicolons, trailing commas. `@/*` path aliases.
- **TypeScript:** No `any`; prefer `interface` for objects; avoid `!`; use proper null checks.
- **Naming:** PascalCase components, camelCase functions/vars, UPPER_SNAKE for real constants, kebab-case for util files.
- **React:** Default to Server Components; `"use client"` only when needed. Use `className`, not inline styles. Zustand / React Query / React Form as in CLAUDE.

## Error Handling

- **Server actions:** Wrap with `withErrorHandling()`, return `Result<T>`, use `requireAuth()`, `unwrap()` / `unwrapMutation()` for Supabase. Throw `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError` when appropriate.
- **API routes:** Validate all JSON bodies with Zod; no manual `if (!field)`. Use `schema.safeParse` → `apiError()` on failure. `z.discriminatedUnion("action", [...])` for multi-action routes. Webhooks use signature validation, not Zod. Date fields use `z.string().date()` for YYYY-MM-DD validation.
- **Client:** `logError()` from `@/lib/errors/logger` (not Sentry directly).

## API Documentation

- **Reference:** `docs/api/README.md` — documents all `/api/member/*` and `/api/booking/*` endpoints consumed by the mobile app.
- **When changing API routes:** Update `docs/api/README.md` to reflect new/changed endpoints, request schemas, and response shapes before committing.
- **Date convention:** All date fields (birthday, arrival_date, departure_date) use `YYYY-MM-DD` string format. Timestamps use ISO 8601.
- **Auth:** Mobile app sends `Authorization: Bearer <supabase_access_token>`. API routes validate via `getAuthenticatedUser()` from `@/lib/api/auth`.
- **MCP server** lives at `src/app/api/mcp/route.ts` with tool handlers under `src/lib/mcp/tools/`. Documented in `docs/api/README.md` under `/api/mcp`.

## Database

- **Supabase client:** Used for all queries — Auth, CRUD, RLS, real-time. Use `createServiceClient()` from `@/lib/supabase/server` for admin/server contexts that need to bypass RLS.
- **Query helpers:** `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@/lib/queries`; pass supabase first; use `PROFILE_FIELDS.*`. Explicit FK hints when multiple FKs to same table: `member:members!member_id(name)`.
- **After migrations:** Run `pnpm db:types` to regenerate TypeScript types.
- **Schema changes:** Add sequential SQL under `supabase/migrations/` and commit it in PRs. The “never push DB to remote” rule means do not run `supabase db push` against a remote production project; local and preview databases apply migrations from the repo.
- **TypeScript:** Import row/insert/update shorthands from `@/types/database`: `Tables<"profiles">`, `TablesInsert<"applications">`, `TablesUpdate<"shelters">` (and `Enums<"...">` when needed). Prefer these over long `Database["public"]["Tables"][...]` paths. Clients are already `createClient<Database>()` / `createServerClient<Database>()` so queries stay type-safe.

## PlayaOS backend facade (`PLAYAOS_BACKEND`)

- **Why:** per ADR-085/086 waffles-admin has **no** database access — every domain reaches PlayaOS over REST `/api/v1` through `@playaos/api-client`. The facade lives in `src/lib/playaos/` and is adopted domain by domain (PLA-1188/1189).
- **Request code** (server actions, pages, route handlers) uses `getPlayaos(memberToken)` from `@/lib/playaos`. It requires the member's session JWT (`client.withMember(token)`), so there is no way to reach an org-key-only client by accident.
- **Cron and webhook routes only** import `getSystemClient()` from `@/lib/playaos/system` directly. Importing it from actions/pages/components fails `system.import-guard.test.ts`; the facade barrel deliberately does not re-export it.
- **Global flag:** `PLAYAOS_BACKEND=legacy|playaos` (default `legacy`), read once at module load. Production flips it once at Phase 5 (PLA-1172).
- **Per-domain overrides:** `PLAYAOS_BACKEND__<DOMAIN>=legacy|playaos` are for local dev and rehearsal only. `resolveBackend()` throws when one is set with `NODE_ENV=production`.
- **Credentials:** `PLAYAOS_API_BASE_URL` and `PLAYAOS_API_KEY` are server-side env only (never `NEXT_PUBLIC_*`); `getPlayaosApiKey()` refuses to run in the browser.
- **No legacy DB under `playaos` (playa-os ADR-103):** every feature is a swap (facade), a link out (`redirectToPlayaosPortal(path)` / `getPlayaosPortalUrl(path)` → `https://{NEXT_PUBLIC_PLAYAOS_ORG_SLUG}.playaos.app`), or hidden (`notFoundUnderPlayaos()` / `hiddenUnderPlayaos()`), all in `src/lib/playaos/dispositions.ts`; server actions refuse with `assertLegacyBackend()`. Decide with `globalBackend()`, never `resolveBackend("session")`. `src/lib/playaos/legacy-db.guard.test.ts` fails when a page, route, action or MCP module imports a legacy Supabase client without one of these; don't add to its `PENDING_DISPOSITION` list.

## Cache

- Use **`invalidate.*`** from `@/lib/cache` only — never `revalidatePath()` directly. No `revalidatePath` outside `src/lib/cache/invalidate.ts` (except test mocks).

## Component-Action Pattern

- Components receive **actions as props**, not imports. Define `FooActions` interfaces; parent wires `<Component actions={{ doThing: myAction }} />`; tests use `actions={{ doThing: vi.fn() }}`.

## Testing

- **Vitest:** `vi.mock`, `vi.fn`, `vi.spyOn`; tests next to source (`Component.test.tsx`); `@testing-library/react`.
- **Playwright:** Scoped selectors (`page.locator("nav")`, `getByRole("main")`); `{ exact: true }` when needed; 127.0.0.1 for Mailpit.

## File Conventions

- `src/app/(portal)/admin/*` — admin (role required)
- `src/app/(portal)/member/*` — member (auth required)
- `src/app/(public)/*` — public
- `supabase/migrations/` — sequential (00001_, …)

## Git

- **Trunk-based workflow:** PR feature branches directly to `main`. No `develop` branch. Vercel previews all PR branches; Supabase preview branches are per-PR when needed.

## CMS / Content

- **Sanity** powers marketing pages (`src/app/(marketing)/*`) via `src/lib/sanity/*`. Sanity Studio is embedded at `/admin/studio` by default and is configurable for hosted Studio builds; setup details live in `docs/guides/sanity-cms.md`. Future: extend Sanity to email templates and seasonal portal content.
- **External Storyblok CMS is removed.** Portal page content (apply wizard, pay dues, auth, email templates) is hardcoded in legacy `src/lib/storyblok/*.ts` default constants and block component defaults. Do not implement Storyblok or Payload CMS issues — close/cancel as superseded.

## Email

- **Resend:** 1:1 triggered, batch personalized, or attachments → `sendEmail()` / `sendBulkEmails()`.
- **SES pipeline** (`EMAIL_PROVIDER=ses`): Non-attachment emails route via SQS → Lambda → SES. Controlled by `EMAIL_PROVIDER` env var in Vercel. Set `EMAIL_PROVIDER=ses` to activate.

### SES Infrastructure (AWS account <aws-account-id>, us-east-1)

| Resource | Name / ARN |
|---|---|
| SQS main queue | `wafflecamp-email-queue` |
| SQS DLQ | `wafflecamp-email-dlq` (maxReceiveCount: 3) |
| Lambda function | `wafflecamp-email-sender` (nodejs20.x, 128MB, 30s timeout) |
| Lambda role | `wafflecamp-email-sender-role` → policy `WafflecampEmailSenderLambda` |
| SES config set | `wafflecamp-email-tracking` (reputation metrics + VDM enabled) |
| Verified identities | `wafflecamp.com` (domain), `info@wafflecamp.com` (email), `playaos.app` |

**AWS profiles:** `ses-sender` for day-to-day ops (SQS, Lambda invoke/deploy, SES, SNS, CloudWatch Logs); `iam-bootstrap` for policy management.

**Lambda deploy:** `cd lambda/email-sender && npm run deploy` (builds CJS bundle → zips → uploads via `ses-sender` profile). Must use `--format=cjs` — the `@smithy/*` AWS SDK packages use CJS dynamic `require()` which is incompatible with ESM bundles.

**DLQ redrive:** `aws --profile ses-sender sqs start-message-move-task --source-arn arn:aws:sqs:us-east-1:<aws-account-id>:wafflecamp-email-dlq --destination-arn arn:aws:sqs:us-east-1:<aws-account-id>:wafflecamp-email-queue --region us-east-1`

**Lambda logs:** `aws --profile ses-sender logs filter-log-events --log-group-name /aws/lambda/wafflecamp-email-sender --filter-pattern ERROR --start-time $(($(date +%s) - 3600))000 --region us-east-1`

## Tailwind / UI

- Tailwind + DaisyUI. Fields: `<fieldset className="fieldset">`, `<label className="fieldset-legend">`. Use `cn()` / clsx for conditional classes.

### Design System Conventions

1. **Page background**: Portal layout uses `bg-base-200`. All content cards sit on this muted background.
2. **Cards**: Default to `card bg-base-100 shadow` (raised) for section cards. Never use `card border bg-base-100` for section cards. Reserve colored borders (`border-warning/30 bg-warning/10`) primarily for alerts, but they may also be used for compact KPI/stat tiles and inline callouts.
3. **Card anatomy**: Primary headers use `card-body border-base-300 border-b`. In-card filter/subsection bars use `border-base-300 border-b bg-base-200/50 p-4` (no `card-body`). Content uses `card-body`.
4. **Page headers**: Use `<PageHeader>` from `@/components/page-header`. Props: `title` (required), `subtitle`, `actions` (ReactNode).
5. **Tables**: Use `DataTable` for sortable/paginated data. Raw `<table>` only for lists under 20 items.
6. **Search**: Any list >15 items needs a search input. Any >30 needs pagination.
7. **Responsive tables**: For tables with 4+ columns, hide secondary columns below `sm` (640px) using `hidden sm:table-cell`, and surface key fields inline (e.g. email under name). If still too dense, switch to a dedicated mobile card layout.
8. **Responsive forms**: Use `grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end`. Paired fields use `grid grid-cols-2 gap-3 sm:contents`. Inputs: `w-full` on mobile, fixed width on `sm+` appropriate to the field (`sm:w-36` for short, wider for email/search).
9. **Overflow**: `overflow-x-auto` inside cards only — never page-level horizontal scroll.
10. **Dense pages**: >3 data sections → use tabs, summary→drill-down links, or collapsible sections. Dashboard is a lightweight hub; detail lives on dedicated pages.

## Parity — PlayaOS (PLA)

- **PlayaOS** is a multitenant version of this app, tracked in the **PLA** team in Linear.
- After completing work in this repo, run the incremental parity backlog script to generate changelog entries and create corresponding PLA issues:
  ```bash
  python3 scripts/changelog-generator/parity_backlog_incremental.py
  ```

- Output is **tracked** (`docs/plans/parity-backlog-incremental.md` and `docs/plans/.parity-last-ref`) — commit both so the parity state is shared rather than living in one working copy. Use the printed table to create Linear issues in the **PLA** team.
- `.parity-last-ref` is a **watermark**: the script only reports commits after it, and running the script advances it. Regenerate and commit in the same change as creating the PLA issues, or work between the old and new ref is silently skipped.

---

For full detail, ADRs, and episodic memory instructions, see **CLAUDE.md**. For per-topic rules (server actions, API, cache, tests, email, schema regen), see **.cursor/rules/*.mdc**.

## Cursor Cloud specific instructions

### Prerequisites

The VM environment requires **Docker** and **Supabase CLI** (installed via Homebrew at `/home/linuxbrew/.linuxbrew/bin/supabase`). Ensure `eval "$(/home/linuxbrew/.linuxbrew/bin/brew shellenv)"` is in your shell profile so `supabase` is on PATH.

### Starting services

1. **Docker daemon** must be running: `sudo dockerd &>/tmp/dockerd.log &` then `sudo chmod 666 /var/run/docker.sock`.
2. **Supabase local stack**: `supabase start` (pulls ~12 containers; first run takes a few minutes). This applies all migrations and seeds automatically.
3. **Env vars**: After Supabase is up, run `pnpm setup:env:supabase` to populate `.env.local` with the local Supabase keys.
4. **Dev server**: `pnpm dev` (port 3000).

### Auth for local testing

The app uses Supabase magic-link auth. Emails are captured by **Inbucket** at `http://127.0.0.1:54324`. Seeded test users (see README.md) can sign in — request a magic link, then retrieve the code/link from Inbucket.

### Gotchas

- The `pnpm install` output warns about ignored build scripts (sharp, esbuild, @sentry/cli, etc.). These are informational — the app works without running those postinstall scripts.
- Docker socket permissions: after starting `dockerd`, you may need `sudo chmod 666 /var/run/docker.sock` before Supabase CLI can connect.
- `supabase start` warns about unset Google/Apple OAuth env vars — this is expected and does not block local development.
- The `pre-push` hook in `.husky/pre-push` runs `supabase db push` only on the `main` branch; feature branches skip it automatically.

---

## Context Mesh

This repo uses [Context Mesh](context/.context-mesh-framework.md): intent, decisions, and knowledge live as separate, linked files under `context/`. **CLAUDE.md remains the canonical day-to-day agent reference; Context Mesh adds intent/decision/knowledge structure on top.**

### Load before working
- `@context/intent/project-intent.md` (always)
- `@context/intent/feature-*.md` (the feature you're touching)
- `@context/decisions/*.md` (relevant ADRs — esp. `001-tech-stack.md`)
- `@context/knowledge/patterns/*.md` (patterns to follow)

### Rules
- **Always**: load context first; follow recorded decisions; use documented patterns; keep context fresh.
- **Never**: ignore a decision; use an `@context/knowledge/anti-patterns/` anti-pattern; leave context stale.
- **Plan → Approve → Execute**: for a new capability/decision, write/locate the ADR and get approval before building (no ADR → no build).

### After implementation (critical)
- Mark the feature's status in its intent file.
- Add results to the relevant decision's **Outcomes**.
- Update `context/evolution/changelog.md`.
- Capture reusable conventions as `context/knowledge/patterns/*` and mistakes as `context/knowledge/anti-patterns/*`.

### Definition of Done (Build phase)
- [ ] ADR exists before implementation
- [ ] Code follows Context Mesh patterns; decisions respected
- [ ] Tests passing (`pnpm test`)
- [ ] Context updated (intent status + decision outcomes)
- [ ] Changelog updated
- [ ] Acceptance criteria met

<!-- dosu:mcp:start v1 -->
## Dosu

Shared team knowledge lives in [Dosu](https://dosu.dev), via the Dosu MCP server.

- Before a task, and for any codebase or docs questions: pull context with `read_knowledge` before digging through source.
- After a task: save durable learnings with `write_knowledge`.

Missing these tools? Run `dosu setup --help` — it covers agent-assisted setup.
<!-- dosu:mcp:end -->
