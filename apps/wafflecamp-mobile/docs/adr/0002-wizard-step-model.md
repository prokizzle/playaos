# ADR-0002: Wizard step model — Easy → Story → Easy (6 steps)

**Date**: 2026-05-18
**Status**: accepted
**Deciders**: Nick Prokesch, Claude Code

## Context

The existing 5-step wizard (`Info → Background → Camp → Participate → Review`) buries the
highest-friction question — the 50-character "Why do you want to join Waffles & House?" essay —
inside the final Review step. Applicants hit it when fatigued from four steps of mechanical data
entry, and the essay is also where the most signal about applicant fit lives. Worse, the Review
step does triple duty (read-only summary + new essay field + 10 Principles agreement), which is
inconsistent with the meaning of "Review."

The project's CLAUDE.md mandates signup-flow-cro principles: minimize required fields, show value
before commitment, reduce perceived effort, remove uncertainty. The existing flow fails the
last three.

## Decision

Restructure to 6 steps with the essay at Step 2:

1. **Basics** — name, phone, optional home city
2. **Story** — "Why do you want to be part of Waffles & House?" (50-char min)
3. **Background** — how heard, BM before
4. **Camp** — shelter, ticket, optional shelter mates
5. **Contribute** — build week / strike availability + skills
6. **Review** — read-only summary + 10 Principles agreement + Submit

Each step has its own Zod schema and `useStepValidation` gate so users cannot advance with empty
required fields.

## Alternatives Considered

### Alternative 1: Keep 5 steps, fix issues in place
- **Pros**: lowest-risk change, no reordering
- **Cons**: doesn't address the buried-essay problem; users still hit the highest-stakes question
  fatigued at the end
- **Why not**: leaves the biggest CRO miss intact

### Alternative 2: Story-first lean (4 steps)
- 1) Story + name + phone, 2) About you (4 chip groups), 3) Contribute, 4) Review
- **Pros**: fewer total steps, perceived effort drops, essay is up front
- **Cons**: step 1 becomes the heaviest step, drop-off concentrates there before any sunk cost
  exists; step 2 is visually dense with four chip groups
- **Why not**: violates the completion floor; high-friction first step risks abandonment

### Alternative 3: Story-anchored ramped (6 steps with no-fields Welcome)
- 1) Welcome (no fields), 2) Story, 3) Basics, 4) Camp, 5) Contribute, 6) Review
- **Pros**: shows value before commitment via the Welcome step
- **Cons**: 6 steps with one content-only step feels padded; users skim/skip welcome screens
- **Why not**: the apply-info and apply-requirements screens already do the "show value before
  commitment" job; doing it again inside the wizard is redundant

## Consequences

### Positive
- Easy → Story → Easy pattern: 30 seconds of basics builds a small sunk cost before the
  high-engagement essay, then logistics feel easy by comparison
- Each step has a coherent purpose; the Review step is now just review + agree + submit
- Per-step validation gates make the disabled-Continue UX informative rather than silent

### Negative
- One more step than current (6 vs 5), which slightly increases perceived effort if measured by
  step count alone
- Schema migration: we add `step-basics`, `step-story`, etc., and retire `step-info`,
  `step-participate` file names — small but visible diff

### Risks
- The essay at step 2 may still see drop-off; we should measure via Sentry breadcrumbs
  (`wizard.step.blocked { step: 'story', reason }`) and adjust copy or character minimum if drop-off
  exceeds 25%


## Context Mesh navigation

- [Decision index and current implementation](../../context/decisions/004-application-and-city-input.md)
