# ADR-0004: No dark mode in v1

- Status: Accepted
- Date: 2026-05-14
- Tags: design, scope

## Context

The scaffold's `globals.css` included a `prefers-color-scheme: dark` block.
The page's chosen palette ("Dusty Pickleball Court", see [ADR-0001]) is a
warm linen background with court-green text — a daylight-coded system. The
question: implement a dark variant or not?

Considerations:

- Audience is browsing primarily on phones outdoors in daylight (pre-burn
  planning, late-summer prep) and at home. Both contexts favor a light page.
- A warm-cream/court-green system does not translate cleanly to dark — the
  "playa daylight" mood doesn't survive inversion. Faithful dark mode would
  require designing a separate "playa night" palette (deep dust, neon
  accents), which is its own visual system and its own design problem.
- Every additional theme doubles the surface area for color contrast bugs,
  border visibility regressions, and design drift.
- No user has asked for dark mode.

## Decision

Ship light-only. Remove the scaffold's `prefers-color-scheme` dark block.
Do not add a `.dark` class system. The page renders identically regardless
of OS theme preference.

## Consequences

**Positive**

- Half the design surface to maintain.
- Colors, contrast, and borders are tested in a single mode.
- No half-finished dark theme that "almost works."

**Negative / trade-offs**

- Users with system dark-mode preferences will see a bright page. Acceptable
  given audience and content.
- If we later add a "playa night" variant for visual variety (not as a
  general dark mode), it should be a deliberate design pass, not a CSS
  invert toggle.

## Related

- [ADR-0001: Visual palette override](./0001-visual-palette-override.md)
- `app/globals.css` — single-mode theme
