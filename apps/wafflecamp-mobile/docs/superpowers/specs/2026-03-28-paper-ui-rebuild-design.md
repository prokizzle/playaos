# WaffleCamp Mobile — UI Rebuild with React Native Paper

**Date:** 2026-03-28
**Status:** Approved
**Scope:** Member + applicant + auth views only. Admin views untouched.

## Problem

The current UI built on react-native-ui-lib (RNUI) with custom Waffle* wrappers looks like a webpage inside an app. Navigation chrome doesn't match screen backgrounds, dark mode is broken at the framework level, and every incremental fix has been insufficient. The design system is fragmented across RNUI's imperative Colors/Typography APIs, a custom `useThemeColors` hook, React Navigation's theme layer, and 13 wrapper components that add complexity without improving visual quality.

## Solution

Replace the entire UI layer with stock React Native Paper (Material Design 3) components. Not a 1-for-1 migration — a feature-driven rebuild of every screen using only out-of-the-box Paper components. No custom wrapper components. Paper's `PaperProvider` handles dark mode automatically.

## Stack

### Add
- `react-native-paper` — MD3 component library with built-in theming
- `react-native-safe-area-context` — already installed (Expo)
- `@novu/react-native` — notification center for Inbox tab (evaluate during implementation)

### Remove
- `react-native-ui-lib` — the entire RNUI dependency
- `lib/rnui-theme.ts` + `lib/rnui-theme.web.ts` — RNUI theme initialization
- `hooks/use-theme-colors.ts` — custom theme hook (Paper's `useTheme()` replaces)
- `hooks/use-navigation-theme.ts` — custom nav theme hook (Paper + ThemeProvider replaces)
- `lib/theme.ts` — color/spacing constants (Paper's theme object replaces)
- All 13 `components/ui/waffle-*.tsx` files:
  - waffle-alert, waffle-avatar, waffle-bottom-sheet, waffle-button, waffle-card
  - waffle-chip-select, waffle-chip, waffle-date-picker, waffle-dialog
  - waffle-progress, waffle-skeleton, waffle-text-field, waffle-toggle-row

### Keep (untouched)
- Expo Router (file-based routing, all route groups)
- React Query hooks (`hooks/use-*.ts`) — all business logic
- Zustand stores (`stores/auth-store.ts`, `stores/toast-store.ts`, `stores/ui-store.ts`)
- Query functions (`lib/queries/*`)
- API client (`lib/api.ts`), Supabase client (`lib/supabase.ts`)
- Sentry (`lib/sentry.ts`), OneSignal (`lib/onesignal.ts`, `lib/notifications.ts`)
- Storyblok CMS client
- Types (`types/*`)
- Tests — update imports but business logic tests stay

## Navigation Architecture

### Tab Bar (5 tabs)

| Tab | Paper Icon | Route Group | Purpose |
|-----|-----------|-------------|---------|
| Home | `home` | `(tabs)/home` | Profile header + algorithmic card feed |
| Directory | `account-group` | `(tabs)/directory` | Member list + self profile editing |
| Calendar | `calendar` | `(tabs)/calendar` | Shifts + important dates unified |
| Camp | `tent` | `(tabs)/camp` | Shelter, bikes, payments, documents, settings |
| Inbox | `bell` (with badge) | `(tabs)/inbox` | Novu notification center |

### Stack Screens (pushed from tabs)

- `member/[id]` — member detail (from Directory)
- `profile/edit` — edit own profile (from Directory)
- `shelter/*` — create, join, invite (from Camp)
- `bikes` — bike rentals (from Camp)
- `payments` — payment history (from Camp)
- `pay-dues` — pay camp dues (from Camp)
- `documents` — sign documents (from Camp)
- `settings` — notifications, sign out (from Camp)

## Screen Designs

### Home Tab — Profile Header + Feed

**Header section:**
- Paper `Avatar.Text` or `Avatar.Image` (44px)
- Greeting text: "Good evening, Nick"
- Subtitle: playa name + location
- No notification bell here (Inbox tab handles this)

**Feed section:**
Scrollable list of colored-edge cards. Each card has:
- Left border (3px) colored by category
- Category label (uppercase, small, colored)
- Title (white, medium weight)
- Subtitle (gray, smaller)
- Cards are tappable — navigate to relevant screen

**Card categories and colors:**
| Category | Border Color | When it appears |
|----------|-------------|-----------------|
| Get Ready | Amber (#f2a626) | Readiness < 100% |
| Action Needed | Red (#ef4444) | Unsigned documents |
| Camp Dues | Blue (#3b82f6) | Unpaid balance > 0 |
| Next Shift | Green (#22c55e) | Shift assigned within 7 days |
| Announcement | Purple (#a855f7) | Admin broadcast active |
| Shelter | Amber (#f2a626) | Pending shelter invite |

**Feed behavior:**
- Cards are state-driven — they appear when their condition is true, disappear when resolved
- Not manually dismissible
- Ordered by priority: action needed > dues > readiness > shifts > announcements
- Empty state: "You're all set!" with a camp illustration
- Pull-to-refresh

**Paper components used:** `Surface`, `Text`, `Avatar`, `Divider`

### Directory Tab

- Paper `Searchbar` at top
- `SegmentedButtons` for filters (All / My Shelter / My Shift / Attending)
- `List.Item` for each member with `Avatar.Image`, name, playa name
- Tap → push `member/[id]` detail screen
- Own profile card at top or "Edit Profile" FAB/link that pushes to edit screen

**Paper components used:** `Searchbar`, `SegmentedButtons`, `List.Item`, `Avatar.Image`, `FAB`

### Calendar Tab

- Replaces both Shifts and Important Dates screens
- Simple list grouped by date (Paper `List.Section` with date headers)
- Each item: `List.Item` with time, title, type badge (shift vs event)
- Could add `react-native-calendars` later for a month view, but start with list

**Paper components used:** `List.Section`, `List.Item`, `Chip` (for type badge)

### Camp Tab

Service hub — simple list of camp features:

| Item | Icon | Destination |
|------|------|-------------|
| Shelter | `home-group` | shelter/ screens |
| Bike Rentals | `bicycle` | bikes screen |
| Payments | `credit-card` | payments screen |
| Documents | `file-sign` | documents screen |
| Settings | `cog` | settings screen |

**Paper components used:** `List.Item`, `List.Icon`, `Divider`

### Inbox Tab

- Novu notification center widget
- Badge count synced with tab icon
- Notification types: shift reminders, payment reminders, document requests, admin broadcasts, shelter invites
- Tap notification → deep link to relevant screen

If Novu React Native SDK isn't production-ready, fall back to a simple `FlatList` of notifications from Supabase Realtime (existing `use-realtime-notifications` hook).

### Auth Flow Screens

Same flow, new components:

- **Welcome:** Hero image + "Sign In" / "Apply" buttons using Paper `Button`
- **Sign In:** Paper `TextInput` for phone/email, `Button` for Apple Auth
- **OTP Verify:** Paper `TextInput` for code entry, `Button` to verify
- **Apply Info:** Paper `TextInput` fields, `Button` to continue
- **Apply Requirements:** Paper `Text` + `Checkbox` for requirements list
- **Application Wizard:** 5 steps using Paper `TextInput`, `RadioButton`, `Checkbox`, `Switch`, `Button`, `ProgressBar`
- **Status:** Paper `Card` with status badge, timeline

### Sub-screens

Each sub-screen uses stock Paper components:

- **Member Detail:** `Avatar`, `Text`, `List.Item` for details, `Button` for actions
- **Profile Edit:** `TextInput` fields, `Avatar` with camera overlay, `Button`
- **Shelter screens:** `Card`, `TextInput`, `Button`, `List.Item`
- **Bikes:** `Card` for active rental, `List.Item` for bike types, `Button`
- **Payments/Pay Dues:** `DataTable` for history, `Card` for balance, `Button`
- **Documents:** `List.Item` for each doc, `Chip` for status, `Button` to sign
- **Settings:** `List.Item` with `Switch` for notification prefs, `Button` for sign out

## Theme Configuration

```typescript
// Minimal Paper theme — stock MD3 with brand primary
const theme = {
  ...MD3DarkTheme, // or MD3LightTheme
  colors: {
    ...MD3DarkTheme.colors,
    primary: '#F2A626',        // waffle amber
    onPrimary: '#3B2510',      // dark brown on amber
    primaryContainer: '#5C3A0A',
    secondary: '#8C5933',      // warm brown
  },
};
```

React Navigation's `ThemeProvider` and Paper's `PaperProvider` both wrap the app in `_layout.tsx`. Paper's `adaptNavigationTheme` utility bridges the two.

## Data Flow

Unchanged. All hooks, stores, queries, and API calls stay as-is. The rebuild only touches the view layer — screen components and their imports.

## What We're NOT Doing

- No custom component library — use Paper's components directly
- No design tokens file — Paper's theme object IS the design tokens
- No Storybook — unnecessary for stock components
- No new data layer — hooks and stores stay
- No admin screens — untouched in this rebuild
- No new features — same functionality, better UI
