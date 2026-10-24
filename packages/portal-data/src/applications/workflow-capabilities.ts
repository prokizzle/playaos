import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  isValidTransition,
} from "../contracts/application-status";

export interface ApplicationWorkflowCapabilities {
  transitions: { to: "approved" | "rejected" | "waitlisted" | "interviewed"; enabled: boolean; reason?: string }[];
  invite: { enabled: boolean; reason?: string };
  interviewNote: { enabled: boolean; reason?: string };
  annotations: { notes: boolean; tags: boolean; scores: boolean };
}

/** Advisory snapshot of known preconditions; mutations recheck policy and transactional limits. */
export function getApplicationWorkflowCapabilities(input: {
  status: string | null;
  agreesToPrinciples?: boolean | null;
  canWrite: boolean;
}): ApplicationWorkflowCapabilities {
  const status = APPLICATION_STATUSES.find((value) => value === input.status);
  const denied = !input.canWrite
    ? "Application write permission required"
    : !status
      ? "Application status unavailable"
      : undefined;
  const project = (check: { allowed: boolean; reason?: string }) =>
    denied
      ? { enabled: false, reason: denied }
      : check.allowed
        ? { enabled: true }
        : { enabled: false, reason: check.reason };
  const current: ApplicationStatus = status ?? "draft";
  return {
    transitions: (["approved", "rejected", "waitlisted", "interviewed"] as const).map((to) => ({
      to,
      ...project(
        to === "approved"
          ? canApprove(current, input.agreesToPrinciples ?? null)
          : to === "interviewed"
            ? canMarkInterviewComplete(current)
            : { allowed: isValidTransition(current, to), reason: `Cannot transition from ${current} to ${to}` },
      ),
    })),
    invite: project(canSendInterviewInvite(current)),
    interviewNote: project({ allowed: true }),
    annotations: { notes: input.canWrite, tags: input.canWrite, scores: input.canWrite },
  };
}
