# Decision: Mobile stack and project layout

## Context
The repository is a standalone npm application targeting iOS, Android, and a web preview. Version evidence comes from package.json and package-lock.json rather than older README text.

## Decision
Use Expo 57 (~57.0.27), React Native 0.86.3, React 19.2.3, Expo Router, and strict TypeScript with the @/* alias. React Native Paper supplies MD3 UI; Zustand holds shared client state and TanStack React Query handles server state. Biome provides lint/format checks. Native integrations include Expo Calendar, Notifications, SecureStore, Image Picker, Updates, and WebBrowser. Sentry provides monitoring. Native mocks support Vitest in jsdom; Maestro and Detox cover device flows.

Schemas import Zod in application code, although the root manifest does not declare it directly. React Native UI Lib, React Native Maps, and Expo Auth Session remain in dependencies; dependency presence alone is not evidence of an active feature. See the inventory for config roles and source locations.

## Rationale
The source consistently uses Expo routing/native modules and hook-based state. Most historical stack-selection rationale is not documented; portability and shared UI are inferences from implementation, not recorded team discussions.

## Alternatives Considered
Original framework and state-library alternatives are not documented. Do not invent a past comparison with Flutter, Redux, or another stack.

## Outcomes
A working mobile application and test setup exist. PR verification on 2026-10-11 aligned Expo 57 and its modules with the compatibility versions required by `expo install --check`. Validation is recorded in the changelog; installed production versions were not audited here.

## Evidence
- [package.json](../../package.json)
- [package-lock.json](../../package-lock.json)
- [tsconfig.json](../../tsconfig.json)
- [biome.json](../../biome.json)
- [app.json](../../app.json)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: App navigation and appearance](../intent/feature-appearance-and-navigation.md)

- [Knowledge: Project structure](../knowledge/project-structure.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.
