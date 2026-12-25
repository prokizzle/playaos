# ADR-006: UI kit dogfooding strategy — bounded pages, not atom promotion

**Status**: Accepted
**Date**: 2026-05-02
**Context**: After PR #149 split the kit into three packages, adoption stalled — only `PlanLimitAlert` and `DraggableRow` were dogfooded. PR #163 (PLA-428) restarted adoption. The question was *where* to start: promote atoms in isolation, or migrate one page end-to-end. We picked the page-migration approach. This ADR records that decision and the playbook so subsequent migrations follow the same shape.

## Decision

Migrate one **bounded admin page at a time, end-to-end**. Each migration is its own PR. New primitives get added to the kit in the same PR if the page exposes a gap; no primitives ship in advance of a real consumer.

The starting page is chosen with these criteria:
1. **Form-heavy, not display-heavy.** Forms are where the kit has the highest leverage (admin tree has 46 raw `fieldset` / 161 raw `<input>` / 65 raw `<select>` / 305 raw `<button>` patterns).
2. **Bounded scope** — one route, one component cluster, ideally <200 LOC of page + row code.
3. **Low traffic / low risk.** Avoid the dashboard, the members list, the applications list. Prefer settings pages.

The first pilot was `/admin/settings/dates` (185 LOC, six form fields, edit-row pattern, settings = low-risk).

## Rationale

### Why not "promote atoms in isolation"

The obvious-looking alternative is to take portal atoms (`PageHeader`, `SectionCard`, `StatCard`, etc.) and lift them into the kit one by one. Rejected because:

- Atoms get exercised in shallow ways when promoted in isolation — no one composes them with adjacent primitives, so API gaps don't surface.
- The kit grows but adoption doesn't — atoms sit in `@playaos/ui-kit` waiting for consumers that don't materialize because nothing forces them.
- Visual regressions are hard to catch without a real page rendering the component.

### Why "one page end-to-end"

A single bounded page is the *forcing function*: every gap surfaces immediately because the page won't render correctly until the kit covers it. PR #163 caught a real regression (`Card` slot styling — Tailwind preflight strips `<h2>` defaults) precisely because the dates page exposed it during review.

### Why form-heavy first

The admin form surface is the largest. One pilot exercised six primitives (`Button`, `Field`, `Input`, `Select`, `PageHeader`, `Card`). Subsequent migrations of similar pages will hit zero new primitives — pure consumer work, fast cadence.

### Why bounded / low-risk

The first pilot was guaranteed to surface API mistakes (pilots always do). The dates page was a settings detail page with no member-facing impact. PR #163's review found 14 distinct issues — we want that signal, not a botched headline page.

## Playbook for the next migration

1. **Pick the page.** Form-heavy, bounded, low-traffic. Inventory of remaining candidates lives in PLA-428.
2. **Audit it.** What primitives does it use? What's not in the kit? What's in the kit but doesn't quite fit the page's needs?
3. **One PR for the migration + any kit gaps it exposes.** Don't split kit additions into a separate PR — they need the page as the test consumer.
4. **Add a structural Playwright spec.** `e2e/smoke/<page>.admin.spec.ts` (the suffix is required for project discovery in `playwright.config.ts`). Assert the migrated primitives render their semantic markup (PageHeader's `<h1>`, Card's `<h2>`, Field's label-input wiring via `getByLabel`).
5. **Visual check in dev.** Default layer matches DaisyUI; visual diff should be zero. If not, the kit's default layer is missing a baseline style — fix it in `ui-default`, not in the page.

## When to add a new primitive

A new primitive is justified when **at least one of**:
- The page uses a pattern that's repeated across the codebase 5+ times (count via grep).
- The pattern requires structural correctness that's easy to get wrong inline (e.g., label↔input wiring, ARIA attributes).
- The pattern needs branded styling (focus rings, primary button color) that should be centralized.

A primitive is NOT justified when:
- It's a single-use composition (just inline it).
- It's a minor styling variation over an existing primitive (use `className` overrides).
- It's truly bespoke (e.g., a marketing-page hero) — those stay in the consuming app.

## When NOT to migrate

Some patterns shouldn't move into the kit yet:
- **Checkboxes** — sufficiently different layout from `Field`+`Input` that wedging them in would distort the API. Keep inline DaisyUI until the kit grows a `Checkbox` molecule.
- **Modals/Dialogs** — large surface area; should be a separate ADR + planning PR.
- **DataTable filters/search** — DataTable lives in the kit but the surrounding chrome (filters, search inputs, bulk action bar) is its own complexity. Tackle as a dedicated phase.

## Consequences

### Good

- Migration cadence is predictable: one page, one PR, one round of review polish.
- Kit grows in step with real consumers — no speculative primitives.
- Visual identity holds because each migration has a real page as the regression check.
- Review surfaces issues early — PR #163 was 15 review threads but every one was actionable, not bikeshedding.

### Bad

- Slower than a "lift everything at once" sprint. ~1 PR per page, ~1 page per cycle iteration.
- Cross-page consistency requires discipline — if migration #2 needs a slightly different `Field` API, we have to either extend the existing one or lock in the discipline of "no per-page forks". Mitigated by code review.
- Some pages will need primitives we don't have yet. Those PRs are bigger. The pilot (PR #163) added six primitives; future migrations should be much smaller as the kit fills out.

## Anti-patterns to avoid

These came up during the PR #163 pilot and are worth pinning:

1. **Don't split the kit work and the page migration into separate PRs.** The page is the test consumer; without it, kit additions ship blind.
2. **Don't pre-promote atoms speculatively.** Each addition needs a real consumer in the same PR.
3. **Don't migrate the highest-traffic pages first.** They're the worst place to discover that a primitive's API is wrong.
4. **Don't introduce new abstractions during a migration.** No `cva`, no FormProvider wrappers, no headless component libraries. Match the established `cn()` + variant-to-class pattern.

## Tracking

PLA-428 is the epic. Each subsequent migration files its own Linear issue under that epic. The list of remaining form-heavy admin pages is maintained in PLA-428's description.

**Update 2026-12-25:** `PlanLimitAlert` and `PlanBadge` were removed from the kit with plan-limit enforcement.
