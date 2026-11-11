import type { Tx } from "@playa-os/db";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { type ParticipationScope, writeParticipation } from "../participation/write";

/**
 * The best-effort `.catch` for marking the shelter wizard done after a shelter write commits. The
 * write itself is never undone. An archived event refuses the flag (`EventReadOnlyError`, ADR-132):
 * that is an expected outcome, not an error, so it is not logged.
 */
export function logWizardDoneFailure(action: string, extra: Record<string, unknown>) {
  return (error: unknown): void => {
    if (error instanceof EventReadOnlyError) return;
    logError(error, { action, extra });
  };
}

/**
 * Mark the member's shelter wizard done through the shared participation writer
 * (playa-0i3qp.11.5.5). An event shelter writes that event's camp details, and the annual row only
 * when the event is its year's single main event. A legacy shelter writes its year, which the
 * writer mirrors onto the year's main event. Run it inside the caller's transaction.
 *
 * It never creates a participation. A member with none on the event gets no flag; that is logged
 * under `action`, since the wizard then shows as not done.
 */
export async function writeShelterWizardDone(
  tx: Tx,
  target: { orgId: string; profileId: string; scope: ParticipationScope },
  action: string,
  extra: Record<string, unknown>,
): Promise<void> {
  const result = await writeParticipation(tx, target, { shelterWizardDone: true }, { create: false });
  if (result.event.status === "skipped" && result.event.reason === "no_participation") {
    logError(new Error("Shelter wizard not marked done: the member has no participation in this event"), {
      action,
      extra: { ...extra, orgId: target.orgId, profileId: target.profileId, scope: target.scope },
    });
  }
}
