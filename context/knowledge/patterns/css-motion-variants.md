# Pattern: CSS Motion Variants

## Description

Subtle UI motion uses named CSS class variants (`staggerContainer`, `staggerItem`,
`cardHover`, `scaleIn`, `slideUp`, `buttonPress`) from `@playaos/ui-kit`. No
`motion/react` on these surfaces.

## When to Use

Dashboard tile grids, interactive cards, toasts, DaisyUI modals, and primary-button
press feedback.

## Pattern

Import the named variant and compose it with `cn()`. Keep motion on the leaf (the
link, card, toast, or button) — not a layout wrapper.

DaisyUI native `<dialog className="modal">` is not wrapped in JS animation. Enter
uses `@starting-style` on `.modal-box` in app globals (ADR-039).

Reduced motion is handled by `motion-reduce:` utilities plus the
`prefers-reduced-motion` guards in app globals and `tokens.css`.

## Example

```tsx
import { cardHover, cn, staggerContainer, staggerItem } from "@playaos/ui-kit";

<div className={cn("grid gap-3", staggerContainer)}>
  <Link href="/admin/members" className={cn(staggerItem, cardHover)}>
    …
  </Link>
</div>
```

## Related

- [ADR-039: CSS-first animation strategy](../../../docs/decisions/039-css-first-animation-strategy.md)
- [Feature: Reporting and Audit](../../intent/feature-reporting-and-audit.md)
