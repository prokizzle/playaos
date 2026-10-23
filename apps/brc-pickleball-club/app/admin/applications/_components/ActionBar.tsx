"use client";

import { StatusTransition } from "@playaos/ui";
import { transitionApplication } from "../actions";

export function ActionBar({ applicationId, currentStatus }: { applicationId: string; currentStatus: string | null }) {
  return (
    <StatusTransition
      applicationId={applicationId}
      currentStatus={currentStatus ?? "pending"}
      availableTransitions={["invite_sent", "approved", "waitlisted", "rejected"]}
      action={transitionApplication}
    />
  );
}
