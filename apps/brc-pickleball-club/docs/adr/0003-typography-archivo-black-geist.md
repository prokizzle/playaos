# ADR-0003: Typography pairing — Archivo Black (display) + Geist (body)

- Status: Accepted
- Date: 2026-05-14
- Tags: design, typography, performance

## Context

The scaffold ships with Geist + Geist Mono via `next/font/google`. The page
needs a heavier display face to carry the "Pickleball on the playa" hero and
the section eyebrows. Options considered:

- **Archivo Black** — single weight (400), heavy geometric sans, free,
  pairs cleanly with neutral body sans. Sport-club energy without being
  retro-arcade.
- **Anton** — narrower, more editorial; less "club identity," more
  "magazine cover."
- **Press Start 2P** (skill default) — too literal-arcade. See [ADR-0001].
- **Bowlby One** — chunky but cartoonish, leans too "kids' birthday party."

For body text, the scaffold's Geist is already an excellent low-friction sans
with good x-height and number legibility — no reason to swap it.

## Decision

- **Display**: `Archivo Black` via `next/font/google`, exposed as
  `--font-archivo-black` and mapped to Tailwind v4's `--font-display`.
- **Body**: `Geist` (kept from scaffold), mapped to `--font-sans`.
- Mono is not loaded — no monospace content on the page.

Two faces total, both subset to `latin`, no `Geist_Mono` import to drop one
font payload.

## Consequences

**Positive**

- Distinct display/body voice without three-or-more-font bloat.
- Both faces self-hosted via Next's font optimization (no FOUT, no third-party
  request at runtime).
- Archivo Black's single-weight nature keeps the bundle small (~30 KB woff2).

**Negative / trade-offs**

- Archivo Black has only weight 400. If a lighter display headline is needed
  later, we'll need a second display family or to fall back to a heavy weight
  of the body font.
- Mono is unavailable; if future content needs code blocks, re-add `Geist_Mono`.

## Related

- [ADR-0001: Visual palette override](./0001-visual-palette-override.md)
- `app/layout.tsx` — font loaders
- `app/globals.css` — Tailwind v4 `@theme` mapping
