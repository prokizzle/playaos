"use client";

import { getPlanLimitNoun } from "@/lib/gates/plan-limit-nouns";

interface PlanLimitAlertProps {
  limitName: string;
  currentCount: number;
  maxAllowed: number;
  planName: string;
  userRole: string;
}

export function PlanLimitAlert({ limitName, maxAllowed, planName, userRole }: PlanLimitAlertProps) {
  const noun = getPlanLimitNoun(limitName, maxAllowed);
  const isSuperAdmin = userRole === "super_admin";

  return (
    <div className="alert alert-warning" role="alert">
      <div>
        <p>
          Your {planName} plan allows {maxAllowed} {noun}.{" "}
          {isSuperAdmin ? (
            <a href="/billing" target="_blank" rel="noopener noreferrer" className="link font-semibold">
              Upgrade your plan
            </a>
          ) : (
            <span>Ask your organization owner to upgrade.</span>
          )}
        </p>
      </div>
    </div>
  );
}
