"use server";

import { dbAdmin } from "@playa-os/db/client";
import { discountCodes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

/**
 * Discount codes have no event_id column (ADR-129): they stay year-scoped. The year comes from
 * the scope the page rendered — the event's year on the event path, the configured active year
 * on the annual path — re-authorized from the submitted token, never the cookie or the clock.
 */
async function renderedScopeYear(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireAdminContext();
  // The page gates on hasAdminRole("finance"); actions are POST endpoints, so re-check it here.
  if (!(await hasAdminRole("finance"))) throw new ValidationError("Finance role required.");
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, year: scope.year };
}

export async function createDiscountCode(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, year } = await renderedScopeYear(formData.get("scope"));

      const code = (formData.get("code") as string).toUpperCase();
      const description = formData.get("description") as string;
      const discountType = formData.get("discount_type") as string;
      const discountValue = formData.get("discount_value") as string;
      const maxUses = formData.get("max_uses") ? parseInt(formData.get("max_uses") as string, 10) : null;
      const validFrom = (formData.get("valid_from") as string) || null;
      const validUntil = (formData.get("valid_until") as string) || null;

      await dbAdmin.insert(discountCodes).values({
        code,
        description,
        discountType,
        discountValue,
        maxUses,
        validFrom,
        validUntil,
        year,
        orgId,
      });

      invalidate.settingsDiscounts();
    },
    { action: "createDiscountCode" },
  );
}

export async function toggleDiscountCode(id: string, isActive: boolean, scopeToken: unknown) {
  return withErrorHandling(
    async () => {
      const { orgId, year } = await renderedScopeYear(scopeToken);

      // Scope the target to the rendered year too: a form rendered for one year must not edit
      // another year's code.
      const updated = await dbAdmin
        .update(discountCodes)
        .set({ isActive })
        .where(and(eq(discountCodes.id, id), eq(discountCodes.orgId, orgId), eq(discountCodes.year, year)))
        .returning({ id: discountCodes.id });

      if (updated.length === 0) throw new NotFoundError("Discount code", id);

      invalidate.settingsDiscounts();
    },
    { action: "toggleDiscountCode" },
  );
}
