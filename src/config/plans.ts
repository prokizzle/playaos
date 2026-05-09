// Compat shim — the canonical PLANS catalog now lives in @playa-os/db so
// the plan-limit gate (in the same package) and services/api can read it
// without importing from the portal. Existing portal imports of
// `@/config/plans` keep working via these re-exports.
//
// Imports from `@playa-os/db/plans` (the dedicated subpath export) rather
// than the package root so client components consuming this shim don't
// pull drizzle-orm/postgres-js into their browser bundles.
export { PLAN_IDS, PLANS, type PlanDefinition, type PlanId, toPlanId } from "@playa-os/db/plans";
