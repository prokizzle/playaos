# Workspace operating note

This is the maintained `@playa-os/wafflecamp-mobile` app in the PlayaOS workspace. Read root `CLAUDE.md`, [ADR-127](../../docs/decisions/127-wafflecamp-mobile-workspace.md) and this app’s existing Context Mesh before changes. The source guide below retains domain guidance; this note supersedes its standalone installation/release assumptions.

- Install from the workspace root: `pnpm install --frozen-lockfile`.
- Run app scripts here, or use `pnpm --filter @playa-os/wafflecamp-mobile run <script>` from the root.
- `typecheck`, `test --coverage --maxWorkers=2`, `lint`, `check:expo` and `build` are the verification entry points. Build exports iOS, Android and web with two workers; it does not sign or publish native binaries.
- Root CI owns validation. Mobile release and Detox workflows are manual, run from this app, and require separately configured repository credentials before release.
- Preserve Expo project/store IDs, scheme, EAS profiles/channels, maintenance flags and fingerprint policy. No native/backend cutover or release is authorized by source import.
- Preserve the source’s member API migration, offline queues, native OAuth scaffolding, maintenance website handoff and retired Burn discovery. Do not restore removed sync helpers or enable inactive native auth. Read `docs/migrations/playaos-mobile.md` for the actual remaining gates.
- Public `@playaos/*` contracts are the shared boundary; do not import internal DB/domain/auth packages. Native React follows Expo’s SDK pin, independently of web React.
- `db:types` reads the local legacy `../wafflecamp` schema only. Never push remote migrations or reset an existing stack during import verification. Root production freeze controls remain unchanged.
- Use `playa-validate` for serialized heavy checks on the dev laptop and keep workers at two. Original standalone guidance is archived under `docs/imported-guidance/`.

- [Client security boundaries](context/decisions/017-client-security-boundaries.md) governs legacy PKCE/S256, trusted roles, minimized diagnostics and Android backup exclusion. The separate canonical native auth client remains inactive.


---

# Agent Instructions — WaffleCamp Mobile

Canonical reference: **[CLAUDE.md](./CLAUDE.md)**. Existing behavior, technical choices, and source patterns are documented in **[Context Mesh](context/.context-mesh-framework.md)**.

This mesh describes the local migration branch. It does not claim the native backend cutover or production release is complete.

## Project Overview

React Native / Expo Router app for WaffleCamp members and admins. App name user-facing: **"Waffles & House"**. Code/URLs: `wafflecamp`.

Tech: Expo 57 / React Native 0.86.3, Expo Router, React Native Paper (MD3), Supabase, React Query, Zustand, selected offline camp operations

## Commands

```bash
pnpm start             # Expo dev server
pnpm run web           # Web preview
pnpm run ios           # iOS simulator
pnpm run android       # Android emulator
pnpm run test              # Vitest tests
pnpm run test:watch
pnpm run lint          # Biome lint + format check
pnpm run lint:fix      # Auto-fix
pnpm run format        # Format all files
pnpm run db:types      # Regenerate Supabase types (requires ../wafflecamp sibling dir)

# Maestro E2E (app must be running)
pnpm run e2e           # All flows
pnpm run e2e:auth      # Auth sign-in
pnpm run e2e:member    # Member shifts (requires member session)
pnpm run e2e:applicant # Applicant wizard (requires applicant session)
pnpm run e2e:admin     # Admin applications (requires admin session)
pnpm run e2e:apply-info        # apply-info -> requirements -> sign-in (after sign-out)
pnpm run e2e:sign-out          # Sign out flow (requires session)
pnpm run e2e:member-dashboard  # Member dashboard + Edit Profile (requires member session)
pnpm run e2e:member-shell-tabs # Member shell deep links + tab testIDs (requires member session)
pnpm run e2e:applicant-full    # Full applicant wizard + submit (requires applicant)
pnpm run e2e:admin-detail      # Admin application detail (requires admin + >=1 application)
pnpm run e2e:member-documents        # Member documents flow
pnpm run e2e:member-document-signing # Member document signing flow

# Detox (iOS simulator; requires `ios/` from `pnpm exec expo prebuild --platform ios`)
pnpm run detox:build:ios   # xcodebuild Debug → ios/build/...
pnpm run detox:test:ios    # Jest e2e (run after build)
pnpm run detox:e2e:ios     # build + test
pnpm run detox:test:ios:smoke          # only `e2e/starter.test.js` (Debug)
pnpm run detox:test:ios:smoke:release  # starter only (Release; good for CI)
pnpm run detox:test:ios:smoke:release:ci  # same + --headless --cleanup (used by GitHub Actions)
pnpm run detox:test:ios:member-shell   # deep links + tabs; needs signed-in simulator
# GitHub: Actions → Detox iOS smoke (workflow_dispatch): prebuild, Release build, starter test
```

## Auth & Routing

Entry: `app/_layout.tsx` → `AuthGate` → routes by role:

| Role | Route |
|------|-------|
| No session | `(auth)/welcome` |
| admin / member | `(member)/index.tsx` — BottomNavigation: Home, Crew, Plan, Camp |
| applicant | `(applicant)/status` |
| unknown (new user) | `(applicant)/application` |

**Role resolution:** Server-issued JWT `user_role` → trusted per-user cached role → `profiles` table fallback. Metadata never grants roles. See `stores/auth-store.ts`.

## Data Layer

```text
screens → hooks → query functions / api client → types/
```

| Module | Purpose |
|--------|---------|
| `lib/supabase.ts` | Direct Supabase DB queries |
| `lib/api.ts` | Authenticated fetch wrapper for configured member API contracts |
| `lib/queries/` | Reusable Supabase query functions |
| `hooks/` | React Query hooks; transform DB snake_case → camelCase |
| `stores/` | Zustand stores: `auth-store`, `ui-store` |

## Database

- **Source of truth for all migrations:** `../wafflecamp/supabase/migrations/`
- **NEVER** apply schema changes directly in the Supabase dashboard
- Apply locally: `cd ../wafflecamp && supabase db push --local`
- After schema changes: `pnpm run db:types` to regenerate TypeScript types
- `member_current_year` view: used by legacy profile/directory query helpers. Live profile reads use the member API on this branch. If the legacy view is missing, `isMissingMemberCurrentYearError` detects it and falls back to base tables.
- Current profile reads, preferences, available/assigned shifts, directory lists/details, inbox rows/count/receipts, visible camp dates, and new profile/annual/history saves use the member API. New offline profile edits use `profile-api-v1`, bound to API host, authenticated subject, verified profile, backend and captured server year. Require `profileWriteVersion: 1`; never invent metadata for older hosts. Legacy queue entries retain their helpers/IDs/years and stop under PlayaOS. The form no longer performs a separate history sync. See ADR 0006 and the migration ledger before changing these boundaries.

Packing and dues preparation/tier saves, directory filter metadata, and shelter removal now use
member APIs (ADR 0016). New offline packing status uses `packing-api-v1` bound to account, host,
verified profile/backend, and server year; stale or incompatible targets remain pending. Packing
cache snapshots must stay JSON-serializable; derive the UI Map with `select`. Canonical dues GET
requires an explicit legacy website handoff; never turn missing data into a default checkout.

**Checkout-path caveat:** Existing DB-type scripts and historical instructions assume a sibling
named `waffles-admin-app`; this workspace uses `waffles-admin`. Worktree-relative paths differ too.
Verify the companion checkout before running those commands; adoption does not change the scripts.

## Styling (React Native Paper MD3)

```typescript
import { Text, Button, Card, Surface } from 'react-native-paper'
const theme = useTheme()  // theme.colors.primary, theme.colors.onSurfaceVariant (MD3 tokens)
StyleSheet.create()       // for screen layouts
```

Always use MD3 tokens from `useTheme()` — never hardcode colors.

## Field Parity

- Admin app at `../wafflecamp` is source of truth for field labels and options
- Reference `src/app/(portal)/member/profile/profile-form.tsx` in admin app for exact wording
- When adding/changing form fields, verify labels match the admin app

## Signup Flow CRO

When changing sign-in, apply-info, or registration flows: minimize required fields, show value before commitment, reduce perceived effort. See `../../.agents/skills/signup-flow-cro/SKILL.md`.

## Code Style

- **Biome:** 2 spaces, 100 cols, single quotes, semicolons, trailing commas
- **TypeScript:** No `any`; prefer `interface` for objects; proper null checks
- **Naming:** PascalCase components, camelCase functions/vars, kebab-case util files

## Testing

- **Vitest** for unit tests (`pnpm run test`)
- **Maestro** for E2E flows — YAML flows in `e2e/` directory
- Maestro requires the Expo dev server running: `pnpm start` first, then `pnpm run e2e`

## PR Guidelines

- Title format: `[mobile] Brief description`
- Run `pnpm run lint` and `pnpm run test` before committing
- For schema-changing PRs: verify `db:types` output is committed


## Setup and Verification

- Install locked dependencies: `pnpm install --frozen-lockfile` (CI uses Node 22; package engine floor is Node 20.19.4).
- Develop: `pnpm start`; native dev builds: `pnpm run ios` / `pnpm run android`.
- Unit tests: `pnpm run test`; CI coverage gate: `pnpm exec vitest run --coverage`.
- Typecheck: `pnpm exec tsc --noEmit`.
- Lint/format check: `pnpm run lint`.
- Local JS/Hermes bundle verification: `pnpm exec expo export --platform ios` when JS changes warrant it.
- Native build: `eas build --profile preview --platform ios` for an explicitly authorized preview;
  local native compilation uses the platform scripts. The workspace `build` script exports all platforms without signing or publishing.
- JS export is not a device test, native binary validation, provider verification, or deployment.
- Do not lower coverage thresholds: statements 93%, lines 95%, branches 90%, functions 90%.
- Inspect current Maestro/Detox files before selecting a flow; retained admin script names do not
  establish a current in-app admin console.

## Context Files to Load

Before implementation, load and name the relevant context in the plan:

- [Framework](context/.context-mesh-framework.md) and [Project Intent](context/intent/project-intent.md), always.
- Matching `context/intent/feature-*.md`: user behavior and value.
- Relevant `context/decisions/*.md`: technical choices and original ADR links.
- Relevant `context/knowledge/patterns/*.md`: source examples and conventions.
- [Project structure](context/knowledge/project-structure.md) when locating modules/configuration.
- Relevant `context/knowledge/anti-patterns/*.md` when changing the documented boundary.
- [Migration ledger](docs/migrations/playaos-mobile.md) when changing authentication, backend access,
  offline identifiers, discovery retirement, or native release behavior.

## Project Structure

```text
app/                 auth, applicant and member routes (no current admin route group)
components/          shared forms, onboarding, member UI, checkout and feedback
hooks/               queries, mutations, auth and native lifecycle coordination
lib/                 API/auth clients, legacy queries, services, storage and state machines
stores/              auth, dues, UI and toast state
types/, constants/   domain models, generated DB types and options
__tests__/, __mocks__/ unit/component tests and native mocks
maestro/, e2e/       device-flow and Detox/Jest tooling
assets/              images and fonts
scripts/, patches/   helpers and install patches
supabase/            local config/artifacts; companion backend owns remote migrations
fastlane/, .github/  store metadata and automation
context/             framework, intent, decisions, knowledge, agents and evolution
```

## Context Mesh Rules

### Always

- Load context before implementation; follow documented decisions and patterns.
- Use Plan → Approve → Execute for non-trivial work. Existing user/session authorization persists.
- Keep features limited to What/Why and functional criteria. Put technical choices in decisions;
  put code examples and usage in patterns.
- Label inferred historical rationale and undocumented alternatives; never invent a prior debate.
- Link feature ↔ decision and feature/decision ↔ pattern in both directions.
- Preserve original `docs/adr/` records; significant new architecture follows that ADR process and
  gets a context decision entry.
- Distinguish local branch implementation, verified tests, deployed services and real device behavior.

### Never

- Ignore documented decisions or silently supersede them.
- Apply documented anti-patterns or rewrite a legacy identifier/year as a canonical one by guessing.
- Leave context stale after a behavior or approach change.
- Treat dependency names, old plans or retained script names as proof of a live feature.
- Resume paused migration work just because a documentation task says to continue.

### After Any Changes

- Update affected feature intent when user behavior changed; otherwise record why it is unchanged.
- Update decision outcomes if the approach changed; add/supersede an ADR for significant changes.
- Update existing patterns/anti-patterns or add them when there is reusable verified learning.
- Significant discoveries may be recorded in `context/knowledge/learning-*.md`, linked from the
  affected decision and changelog; do not create speculative learning pages.
- Update `context/evolution/changelog.md` and verify reciprocal links before committing.

## Definition of Done

- [ ] Relevant framework/project/feature/decision/pattern context loaded.
- [ ] Significant decision recorded before implementation and scope authorized.
- [ ] Documented decisions respected; code follows applicable patterns.
- [ ] Appropriate tests, type checks, lint and affected bundle/native checks pass.
- [ ] Documentation-only changes have source evidence, valid links and separation checked.
- [ ] Context and decision outcomes match reality; changelog updated.
- [ ] Verification and deployment limits reported accurately.

## Release Boundary

The standalone source used automatic main-push publishing. In this workspace, mobile release workflows require manual dispatch. The existing workflows
have no documentation-only OTA exemption. A local commit or green unit suite does not authorize or
prove native/backend cutover. Consolidate migration review where practical; preserve the independent
legacy client backend until compatibility and adoption are verified.
