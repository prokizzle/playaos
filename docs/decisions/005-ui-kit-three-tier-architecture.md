# ADR-005: UI kit three-tier architecture

**Status**: Accepted
**Date**: 2026-05-02
**Context**: PlayaOS is moving from raw DaisyUI sprinkled across 100+ portal components to a shared component library. PR #149 (PLA-360) split the kit into three packages; this PR (#163, PLA-428) extended it with form primitives during the first dogfood pilot. The decision to use three tiers — rather than a single component package — needs to be recorded so future kit work doesn't regress to a flat structure.

## Decision

The UI kit ships three packages, each with a clear responsibility:

| Package | Responsibility | Imports from |
|---|---|---|
| `@playaos/ui` | **Headless primitives.** Zero styling. Owns structure, accessibility wiring (label↔input via `htmlFor`, `aria-busy`), and behavior contracts (`forwardRef`, loading↔disabled coupling). | (nothing) |
| `@playaos/ui-default` | **DaisyUI-styled wrappers.** Vanilla Tailwind classes that match the portal's existing look. Default per-slot styles (e.g., `<h2>` heading typography on `Card` matches the legacy `SectionCard`). | `@playaos/ui` |
| `@playaos/ui-kit` | **PlayaOS-branded layer.** Token-based color overrides via CSS custom properties from `tokens.css`. `focus-visible` ring on inputs in the brand ring color. | `@playaos/ui-default` |

The portal imports from `@playaos/ui-kit` exclusively. Lower layers exist for kit authors and external consumers who want a different brand.

## Rationale

### Why headless at the bottom

Consumers occasionally need the structural contract (e.g., `Field` ensures `<label htmlFor>` is wired to its child input) without inheriting the DaisyUI styling. The headless layer keeps that contract reusable. It also forces us to think about accessibility at the bottom layer where it belongs — `htmlFor` is required at the type level in `Field`, `aria-busy` is set automatically by `Button` when `loading=true`, etc.

### Why a styled-but-unbranded middle layer

Tailwind preflight strips heading defaults, so a fully unstyled `<h2>` in `Card` renders as body text — a regression vs the legacy `SectionCard` which applied `font-semibold text-lg`. The default layer carries those baseline styles forward so visual identity holds without the brand layer needing to repeat them. It also gives external consumers (or future PlayaOS-but-not-quite apps) a starting point that doesn't require reverse-engineering brand tokens.

### Why a separate brand layer

Brand identity changes — colors, focus rings, primary button hue. The branded layer isolates those overrides via `cn()` token classNames over the default layer's classes. When a brand decision changes (e.g., switch primary from orange to indigo), it's a `tokens.css` edit, not a search-and-replace across the kit.

### Why the portal imports from `@playaos/ui-kit` (not lower layers)

A consumer that picks the wrong layer accidentally either misses brand styling (importing from `ui-default`) or misses base styles entirely (importing from `ui`). The portal is the canonical brand consumer, so its imports are pinned to `ui-kit`. The `.cursor/rules/ui-kit.mdc` rule and `llms.txt` document this so future contributors don't drift.

### What we considered and rejected

- **Single package with `variant` props.** The shadcn-style cva pattern would let us collapse to one package with variants (e.g., `<Button variant="branded primary">`). Rejected because the brand-vs-default split is *architectural*, not stylistic — they're consumed by different audiences (portal vs hypothetical external apps).
- **Headless + branded only (skip default).** Two layers would be simpler. Rejected because Tailwind preflight removes heading defaults and we kept hitting visual regressions during the pilot — the default layer absorbs those baselines so the brand layer can stay focused on color/identity.
- **Forking shadcn.** Rejected because shadcn's "copy the source into your repo" model fights workspace-package distribution and version-pinning. Workspace packages give us versioning + upgrade paths.

## Consequences

### Good

- New primitives have a clear home at each layer. The mechanical work of wiring all three layers is uniform once the first one is set.
- Brand changes are isolated to `tokens.css` + `ui-kit` overrides. No cascading edits across portal code.
- Headless layer is testable without bringing Tailwind into the test environment — `Field` and `Button` tests run against pure structural contracts.
- External consumers (e.g., a future open-source variant of PlayaOS) can pick the layer that fits their brand without forking.

### Bad

- Three packages × N components = 3N source files. Adding a primitive is more LOC than a single file would be. Mitigated by uniform pattern: each layer's wrapper is ~20 lines of `cn()` overlay on the layer below.
- Build pipeline is more complex — `pnpm build:packages` builds all three. Already in place via `tsup` per package.
- New contributors need to learn which layer to edit. Mitigated by `llms.txt` and `.cursor/rules/ui-kit.mdc`.

## How to add a new primitive

1. Headless in `packages/ui/src/Foo.tsx`. Define the prop interface with required accessibility wiring (e.g., labels, `htmlFor`, ARIA). No styling.
2. Default-styled wrapper in `packages/ui-default/src/foo.tsx`. Apply DaisyUI/Tailwind classes that match the portal's existing pattern. Pass through to the headless layer.
3. Branded wrapper in `packages/ui-kit/src/foo.tsx`. Token overlays only; pass-through re-export when DaisyUI semantics already match the brand.
4. Update each package's `index.ts` exports.
5. Update `llms.txt` and `.cursor/rules/ui-kit.mdc` with the prop reference + any anti-patterns.
6. Tests live next to the headless source (`packages/ui/src/Foo.test.tsx`) — that's where structural contracts get pinned.

## Status of adoption

As of PR #163 (PLA-428 Phase 0), six primitives ship: `Button`, `Field`, `Input`, `Select`, `PageHeader`, `Card`. One portal page (`/admin/settings/dates`) consumes the kit end-to-end. PLA-428 tracks the dogfooding strategy and forward roadmap.
