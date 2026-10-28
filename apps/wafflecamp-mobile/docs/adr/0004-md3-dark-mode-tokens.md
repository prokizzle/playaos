# ADR-0004: All new components use MD3 theme tokens; no hardcoded hex

**Date**: 2026-05-18
**Status**: accepted
**Deciders**: Nick Prokesch, Claude Code

## Context

The existing applicant wizard hardcodes light-mode hex values throughout (`#dbeafe`, `#3b82f6`,
`#d1fae5`, `#10b981`, `#ede9fe`, `#8b5cf6`, `#f0fdf4`, `#22c55e`, `#fffbeb`, etc.). These render
incorrectly in dark mode and bypass the existing `useThemeColors()` / `MD3LightTheme` /
`MD3DarkTheme` infrastructure set up in `app/_layout.tsx`. The project supports React Native Paper
MD3 theming and a `lib/theme` token system, but the wizard ignores both.

The applicant journey redesign is the right moment to enforce dark-mode discipline globally
because every screen in scope already needs visual rework.

## Decision

All new components added in PR 1 (Foundation) and all rewrites in PR 2 (Journey) must:

1. Source colors from MD3 theme tokens (`theme.colors.primary`, `theme.colors.surfaceWarm`, etc.)
   or extended tokens defined in `lib/theme/colors.ts`. Zero literal hex.
2. Render correctly in both light and dark mode, verified by snapshot tests.
3. Use `useStyles(createStyles)` from `hooks/use-styles.ts` for theme-aware stylesheets, or call
   `useTheme()` / `useThemeColors()` inline.

Every hardcoded hex in the audit set (status.tsx, apply-info.tsx, all `step-*.tsx`) is migrated
to a token during PR 2.

## Alternatives Considered

### Alternative 1: Light-only for now, design dark-aware
- **Pros**: smaller PR scope; dark mode follow-up is a small subsequent PR
- **Cons**: dark mode tends to slip when treated as a follow-up; the right time to do it is when
  every screen is already being rewritten
- **Why not**: missing the window means the next person to touch these screens inherits hardcoded
  hex they have to remove

### Alternative 2: Defer dark mode entirely
- **Pros**: zero design/QA surface
- **Cons**: leaves users with a half-supported feature (the rest of the app does support dark);
  rework guaranteed later
- **Why not**: technical debt with no business reason

## Consequences

### Positive
- Dark mode lands correctly on day one across the applicant journey
- New components are theme-token-driven by construction; future work inherits this discipline
- The `lib/theme/colors.ts` extension (adding `surfaceWarm`, `dangerContainer`, `successContainer`)
  benefits all future screens
- Snapshot test coverage forces a dark-mode pass on every primitive

### Negative
- Doubles the design + QA surface for the redesign (every screen verified in both modes)
- Snapshot tests double in size (light + dark snapshots per primitive)
- Adds three new theme tokens that consumers must use correctly

### Risks
- Third-party libraries (Paper, Reanimated) may have their own theming assumptions that conflict.
  Mitigation: stick with MD3 tokens, override Paper's `PaperProvider` theme in `app/_layout.tsx`
  (already in place), test in both modes before merge
- A future developer reverts to hardcoded hex out of habit. Mitigation: a Biome lint rule that
  warns on hex literals in `.tsx` files (follow-up — out of scope for this initiative but worth
  recording in the Open Questions section of the spec)


## Context Mesh navigation

- [Decision index and current implementation](../../context/decisions/005-theme-and-components.md)
