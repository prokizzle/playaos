// Re-export plan-limits gate from @playa-os/db for portal consumers.
export {
  checkPlanLimit,
  getPlanLimitNoun,
  type LimitName,
  PlanLimitError,
  type PlanLimitErrorDetails,
  runWithCapGate,
} from "@playa-os/db";
