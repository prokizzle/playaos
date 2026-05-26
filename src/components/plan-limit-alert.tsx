"use client";

import { PlanLimitAlert as KitPlanLimitAlert } from "@playaos/ui-kit";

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
    <KitPlanLimitAlert
      noun={noun}
      maxAllowed={maxAllowed}
      planName={planName}
      isSuperAdmin={userRole === "super_admin"}
    />
  );
}
