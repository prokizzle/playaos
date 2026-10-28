# Waffles mobile in the PlayaOS workspace

Run app scripts from this directory, or from the root with `pnpm --filter @playa-os/wafflecamp-mobile run <script>`. Install using the root frozen pnpm lockfile. `typecheck`, `test --coverage --maxWorkers=2`, `lint`, `check:expo` and `build` validate the app. Build exports all platforms without publishing.

The import preserves source 9f1da349d8ee704a5478eb39e9bd98139c491d97, including the existing API migration and maintenance website handoff. Native OAuth activation, backend cutover and native/device acceptance remain separate; this move does not publish an update. See `source-import.json` for file/history provenance and dependency adaptations.

Expo/store identifiers, channels, profiles and fingerprint policy stay with the existing project. Repository/path/lockfile changes can change fingerprints: verify native builds and devices before publishing, and retain compatibility protection for installed binaries. Release/Detox workflows at the repository root require manual dispatch; configure EXPO_TOKEN there separately. EAS reads archive ignore rules from the Git root.

Review hardening uses trusted role sources, legacy Google PKCE/S256, minimized diagnostic payloads and Android backup exclusion. See [client security boundaries](context/decisions/017-client-security-boundaries.md).

See [ADR-127](../../docs/decisions/127-wafflecamp-mobile-workspace.md), [app intent](context/intent/project-intent.md) and the current source guidance below.

---

# WaffleCamp Mobile

Mobile app for **Waffles & House** — built with [Expo](https://expo.dev), React Native, and Supabase.

## Tech Stack

- **Framework:** Expo (SDK 57, New Architecture)
- **Routing:** Expo Router (file-based, typed routes)
- **Styling:** React Native Paper (MD3)
- **Backend:** Legacy Supabase auth/database/realtime plus authenticated member API contracts (migration in progress)
- **State:** Zustand + TanStack React Query
- **Push Notifications:** Expo Notifications
- **Monitoring:** Sentry
- **Testing:** Vitest (unit) + Maestro (e2e)
- **Linting:** Biome

## Getting Started

1. Install dependencies

   ```bash
   pnpm install --frozen-lockfile
   ```

2. Start the development server

   ```bash
   pnpm exec expo start
   ```

3. Run on iOS simulator

   ```bash
   pnpm run ios
   ```

## Scripts

| Command | Description |
|---|---|
| `pnpm start` | Start Expo dev server |
| `pnpm run ios` | Run on iOS simulator |
| `pnpm run android` | Run on Android emulator |
| `pnpm run test` | Run tests (Vitest) |
| `pnpm run test:watch` | Run tests in watch mode |
| `pnpm run lint` | Lint + format check (Biome) |
| `pnpm run lint:fix` | Auto-fix lint + format issues |
| `pnpm run format` | Format all files |
| `pnpm run db:types` | Regenerate Supabase TypeScript types |
| `pnpm run e2e` | Run all Maestro e2e flows |
| `pnpm run e2e:auth` | Maestro: auth sign-in flow |
| `pnpm run e2e:member` | Maestro: member shifts |
| `pnpm run e2e:applicant` | Maestro: applicant wizard |
| `pnpm run e2e:admin` | Maestro: admin applications |

## Project Structure

```
app/              # File-based routes (Expo Router)
  (auth)/         # Auth screens (sign-in, OTP, apply)
  (member)/       # Member screens (dashboard, shifts, directory)
  (applicant)/    # Application wizard and status
components/       # Shared forms, member UI, onboarding and feedback
hooks/            # Queries, mutations, auth and lifecycle hooks
lib/              # Utilities, API clients, queries
  queries/        # Reusable Supabase query functions
stores/           # Zustand state stores
types/            # TypeScript types
assets/           # Images, fonts
maestro/          # Maestro e2e flow definitions
__mocks__/        # Test mocks for native modules
__tests__/        # Test files (mirrors source structure)
```


## Context Mesh

The [project intent](context/intent/project-intent.md) indexes current user-facing features.
[Technical decisions](context/decisions/001-tech-stack.md) and
[source patterns](context/knowledge/patterns/query-options-and-invalidation.md) are separate from
feature descriptions. Start with the [framework](context/.context-mesh-framework.md) and
[source/configuration inventory](context/knowledge/project-structure.md).

This documentation records the local migration branch. The [migration ledger](docs/migrations/playaos-mobile.md)
distinguishes implemented code from native/backend activation and release acceptance. Existing
[ADRs](docs/adr/README.md) remain authoritative historical records.
