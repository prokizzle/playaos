// Re-export the canonical `cn` from @playaos/ui-kit (PLA-595). Keeping the
// existing import path (`@/lib/utils`) avoids a churning callsite migration
// across the app while still removing the local duplicate.
export { cn } from "@playaos/ui-kit";
