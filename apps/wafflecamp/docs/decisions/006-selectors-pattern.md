# ADR: Colocated `*.selectors.ts` modules for pure derivation logic

## Status

Accepted (introduced 2026-04-27 as part of the WAFW-340 branch coverage push)

## Context

Several large, complex files in this codebase mix pure derivation logic with
side-effectful or render-dependent code:

- React Server/Client components compute derived display values inline (JSX
  IIFEs, `useMemo` callbacks).
- Server actions interleave validation logic, Supabase calls, and contract
  enforcement.
- Webhook handlers mix payload parsing with side-effect dispatch.

Every additional branch added to these files is hard to test directly —
testing requires mocking Supabase chains, rendering React trees, or simulating
HTTP requests, even when the branch itself is pure logic. This made it
expensive to raise branch coverage past ~78% and made the logic hard to read
in isolation.

## Decision

When a non-trivial chunk of pure (deterministic, no I/O, no React state) logic
lives inside a component / action / webhook / query module:

1. **Extract** it into a sibling file named `<original>.selectors.ts`
   (or `.selectors.tsx` if it returns JSX, though that's rare).
2. **Co-locate** the new file next to the source file. Do not move selectors
   into a shared `lib/selectors/` directory — they're owned by the same
   feature and travel with it.
3. **Test** the selector with a sibling `<original>.selectors.test.ts` file.
   Prefer many small unit tests over one fat integration test.
4. **Re-import** the extracted helpers back into the original file. The
   public API of the original module should not change.

### What belongs in a selector

- Pure derivation: `(input) => output` with no side effects.
- Display formatting: dates, currency, labels, pluralization.
- Predicate computations: `shouldShow…`, `compute…`, `derive…`, `is…`,
  `has…`, `validate…` (when validation throws nothing and returns a result
  object).
- Pure transforms over arrays / objects.

### What does NOT belong

- Anything that calls `supabase`, `fetch`, `cookies()`, or other server APIs.
- React state setters, event handlers, lifecycle effects.
- Functions that throw `ActionError` / `ValidationError` etc. (those belong
  with the action). Pure-validation predicates that return a `Result`-like
  shape are fine.
- One-off helpers used in a single place — only extract once a function has
  meaningful complexity or 2+ callers.

## Naming conventions

| Pattern | Example |
|---|---|
| File | `arrival-departure-section.selectors.ts` |
| Test file | `arrival-departure-section.selectors.test.ts` |
| Function names | `deriveTransportPanelVisibility`, `validateTravelDates`, `shouldShowAirTravelNotice`, `formatTransactionDate`, `buildInitials`, `computeHasSocials` |

Prefer verbs at the front: `derive…`, `compute…`, `format…`, `build…`,
`should…`, `validate…`, `is…`, `has…`.

## When to extract

Triggers (any one is enough):

- A JSX IIFE more than 3 lines.
- A `useMemo` body more than 5 lines that's pure.
- A `function` defined inside a component body that doesn't close over
  state/props (could be a top-level pure function).
- A switch / lookup table inside a render.
- Logic that's hard to unit-test because it requires mounting React or
  mocking Supabase, but is genuinely deterministic.

## Examples in this codebase

- `src/app/(portal)/member/profile/components/arrival-departure-section.selectors.ts`
- `src/app/(portal)/member/onboarding/shelter-wizard.selectors.ts`
- `src/lib/webhooks/givebutter.selectors.ts`
- `src/lib/notifications/dispatcher.selectors.ts`
- `src/components/member/directory-profile-card.selectors.ts`
- `src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.selectors.ts`
- `src/app/(portal)/member/profile/components/profile-form.selectors.ts`

## Consequences

**Positive:**
- Branch coverage of pure logic rises from "expensive to test" to "trivial to
  test" — measured ~8× density for selector tests vs. component-render tests
  and ~50× density vs. server-action mock tests.
- Component / action / webhook files shrink to mostly side-effect glue.
- Logic is reviewable in isolation.
- New contributors find pure helpers without spelunking into 600-line
  components.

**Negative:**
- More files to navigate. Mitigated by colocation (`Cmd+P` to the file you're
  editing usually surfaces the selectors file too).
- Risk of premature extraction. Reviewers should push back when a selector
  has only one trivial caller.
- Type imports may need updating across consumers when selector signatures
  change. Tooling (rename refactor in IDE) handles this in practice.

## Owners

Pattern evolution: anyone touching the relevant feature area. When the
pattern needs a meaningful change (new naming convention, new "what doesn't
belong" rule), update this ADR in the same PR.
