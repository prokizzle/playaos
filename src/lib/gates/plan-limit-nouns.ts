// Compat shim — getPlanLimitNoun now lives in @playa-os/db (alongside the
// gate that uses it). Existing portal imports from this path keep working
// via the re-export.
//
// Imports from `@playa-os/db/plan-limit-nouns` (the dedicated subpath
// export) rather than the package root so client components consuming
// this shim — e.g. plan-limit-alert.tsx — don't pull drizzle-orm/postgres-js
// into their browser bundles.
export { getPlanLimitNoun } from "@playa-os/db/plan-limit-nouns";
