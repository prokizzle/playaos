# Wafflecamp app

This is the maintained Wafflecamp website and member/admin experience, imported from `feeling-mindful/waffles-admin`. Read root `CLAUDE.md`, root `context/intent/feature-camp-websites.md` and ADR-120 before changing shared contracts. App-specific context lives in `context/`; original guidance is retained as historical reference under `docs/imported-guidance/`.

## Commands
- Install dependencies from the workspace root: `pnpm install`.
- Dev: `pnpm --filter @playa-os/wafflecamp dev` (:3200).
- Build dependencies: `pnpm --filter @playa-os/wafflecamp build:dependencies`.
- Build: `pnpm --filter @playa-os/wafflecamp build`.
- Typecheck: `pnpm --filter @playa-os/wafflecamp typecheck`.
- Tests: `pnpm --filter @playa-os/wafflecamp test`; run from this app's working directory so its `@/` alias and source guards resolve here.
- Lint: `pnpm --filter @playa-os/wafflecamp run lint`.

The old `.local-dev` container files are historical standalone tooling; `dev:docker` is not supported in this workspace. Use the filtered dev command above.

## Boundaries and preservation
- Keep Wafflecamp branding, `/admin`, `/member`, payment links, documents and existing callback behavior stable.
- Production uses `PLAYAOS_BACKEND=playaos`; member requests use the member-bound API facade in `src/lib/playaos`. System credentials are only for explicit cron/webhook paths and are guarded by tests.
- Shared dependencies use published-scope `@playaos/*` workspace packages. Do not import `@playa-os/db`, portal-data or other internal domain packages into this app.
- Legacy Supabase code/migrations are retained for existing freeze guards and historical reference, not permission to reactivate the old database. Never push this app's Supabase migrations to a remote project.
- The existing `waffles-admin` Vercel project owns domains, secrets and production deployment history. Repository consolidation does not authorize copying secrets into Git or activating retired schedules/email/payment jobs.
- Use this app's `invalidate.*`, error wrappers and action-prop patterns. Root formatting/namespace rules apply to new code.
- Update relevant app intent/decisions and root camp-site context when behavior or a shared contract changes. The old cross-repository parity backlog workflow is superseded by a single PlayaOS issue/PR.
