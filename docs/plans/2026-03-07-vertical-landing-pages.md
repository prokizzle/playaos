# Vertical Landing Pages

**Date:** 2026-03-07
**Status:** Approved for implementation

## Problem

The main marketing page (`/`) targets Burning Man theme camps exclusively. The product supports 9 preset org types, but non-BM audiences (festival camps, regional burns, art cars, membership orgs) have no dedicated landing page and no clear entry point from marketing.

## Goal

Create static vertical landing pages for all non-BM presets, link them from the main page via a "Who it's for" section and nav dropdown, and add animated switching text to the main page hero to hint at broader use cases.

---

## Routes

| Route | Audience |
|---|---|
| `/` | Burning Man theme camps (existing, unchanged) |
| `/for/art-car` | Art Car Collectives |
| `/for/mutant-vehicle` | Mutant Vehicles |
| `/for/festival-camp` | Festival Camps |
| `/for/regional-burn` | Regional Burn Camps |
| `/for/membership` | Membership Organizations |
| `/for/operations` | Operations-focused groups |
| `/for/lite` | Small orgs needing basics only |
| `/for/other` | Catch-all / custom |

---

## File Structure

```
src/app/(external)/
  marketing-page.tsx              ← existing; add WhoItsFor + swap inline nav
  for/
    art-car/page.tsx
    mutant-vehicle/page.tsx
    festival-camp/page.tsx
    regional-burn/page.tsx
    membership/page.tsx
    operations/page.tsx
    lite/page.tsx
    other/page.tsx
  _components/
    marketing-nav.tsx             ← extracted nav with "Use cases" dropdown
    who-its-for.tsx               ← new section for main page
    vertical-page.tsx             ← shared layout shell for /for/* pages
```

---

## Components

### `marketing-nav.tsx`

Extract the existing inline `<nav>` from `marketing-page.tsx`. Add a "Use cases" dropdown with grouped links:

```
── Burning Man ──────────────────
  Theme Camp          /
  Art Car Collective  /for/art-car
  Mutant Vehicle      /for/mutant-vehicle

── Beyond the Playa ─────────────
  Festival Camp       /for/festival-camp
  Regional Burn       /for/regional-burn

── Organizations ────────────────
  Membership          /for/membership
  Operations          /for/operations
  Lite                /for/lite
```

"Other" omitted from nav — not a real audience segment. Dropdown uses CSS hover/focus (`group-hover` via Tailwind), no JS. Mobile: accordion collapse.

### `who-its-for.tsx`

Inserted between the Dashboard Preview and Benefits sections on the main page.

- Intro: "Whether you're running a 200-person theme camp or a small art car crew, Playa OS adapts to your operation."
- Grid of cards (one per vertical including "Other")
- Each card: heroicon, title, one-line description, link to `/for/[vertical]`
- Copy sourced from onboarding PRESETS descriptions for consistency
- "Other" card copy: "Something else? Customize your feature set."

### `vertical-page.tsx`

Shared layout shell. Accepts:

```ts
interface VerticalPageProps {
  badge: string
  headline: string
  subheadline: string
  cta: string
  features: {
    icon: React.ComponentType<{ className?: string }>
    title: string
    description: string
  }[]
  benefits: {
    icon: React.ComponentType<{ className?: string }>
    title: string
    description: string
  }[]
  closing: {
    headline: string
    body: string
  }
}
```

Renders: MarketingNav → Hero → Features grid → Benefits → Closing CTA → Footer.

Each `/for/[vertical]/page.tsx` is a pure config object passed to `<VerticalPage />`. No logic in page files.

---

## Vertical Copy

### Art Car — `/for/art-car`
- **Badge:** Art Car Collectives
- **Headline:** Your crew, your route, your shift coverage
- **Subheadline:** Vehicle registration, crew management, and shift scheduling — built for the art cars that make the playa move.
- **Angle:** Crew coordination, vehicle reg, shifts. Lean on the complexity of running a licensed art car.

### Mutant Vehicle — `/for/mutant-vehicle`
- **Badge:** Mutant Vehicles
- **Headline:** Less paperwork, more road time
- **Subheadline:** Crew signups, shift coverage, and the basics — without the overhead of a full camp operation.
- **Angle:** Lightweight. Crew + shifts only. No kitchen/logistics noise.

### Festival Camp — `/for/festival-camp`
- **Badge:** Festival Camps
- **Headline:** Run any festival camp. Not just on the playa.
- **Subheadline:** Applications, dues, shifts, waivers — the full camp stack for any festival, anywhere.
- **Angle:** BM credibility signal ("battle-tested at Burning Man") without BM-only framing. Broadest TAM.

### Regional Burn — `/for/regional-burn`
- **Badge:** Regional Burns
- **Headline:** Built for burns. All of them.
- **Subheadline:** AfrikaBurn, Firefly, Nowhere, Transformus — if your event has a principle, your camp has a home here.
- **Angle:** Name-drop major regionals. Speak to the shared culture without assuming BM attendance.

### Membership — `/for/membership`
- **Badge:** Membership Organizations
- **Headline:** Member management without the spreadsheet
- **Subheadline:** Dues tiers, a searchable directory, and payment tracking. Everything a membership org needs, nothing it doesn't.
- **Angle:** Clean, simple. No camp jargon. Broadest possible framing.

### Operations — `/for/operations`
- **Badge:** Operations Teams
- **Headline:** Shifts, tasks, coverage — one place
- **Subheadline:** Build shift types, set capacity, track coverage gaps. Built for leads who need to know who's where and when.
- **Angle:** Ops-heavy framing. No member/dues noise. Appeals to department leads, not just camp leads.

### Lite — `/for/lite`
- **Badge:** Small Organizations
- **Headline:** Just the basics. Done well.
- **Subheadline:** Members, dues, and simple communication. No complexity you don't need.
- **Angle:** Low barrier. Targets small groups who find full camp software overwhelming.

### Other — `/for/other`
- **Badge:** Custom Organizations
- **Headline:** Bend it to fit your camp
- **Subheadline:** Not sure which preset fits? Start here and configure exactly what your org needs.
- **Angle:** Catch-all. Validate that the product is flexible. Low-conversion page — exists for SEO and completeness.

---

## Main Page Additions

### Animated Switching Text (Hero)
The hero headline currently reads: *"The operating system for Burning Man theme camps"*

Add a cycling animation to the last phrase, rotating through:
- "Burning Man theme camps" (default)
- "art car collectives"
- "regional burns"
- "festival camps"
- "your community"

Implementation: CSS `@keyframes` or a lightweight `useEffect` with `useState` — no external library. Respects `prefers-reduced-motion`.

---

## SEO Metadata

Each `/for/*` page exports its own `metadata` object:

```ts
export const metadata: Metadata = {
  title: "[Vertical] Management Software — Playa OS",
  description: "[One-line subheadline]",
}
```

The `who-its-for.tsx` section on the main page creates internal links to all verticals, improving crawlability.

---

## Out of Scope

- Testimonials or logos per vertical (add later when available)
- Blog content targeting vertical-specific queries (separate task)
- Mobile nav implementation beyond accordion (existing mobile handling sufficient)
- Analytics tracking per vertical (add after launch)
