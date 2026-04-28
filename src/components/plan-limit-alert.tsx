"use client";

import { PlanLimitAlert as HeadlessPlanLimitAlert } from "@playaos/ui";

import { getPlanLimitNoun } from "@/lib/gates/plan-limit-nouns";

interface PlanLimitAlertProps {
  limitName: string;
  maxAllowed: number;
  planName: string;
  userRole: string;
}

export function PlanLimitAlert({ limitName, maxAllowed, planName, userRole }: PlanLimitAlertProps) {
  const noun = getPlanLimitNoun(limitName, maxAllowed);
  return (
    <HeadlessPlanLimitAlert
      className="alert alert-warning"
      noun={noun}
      maxAllowed={maxAllowed}
      planName={planName}
      isSuperAdmin={userRole === "super_admin"}
    />
  );
}
