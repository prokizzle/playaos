"use server";

import { dbAdmin } from "@playa-os/db/client";
import { discountCodeEvents, discountCodes } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { type DiscountScope, discountScopeWhere } from "./discount-scope";

/**
 * The scope the page rendered, re-authorized from the submitted token, never the cookie or the
 * clock (ADR-132). An event scope manages the codes linked to it in `discount_code_events`; the
 * annual path manages the configured year's codes (ADR-129, playa-0i3qp.11.11).
 */
async function renderedDiscountScope(scopeToken: unknown): Promise<{ orgId: string; scope: DiscountScope }> {
  const { orgId, profileId, role } = await requireAdminContext();
  // The page gates on hasAdminRole("finance"); actions are POST endpoints, so re-check it here.
  if (!(await hasAdminRole("finance"))) throw new ValidationError("Finance role required.");
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return {
    orgId,
    scope: scope.kind === "event" ? { kind: "event", eventId: scope.event.id } : { kind: "annual", year: scope.year },
  };
}

export async function createDiscountCode(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await renderedDiscountScope(formData.get("scope"));

      const code = (formData.get("code") as string).toUpperCase();
      const description = formData.get("description") as string;
      const discountType = formData.get("discount_type") as string;
      const discountValue = formData.get("discount_value") as string;
      const maxUses = formData.get("max_uses") ? parseInt(formData.get("max_uses") as string, 10) : null;
      const validFrom = (formData.get("valid_from") as string) || null;
      const validUntil = (formData.get("valid_until") as string) || null;

      // An event-owned code carries no year and is linked to the event in the same transaction,
      // as the scholarship provider writer does; an annual code carries the year.
      try {
        await dbAdmin.transaction(async (tx) => {
          const [created] = await tx
            .insert(discountCodes)
            .values({
              code,
              description,
              discountType,
              discountValue,
              maxUses,
              validFrom,
              validUntil,
              year: scope.kind === "annual" ? scope.year : null,
              orgId,
            })
            .returning({ id: discountCodes.id });
          if (!created) throw new Error("Discount insert returned no row");
          if (scope.kind === "event") {
            await tx.insert(discountCodeEvents).values({ orgId, discountCodeId: created.id, eventId: scope.eventId });
          }
        });
      } catch (err) {
        // discount_codes_org_id_code_key: one code per camp, case-insensitive.
        if (isUniqueViolation(err)) throw new ConflictError(`Discount code "${code}" already exists`);
        throw err;
      }

      invalidate.settingsDiscounts();
    },
    { action: "createDiscountCode" },
  );
}

export async function toggleDiscountCode(id: string, isActive: boolean, scopeToken: unknown) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await renderedDiscountScope(scopeToken);

      // Scope the target too: a form rendered for one event or year must not edit another's code.
      const updated = await dbAdmin
        .update(discountCodes)
        .set({ isActive })
        .where(and(eq(discountCodes.id, id), discountScopeWhere(orgId, scope)))
        .returning({ id: discountCodes.id });

      if (updated.length === 0) throw new NotFoundError("Discount code", id);

      invalidate.settingsDiscounts();
    },
    { action: "toggleDiscountCode" },
  );
}
