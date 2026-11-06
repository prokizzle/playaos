"use server";

import { dbAdmin } from "@playa-os/db/client";
import { addOns, memberAddOns } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

// The /admin/settings/add-ons page gates on hasAdminRole("finance"). Server
// actions are independently callable (Next.js exposes them as POST endpoints),
// so each action must re-check the finance role — otherwise a non-finance
// admin could mutate add-ons via direct invocation.
async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new ValidationError("Finance role required.");
  }
  return ctx;
}

/**
 * Finance context plus the scope the page rendered (ADR-129/132). The token is re-authorized,
 * never re-read from the event cookie or the server clock: another tab may have switched events.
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

/**
 * Rows a rendered scope may edit: the event's own add-ons, or the annual year's (never
 * event-owned). Reusable organization add-ons are listed on the event path but not editable here.
 */
function ownedByScope(scope: RenderableEventScope): SQL | undefined {
  if (scope.kind === "event") return eq(addOns.eventId, scope.event.id);
  return and(eq(addOns.year, scope.year), isNull(addOns.eventId));
}

const NAME_REGEX = /^[a-z0-9_]+$/;

type PurchaseMethod = "givebutter" | "crowded" | "none";

function parsePurchaseMethod(raw: string | null): PurchaseMethod {
  if (raw !== "givebutter" && raw !== "crowded" && raw !== "none") {
    throw new ValidationError("Purchase method must be 'givebutter', 'crowded', or 'none'.");
  }
  return raw;
}

function parseAmount(raw: string | null, purchaseMethod: PurchaseMethod): string | null {
  if (raw === null || raw === "") {
    if (purchaseMethod === "none") {
      return null;
    }
    throw new ValidationError("Amount is required for purchasable add-ons.");
  }
  const parsed = Number.parseFloat(raw);
  if (Number.isNaN(parsed)) {
    throw new ValidationError("Amount must be a valid number.");
  }
  // ANY non-null amount must be positive — admin-attested (purchase_method
  // 'none') add-ons could otherwise store negative amounts.
  if (parsed <= 0) {
    throw new ValidationError("Amount must be greater than zero.");
  }
  return raw;
}

function parseExternalRef(raw: string | null, purchaseMethod: PurchaseMethod): string | null {
  const value = raw?.trim() ?? "";
  if (value === "") {
    if (purchaseMethod === "none") {
      return null;
    }
    throw new ValidationError("External reference is required for givebutter and crowded add-ons.");
  }
  return value;
}

function parseBooleanFlag(raw: string | null): boolean {
  return raw === "on" || raw === "true";
}

export async function createAddOn(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(formData.get("scope"));

      const name = ((formData.get("name") as string) ?? "").trim().toLowerCase();
      const displayName = ((formData.get("display_name") as string) ?? "").trim();
      const purchaseMethod = parsePurchaseMethod(formData.get("purchase_method") as string | null);
      const amount = parseAmount(formData.get("amount") as string | null, purchaseMethod);
      const externalRef = parseExternalRef(formData.get("external_ref") as string | null, purchaseMethod);
      const countsForTierEligibility = parseBooleanFlag(formData.get("counts_for_tier_eligibility") as string | null);
      const description = (formData.get("description") as string) || null;

      if (!name || !NAME_REGEX.test(name)) {
        throw new ValidationError("Name must be lowercase letters, digits, underscores");
      }
      if (!displayName) {
        throw new ValidationError("Display name is required.");
      }

      await dbAdmin.insert(addOns).values({
        name,
        displayName,
        description,
        amount,
        purchaseMethod,
        externalRef,
        countsForTierEligibility,
        // Event path: owned by the event, with its camp year as provenance. Annual: year only.
        eventId: scope.kind === "event" ? scope.event.id : null,
        year: scope.year,
        orgId,
      });

      invalidate.settingsAddOns();
      invalidate.memberPayDues();
    },
    { action: "createAddOn" },
  );
}

export async function updateAddOn(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(formData.get("scope"));

      const displayName = ((formData.get("display_name") as string) ?? "").trim();
      const purchaseMethod = parsePurchaseMethod(formData.get("purchase_method") as string | null);
      const amount = parseAmount(formData.get("amount") as string | null, purchaseMethod);
      const externalRef = parseExternalRef(formData.get("external_ref") as string | null, purchaseMethod);
      const countsForTierEligibility = parseBooleanFlag(formData.get("counts_for_tier_eligibility") as string | null);
      const description = (formData.get("description") as string) || null;

      if (!displayName) {
        throw new ValidationError("Display name is required.");
      }

      const rows = await dbAdmin
        .update(addOns)
        .set({ displayName, description, amount, purchaseMethod, externalRef, countsForTierEligibility })
        .where(and(eq(addOns.id, id), eq(addOns.orgId, orgId), ownedByScope(scope)))
        .returning({ id: addOns.id });

      if (!rows.length) {
        throw new NotFoundError("Add-on");
      }

      invalidate.settingsAddOns();
      invalidate.memberPayDues();
    },
    { action: "updateAddOn" },
  );
}

export async function setAddOnActive(scopeToken: string, id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      const rows = await dbAdmin
        .update(addOns)
        .set({ isActive })
        .where(and(eq(addOns.id, id), eq(addOns.orgId, orgId), ownedByScope(scope)))
        .returning({ id: addOns.id });

      if (!rows.length) {
        throw new NotFoundError("Add-on");
      }

      invalidate.settingsAddOns();
      invalidate.memberPayDues();
    },
    { action: "setAddOnActive" },
  );
}

export async function deleteAddOn(scopeToken: string, id: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScope(scopeToken);

      // Resolve the row inside the rendered scope first, so an out-of-scope id is NotFound
      // rather than disclosing whether another event's add-on has purchases.
      const target = await dbAdmin
        .select({ id: addOns.id })
        .from(addOns)
        .where(and(eq(addOns.id, id), eq(addOns.orgId, orgId), ownedByScope(scope)))
        .limit(1);
      if (target.length === 0) {
        throw new NotFoundError("Add-on");
      }

      // Refuse delete when any member_add_ons row (scoped to this org)
      // references the add-on — preserves historical integrity. Admins
      // should deactivate instead (setAddOnActive(id, false)).
      const refs = await dbAdmin
        .select({ id: memberAddOns.id })
        .from(memberAddOns)
        .where(and(eq(memberAddOns.addOnId, id), eq(memberAddOns.orgId, orgId)))
        .limit(1);

      if (refs.length > 0) {
        throw new ValidationError("This add-on has member purchases — deactivate it instead of deleting.");
      }

      const rows = await dbAdmin
        .delete(addOns)
        .where(and(eq(addOns.id, id), eq(addOns.orgId, orgId), ownedByScope(scope)))
        .returning({ id: addOns.id });

      if (!rows.length) {
        throw new NotFoundError("Add-on");
      }

      invalidate.settingsAddOns();
      invalidate.memberPayDues();
    },
    { action: "deleteAddOn" },
  );
}
