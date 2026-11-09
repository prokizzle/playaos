"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import {
  type CommitmentValue,
  NOT_TAKING_PART,
  saveMemberCommitmentValues,
} from "@playa-os/portal-data/commitments/save-member-commitments";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { explainRefusedDuesScope, type RefusedDuesScope, resolveSubmittedDuesScope } from "@/lib/submitted-dues-scope";

import { SAVE_COMMITMENTS_FAILED, STALE_COMMITMENTS_SCOPE } from "./save-commitments-messages";

/** A refused scope's form error: the read-only and non-participant refusals keep their own text. */
const REFUSED_SCOPE_ERRORS: Record<RefusedDuesScope, string> = {
  read_only: EventReadOnlyError.MESSAGE,
  not_participant: NOT_TAKING_PART,
  stale: STALE_COMMITMENTS_SCOPE,
};

/** The helper's expected refusals as the form's error text; anything unexpected is logged. */
function saveError(error: unknown): string {
  if (error instanceof ValidationError || error instanceof EventReadOnlyError) return error.message;
  if (error instanceof NotFoundError) return STALE_COMMITMENTS_SCOPE;
  logError(error, { action: "saveMemberCommitments" });
  return SAVE_COMMITMENTS_FAILED;
}

/**
 * Persists a member's commitment values for the scope the page rendered (`scope`: the page's
 * `eventScopeToken`, an event id or `annual:<year>`, re-authorized here and never re-read from the
 * request's event selection, ADR-129). The year is the one the form rendered (ADR-132): the annual
 * year while it is still the configured camp year, or the event's comparison year; never the
 * server clock. A stale scope writes nothing. The write goes through
 * `saveMemberCommitmentValues`, which validates every value against the live definitions and, on
 * an event, refuses a non-participant or an archived event under the event lock order. An invalid
 * value aborts the whole batch and writes nothing.
 */
export async function saveMemberCommitments(
  scope: string,
  values: Record<string, CommitmentValue>,
): Promise<{ success: boolean; error?: string }> {
  try {
    const { orgId, profileId, role } = await requireOrgContext();
    const submitted = await resolveSubmittedDuesScope({ orgId, profileId, role }, scope);
    if (!submitted) {
      const reason = await explainRefusedDuesScope({ orgId, profileId, role }, scope);
      return { success: false, error: REFUSED_SCOPE_ERRORS[reason] };
    }
    await saveMemberCommitmentValues(orgId, profileId, submitted, values);
  } catch (error) {
    return { success: false, error: saveError(error) };
  }

  invalidate.memberPayDues();
  invalidate.memberCommitments();
  return { success: true };
}
