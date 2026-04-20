# Agent Instructions — PlayaOS

Scoped guides: **[.cursor/rules/](./.cursor/rules/)**.

## Glossary

- Use **[docs/glossary.md](docs/glossary.md)** for domain terms. Use them consistently in code, UI, and docs. Add new concepts there.

## Monorepo Structure

pnpm workspace with three package groups:

| Directory | Packages | Purpose |
|-----------|----------|---------|
| `apps/` | `marketing`, `platform`, `portal` | Deployable Next.js apps (portal is the main app in `src/`) |
| `packages/` | `api-client`, `auth`, `db`, `shared`, `ui` | Shared libraries |
| `services/` | `ai`, `api`, `workers` | Backend services |

The root `src/` directory **is** the portal app — the primary codebase. `apps/platform` and `apps/portal` are separate deployables being extracted. Most development happens in root `src/`.

Workspace commands: `pnpm build:packages`, `pnpm build:services`, `pnpm typecheck:all`.

## Quality Standards

**Fix everything, not just what changed.** When lint, type checks, or tests fail — even in files unrelated to the current PR — fix them. No "not my problem" attitude. The codebase should always be in a fully passing state.

## Commands

| Purpose | Command |
|--------|--------|
| Dev | `pnpm dev` (localhost:3000); `pnpm dev:local` for SSL (local.wafflecamp.com) |
| Build | `pnpm run build` |
| Lint | `npx biome check` (not `pnpm lint`); `npx biome check --write` to fix |
| Unit tests | `pnpm test`, `pnpm test -- <pattern>`, `pnpm test:watch` |
| E2E | `pnpm test:e2e`; `workers: 1` for auth flows |
| DB schema | `pnpm db:pull` after migrations; apply post-pull fixes (see below) |

## Code Style

- **Biome:** 2 spaces, 120 cols, double quotes, semicolons, trailing commas. `@/*` path aliases.
- **TypeScript:** No `any`; prefer `interface` for objects; avoid `!`; use proper null checks.
- **Naming:** PascalCase components, camelCase functions/vars, UPPER_SNAKE for real constants, kebab-case for util files.
- **React:** Default to Server Components; `"use client"` only when needed. Use `className`, not inline styles. Zustand for client state, React Query for server state, React Form for forms.
- **`"use no memo"`**: Opt-out directive for React Compiler auto-memoization. Used in files where memoization causes issues (e.g., data tables with dynamic columns). Place at top of file before `"use client"`.

## Middleware

- **`src/proxy.ts`** is the Next.js middleware file — the project uses a custom filename instead of the default `middleware.ts`. Clerk 7 requires the middleware to be inside `src/` when a `src/` directory exists. This is where Clerk auth, subdomain routing, and `x-org-host` header forwarding live.
- To forward headers to server components, use `NextResponse.next({ request: { headers: requestHeaders } })` — setting headers on the response only sends them to the browser, not to server components.

## Auth

- **Clerk** handles all authentication. Use `requireOrgContext()` from `@/lib/auth/clerk` in server actions and pages — returns `{ orgId, profileId, userId, clerkUserId, clerkOrgId, role, email, ability }`.
- **API routes** use `getAuthenticatedUser(request)` from `@/lib/api/auth` — validates Clerk JWT from `Authorization: Bearer` header, returns `{ user: profile, error }`.
- **Roles** live in `profile.role` (DB). Clerk session claims sync the role via `publicMetadata`.
- **Never** use `auth()` from `@clerk/nextjs/server` directly in server actions — use `requireOrgContext()`.
- **Custom login forms** at `src/app/(app)/(auth)/login/` — platform and portal share a single route with host-based rendering (`platform-login-form.tsx`, `portal-login-form.tsx`). SSO callback at `src/app/(app)/(auth)/login/sso-callback/`. Shared sign-in hook: `src/hooks/use-email-password-sign-in.ts`.

## Org Context (Multi-Tenancy)

- **Platform** (`app.playaos.app` / `localhost`): Manages organizations. Uses `auth()` from Clerk directly. Route group: `(platform)`.
- **Portal** (`{slug}.playaos.app`): Per-camp portal. Uses `requireOrgContext()` → `requirePortalAuth()` which resolves org from `x-org-host` header and finds the user's profile by `clerkUserId + orgId`. Route group: `(portal)`.
- **Org resolution**: Middleware (`src/proxy.ts`) sets `x-org-host` header from the subdomain. `resolveOrgFromHost()` from `@/lib/org-context` maps hostname → org row.
- **Profiles are per-org**: A Clerk user can have one profile per org. The `profiles` table has a composite unique index on `(clerk_user_id, org_id)`.
- **Org creation** (`src/app/(app)/(platform)/orgs/new/actions.ts`): Creates Clerk org, DB org row, seeds CASL abilities, and provisions a `super_admin` profile for the owner.

## Error Handling

- **Server actions:** Wrap with `withErrorHandling()`, return `Result<T>`, call `requireOrgContext()`. Throw `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError` when appropriate.
- **API routes:** Validate all JSON bodies with Zod; no manual `if (!field)`. Use `schema.safeParse` → `apiError()` on failure. `z.discriminatedUnion("action", [...])` for multi-action routes. Webhooks use signature validation, not Zod.
- **Client:** `logError()` from `@/lib/errors/logger` (not Sentry directly).

## Database

- **Drizzle** (`db` from `@/lib/drizzle`): All queries use Drizzle ORM against Neon Postgres. All fields are **camelCase** (Drizzle convention). Always filter by `orgId` for tenant-scoped tables.
- **Neon project**: `cold-forest-37529452` in org `org-muddy-night-73283546` ("Vercel: Feeling Mindful"). Database: `neondb`.
- **Query helpers:** `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@/lib/queries` — use Drizzle, accept `orgId`.
- **After migrations:** Create a Neon dev branch (`neonctl branches create --name dev/<name> --parent main --project-id cold-forest-37529452`), run migration against it (`psql $(neonctl connection-string dev/<name>) < migrations/NNN-name.sql`), then `DATABASE_URL=<dev-branch-url> pnpm db:pull`. After `db:pull` apply post-pull fixes: (1) `.default(')` → `.default('')`; (2) Remove `pgStatStatements`/`pgStatStatementsInfo` system views if pulled; (3) Add `orgId: uuid("org_id")` back to any views that lost it. Delete the dev branch when done: `neonctl branches delete dev/<name>`. Full steps: `.claude/skills/db-regen/SKILL.md`.
- **Multi-tenancy:** Every tenant-scoped table has `orgId`. Always include `eq(table.orgId, orgId)` in queries.

## Cache

- Use **`invalidate.*`** from `@/lib/cache` only — never `revalidatePath()` directly. No `revalidatePath` outside `src/lib/cache/invalidate.ts` (except test mocks).

## Component-Action Pattern

- Components receive **actions as props**, not imports. Define `FooActions` interfaces; parent wires `<Component actions={{ doThing: myAction }} />`; tests use `actions={{ doThing: vi.fn() }}`.

## Testing

- **Vitest:** `vi.mock`, `vi.fn`, `vi.spyOn`; tests next to source (`Component.test.tsx`); `@testing-library/react`.
- **Auth mock pattern:** `vi.mock("@/lib/auth/clerk", () => ({ requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1", userId: "user-1", clerkUserId: "clerk-1", clerkOrgId: "clerk-org-1", role: "admin", email: "test@example.com" }) }))`
- **API route auth mock:** `vi.mocked(getAuthenticatedUser).mockResolvedValue({ user: { id: "user-1", role: "admin", orgId: "org-1", email: "test@example.com" } as any, error: null })`
- **Drizzle mock:** mock `@/lib/drizzle` with a `db` object exposing `query.*`, `select`, `insert`, `update`, `delete`. Use `vi.hoisted()` for variables referenced inside `vi.mock()` factories.
- **Playwright:** Scoped selectors (`page.locator("nav")`, `getByRole("main")`); `{ exact: true }` when needed.

## Storage

- **Cloudflare R2** for file storage. Use `src/lib/storage/client.ts` — `uploadFile`, `deleteFile`, `getSignedDownloadUrl`, `getPublicUrl`.
- Client-side uploads use presigned PUT URLs from `POST /api/storage/upload-url`.

## Real-time

- **Supabase Realtime** for live updates. Hooks in `src/hooks/use-realtime-*.ts` subscribe to Supabase channels and trigger `router.refresh()` on changes.
- Available hooks: `use-realtime-shifts`, `use-realtime-checkin`, `use-realtime-payments`, `use-realtime-notifications`, `use-realtime-table` (generic).

## File Conventions

All routes are nested under `src/app/(app)/` (the root layout group):

- `src/app/(app)/(auth)/*` — authentication (login, SSO callback)
- `src/app/(app)/(platform)/*` — platform console (org management, requires Clerk session)
- `src/app/(app)/(portal)/admin/*` — camp admin portal (role required, requires profile in org)
- `src/app/(app)/(portal)/member/*` — camp member portal (auth required, requires profile in org)
- `src/app/(app)/(public)/*` — public (no auth)
- `migrations/` — SQL migration files (sequential 001-, 002-, …)

## CMS / Content

- **Storyblok** is the CMS (email templates, Pay Dues page, etc.). **Payload CMS is removed** — do not implement Payload-related issues; close/cancel as superseded by Storyblok.

## Email

- **Resend:** 1:1 triggered, batch personalized, or attachments → `sendEmail()` / `sendBulkEmails()`.
- **Brevo:** Same content to many (campaign) or automated sequences (e.g. onboarding); trigger via `sendBrevoEvent(email, eventName)`. Contact props UPPER_CASE. Current trigger: `member_approved` on approve.

## Tailwind / UI

- Tailwind + DaisyUI. Fields: `<fieldset className="fieldset">`, `<label className="fieldset-legend">`. Use `cn()` / clsx for conditional classes.

## Parity Port Context

- **PlayaOS** is a port of the **waffles-admin** app. Many Linear issues are "Parity" tasks that reference specific waffles-admin PRs and commits.
- **Parity issue format:** "Parity: <description>" with description referencing `PR #NNN, ref <commit-hash>`.
- **Sentry bugs from waffles-admin** should be investigated in PlayaOS — the same bugs likely exist since the codebase was ported. Even issues auto-created by Cursor bot with empty descriptions are real bugs to investigate; the bot simply lacked environment setup.
- **When triaging parity items:** Check the referenced PR description for context, then verify whether the feature/fix already exists in PlayaOS or still needs porting.

---

For per-topic rules (server actions, API, cache, tests, email, schema regen), see **.cursor/rules/*.mdc**.
