/**
 * Core tenancy tables — prefer `@playa-os/db/schema/tenancy` (or a tighter
 * subpath) over `@playa-os/db/schema` when you only need org/profile identity.
 * See ADR-064.
 */
export { authSchema, authUsers } from "./auth";
export { communities } from "./communities";
export { organizations } from "./organizations";
export { profiles } from "./profiles";
