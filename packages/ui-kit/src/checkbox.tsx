// PlayaOS-branded checkbox. DaisyUI's `checkbox-*` tokens already inherit
// the consumer's theme through `bg-base-100` / `border-base-300`; no brand
// override needed yet. Pass-through re-export keeps the consumer-facing
// import path uniform (`@playaos/ui-kit`) so future brand overrides land
// without callsite churn.
export { Checkbox, type CheckboxProps, type CheckboxSize, type CheckboxVariant } from "@playaos/ui-default";
