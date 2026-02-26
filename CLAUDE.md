# Agent Instructions — Waffles Admin

Canonical reference: **[CLAUDE.md](./CLAUDE.md)**. Scoped guides: **[.cursor/rules/](./.cursor/rules/)**.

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
| DB types | `pnpm db:types` then `pnpm db:pull` after migrations; apply post-pull fixes (see below) |

**Supabase:** Never push DB to remote — `supabase db push --local` only. Ports: API 54321, Studio 54323, Inbucket 54324.

## Code Style

- **Biome:** 2 spaces, 120 cols, double quotes, semicolons, trailing commas. `@/*` path aliases.
- **TypeScript:** No `any`; prefer `interface` for objects; avoid `!`; use proper null checks.
- **Naming:** PascalCase components, camelCase functions/vars, UPPER_SNAKE for real constants, kebab-case for util files.
- **React:** Default to Server Components; `"use client"` only when needed. Use `className`, not inline styles. Zustand / React Query / React Form as in CLAUDE.

## Error Handling

- **Server actions:** Wrap with `withErrorHandling()`, return `Result<T>`, use `requireAuth()`, `unwrap()` / `unwrapMutation()` for Supabase. Throw `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError` when appropriate.
- **API routes:** Validate all JSON bodies with Zod; no manual `if (!field)`. Use `schema.safeParse` → `apiError()` on failure. `z.discriminatedUnion("action", [...])` for multi-action routes. Webhooks use signature validation, not Zod.
- **Client:** `logError()` from `@/lib/errors/logger` (not Sentry directly).

## Database

- **Supabase client:** Auth, simple CRUD, RLS, real-time.
- **Drizzle** (`db` from `@/lib/drizzle`): Complex joins, lateral joins, aggregations. Bypasses RLS — use only in admin/server with auth checks.
- **Query helpers:** `getProfileById()`, `getProfileByEmail()`, `listProfiles()` from `@/lib/queries`; pass supabase first; use `PROFILE_FIELDS.*`. Explicit FK hints when multiple FKs to same table: `member:members!member_id(name)`.
- **After migrations:** Run `pnpm db:types` then `pnpm db:pull`. After `db:pull` apply: (1) Replace `unknown("search_vector")` with `tsvector("search_vector")`, remove tsvector TODO; (2) `.default(')` → `.default('')`; (3) Keep auth stub, `foreignColumns: [usersInAuth.id]`; (4) Strip `usersInAuth` from relations.ts. Full steps: `.claude/skills/db-regen/SKILL.md`.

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

## CMS / Content

- **Storyblok** is the CMS for email templates, Pay Dues page, and other editable content. **Payload CMS has been removed** — do not implement or reopen issues that assume Payload (e.g. "Move X to Payload Pages", "Manage email copy via Payload"). Close or cancel such issues as superseded by Storyblok.

## CMS / Content

- **Storyblok** is the CMS (email templates, Pay Dues page, etc.). **Payload CMS is removed** — do not implement Payload-related issues; close/cancel as superseded by Storyblok.

## Email

- **Resend:** 1:1 triggered, batch personalized, or attachments → `sendEmail()` / `sendBulkEmails()`.
- **Brevo:** Same content to many (campaign) or automated sequences (e.g. onboarding); trigger via `sendBrevoEvent(email, eventName)`. Contact props UPPER_CASE. Current trigger: `member_approved` on approve.

## Tailwind / UI

- Tailwind + DaisyUI. Fields: `<fieldset className="fieldset">`, `<label className="fieldset-legend">`. Use `cn()` / clsx for conditional classes.

---

For full detail, ADRs, and episodic memory instructions, see **CLAUDE.md**. For per-topic rules (server actions, API, cache, tests, email, schema regen), see **.cursor/rules/*.mdc**.
