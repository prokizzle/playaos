# Decision: Shared MD3 theme and form components

## Context
The app supports light/dark appearance and repeated forms, member rows, status indicators, and feedback UI. An existing ADR sets the token convention for new/reworked components.

## Decision
Use React Native Paper MD3 with shared camp color/typography tokens. RootLayout provides Paper and navigation themes. Use useTheme/useThemeColors or useStyles(createStyles), alongside shared form primitives and layouts. New components follow ADR-0004 instead of introducing literal colors; source still contains historical literals, so adoption does not claim universal conformance.

## Rationale
ADR-0004 records the dark-mode problems caused by hardcoded light colors and the cost of later rework. Shared component reuse is directly observed in the forms and member screens.

## Alternatives Considered
ADR-0004 documents light-only or deferred dark-mode options. Earlier RNUI design plans remain historical; the current primary component system is Paper.

## Outcomes
The providers, themed primitives, and style factory exist. No theme redesign or global literal-color cleanup is part of documentation adoption.

## Evidence
- [docs/adr/0004-md3-dark-mode-tokens.md](../../docs/adr/0004-md3-dark-mode-tokens.md)
- [app/_layout.tsx](../../app/_layout.tsx)
- [hooks/use-styles.ts](../../hooks/use-styles.ts)
- [hooks/use-theme-colors.ts](../../hooks/use-theme-colors.ts)
- [lib/theme/colors.ts](../../lib/theme/colors.ts)
- [components/forms/FormTextInput.tsx](../../components/forms/FormTextInput.tsx)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: App navigation and appearance](../intent/feature-appearance-and-navigation.md)

- [Pattern: Theme-aware style factory](../knowledge/patterns/theme-style-factory.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.
