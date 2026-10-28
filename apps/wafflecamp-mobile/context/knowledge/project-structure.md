# Knowledge: Existing project structure and configuration

## Snapshot
Recorded from the tracked files and current manifest at Context Mesh adoption on 2026-10-09. Counts are a navigation snapshot, not a release manifest. Local build output, dependency directories and environment secret files are not inventoried. This inventory describes the standalone source at adoption. The app now belongs to the root pnpm workspace; [workspace import](../decisions/016-workspace-import.md) owns current installation, CI and release paths.

## Directory map
| Directory | Tracked files at adoption | Responsibility |
|---|---:|---|
| `app/` | 41 | File-based auth, applicant and member routes; no current admin route group. |
| `components/` | 83 | Shared form, member, onboarding, feedback and checkout components. |
| `hooks/` | 38 | Queries, mutations, session/lifecycle hooks and feature coordination. |
| `lib/` | 75 | API/auth clients, legacy queries, services, state machines, storage and utilities. |
| `stores/` | 5 | Shared auth, UI, dues and toast state. |
| `types/` | 15 | App-facing domain models and generated database types. |
| `constants/` | 4 | Theme/transport options and shell automation identifiers. |
| `assets/` | 61 | Images and fonts. |
| `__tests__/` | 128 | Unit/component tests mirroring source domains. |
| `__mocks__/` | 20 | Native/service adapters for the JS test environment. |
| `maestro/` | 13 | Device-flow definitions; inspect the current files before selecting a script. |
| `e2e/` | 3 | Detox/Jest scenarios and configuration. |
| `scripts/` | 5 | Development and automation helpers. |
| `docs/` | 72 | Historical ADRs/specs/plans, store guidance and migration ledger. |
| `supabase/` | 2 | Local configuration/generated artifacts; remote schema ownership remains the companion backend. |
| `patches/` | 2 | Patch-package patches applied on installation. |
| `fastlane/` | 34 | Store metadata and release tooling. |
| `.github/` | 37 | CI, dependency maintenance, OTA, native build and simulator workflows. |

New `context/` contains intent, decisions, knowledge, an empty agents placeholder, and evolution history. Generated native trees/build output may exist locally; app.json/eas.json and tracked source remain the documented configuration.

## Configuration map
| File | Role |
|---|---|
| [package.json](../../package.json) | npm scripts, dependency versions, native package exclusions and Node engine floor. |
| [package-lock.json](../../package-lock.json) | Locked dependency graph; npm ci is used by CI. |
| [app.json](../../app.json) | App identity, linking, permissions, Expo plugins, typed routes, React Compiler and runtime fingerprint policy. |
| [eas.json](../../eas.json) | Development, simulator, preview and production build/submission profiles and update channels. |
| [tsconfig.json](../../tsconfig.json) | Expo base, strict checking, @/* path alias and test/config inclusion. |
| [biome.json](../../biome.json) | Two spaces, single quotes, semicolons, trailing commas, 100 columns and lint scope. |
| [babel.config.js](../../babel.config.js) | Babel transforms used by the native bundle. |
| [metro.config.js](../../metro.config.js) | Metro bundler configuration and monitoring integration. |
| [vitest.config.ts](../../vitest.config.ts) | jsdom, native aliases/mocks, source coverage scope and thresholds. |
| [vitest.setup.ts](../../vitest.setup.ts) | Shared test-environment setup. |
| [.detoxrc.js](../../.detoxrc.js) | Simulator build/test configurations. |
| [e2e/jest.config.js](../../e2e/jest.config.js) | Native Detox Jest runner settings. |
| [Gemfile](../../Gemfile) | Ruby tooling for native/store workflows. |
| [eas-build-pre-install.sh](../../eas-build-pre-install.sh) | EAS pre-install preparation. |

## Technology evidence
These are declared ranges or exact pins, not assertions about the latest releases. The source npm lock is recorded by import provenance; the root pnpm lock now owns resolved versions.

| Dependency | Manifest version |
|---|---|
| `expo` | `~57.0.27` |
| `react-native` | `0.86.3` |
| `react` | `19.2.3` |
| `expo-router` | `~57.0.25` |
| `react-native-paper` | `^5.15.3` |
| `@supabase/supabase-js` | `^2.116.0` |
| `@tanstack/react-query` | `^5.102.8` |
| `zustand` | `^5.0.15` |
| `react-native-mmkv` | `4.3.2` |
| `@sentry/react-native` | `8.26.0` |
| `typescript` | `~7.0.2` |
| `@biomejs/biome` | `^2.5.13` |
| `vitest` | `^5.0.1` |

Application step schemas import Zod, and the workspace manifest explicitly declares the source-installed Zod3 dependency. Package presence does not establish a live feature: RNUI and map dependencies remain while city-wide discovery is retired on this branch.

## Data and ownership map
| Surface | Current implementation |
|---|---|
| Session, identity and role | Legacy Supabase runtime through auth-store, auth hooks and AuthGate. |
| Standalone new auth client | PlayaOS public OAuth foundation; not connected to runtime sign-in. |
| Profile reads and communication preferences | Member API reads/PATCHes. |
| Profile/annual/history writes | New saves: guarded API PATCH plus bound versioned replay. Original queued entries retain legacy helpers and are blocked under PlayaOS. |
| Applications, payments, documents, shelter, bikes | Member API contracts; full canonical parity varies. |
| Directory lists/details and shift reads | Member API reads; account/host-scoped directory keys and identity-scoped shift keys. |
| Inbox | API rows/count share one scoped query; selective receipts require verified read context. |
| Dashboard, packing | Legacy direct queries remain. |
| Remote schema and member service contracts | Companion backend owns migrations; this repository is a consumer. |
| Offline queue | Existing legacy IDs and captured years; replay safety implemented, backend/account reconciliation incomplete. |

## Evidence cautions
- Pre-adoption README text mentioned Expo 55 and an admin route group; adoption corrects those entries to match the manifest and routes.
- Scripts naming admin Maestro flows remain, but no in-app admin console is inferred from a script name.
- The workspace DB-type script reads only the local legacy schema in `../wafflecamp`; historical standalone checkout assumptions no longer own the command. Never push a remote migration or reset an existing stack during import verification.
- Supabase-Edge-Function wording in older comments does not mean every API route is an Edge Function; the configured API host resolves to the member adapter.
- Main delivery workflows have no docs-only exemption. A future merge of documentation may publish an OTA even though this adoption does not publish anything.

## Related
- [Decision: Mobile stack](../decisions/001-tech-stack.md)
- [Decision: Runtime authentication/data boundary](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Verification/release](../decisions/008-verification-and-release.md)
- [Decision: Migration boundary](../decisions/009-migration-and-discovery-retirement.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Filesystem/configuration inventory; no secrets or deployed state inferred.

Visible camp dates now use the member API with server year selection; retained dashboard date queries remain legacy until aggregate adoption.
