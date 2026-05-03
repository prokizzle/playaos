# ADR-007: `@playaos/sdk` — fourth SDK tier for external embed

**Status**: Accepted
**Date**: 2026-05-03
**Context**: PlayaOS Pre-Burn Launch needs camps to embed PlayaOS into their own marketing sites. The 3-tier UI kit (`@playaos/ui` / `@playaos/ui-default` / `@playaos/ui-kit`) shipped via PLA-360 + PLA-428 serves the portal-internal app, where direct DB access and server actions are available. External camps live in a different runtime — Vercel sites that talk to PlayaOS over the API. They need a different surface: drop-in components wired to an opaque API client, with auth, realtime, and theming handled for them. PR #183 (PLA-456) introduces a new top-level package `packages/sdk/` to fill that gap. Per `.cursor/rules/auto-adr.mdc`, a new `packages/*` directory triggers an ADR.

## Decision

Add a fourth SDK tier — `@playaos/sdk` — layered on top of the existing 3-tier kit and `@playaos/api-client`. The full layering is:

| Package | Tier | Audience | What it ships |
|---|---|---|---|
| `@playaos/ui` | Headless | Kit authors, advanced consumers | Structure + a11y wiring, zero styling |
| `@playaos/ui-default` | DaisyUI base | Kit authors, neutral-brand consumers | Default styles |
| `@playaos/ui-kit` | PlayaOS-branded | Portal app, branded consumers | Brand tokens, focus rings, identity |
| `@playaos/api-client` | API client | Anyone calling the API | Typed client; no React |
| **`@playaos/sdk`** | **Embed surface** | **External camps embedding PlayaOS** | **Provider + hooks + drop-ins** |

The `@playaos/sdk` package follows the Stripe / Clerk / Supabase pattern: a single root `<PlayaOSProvider>` holds config + a memoized API client, descendant hooks consume the client + cache results, and drop-in domain components compose the hooks with `@playaos/ui-kit` primitives. v1 ships only the Provider (PLA-456); hooks (PLA-457), the first drop-in (PLA-458), and the appearance theme system (PLA-459) follow.

The package is **ESM-only**, mirroring `@playaos/api-client` — see "ESM-only" below.

## Rationale

### Why a separate package, not new exports on the existing kit

The 3-tier kit is built around pure renderers — `Field`, `Card`, `Button`, etc. — that take no opinion on data fetching, auth, or transport. Adding `@playaos/api-client` as a kit dependency would couple the headless tier to React + the API surface, which:
- Bloats consumers who just want primitives (the portal pulls api-client transitively for nothing)
- Inverts the layering — primitives shouldn't know about HTTP
- Forces all kit consumers onto the same auth model (API key) when the portal uses Clerk session auth

A separate package keeps `@playaos/ui` etc. pure and lets `@playaos/sdk` make embed-specific choices (API key auth, `<Provider>` requirement, Stripe Elements dynamic imports later) without polluting the lower tiers.

### Why ESM-only

`@playaos/api-client` ships ESM-only. If `@playaos/sdk` shipped a CJS bundle that externalized api-client, the bundle would emit `require("@playaos/api-client")` and crash with `ERR_REQUIRE_ESM` for any CJS consumer at runtime — a broken artifact that passes build. The options are (1) drop CJS from sdk, (2) add CJS to api-client too, or (3) inline-bundle api-client into the sdk's CJS output. We took (1): the target consumers (Next.js 16 App Router on Vercel) are ESM-native, and shipping a working artifact beats shipping a broken one for the rare CJS holdout. If a consumer ever surfaces who genuinely needs CJS, we revisit by adding CJS to api-client first (option 2) and re-enabling sdk's CJS bundle.

### Why Provider + hooks + drop-ins (not just hooks, not just drop-ins)

- **Hooks-only** (Apollo Client style) gives camps maximum flexibility but forces every camp to build their own UI — loses the value proposition for camps without dev teams.
- **Drop-ins-only** (Snipcart style) is the fastest install but blocks camps who want their own design system.
- **Hybrid with hooks as escape hatch** (Stripe / Clerk / Supabase) covers both audiences: camps with no design team drop in `<DuesPaymentWidget>` and ship; camps with designers use `useDuesStatus()` and bring their own UI built on `@playaos/ui-kit` primitives if they want consistent styling.

The hybrid is the only one that doesn't force a re-architecture later.

### Why `workspace:*` for the api-client dep

Inside the monorepo, every change to `@playaos/api-client` needs to flow into `@playaos/sdk` immediately so SDK contributors see real types and runtime behavior. `workspace:*` resolves to the local source via pnpm; on publish, pnpm rewrites this to a real version range. Same convention as `@playaos/ui-default`'s `@playaos/ui` dep.

### Why `organization` is a slug (validated)

The Provider derives the API base URL by interpolating `organization` into a hostname template (`https://{organization}.playaos.app`). Without validation, a value like `evil.com/path` interpolates into the host and routes authenticated requests to the wrong domain. The Provider validates `organization` against a strict slug shape (`/^[a-z0-9-]+$/`) before using it; if a consumer needs an unusual host (staging, self-hosted), they pass `baseUrl` explicitly and the slug check is skipped.

### What we considered and rejected

- **Bundle the SDK into the api-client.** Rejected — api-client is framework-agnostic on purpose. A camp that uses Vue or vanilla JS should still be able to use api-client.
- **Make the SDK depend on the portal's internal `@/lib/api/auth`.** Rejected — that lib resolves Clerk session, which doesn't exist in an external camp's site. The SDK uses API key auth only.
- **Ship a Storybook of drop-ins now.** Deferred — there's only the Provider in v1. Storybook makes sense once 2-3 drop-ins exist.

## Consequences

### Now

- Adds one workspace package; no schema, infra, or auth changes
- Portal `next.config.mjs` lists `@playaos/sdk` in `transpilePackages` even though the portal doesn't consume it yet — keeps it ready when dogfood happens
- vitest alias for `@playaos/sdk` added to root `vitest.config.ts` so future SDK consumers get fast test resolution

### Later

- v1 closeout (PLA-457 hooks, PLA-458 first drop-in, PLA-459 appearance, PLA-460 docs + example) takes ~4–6 weeks
- npm publish flow + semver discipline (deferred to v2) — once `@playaos/sdk` has external consumers, breaking changes hurt real customers
- Vercel Marketplace listing (deferred) — one-click install with auto env-var configuration

### Reversibility

Low cost to reverse: if the embed strategy changes (e.g., camps end up wanting a no-code config UI instead of npm install), `packages/sdk/` can be deprecated without touching the portal or the existing 3-tier kit.
