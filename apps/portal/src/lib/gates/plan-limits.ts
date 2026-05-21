// Compat shim — the canonical plan-limits gate now lives in @playa-os/db
// so services/api can apply it on tRPC and REST routes. Existing portal
// imports of these symbols from `@/lib/gates/plan-limits` keep working.
export {
  ADMIN_CAP_STATUSES,
  checkPlanLimit,
  getPlanLimitNoun,
  type LimitName,
  MEMBER_CAP_STATUSES,
  PlanLimitError,
  type PlanLimitErrorDetails,
  runWithCapGate,
  runWithOrgLock,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
  type Tx,
} from "@playa-os/db";
