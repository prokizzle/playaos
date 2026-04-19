# Phase 3: Login Screen Consolidation + Table Section

## Login Screens

### Problem
Two login forms (`PortalLoginForm`, `PlatformLoginForm`) were ~95% duplicated. Same auth logic, same UI, same verification flow — only differing in title text, sign-up link href, and sign-up label.

### Solution
- Extracted shared `LoginCard` component (`src/components/auth/login-card.tsx`) with 6 props: `title`, `googleEnabled`, `appleEnabled`, `passkeysEnabled`, `signUpHref`, `signUpLabel`
- Both form files reduced to thin wrappers (~15 lines each) that pass configuration to `LoginCard`
- Login page background upgraded from flat `bg-base-200` to `bg-gradient-to-br from-primary/10 to-secondary/10` matching the dashboard hero
- Error alerts use `border-error/20 bg-error/5` pattern (consistent with dashboard error UI) instead of raw DaisyUI `alert alert-error`

### Data sources
- `getAuthSignInSettings()` — controls which OAuth providers are shown
- `resolveOrgFromHost()` — determines portal vs platform login rendering

## Table Section

### Problem
Table styling was inconsistent across the codebase: some tables self-wrap in cards, some are wrapped by callers, some have no wrapper. The `overflow-x-auto` pattern was applied manually. The dashboard's recent-apps table was missing the DaisyUI `table` class entirely.

### Solution
- Created `TableSection` component (`src/components/ui/table-section.tsx`) — wraps `CardSection` with `noPadding` + `overflow-x-auto`
- Applied `TableSection` to `recent-apps-section.tsx` as the first adoption
- Added `table` DaisyUI class to the recent-apps `<table>` element

### Convention going forward
- Tables inside cards should use `<TableSection title="..." actions={...}>` instead of `<CardSection>` + manual `overflow-x-auto`
- Table elements should always have `className="table"` (DaisyUI class) for consistent row hover, borders, and spacing
