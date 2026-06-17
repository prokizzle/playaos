# 037 — Marketing site bespoke "dusk on the playa" redesign

**Status:** Accepted
**Date:** 2026-06-17
**PR:** _(this PR)_

## Context

The marketing site (`playaos.app`, root `src/app/(marketing)`) read like a generic summer-camp product: hero "Camp Management, Simplified," features framed as neutral SaaS, and visuals inherited from the in-app DaisyUI `blackrock` theme. The product underneath is unmistakably a **Burning Man theme-camp** operations tool (the glossary is full of Playa, Black Rock City, Burn Week, MOOP, STEP, vibe check, shiftpod, hexayurt), and the root layout's own metadata already declares "The operating system for Burning Man theme camps." The marketing positioning simply never caught up.

The home and pricing pages rendered through the `@playaos/ui-kit` block canvas: `PageCanvas` → `Canvas` + `marketingRegistry`, hydrating `hero`/`featureGrid`/`cta` block components that live **inside `@playaos/ui-kit`**. A full visual redesign of those blocks would therefore require editing the shared UI kit, which also styles the live portal/platform apps — out of scope and high blast radius.

Two prior decisions frame this: CLAUDE.md documents block-canvas as the intended "marketing direction," and ADR-031 established the root app as marketing-only.

## Decision

Redesign the marketing site in-place with a bespoke **"dusk on the playa"** visual system, scoped entirely to the `(marketing)` route group, and **render the home and pricing pages from bespoke section components instead of the block canvas**:

- A dusk palette (indigo night → burnt-orange horizon → sand) as CSS custom properties under a `.playa` wrapper in `src/app/(marketing)/marketing.css`. No DaisyUI/global theme change, so the portal/platform apps are untouched.
- The **Fraunces** display serif loaded locally in the marketing layout (not added to the shared `src/lib/fonts/registry.ts`, so it never enters the in-app font picker).
- Bespoke section components in `src/components/marketing/` (`PlayaHero`, `PlayaFeatureGrid`, `PlayaHorizon`, restyled CTA/header/footer). Sections set explicit colors, so they render correctly regardless of the inherited `blackrock` light theme.
- Copy rewritten to a "balanced burner" voice: real community vocabulary, legible to a first-time lead, decommodification-aware (dues framed as cost-sharing, never revenue), with the payment vendor corrected to **Givebutter** (the copy previously named Stripe, which the product does not use).
- **Trademark guardrails:** "Burning Man" / "Black Rock City" used descriptively in body copy only (nominative fair use), never in the brand/logo/domain; no the-Man symbol, BMP logos, BRC map, or Ten Principles text/graphics; a non-affiliation disclaimer in the footer.

The block-canvas marketing infrastructure (`page-canvas.tsx`, `load-marketing-blocks.ts`, `fallback-blocks.ts`, the `page_blocks` loader) is **retained but no longer wired to any route**, pending a follow-up decision on whether the bespoke direction replaces block-canvas permanently.

## Alternatives Considered

### Alternative 1: Restyle within the block canvas
- **Pros**: Keeps the documented block-canvas direction; preserves DB-driven editability via `page_blocks`.
- **Cons**: The block components live in `@playaos/ui-kit`; restyling them changes the live portal/platform apps. The block props don't expose enough to achieve a full visual redesign without editing the kit.
- **Why not**: Violates the marketing-only scope and would reskin the product app as a side effect.

### Alternative 2: Re-skin the shared `@playaos/ui-kit` DaisyUI theme
- **Pros**: One palette flows into marketing and the product.
- **Cons**: Changes what every camp's members see; needs its own ADR and full portal/platform build verification; far larger blast radius than a marketing refresh.
- **Why not**: The request was a marketing-site redesign, not a product reskin.

## Consequences

### Positive
- Marketing positioning matches the product: unmistakably for Burning Man theme camps and regional burns.
- Zero impact on the portal/platform apps or the shared UI kit (palette + font are marketing-scoped).
- Hero/feature/CTA sections are server components (the old `PageCanvas` forced a client `EditModeProvider` boundary), trimming the marketing client bundle.
- Fixed a pre-existing factual error (Stripe → Givebutter) and a doubled document title (`X - PlayaOS | PlayaOS`).

### Negative
- Deviates from the documented block-canvas marketing direction; home/pricing copy is now code-managed, not editable via `page_blocks`.
- `page-canvas.tsx`, `load-marketing-blocks.ts`, and `fallback-blocks.ts` are now unused by routes (dead until a follow-up removes or re-wires them).

### Risks
- **C&D risk despite nominative fair use**: Burning Man Project enforces its marks aggressively. Mitigation: descriptive-only usage, no BMP imagery/marks, prominent disclaimer. This is not legal advice; IP counsel should sign off before a commercial launch.
- **Contrast on the dusk palette**: dark gradients risk failing WCAG AA. Mitigation: body text kept in the dark zone / on light bands, away from orange mid-tones; verified in review.
