# ADR-0001: Foundation PR → Journey PR shipping pattern

**Date**: 2026-05-18
**Status**: accepted
**Deciders**: Nick Prokesch (project owner), Claude Code

## Context

The applicant journey redesign touches five screens (welcome, apply-info, apply-requirements, the
6-step wizard, status). Each screen needs the same new primitives — WizardShell, StepCard,
FormTextInput with autofill, NoticeCard, CityAutocompleteField — and the same MD3 theme tokens for
full dark mode support. Shipping all of this in a single PR is high-risk (huge diff, slow review,
late-stage primitive churn cascades through every screen). Shipping one screen at a time invites
design-system drift — by screen three, primitives end up forked.

## Decision

Ship in two PRs:

1. **Foundation PR** — adds new primitives in `components/forms/*`, hooks, theme tokens, and
   content files. **One screen-level wiring change**: `PaperProvider` in `app/_layout.tsx` adopts
   the new `campLightTheme`/`campDarkTheme` so the color palette is live for the upcoming Journey
   PR. Color tokens change globally (waffle amber primary, etc.); Fraunces/Inter font families
   are preserved via composition with `lib/paper-fonts.ts`. No screen structure changes. All
   primitives ship with vitest unit tests and light/dark snapshots.
2. **Journey PR** — replaces each screen using the primitives. Pure composition; primitives are
   stable by this point.

## Alternatives Considered

### Alternative 1: One cohesive PR
- **Pros**: zero interim state, coherent design lands together, one review cycle
- **Cons**: enormous diff, hard to review, primitives discovered to need changes after they're
  already used on four screens forces sprawling rework
- **Why not**: review quality and primitive-design quality both degrade at PR size; we'd be
  re-doing component contracts mid-PR

### Alternative 2: Incremental per-screen
- **Pros**: smallest possible PRs, fastest feedback on the wizard itself
- **Cons**: by screen 3, primitives diverge; "StepCard from the wizard" doesn't fit apply-info's
  needs and we ship two versions
- **Why not**: this is exactly how design-system accretion happens

### Alternative 3: Hybrid (Foundation + wizard in one PR, others later)
- **Pros**: user-visible win lands faster
- **Cons**: primitives are still being shaken out during the wizard work; the simultaneity is
  what we wanted to avoid
- **Why not**: defeats the point of isolating primitive design

## Consequences

### Positive
- Primitives are designed in isolation, not under pressure from screen-level deadlines
- Dark mode lands correctly the first time, audited against snapshot tests before any consumer
  exists
- Foundation PR is small and review-friendly; Journey PR is mostly composition
- Future design-system work follows the same pattern

### Negative
- Two review cycles instead of one
- Brief period (between PRs) where primitive components exist but aren't yet composed into
  screens — though the theme palette is already live globally — minor maintenance cost

### Risks
- Primitives could be designed for a wizard that doesn't yet exist, missing screen-level needs.
  Mitigation: the spec defines exact prop shapes informed by all five screens, not just the wizard.
