# Black Rock City Pickleball Club app

This app preserves the public BRC site and its existing portal/integration foundation from `feeling-mindful/brcpickleballclub-com`. Read root `CLAUDE.md`, `context/intent/feature-camp-websites.md` and ADR-120 first. Original architecture and project-specific rules are retained in `docs/imported-guidance/CLAUDE.md`; root Git/workspace guidance supersedes its standalone/Graphite instructions.

## Commands
- Install from workspace root: `pnpm install`.
- Dev: `pnpm --filter @playa-os/brc-pickleball-club dev` (:3300).
- Build dependencies: `pnpm --filter @playa-os/brc-pickleball-club build:dependencies`.
- Build: `pnpm --filter @playa-os/brc-pickleball-club build`.
- Typecheck: `pnpm --filter @playa-os/brc-pickleball-club typecheck`.
- Lint: `pnpm --filter @playa-os/brc-pickleball-club lint` (existing ESLint configuration).
- This imported app has no unit-test suite yet. Add meaningful tests alongside new portal/integration behavior; do not describe lint/typecheck as functional coverage.

## Boundaries and preservation
- Keep public routes, branding, interest-form pipeline and existing email/donation integrations stable during the repository move. Portal/auth modernization is follow-up work, not implied complete by import.
- Consume supported API/auth/UI packages through `@playaos/*` workspace references; no internal DB or portal-data imports.
- Keep server-only API credentials out of browser bundles. Existing member/admin routes must preserve authenticated identity, tenant binding and role checks.
- `"use server"` files export only async functions; shared form values/types live in sibling modules. Check installed Next.js docs before changing framework behavior.
- Preserve safe JSON-LD escaping, inbound webhook signature verification and explicit downstream failure observability.
- The existing `brcpickleballclub-com` Vercel project retains environments, domains and rollback deployments. Never commit local environment files or send real email as part of a smoke test.
- Load/add app feature intent before building new portal behavior and update root/app Context Mesh after changes.
