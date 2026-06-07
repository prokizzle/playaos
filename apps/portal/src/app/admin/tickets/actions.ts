"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { type TicketStatus, ticketStatusSchema } from "./ticket-statuses";

export async function updateTicketStatus(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ValidationError("No active camp year");

      // V3: Zod-validated FormData — rejects empty/garbage userId and
      // unknown status values instead of silently returning (V2 behavior).
      const userId = formData.get("userId");
      if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new ValidationError("User ID is required");
      }

      let status: TicketStatus | null = null;
      const rawStatus = formData.get("status");
      if (typeof rawStatus === "string" && rawStatus.length > 0) {
        const parsed = ticketStatusSchema.safeParse(rawStatus);
        if (!parsed.success) throw new ValidationError("Invalid ticket status");
        status = parsed.data;
      }

      const rawConfirmation = formData.get("confirmationNumber");
      const confirmationNumber =
        typeof rawConfirmation === "string" && rawConfirmation.length > 0 ? rawConfirmation : null;

      await upsertCampYear(userId, activeYear.year, orgId, {
        ticketStatus: status,
        ticketConfirmationNumber: confirmationNumber,
      });

      invalidate.adminTickets();
    },
    { action: "updateTicketStatus" },
  );
}
