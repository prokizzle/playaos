import { getPlanLimitNoun } from "@playa-os/db/plan-limit-nouns";

export interface PlanLimitErrorDetails {
  limitName: string;
  currentCount: number;
  maxAllowed: number;
  planName: string;
}

/**
 * Thrown when an org has exceeded one of its plan tier's limits. Carries
 * `code: "PLAN_LIMIT"` and the same `extra` shape as the portal's
 * ActionError descendants.
 */
export class PlanLimitError extends Error {
  readonly code = "PLAN_LIMIT" as const;
  readonly extra: PlanLimitErrorDetails;
  readonly limitName: string;
  readonly currentCount: number;
  readonly maxAllowed: number;
  readonly planName: string;

  constructor(details: PlanLimitErrorDetails) {
    const noun = getPlanLimitNoun(details.limitName, details.maxAllowed);
    super(`Your ${details.planName} plan allows ${details.maxAllowed} ${noun}. Upgrade your plan to add more.`);
    this.name = "PlanLimitError";
    this.extra = details;
    this.limitName = details.limitName;
    this.currentCount = details.currentCount;
    this.maxAllowed = details.maxAllowed;
    this.planName = details.planName;
  }
}
