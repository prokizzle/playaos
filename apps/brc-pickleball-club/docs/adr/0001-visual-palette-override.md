# ADR-0001: Override UI/UX skill's recommended palette to "Dusty Pickleball Court"

- Status: Accepted
- Date: 2026-05-14
- Tags: design, branding

## Context

The `ui-ux-pro-max` skill, given the query "burning man desert playa pickleball
sports community camp landing page playful retro sunset neon", recommended:

- **Pattern**: Community/Forum Landing (good fit)
- **Style**: Social Proof-Focused (poor fit — this is a *first-year* camp with
  no past attendees, no testimonials, no logos)
- **Colors**: Sky blue (`#0EA5E9`) primary + orange CTA on a sky-blue background
  (`#F0F9FF`). Trust-SaaS palette.
- **Typography**: Press Start 2P + VT323 (pixel/8-bit gaming)

Two problems with adopting that recommendation as-is:

1. **The color story is wrong for the audience.** Burning Man attendees expect
   warm, dusty, playa-coded visuals. A clean sky-blue SaaS background reads as
   corporate and inauthentic. The audience filters for vibe authenticity hard.
2. **The pixel-arcade typography is too on-the-nose for retro and not on-brand
   for sport-club.** Pickleball + playa wants a chunky display font that reads
   as "club identity," not "1985 arcade cabinet."

## Decision

Override colors and typography:

- **Palette ("Dusty Pickleball Court")**:
  - Background: `#F0EAD6` (linen) — sand/dust without being literal beige
  - Section accent: `#E8DCC0` (linen-deep)
  - Surface: `#FBF6E8` (cream)
  - Primary: `#2E5E3E` (court green) — borrowed from court-line paint
  - Text: `#1A2E1A` (court-dark)
  - CTA: `#E85D2C` (sunset orange) — playa sunset, single accent
  - Muted: `#5C5240` (dust)

- **Typography**:
  - Display: **Archivo Black** (heavy geometric sans, sport-club feel)
  - Body: **Geist** (kept from scaffold; clean, neutral, high readability)

- **Pattern**: keep skill's Community Landing structure, but lead with founder
  credibility and amenities rather than social proof, since first-year camps
  have neither testimonials nor past-attendee logos.

## Consequences

**Positive**

- Page reads as authentic to the audience (warm playa palette over SaaS blue).
- Single-accent CTA (sunset orange) keeps conversion focus sharp.
- Court-green primary doubles as a brand signature (sport identity).
- Two-font system is cheap to load and easy to maintain.

**Negative / trade-offs**

- Diverges from the auto-recommended system, so future contributors need this
  ADR to understand why the design system files don't match the skill output.
- Warm/light-only palette intentionally skips dark mode (see [ADR-0004]).

**Risk to watch**

- "Sport club" and "burner camp" are different visual codes. If the palette
  starts feeling too clean/corporate after content is added, consider grit
  (dust texture overlay, slight grain on backgrounds, hand-set type for a
  hero word).

## Related

- [ADR-0003: Typography choice](./0003-typography-archivo-black-geist.md)
- [ADR-0004: No dark mode in v1](./0004-no-dark-mode-v1.md)
