// PlayaOS-branded page header. The default layer already lays out the
// header correctly using DaisyUI tokens; the brand layer is currently
// a pass-through. Adding token overrides here later (e.g. brand-colored
// title with `text-[var(--playaos-color-foreground)]`) will only affect
// consumers without disturbing the headless contract.
export { PageHeader, type PageHeaderProps } from "@playaos/ui-default";
