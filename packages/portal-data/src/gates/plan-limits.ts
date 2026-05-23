// Re-export plan-limits gate from @playa-os/db for portal consumers.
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
