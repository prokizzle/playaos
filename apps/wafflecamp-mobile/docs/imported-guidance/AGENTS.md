# Agent Instructions — WaffleCamp Mobile

Canonical reference: **[CLAUDE.md](./CLAUDE.md)**. Existing behavior, technical choices, and source patterns are documented in **[Context Mesh](context/.context-mesh-framework.md)**.

This mesh describes the local migration branch. It does not claim the native backend cutover or production release is complete.

## Project Overview

React Native / Expo Router app for WaffleCamp members and admins. App name user-facing: **"Waffles & House"**. Code/URLs: `wafflecamp`.

Tech: Expo 57 / React Native 0.86.3, Expo Router, React Native Paper (MD3), Supabase, React Query, Zustand, selected offline camp operations

## Commands

```bash
npm start             # Expo dev server
npm run web           # Web preview
npm run ios           # iOS simulator
npm run android       # Android emulator
npm test              # Vitest tests
npm run test:watch
npm run lint          # Biome lint + format check
npm run lint:fix      # Auto-fix
npm run format        # Format all files
npm run db:types      # Regenerate Supabase types (requires ../waffles-admin-app sibling dir)

# Maestro E2E (app must be running)
npm run e2e           # All flows
npm run e2e:auth      # Auth sign-in
npm run e2e:member    # Member shifts (requires member session)
npm run e2e:applicant # Applicant wizard (requires applicant session)
npm run e2e:admin     # Admin applications (requires admin session)
npm run e2e:apply-info        # apply-info -> requirements -> sign-in (after sign-out)
npm run e2e:sign-out          # Sign out flow (requires session)
npm run e2e:member-dashboard  # Member dashboard + Edit Profile (requires member session)
npm run e2e:member-shell-tabs # Member shell deep links + tab testIDs (requires member session)
npm run e2e:applicant-full    # Full applicant wizard + submit (requires applicant)
npm run e2e:admin-detail      # Admin application detail (requires admin + >=1 application)
npm run e2e:member-documents        # Member documents flow
npm run e2e:member-document-signing # Member document signing flow

# Detox (iOS simulator; requires `ios/` from `npx expo prebuild --platform ios`)
npm run detox:build:ios   # xcodebuild Debug → ios/build/...
npm run detox:test:ios    # Jest e2e (run after build)
npm run detox:e2e:ios     # build + test
npm run detox:test:ios:smoke          # only `e2e/starter.test.js` (Debug)
npm run detox:test:ios:smoke:release  # starter only (Release; good for CI)
npm run detox:test:ios:smoke:release:ci  # same + --headless --cleanup (used by GitHub Actions)
npm run detox:test:ios:member-shell   # deep links + tabs; needs signed-in simulator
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

**Role resolution:** JWT `app_metadata.role` → cached role → `profiles` table fallback. See `stores/auth-store.ts`.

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

- **Source of truth for all migrations:** `../waffles-admin-app/supabase/migrations/`
- **NEVER** apply schema changes directly in the Supabase dashboard
- Apply locally: `cd ../waffles-admin-app && supabase db push --local`
- After schema changes: `npm run db:types` to regenerate TypeScript types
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

- Admin app at `../waffles-admin-app` is source of truth for field labels and options
- Reference `src/app/(portal)/member/profile/profile-form.tsx` in admin app for exact wording
- When adding/changing form fields, verify labels match the admin app

## Signup Flow CRO

When changing sign-in, apply-info, or registration flows: minimize required fields, show value before commitment, reduce perceived effort. See `docs/skills/signup-flow-cro.md`.

## Code Style

- **Biome:** 2 spaces, 100 cols, single quotes, semicolons, trailing commas
- **TypeScript:** No `any`; prefer `interface` for objects; proper null checks
- **Naming:** PascalCase components, camelCase functions/vars, kebab-case util files

## Testing

- **Vitest** for unit tests (`npm test`)
- **Maestro** for E2E flows — YAML flows in `e2e/` directory
- Maestro requires the Expo dev server running: `npm start` first, then `npm run e2e`

## PR Guidelines

- Title format: `[mobile] Brief description`
- Run `npm run lint` and `npm test` before committing
- For schema-changing PRs: verify `db:types` output is committed


## Setup and Verification

- Install locked dependencies: `npm ci` (CI uses Node 22; package engine floor is Node 20.19.4).
- Develop: `npm start`; native dev builds: `npm run ios` / `npm run android`.
- Unit tests: `npm test`; CI coverage gate: `npx vitest run --coverage`.
- Typecheck: `npx tsc --noEmit`.
- Lint/format check: `npm run lint`.
- Local JS/Hermes bundle verification: `npx expo export --platform ios` when JS changes warrant it.
- Native build: `eas build --profile preview --platform ios` for an explicitly authorized preview;
  local native compilation uses the platform scripts. There is no `npm run build` script.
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

Main pushes can publish a production OTA or trigger production native builds. The existing workflows
have no documentation-only OTA exemption. A local commit or green unit suite does not authorize or
prove native/backend cutover. Consolidate migration review where practical; preserve the independent
legacy client backend until compatibility and adoption are verified.
