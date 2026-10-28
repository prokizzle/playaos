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
   npm install
   ```

2. Start the development server

   ```bash
   npx expo start
   ```

3. Run on iOS simulator

   ```bash
   npm run ios
   ```

## Scripts

| Command | Description |
|---|---|
| `npm start` | Start Expo dev server |
| `npm run ios` | Run on iOS simulator |
| `npm run android` | Run on Android emulator |
| `npm test` | Run tests (Vitest) |
| `npm run test:watch` | Run tests in watch mode |
| `npm run lint` | Lint + format check (Biome) |
| `npm run lint:fix` | Auto-fix lint + format issues |
| `npm run format` | Format all files |
| `npm run db:types` | Regenerate Supabase TypeScript types |
| `npm run e2e` | Run all Maestro e2e flows |
| `npm run e2e:auth` | Maestro: auth sign-in flow |
| `npm run e2e:member` | Maestro: member shifts |
| `npm run e2e:applicant` | Maestro: applicant wizard |
| `npm run e2e:admin` | Maestro: admin applications |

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
