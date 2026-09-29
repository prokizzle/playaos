# Waffles tenant merge — Phase 4 closure (PLA-1171)

**Status**: token pack + atom swaps + visual baselines landed; the dogfood pixel-budget sign-off is Nick's.
**Date**: 2026-09-29.
**Exit criterion**: Nick dogfoods and does not say "this looks like PlayaOS."

## AC status

| AC | Status | Evidence |
|---|---|---|
| `waffles` token pack (color, type, radius, spacing) matches the current DaisyUI theme | MET | `packages/ui-kit/src/appearance/waffles.css` (+ `waffles.test.ts`, `__snapshots__`) ships `waffles-light`/`waffles-dark` and the `--playaos-*` overrides, exported as `@playaos/ui-kit/appearance/waffles.css` (PLA-1190). waffles-admin consumes `@playaos/ui-kit ^0.2.2` (0.2.2 after 0.2.0/0.2.1 deprecation, PLA-1256). |
| Atoms swapped first: Button, Input, Badge, Card, DataTable, PageHeader, AdminShellLayout, MemberShellLayout | MET | waffles-admin merged the appearance wiring, DataTable swap, and admin/member shell swaps (PLA-1191: #610, #611, #612). |
| Playwright screenshots on `/member/dashboard`, `/member/directory`, `/member/pay-dues`, `/admin/members`, `/admin/applications`, `/apply` | MET | Visual baselines generated and dogfooded (PLA-1273 / #618); specs under waffles-admin `e2e/`. |
| Pixel budget agreed with Nick on dogfood | **NEEDS NICK** | The one open item — see sign-off below. |
| Marketing/Sanity untouched | MET | waffles-admin keeps `sanity/*`, `studio`, `(marketing)`/`(external)` per the freeze; ADR-085 defers marketing to after the ops cutover. |

## What Phase 4 still needs from Nick

Dogfood each of the six baseline routes in the Waffles appearance and record the pixel budget (or "ship it"). That sign-off is the only thing keeping PLA-1171 from Done.

## Related

- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) (PLA-1176)
- [Waffles Phase 0 gate](waffles-phase-0-gate.md) (PLA-1167)
- [Waffles Phase 1 closure](waffles-phase-1-closure.md) (PLA-1168)
- [ADR-005: ui-kit three-tier architecture](../decisions/005-ui-kit-three-tier-architecture.md)
- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
