"use server";

import { db } from "@playa-os/db/client";
import { duesPayments, feeAssignments, feeTiers, pricingWindows } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

// The /admin/settings/fees page gates on hasAdminRole("finance"). Server
// actions are independently callable (Next.js exposes them as POST endpoints),
// so each action must re-check the finance role — otherwise a non-finance
// admin could mutate fee tiers via direct invocation.
async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new ValidationError("Finance role required.");
  }
  return ctx;
}

export async function updateFeeTier(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();

      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;

      await db
        .update(feeTiers)
        .set({ displayName, amount, guideline, description })
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId)));

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "updateFeeTier" },
  );
}

export async function createFeeTier(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();

      const name = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;
      const year = new Date().getFullYear();

      if (!name || !displayName || Number.isNaN(parseFloat(amount))) {
        throw new ValidationError("Name, display name, and a valid amount are required");
      }

      await db.insert(feeTiers).values({
        name,
        displayName,
        amount,
        year,
        guideline,
        description,
        orgId,
      });

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "createFeeTier" },
  );
}

export async function deleteFeeTier(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();

      // Refuse delete when the tier is referenced by any dues_payments,
      // fee_assignments, or pricing_windows for this org — preserves
      // historical FK integrity and prevents silent ON DELETE CASCADE of
      // pricing_windows. Admins should deactivate instead
      // (setFeeTierActive(id, false)).
      const [paymentRefs, assignmentRefs, pricingWindowRefs] = await Promise.all([
        db
          .select({ id: duesPayments.id })
          .from(duesPayments)
          .where(and(eq(duesPayments.feeTierId, id), eq(duesPayments.orgId, orgId)))
          .limit(1),
        db
          .select({ id: feeAssignments.id })
          .from(feeAssignments)
          .where(and(eq(feeAssignments.feeTierId, id), eq(feeAssignments.orgId, orgId)))
          .limit(1),
        db
          .select({ id: pricingWindows.id })
          .from(pricingWindows)
          .where(and(eq(pricingWindows.feeTierId, id), eq(pricingWindows.orgId, orgId)))
          .limit(1),
      ]);

      if (paymentRefs.length > 0 || assignmentRefs.length > 0 || pricingWindowRefs.length > 0) {
        throw new ValidationError(
          "This tier has pricing windows, payments, or assignments configured — deactivate it instead of deleting.",
        );
      }

      const rows = await db
        .delete(feeTiers)
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId)))
        .returning({ id: feeTiers.id });

      if (!rows.length) {
        throw new ValidationError("Tier not found.");
      }

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "deleteFeeTier" },
  );
}

export async function setFeeTierActive(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceContext();

      const rows = await db
        .update(feeTiers)
        .set({ isActive })
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId)))
        .returning({ id: feeTiers.id });

      if (!rows.length) {
        throw new ValidationError("Tier not found.");
      }

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "setFeeTierActive" },
  );
}
