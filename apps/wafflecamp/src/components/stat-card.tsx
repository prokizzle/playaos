// Swapped onto @playaos/ui-kit (PLA-1191). The kit stat card inherits the
// consumer's DaisyUI theme (now the Waffles pack), so this re-export keeps the
// `@/components/stat-card` import path stable while changing the implementation.
export { StatCard, type StatCardProps } from "@playaos/ui-kit";
