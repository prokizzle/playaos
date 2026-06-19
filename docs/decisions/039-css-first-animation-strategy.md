# 039 — CSS-first animation strategy (motion as a reserve, not a baseline)

- **Status:** Accepted
- **Date:** 2026-06-19
- **Linear:** PLA-819

## Context

We want subtle transition/animation polish ("HIG-style delight") across the portal and the
marketing site, without over-animating or bloating the client bundle.

Two relevant libraries were already installed but barely used:

- `motion` (framer-motion) `^12.40.0` — imported in **zero** source files.
- `tw-animate-css` `^1.4.0` — imported in the root marketing `src/app/globals.css`, but **not**
  in `apps/portal/src/app/globals.css`. As a result, six portal onboarding files shipped
  `animate-in` / `fade-in` / `slide-in` classes that resolved to nothing (e.g.
  `apps/portal/src/app/member/onboarding/profile-gate.tsx`). The portal also had no
  `prefers-reduced-motion` guard.

Relevant constraints: Tailwind v4 (CSS-config, `@starting-style` is Baseline), DaisyUI,
React 19. The React Compiler (`reactCompiler: true`) is enabled **only** in the root/marketing
`next.config.mjs` — not in `apps/portal`, `apps/platform`, or `apps/auth`. Vercel
bundle-size is cost-sensitive (`motion` full is ~34kb). `motion` has no documented React
Compiler certification.

## Decision

Default to **CSS**, reserve the JS library.

- **Tier 1 (default, ~90%)** — Tailwind v4 transitions + `@starting-style` + `tw-animate-css`
  utilities (`animate-in` / `fade-in` / `slide-in` / `zoom-in`), gated by
  `prefers-reduced-motion`. Zero JS, RSC-native, immune to the React Compiler. Use for
  hover/press, dropdown/menu/popover enter, toast, onboarding reveals, tab cross-fade, and
  modal enter (DaisyUI `.modal` + `@starting-style`).
- **Tier 1b (lists)** — `@formkit/auto-animate` (~2kb) in a tiny client island, only when a
  concrete list reorder/accordion surface needs FLIP that CSS can't do. Adopt per-need.
- **Tier 2 (reserve, ~10%)** — the already-installed `motion`, only for what CSS provably
  cannot do: true exit animations (`AnimatePresence` on React-managed conditional nodes — **not**
  native `<dialog>`), shared-element / `layoutId` transitions, spring physics, drag/gesture.
  Always via `LazyMotion` + `m` + `domAnimation` (~21kb) or `motion/mini` (~3kb) at leaf client
  islands; import from `motion/react-client` to keep the `"use client"` boundary at the leaf.
  **Never** the full `motion.*` (~34kb) and **never** `domMax` unless drag/layout is genuinely
  needed.

Foundations (this PR): `apps/portal/src/app/globals.css` imports `tw-animate-css` and adds a
`prefers-reduced-motion` guard; `packages/ui-kit/src/tokens.css` gains easing
(`--playaos-ease-out`, `--playaos-ease-in-out`) and enter/exit duration tokens with a
reduced-motion override.

## Consequences

- Most polish ships at ~0kb and needs no RSC boundary changes. The accessibility gate
  (`prefers-reduced-motion`) must accompany any animation activation.
- **Don'ts:** do not add `framer-motion` (renamed to `motion`; it would duplicate the dep); do
  not wrap DaisyUI native `<dialog>` / `.modal` in `motion` (it fights DaisyUI's own CSS — use
  `@starting-style`); do not enable Next.js `experimental.viewTransition` (use native
  `document.startViewTransition` in a thin wrapper instead); under pnpm strict mode, declare
  `motion` in the importing package's `package.json` rather than relying on root hoist.
- React Compiler interaction is confined to marketing; if a specific marketing file's RC
  diagnostics complain about a `motion` component, use the existing `"use no memo"` escape hatch
  (placed above `"use client"`).
- `apps/marketing` (Astro) is dead (0 git-tracked files); the live marketing site is the root
  `src/app/(marketing)` Next.js app — target that for marketing motion work.
