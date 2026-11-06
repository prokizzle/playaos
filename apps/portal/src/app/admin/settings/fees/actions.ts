"use server";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, commitments, duesPayments, feeAssignments, feeTiers, pricingWindows } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { tierEligibilityRules } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { feeTierScope, scopeColumns } from "./fee-scope";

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

/**
 * Finance context plus the scope the page rendered (ADR-132). The token is re-authorized, never
 * re-read from the event cookie: another tab may have switched events since render. Every read
 * and write below is limited to this scope, so an event-A form cannot touch event B's tiers.
 */
async function requireFinanceScope(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireFinanceContext();
  // requireFinanceContext threw unless hasAdminRole("finance") passed.
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, scope };
}

export async function updateFeeTier(scopeToken: unknown, id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      const displayName = formData.get("display_name") as string;
      const amount = formData.get("amount") as string;
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;

      const rows = await dbAdmin
        .update(feeTiers)
        .set({ displayName, amount, guideline, description })
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId), feeTierScope(scope)))
        .returning({ id: feeTiers.id });

      if (!rows.length) {
        throw new ValidationError("Tier not found.");
      }

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "updateFeeTier" },
  );
}

export async function createFeeTier(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      const name = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
      const displayName = ((formData.get("display_name") as string | null) ?? "").trim();
      const amountStr = ((formData.get("amount") as string | null) ?? "").trim();
      const parsedAmount = Number(amountStr);
      const guideline = (formData.get("guideline") as string) || null;
      const description = (formData.get("description") as string) || null;

      if (!name || !displayName || !amountStr || !Number.isFinite(parsedAmount) || parsedAmount < 0) {
        throw new ValidationError("Name, display name, and a valid non-negative amount are required");
      }
      if (name.startsWith("rv_")) {
        throw new ValidationError("Slug cannot start with 'rv_' — use the 'Add RV tier' form instead.");
      }

      await dbAdmin.insert(feeTiers).values({
        name,
        displayName,
        amount: String(parsedAmount),
        ...scopeColumns(scope),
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

export async function deleteFeeTier(scopeToken: unknown, id: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      // Refuse delete when the tier is referenced by any dues_payments,
      // fee_assignments, or pricing_windows for this org — preserves
      // historical FK integrity and prevents silent ON DELETE CASCADE of
      // pricing_windows. Admins should deactivate instead
      // (setFeeTierActive(id, false)).
      const [paymentRefs, assignmentRefs, pricingWindowRefs] = await Promise.all([
        dbAdmin
          .select({ id: duesPayments.id })
          .from(duesPayments)
          .where(and(eq(duesPayments.feeTierId, id), eq(duesPayments.orgId, orgId)))
          .limit(1),
        dbAdmin
          .select({ id: feeAssignments.id })
          .from(feeAssignments)
          .where(and(eq(feeAssignments.feeTierId, id), eq(feeAssignments.orgId, orgId)))
          .limit(1),
        dbAdmin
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

      const rows = await dbAdmin
        .delete(feeTiers)
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId), feeTierScope(scope)))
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

export async function updateTierEligibilityRules(
  scopeToken: unknown,
  tierId: string,
  rulesJson: string,
): Promise<{ success: boolean; error?: string }> {
  const result = await withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rulesJson);
      } catch {
        throw new ValidationError("Invalid JSON payload.");
      }

      const parsed = tierEligibilityRules.safeParse(parsedJson);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid eligibility rules.");
      }
      const rules = parsed.data;

      // Reference safety: every commitment.field must match a commitments.name
      // in the rendered scope; every add_on rule's addOnId(s) must resolve to
      // the effective add_ons rows in the same scope (ADR-129: the event's own
      // plus reusable definitions, or the annual year's). Reject early so the
      // admin sees the specific reference that's missing instead of a silent
      // FK failure later.
      const tierRows = await dbAdmin
        .select({ id: feeTiers.id })
        .from(feeTiers)
        .where(and(eq(feeTiers.id, tierId), eq(feeTiers.orgId, orgId), feeTierScope(scope)))
        .limit(1);
      const tier = tierRows[0];
      if (!tier) {
        throw new ValidationError("Tier not found.");
      }

      const commitmentFields = new Set<string>();
      const addOnIdsNeeded = new Set<string>();
      for (const rule of rules) {
        if (rule.source === "commitment") {
          commitmentFields.add(rule.field);
        } else if (rule.source === "add_on") {
          if (rule.op === "any_purchased") {
            for (const id of rule.addOnIds) addOnIdsNeeded.add(id);
          } else {
            addOnIdsNeeded.add(rule.addOnId);
          }
        }
      }

      if (commitmentFields.size > 0) {
        const rows = await dbAdmin
          .select({ name: commitments.name })
          .from(commitments)
          .where(
            and(
              eq(commitments.orgId, orgId),
              definitionScope(commitments, scopeColumns(scope)),
              inArray(commitments.name, Array.from(commitmentFields)),
            ),
          );
        const found = new Set(rows.map((r) => r.name));
        const missing = Array.from(commitmentFields).filter((n) => !found.has(n));
        if (missing.length > 0) {
          throw new ValidationError(`Unknown commitment(s): ${missing.join(", ")}.`);
        }
      }

      if (addOnIdsNeeded.size > 0) {
        // Only effective add-ons flagged counts_for_tier_eligibility may be
        // referenced. Anything else (regardless of whether it exists, incl. a
        // reusable add-on shadowed by an event-owned one of the same name) is
        // reported as "Unknown add-on(s)" so we don't leak internal flag state.
        // Shadowing is resolved over every scoped add-on, as the page does.
        const rows = await dbAdmin
          .select({
            id: addOns.id,
            name: addOns.name,
            eventId: addOns.eventId,
            countsForTierEligibility: addOns.countsForTierEligibility,
          })
          .from(addOns)
          .where(and(eq(addOns.orgId, orgId), definitionScope(addOns, scopeColumns(scope))));
        const found = new Set(
          effectiveDefinitionsByName(rows)
            .filter((r) => r.countsForTierEligibility)
            .map((r) => r.id),
        );
        const missing = Array.from(addOnIdsNeeded).filter((id) => !found.has(id));
        if (missing.length > 0) {
          throw new ValidationError(`Unknown add-on(s): ${missing.join(", ")}.`);
        }
      }

      await dbAdmin
        .update(feeTiers)
        .set({ eligibilityRules: rules })
        .where(and(eq(feeTiers.id, tierId), eq(feeTiers.orgId, orgId), feeTierScope(scope)));

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "updateTierEligibilityRules" },
  );

  if (result.success) {
    return { success: true };
  }
  return { success: false, error: result.error };
}

export async function createRvFeeTier(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      const rawName = (formData.get("name") as string)?.trim().toLowerCase().replace(/\s+/g, "_") ?? "";
      const suffix = rawName.startsWith("rv_") ? rawName.slice(3) : rawName;
      const displayName = ((formData.get("display_name") as string | null) ?? "").trim();

      const amountStr = ((formData.get("amount") as string | null) ?? "").trim();
      const parsedAmount = Number(amountStr);
      if (!suffix || !displayName || !amountStr || !Number.isFinite(parsedAmount) || parsedAmount < 0) {
        throw new ValidationError("Name, display name, and a valid non-negative amount are required");
      }
      const name = `rv_${suffix}`;

      await dbAdmin.insert(feeTiers).values({
        name,
        displayName,
        amount: String(parsedAmount),
        ...scopeColumns(scope),
        orgId,
      });

      invalidate.settingsFees();
      invalidate.memberPayDues();
    },
    { action: "createRvFeeTier" },
  );
}

export async function setFeeTierActive(scopeToken: unknown, id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      const rows = await dbAdmin
        .update(feeTiers)
        .set({ isActive })
        .where(and(eq(feeTiers.id, id), eq(feeTiers.orgId, orgId), feeTierScope(scope)))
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
