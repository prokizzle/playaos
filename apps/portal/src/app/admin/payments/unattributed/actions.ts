"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  DISMISS_NOTE_MAX_LENGTH,
  dismissUnattributedPayment,
  type RerunOutcome,
  rerunUnattributedPayment,
} from "@playa-os/portal-data/payments/unattributed-queue";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

import { requireFinanceOrgCaller } from "@/lib/finance-payments-scope";

const markerKeySchema = z.string().trim().min(1, "Marker is required").max(200);

const dismissSchema = z.object({
  markerKey: markerKeySchema,
  note: z.string().trim().max(DISMISS_NOTE_MAX_LENGTH).nullish(),
});

/** Close an open unattributed payment marker as dismissed (playa-0i3qp.11.69). */
export async function dismissUnattributed(input: { markerKey: string; note?: string | null }) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireFinanceOrgCaller();
      const parsed = dismissSchema.safeParse(input);
      if (!parsed.success) throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      const { markerKey, note } = parsed.data;

      const dismissed = await dismissUnattributedPayment(dbAdmin, {
        orgId,
        markerKey,
        profileId,
        note: note || null,
      });
      if (!dismissed) throw new NotFoundError("This payment is no longer in the queue");

      logInfo("Unattributed payment dismissed", {
        action: "dismissUnattributed",
        extra: { orgId, markerKey, profileId },
      });
      invalidate.adminUnattributedPayments();
      return { dismissed: true };
    },
    { action: "dismissUnattributed" },
  );
}

/**
 * Re-run the payment's processor on its stored webhook data, after the admin fixed the mapping.
 * The processor locks and writes inside its own transaction; this action adds none.
 */
export async function rerunUnattributed(input: { markerKey: string }) {
  return withErrorHandling(
    async (): Promise<RerunOutcome> => {
      const { orgId, profileId } = await requireFinanceOrgCaller();
      const parsed = markerKeySchema.safeParse(input.markerKey);
      if (!parsed.success) throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      const markerKey = parsed.data;

      const outcome = await rerunUnattributedPayment(dbAdmin, orgId, markerKey);
      logInfo("Unattributed payment re-run", {
        action: "rerunUnattributed",
        extra: {
          orgId,
          markerKey,
          profileId,
          outcome: outcome.kind,
          ...(outcome.kind === "refused" || outcome.kind === "still_unattributed" ? { reason: outcome.reason } : {}),
        },
      });
      if (outcome.kind === "attributed" || outcome.kind === "dismissed" || outcome.kind === "still_unattributed") {
        invalidate.adminUnattributedPayments();
        invalidate.adminPayments();
      }
      return outcome;
    },
    { action: "rerunUnattributed" },
  );
}
