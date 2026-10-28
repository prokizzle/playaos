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

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Context Mesh

Load [framework](context/.context-mesh-framework.md), [project intent](context/intent/project-intent.md),
and the matching feature/decision/pattern pages before implementation. [AGENTS.md](AGENTS.md) contains
the mesh update and completion checklist; [source inventory](context/knowledge/project-structure.md)
maps current modules/configuration. Keep feature intent free of technical details, preserve original
[ADRs](docs/adr/README.md), and update the evolution changelog after changes. Existing user/session
authorization persists. This adoption documents the local migration branch, not a deployed cutover.

## Commands

```bash
pnpm run test              # Run all tests (vitest)
pnpm run test:watch    # Run tests in watch mode
pnpm exec vitest run __tests__/lib/utils.test.ts  # Run a single test file
pnpm run ios           # Run on iOS simulator
pnpm run android       # Run on Android emulator
pnpm start             # Start Expo dev server
pnpm run lint          # Lint + format check (Biome)
pnpm run lint:fix      # Auto-fix lint + format issues
pnpm run format        # Format all files
pnpm run db:types      # Regenerate Supabase types (requires waffles-admin-app sibling dir)
pnpm run e2e           # Run all Maestro e2e flows (app must be running, e.g. pnpm run ios)
pnpm run e2e:auth      # Maestro: auth sign-in flow only
pnpm run e2e:member    # Maestro: member shifts (requires member session)
pnpm run e2e:applicant # Maestro: applicant wizard (requires applicant session)
pnpm run e2e:admin     # Maestro: admin applications (requires admin session)
pnpm run e2e:apply-info     # Maestro: apply-info → apply-requirements → sign-in (run after sign-out)
pnpm run e2e:sign-out       # Maestro: sign out from Profile (requires session)
pnpm run e2e:member-dashboard  # Maestro: member dashboard + Edit Profile (requires member session)
pnpm run e2e:applicant-full # Maestro: applicant wizard all steps + submit (requires applicant)
pnpm run e2e:admin-detail  # Maestro: admin application detail (requires admin + ≥1 application)
pnpm run detox:build:ios   # Detox: xcodebuild iOS Debug (needs `ios/` from `pnpm exec expo prebuild --platform ios`)
pnpm run detox:test:ios    # Detox: Jest e2e after build
pnpm run detox:e2e:ios     # Detox: build + test
pnpm run detox:test:ios:smoke          # Detox: `e2e/starter.test.js` only (Debug)
pnpm run detox:test:ios:smoke:release  # starter only (Release; no Metro)
pnpm run detox:test:ios:smoke:release:ci  # Release smoke with --headless --cleanup (CI)
pnpm run detox:test:ios:member-shell   # `e2e/member-shell.test.js` (signed-in simulator)
```

## Database Migrations

**`../wafflecamp` is the canonical source of truth for all database migrations.**

- All schema changes (new tables, columns, RLS policies, functions) must be added as numbered migrations in `../wafflecamp/supabase/migrations/`.
- Never apply schema changes directly in the Supabase dashboard or via ad-hoc SQL — they won't be tracked.
- Apply locally: `cd ../wafflecamp && supabase db push --local`
- After schema changes, regenerate Supabase types: `pnpm run db:types` (requires the admin app as a sibling directory)

**Checkout-path caveat:** Historical commands and `db:types` assume `../wafflecamp`.
The companion checkout in this workspace is `waffles-admin`, and worktree-relative paths differ.
Verify the actual checkout location before using these commands; this documentation does not alter scripts.

## Architecture

**Expo Router app** for **Waffles & House** (the camp's name — "WaffleCamp" is the app/domain name). Role-based routing, Supabase backend, and React Native Paper (MD3) component styling. User-facing strings should say "Waffles & House", not "WaffleCamp". URLs and code identifiers stay as `wafflecamp`.

### Signup flow CRO

When changing sign-in, apply-info, applicant application, or any registration/account-creation flow, follow **signup-flow-cro** principles: minimize required fields, show value before commitment, reduce perceived effort, remove uncertainty. See `../../.agents/skills/signup-flow-cro/SKILL.md` for the full skill (field-level optimization, single vs multi-step, trust/mobile/post-submit, measurement).

### Auth & Routing Flow

`app/_layout.tsx` is the entry point. `AuthGate` listens for Supabase auth state changes and routes users based on their role:
- **No session** → `(auth)/welcome`
- **Role: admin/member** → `(member)/index.tsx` (BottomNavigation with Home, Crew, Plan, Camp scenes)
- **Role: applicant** → `(applicant)/status`
- **Role: unknown** (new user) → `(applicant)/application`

Role resolution: Server-issued JWT `user_role` → trusted per-user cached role → `profiles` table fallback. Metadata never grants roles. See `stores/auth-store.ts`. Admin users are routed to the member view — admin-specific tasks are handled via the web portal.

### Data Layer

- **Supabase client:** `lib/supabase.ts` — direct DB queries via `.from().select()`
- **API client:** `lib/api.ts` — authenticated `fetch` wrapper for configured member API contracts at `apiBaseUrl`
- **Query functions:** `lib/queries/` — reusable Supabase queries (profiles, shifts, dashboard)
- **React Query hooks:** `hooks/` — each hook file wraps queries with `useQuery`/`useMutation` and transforms DB snake_case → camelCase types
- **Zustand stores:** `stores/auth-store.ts` (session, role), `stores/ui-store.ts`

Pattern: screens call hooks → hooks use query functions or `api` client → types in `types/` define both DB shapes and frontend shapes.

**`member_current_year` view:** Legacy profile/directory query helpers use the `member_current_year` Postgres view (joins `profiles` + `member_camp_years` for the current year, computes `is_attending_this_year`). If the view is missing, `isMissingMemberCurrentYearError` detects `PGRST200`/`PGRST205`/`42P01` errors and falls back to querying base tables directly. The view must exist in production — create it via the admin app migration if missing.

**Profile boundary:** Profile reads and topic/email preferences use the member API on this branch. New profile/annual/history saves use one guarded member API PATCH. Versioned offline profile edits capture API host, authenticated subject, verified profile, backend and server-selected year (ADR 0006). Legacy queue entries still use their original query helpers, with replay blocked under PlayaOS. New saves require the API write capability; no separate history sync follows the form save. Follow [the migration decision](context/decisions/009-migration-and-discovery-retirement.md) before changing that boundary.

**Field parity with admin app:** The admin app at `../wafflecamp` is the source of truth for field labels, options, and section structure. When building member-facing forms, reference `src/app/(portal)/member/profile/profile-form.tsx` in the admin app for exact wording and conditional field logic.

### Styling

Uses **React Native Paper** (MD3) for components. Theme is configured in `app/_layout.tsx` via `PaperProvider` with `MD3LightTheme`/`MD3DarkTheme`.

- **Components:** Import from `react-native-paper` directly — `Text`, `Button`, `Card`, `Surface`, `List`, `Searchbar`, `SegmentedButtons`, `Avatar`, `Chip`, `Divider`, `ActivityIndicator`, `Snackbar`, `Dialog`, `IconButton`, `TouchableRipple`, `ProgressBar`, etc.
- **Theming:** Use `useTheme()` from `react-native-paper` for `theme.colors.primary`, `theme.colors.onSurfaceVariant`, etc. (MD3 color tokens).
- **Layout:** For theme-aware stylesheets, prefer `useStyles(createStyles)` from `hooks/use-styles.ts`, where `createStyles(colors)` returns `StyleSheet.create(...)`. This keeps colors in styles without recreating styles on every render.
- **Dark mode:** `useThemeColors()` from `hooks/use-theme-colors.ts` returns semantic colors (`background`, `text`, `textSecondary`, `textTertiary`, `border`, `borderLight`, `card`, etc.) based on system color scheme. Paper theme is synced in `_layout.tsx`.
- **Toast notifications:** Use `useToastStore().showToast(preset, message)`. The global `<Snackbar>` is rendered in `_layout.tsx`.

Note: `react-native-ui-lib` is still in `package.json` but is no longer used in screens. All 40+ screen files import from `react-native-paper`.

### Utilities

**lodash-es** is available for utility functions. Always import individual functions for tree-shaking:
```tsx
import { startCase, debounce, groupBy } from 'lodash-es';
```
Prefer lodash-es over hand-rolling common utilities (string transforms, collection operations, debouncing, etc.).

### Images

All camp/brand images are in `assets/images/camp/`. Use `expo-image`'s `Image` component with `require()`:
```tsx
import { Image } from 'expo-image';
<Image source={require('@/assets/images/camp/building.jpg')} contentFit="cover" />
```

### Testing

- **Detox:** Jest + `detox` against the **native** iOS build (`.detoxrc.js`, `e2e/`). Requires `ios/` (`pnpm exec expo prebuild --platform ios`). `@config-plugins/detox` wires Android Gradle when `android/` exists; iOS needs no extra Pod. Prefer **`ios.sim.release`** in CI for embedded JS (no Metro). Maestro remains the primary YAML E2E driver for flows. GitHub: **Detox iOS smoke** workflow (`workflow_dispatch`) runs prebuild, Release build, and `e2e/starter.test.js` on `macos-15`. Member-shell Detox specs (`detox:test:ios:member-shell`) need a signed-in simulator.
- **Framework:** Vitest with jsdom environment
- **Setup:** `vitest.setup.ts` patches `__DEV__`, Expo globals, env vars, and image requires
- **Mocks:** `__mocks__/` has manual mocks for native modules (expo-image, expo-splash-screen, @sentry/react-native, react-native-paper, etc.). These are aliased in `vitest.config.ts` under `resolve.alias` — new native module mocks must be added there too.
- **Test location:** `__tests__/` mirrors source structure
- **Coverage:** Only `lib/`, `stores/`, `hooks/`, `types/`, `components/ui/`, and `components/error-boundary.tsx`

### OTA Updates

`hooks/use-ota-update.ts` checks for EAS Updates on mount and when the app returns to foreground. When an update is ready, `components/update-screen.tsx` renders a full-screen overlay (matching the splash screen design) with "Restart Now" / "Maybe Later" buttons.

### Environment

Required env vars (set in `.env`):
- `EXPO_PUBLIC_SUPABASE_URL` — Supabase project URL
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — Supabase anonymous key
- `EXPO_PUBLIC_API_BASE_URL` — Admin app API base URL (for authenticated fetch calls)
- `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` — Mapbox public access token, used by the applicant wizard's city autocomplete. Restricted to bundle IDs in Mapbox dashboard.

Optional:
- `EXPO_PUBLIC_ADMIN_BASE_URL` — Admin web URL used by `lib/urls.ts` (defaults to production URL)
- `EXPO_PUBLIC_SENTRY_DSN` — Optional Sentry DSN override

### Gotchas

- **`member_current_year` view must exist in production.** If missing, profile and directory break. The fallback detects `PGRST200`/`PGRST205`/`42P01` but the view should always be created via admin app migration. To verify: query `SELECT * FROM member_current_year LIMIT 1` in Supabase SQL editor.
- **FlatList inside BottomNavigation** needs `style={{ flex: 1 }}`, `nestedScrollEnabled`, and `contentContainerStyle={{ flexGrow: 1 }}` for `onEndReached` to fire.
- **New native module mocks** must be added in two places: `__mocks__/` file AND `vitest.config.ts` `resolve.alias`.

### Push Notifications

- **Notification handlers:** `lib/notifications.ts` — foreground toast, tap deep linking (category → route map), badge clearing
- **Realtime:** `hooks/use-realtime-notifications.ts` — Supabase Realtime broadcast for instant in-app notifications
- **Preferences:** `hooks/use-profile.ts` has `useUpdateNotificationPrefs()` for the `push_notification_prefs` JSONB column

### Supabase Edge Functions

Edge Functions live in the **admin app** (`../wafflecamp/supabase/functions/`):
- `send-expo-notification` — Push via Expo Push API (`profiles.expo_push_token`)
- `apple-auth-webhook` — Apple Sign In server-to-server notifications (consent revoked, account delete)

To deploy: `cd ../wafflecamp && supabase functions deploy <function-name>`

### Monitoring

Sentry is initialized in `lib/sentry.ts`. Use `logger` from `lib/logger.ts` for error reporting. Production diagnostics minimize payloads and retain operation context and pseudonymous identity; screenshots, raw logs and performance traces are disabled.
