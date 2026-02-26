# Contributing to Waffles Admin

Welcome! This guide helps new contributors (human and AI) get started quickly.

## Getting Started

1. Read **[CLAUDE.md](./CLAUDE.md)** — the authoritative source for patterns, conventions, and project-specific rules
2. Browse **[.cursor/rules/](/.cursor/rules/)** — detailed pattern guides for specific areas:
   - `server-actions.mdc` — `withErrorHandling()`, `Result<T>`, `requireAuth()`
   - `cache-and-queries.mdc` — `invalidate.*`, query helpers, `PROFILE_FIELDS`
   - `component-actions.mdc` — action prop pattern for testability
   - `api-routes.mdc` — Zod validation for JSON bodies
   - `vitest-testing.mdc` — unit test patterns (`vi.mock`, `vi.fn`)
   - `e2e-playwright.mdc` — E2E test patterns (magic link auth, scoping)
   - `file-conventions.mdc` — directory structure and naming
   - `resend-email.mdc` — email templates and sending patterns
   - `database-schema-regen.mdc` — Supabase types, Drizzle schema, tsvector fixes after migrations
3. Set up your environment:
   ```bash
   pnpm install
   supabase start
   supabase db reset
   pnpm dev
   ```

## Branch and PR Expectations

- **Feature branches**: Create a branch off `main` for each feature or fix
- **Naming**: `feature/<description>`, `fix/<description>`, `docs/<description>`
- **Pull requests**: All changes go through PRs with a summary and test plan
- **Commits**: Use [Conventional Commits](https://www.conventionalcommits.org/) format:
  - `feat(scope): description` — new features
  - `fix(scope): description` — bug fixes
  - `docs: description` — documentation only
  - `chore: description` — maintenance tasks
- **Lint**: Run `npx biome check src/` before committing — CI blocks on lint errors
- **Tests**: Run `pnpm test` for unit tests. Add tests for new server actions and API routes
- **Build**: Run `pnpm run build` to catch TypeScript errors before pushing

## Definition of Done

A task is "done" when **all applicable items** are checked:

### Code Quality
- [ ] Acceptance criteria are met
- [ ] `pnpm run build` passes (no TypeScript errors)
- [ ] `npx biome check src/` passes (no lint errors)
- [ ] No known regressions introduced

### Testing
- [ ] Unit tests added/updated for new server actions and API routes
- [ ] `pnpm test` passes (no regressions)
- [ ] E2E tests added/updated for new user-facing flows (when applicable)

### Patterns
- [ ] Server actions use `withErrorHandling()` wrapper and return `Result<T>`
- [ ] Auth checks use `requireAuth()`, not manual session lookups
- [ ] Cache invalidation uses `invalidate.*` from `@/lib/cache`
- [ ] Components receive actions via props (component-action pattern)
- [ ] Supabase queries use `unwrap()` / `unwrapMutation()`

### Documentation (when applicable)
- [ ] New patterns or conventions documented in CLAUDE.md
- [ ] New ADRs added to `docs/decisions/` for architectural choices
- [ ] Runbook updated in `docs/runbook.md` for new failure modes

### For database migrations
- [ ] Migration file follows sequential numbering (00NNN_)
- [ ] Destructive changes (DROP COLUMN, etc.) noted in PR description
- [ ] RLS policies added/updated for new tables

## Key Architectural Decisions

See [docs/decisions/](./docs/decisions/) for detailed ADRs:

- **[ADR-001](./docs/decisions/001-result-type-error-handling.md)**: Result type + withErrorHandling for server actions
- **[ADR-002](./docs/decisions/002-supabase-rls-auth.md)**: Supabase RLS + JWT claims for authorization
- **[ADR-003](./docs/decisions/003-migration-rollback-strategy.md)**: Migration rollback strategy and reversibility

## Where to Ask Questions

- Check CLAUDE.md first — most common patterns are documented
- For Supabase-specific patterns, check the migration files in `supabase/migrations/`
- For email patterns, check `.cursor/rules/resend-email.mdc`
