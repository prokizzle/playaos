// PlayaOS-branded card. DaisyUI's card classes already inherit the
// consumer's theme through `bg-base-100`; no brand override needed yet.
// Pass-through re-export keeps the consumer-facing import path uniform
// (`@playaos/ui-kit`) so future brand overrides land without callsite churn.
export { Card, type CardProps } from "@playaos/ui-default";
