"use server";

import { redirect } from "next/navigation";

import { EVENTS, track } from "@/lib/analytics";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertValidScholarshipTransition, type ScholarshipStatus } from "@/lib/contracts";
import { assertScholarshipPaymentConsistency } from "@/lib/contracts/cross-entity";
import { ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrap, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logWarning } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { GivebutterClient } from "@/lib/givebutter/client";
import { GivebutterApiError } from "@/lib/givebutter/errors";
import type { GbDiscountCode } from "@/lib/givebutter/schemas";
import { requireNotInMaintenanceMode, requireScholarshipsNotInMaintenanceMode } from "@/lib/maintenance-mode";
import {
  hasSucceededPayment,
  NO_SUCCEEDED_PAYMENT_MESSAGE,
  PAYMENT_LOOKUP_DEGRADED_MESSAGE,
} from "@/lib/payments/succeeded-payments";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
import { resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
  /** ADR-132: names the event when the year has several. */
  eventId?: string;
}

// Interface for scholarship data (until migration is applied and types regenerated)
interface Scholarship {
  id: string;
  user_id: string;
  promo_code: string;
  discount_amount: number;
  givebutter_discount_code_id: number | null;
  reason: string | null;
  status: "assigned" | "used" | "expired";
  year: number;
  used_at: string | null;
  created_at: string;
  updated_at: string;
  givebutter_active: boolean | null;
  givebutter_used: number | null;
  givebutter_last_synced_at: string | null;
}

interface GivebutterActiveTierRow {
  campaign_id: number;
  item_id: number;
}

interface GivebutterCampaignRow {
  status: string;
}

const DUPLICATE_DISCOUNT_CODE_PATTERNS = [/duplicate/i, /already been taken/i, /already exists/i, /must be unique/i];

/** Givebutter refuses DELETE when the discount code has already been redeemed/used. */
const UNDELETABLE_DISCOUNT_CODE_PATTERNS = [
  /cannot delete/i,
  /can't delete/i,
  /already used/i,
  /has been used/i,
  /used code/i,
  /not deletable/i,
  /in use/i,
];

function textLooksLikeDuplicateDiscountCode(value: string): boolean {
  return DUPLICATE_DISCOUNT_CODE_PATTERNS.some((pattern) => pattern.test(value));
}

function textLooksLikeUndeletableDiscountCode(value: string): boolean {
  return UNDELETABLE_DISCOUNT_CODE_PATTERNS.some((pattern) => pattern.test(value));
}

function responseBodyContainsMatchingText(
  value: unknown,
  matcher: (text: string) => boolean,
  seen = new Set<unknown>(),
): boolean {
  if (typeof value === "string") return matcher(value);
  if (value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);

  if (Array.isArray(value)) {
    return value.some((item) => responseBodyContainsMatchingText(item, matcher, seen));
  }

  return Object.values(value as Record<string, unknown>).some((item) =>
    responseBodyContainsMatchingText(item, matcher, seen),
  );
}

function responseBodyContainsDuplicateDiscountCode(value: unknown, seen = new Set<unknown>()): boolean {
  return responseBodyContainsMatchingText(value, textLooksLikeDuplicateDiscountCode, seen);
}

function isDuplicateDiscountCodeError(error: GivebutterApiError): boolean {
  return responseBodyContainsDuplicateDiscountCode(error.responseBody);
}

function isUndeletableDiscountCodeError(error: GivebutterApiError): boolean {
  return responseBodyContainsMatchingText(error.responseBody, textLooksLikeUndeletableDiscountCode);
}

// Chainable update builder — supports .eq().eq().select().single()
type UpdateBuilder = {
  eq: (
    col: string,
    val: unknown,
  ) => UpdateBuilder &
    Promise<{ error: { message: string } | null }> & {
      select: (cols?: string) => {
        single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
      };
    };
  select: (cols?: string) => {
    single: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
  };
} & Promise<{ error: { message: string } | null }>;

// Helper type for untyped Supabase client to avoid TypeScript recursion issues
// with new tables not yet in generated types
type UntypedClient = {
  from: (table: string) => {
    insert: (data: Record<string, unknown>) => {
      select: () => {
        single: () => Promise<{
          data: Scholarship | null;
          error: { message: string; code?: string } | null;
        }>;
      };
    };
    update: (data: Record<string, unknown>) => UpdateBuilder;
    upsert: (
      data: Record<string, unknown>,
      opts?: { onConflict: string },
    ) => Promise<{ error: { message: string } | null }>;
    delete: () => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
    select: (cols?: string) => {
      eq: (
        col: string,
        val: unknown,
      ) => {
        select: () => {
          single: () => Promise<{ data: Scholarship | null; error: { message: string } | null }>;
        };
        single: () => Promise<{ data: Scholarship | null; error: { message: string } | null }>;
      } & Promise<{ data: Scholarship[] | null; error: { message: string } | null }>;
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
};

function firstRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) return (data[0] as T | undefined) ?? null;
  return (data as T | null) ?? null;
}

/**
 * The active base-dues campaign id. Scholarship discount codes live on this
 * campaign, and Givebutter's single-code endpoints are campaign-scoped
 * (/campaigns/{campaignId}/discount-codes/{discountCodeId}), so every code op needs it.
 */
async function getActiveBaseDuesCampaignId(supabase: UntypedClient): Promise<number> {
  const tierResult = await supabase.from("givebutter_active_tier").select("campaign_id").eq("tier", "base_dues");
  if (tierResult.error) throw new Error(tierResult.error.message);
  const tier = firstRow<GivebutterActiveTierRow>(tierResult.data);
  if (!tier) throw new ConflictError("Base Dues campaign not configured. Run catalog sync + tier picker.");
  return tier.campaign_id;
}

function givebutterSnapshot(givebutterCode: Pick<GbDiscountCode, "active" | "used">): Record<string, unknown> {
  return {
    givebutter_active: givebutterCode.active,
    givebutter_used: givebutterCode.used,
    givebutter_last_synced_at: new Date().toISOString(),
  };
}

const GIVEBUTTER_CODE_NOT_REDEEMED_MESSAGE = "Givebutter code has not been redeemed yet.";

function assertGivebutterCodeRedeemed(givebutterCode: Pick<GbDiscountCode, "used">): void {
  if (givebutterCode.used <= 0) {
    throw new ConflictError(GIVEBUTTER_CODE_NOT_REDEEMED_MESSAGE);
  }
}

async function requireScholarshipRole() {
  const allowed = await hasAdminRole("finance");
  if (!allowed) throw new ForbiddenError("Finance admin access required");
}

function invalidateScholarshipCaches() {
  invalidate.adminScholarships();
}

function redirectWithError(message: string): never {
  redirect(`/admin/scholarships?error=${encodeURIComponent(message)}`);
}

// Result codes whose message is safe + useful to show the admin verbatim.
const USER_SAFE_ERROR_CODES = new Set(["CONFLICT", "VALIDATION", "NOT_FOUND"]);

function redirectIfMaintenanceMode(action: string): void {
  try {
    requireScholarshipsNotInMaintenanceMode();
  } catch (error) {
    if (!(error instanceof ConflictError)) {
      throw error;
    }
    logWarning(error.message, { action });
    redirectWithError(error.message);
  }
}

export async function createScholarship(input: CreateScholarshipInput) {
  if (resolveBackend("scholarships") === "playaos")
    return withErrorHandling(
      async () => {
        requireScholarshipsNotInMaintenanceMode();
        const row = await (await requirePlayaosFinance()).scholarships.create(input);
        invalidateScholarshipCaches();
        return row;
      },
      { action: "createScholarship" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      requireScholarshipsNotInMaintenanceMode();
      const supabase = createServiceClient() as unknown as UntypedClient;
      const client = new GivebutterClient();

      const year = input.year ?? new Date().getFullYear();
      const code = input.promoCode.trim().toUpperCase();

      const tierResult = await supabase
        .from("givebutter_active_tier")
        .select("campaign_id, item_id")
        .eq("tier", "base_dues");
      if (tierResult.error) throw new Error(tierResult.error.message);
      const tier = firstRow<GivebutterActiveTierRow>(tierResult.data);
      if (!tier) throw new ConflictError("Base Dues campaign not configured. Run catalog sync + tier picker.");

      const campaignResult = await supabase.from("givebutter_campaigns").select("status").eq("id", tier.campaign_id);
      if (campaignResult.error) throw new Error(campaignResult.error.message);
      const campaign = firstRow<GivebutterCampaignRow>(campaignResult.data);
      if (!campaign || campaign.status !== "active") {
        throw new ConflictError("Active Base Dues campaign is archived; re-run catalog sync + tier picker.");
      }

      let givebutterCode: GbDiscountCode;
      try {
        givebutterCode = await client.createDiscountCode(tier.campaign_id, {
          code,
          type: "fixed",
          amount: input.discountAmount,
          uses: 1,
          items: [tier.item_id],
          all_items: false,
          active: true,
        });
      } catch (error) {
        if (error instanceof GivebutterApiError && error.status === 422 && isDuplicateDiscountCodeError(error)) {
          throw new ConflictError(`Promo code "${code}" already exists in Givebutter`);
        }
        throw error;
      }

      const result = await supabase
        .from("scholarships")
        .insert({
          user_id: input.userId,
          promo_code: code,
          discount_amount: input.discountAmount,
          givebutter_discount_code_id: givebutterCode.id,
          givebutter_active: givebutterCode.active,
          givebutter_used: givebutterCode.used,
          givebutter_last_synced_at: new Date().toISOString(),
          reason: input.reason ?? null,
          year,
          status: "assigned",
        })
        .select()
        .single();

      if (result.error) {
        try {
          await client.deleteDiscountCode(tier.campaign_id, givebutterCode.id);
        } catch (deleteError) {
          try {
            const { error: enqueueError } = await supabase.rpc("givebutter_queue_send", {
              target_queue: "gb_orphan_code_cleanup",
              payload: { gb_code_id: givebutterCode.id, attempted_at: new Date().toISOString() },
            });
            if (enqueueError) throw enqueueError;
          } catch (enqueueError) {
            logError(enqueueError, {
              action: "createScholarship.enqueueOrphanCleanup",
              extra: { orphan_gb_code_id: givebutterCode.id, level: "critical" },
            });
          }
          logError(deleteError, {
            action: "createScholarship.rollbackDelete",
            extra: { orphan_gb_code_id: givebutterCode.id },
          });
        }
        throw new Error(result.error.message);
      }

      const scholarship = unwrap(result, "scholarship");

      invalidateScholarshipCaches();
      track(input.userId, EVENTS.SCHOLARSHIP_CREATED, { promoCode: code, discountAmount: input.discountAmount });
      return scholarship;
    },
    { action: "createScholarship" },
  );
}

/**
 * Form action for creating scholarships from the admin page form.
 * Delegates to createScholarship to avoid duplicating discount_code logic.
 */
export async function createScholarshipFromForm(formData: FormData): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  redirectIfMaintenanceMode("createScholarshipFromForm");

  const userId = formData.get("user_id") as string;
  const promoCode = formData.get("promo_code") as string;
  const discountAmount = parseFloat(formData.get("discount_amount") as string);
  const reason = formData.get("reason") as string;

  const result = await createScholarship({
    userId,
    promoCode,
    discountAmount,
    reason: reason || undefined,
  });

  if (!result.success) {
    // Surface the real, actionable message for expected/user-safe failures
    // (e.g. "Base Dues campaign not configured. Run catalog sync + tier picker.")
    // instead of a generic retry prompt; keep internals hidden for the rest.
    redirectWithError(
      USER_SAFE_ERROR_CODES.has(result.code) ? result.error : "Unable to create scholarship. Please try again.",
    );
  }
}

export async function updateScholarshipStatus(scholarshipId: string, status: "assigned" | "used" | "expired") {
  if (resolveBackend("scholarships") === "playaos")
    return withErrorHandling(
      async () => {
        requireScholarshipsNotInMaintenanceMode();
        const row = await (await requirePlayaosFinance()).scholarships.updateStatus(scholarshipId, status);
        invalidateScholarshipCaches();
        return row;
      },
      { action: "updateScholarshipStatus" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      requireScholarshipsNotInMaintenanceMode();
      const typedSupabase = createServiceClient();
      const supabase = typedSupabase as unknown as UntypedClient;

      const fetchResult = await supabase
        .from("scholarships")
        .select("id, user_id, year, status, givebutter_discount_code_id")
        .eq("id", scholarshipId)
        .single();
      const existing = unwrap(fetchResult, "scholarship");

      assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);

      let client: GivebutterClient | null = null;
      if (existing.givebutter_discount_code_id) {
        try {
          client = new GivebutterClient();
        } catch (error) {
          logError(error, { action: "updateScholarshipStatus.initClient" });
          redirectWithError("Givebutter is not configured. Try again later.");
        }
        if (!client) {
          throw new Error("Givebutter client unavailable");
        }
      }

      if (status === "used") {
        const { data: payments, error: paymentsError } = await typedSupabase
          .from("payments")
          .select("id")
          .eq("user_id", existing.user_id)
          .eq("payment_status", "succeeded")
          .limit(1);
        if (paymentsError) throw new Error("Failed to check payment status");
        assertScholarshipPaymentConsistency("used", (payments?.length ?? 0) > 0);
      }

      const updateData: Record<string, unknown> = { status };
      if (status === "used") {
        updateData.used_at = new Date().toISOString();
      } else {
        updateData.used_at = null;
      }

      const rollbackActive = status === "assigned" ? false : status === "expired" ? true : null;
      if (existing.givebutter_discount_code_id) {
        if (!client) {
          throw new Error("Givebutter client unavailable");
        }
        const givebutterClient = client;
        const campaignId = await getActiveBaseDuesCampaignId(supabase);
        let givebutterCode: GbDiscountCode | null = null;
        if (status === "assigned") {
          givebutterCode = await givebutterClient.updateDiscountCode(campaignId, existing.givebutter_discount_code_id, {
            active: true,
          });
        } else if (status === "expired") {
          givebutterCode = await givebutterClient.updateDiscountCode(campaignId, existing.givebutter_discount_code_id, {
            active: false,
          });
        } else if (status === "used") {
          givebutterCode = await givebutterClient.getDiscountCode(campaignId, existing.givebutter_discount_code_id);
          assertGivebutterCodeRedeemed(givebutterCode);
        }
        if (givebutterCode) Object.assign(updateData, givebutterSnapshot(givebutterCode));
      } else if (status === "used") {
        throw new ConflictError("Scholarship has no Givebutter code linked.");
      } else if (status === "expired") {
        Object.assign(updateData, {
          givebutter_active: false,
          givebutter_last_synced_at: new Date().toISOString(),
        });
      }

      let scholarship: Scholarship;
      try {
        const result = await supabase.from("scholarships").update(updateData).eq("id", scholarshipId).select().single();
        scholarship = unwrap(result, "scholarship") as unknown as Scholarship;
      } catch (error) {
        if (existing.givebutter_discount_code_id && rollbackActive !== null && client) {
          try {
            const campaignId = await getActiveBaseDuesCampaignId(supabase);
            await client.updateDiscountCode(campaignId, existing.givebutter_discount_code_id, {
              active: rollbackActive,
            });
          } catch (rollbackError) {
            logError(rollbackError, {
              action: "updateScholarshipStatus.rollbackDiscountCode",
              extra: {
                scholarshipId,
                givebutter_discount_code_id: existing.givebutter_discount_code_id,
                rollback_active: rollbackActive,
              },
            });
          }
        }
        throw error;
      }

      invalidateScholarshipCaches();
      track(existing.user_id, EVENTS.SCHOLARSHIP_STATUS_UPDATED, { scholarshipId, status });
      return scholarship;
    },
    { action: "updateScholarshipStatus" },
  );
}

/**
 * Form action for marking a scholarship as expired.
 */
export async function markScholarshipExpired(scholarshipId: string): Promise<void> {
  if (resolveBackend("scholarships") === "playaos") {
    const result = await updateScholarshipStatus(scholarshipId, "expired");
    if (!result.success) redirectWithError(result.error);
    return;
  }
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  redirectIfMaintenanceMode("markScholarshipExpired");

  const supabase = createServiceClient() as unknown as UntypedClient;

  // Fetch scholarship to get the linked Givebutter code and current status.
  const fetchResult = await supabase
    .from("scholarships")
    .select("id, status, givebutter_discount_code_id")
    .eq("id", scholarshipId)
    .single();

  if (fetchResult.error) {
    logError(fetchResult.error, { action: "markScholarshipExpired" });
    return;
  }
  if (!fetchResult.data) {
    logError(new Error("Scholarship not found"), { action: "markScholarshipExpired" });
    redirectWithError("Scholarship not found.");
  }

  // Contract: Validate scholarship status transition
  const scholarship = fetchResult.data as Scholarship;
  assertValidScholarshipTransition(scholarship.status as ScholarshipStatus, "expired");

  let givebutterCode: { active: boolean; used: number } | null = null;
  let client: GivebutterClient | null = null;
  if (scholarship.givebutter_discount_code_id) {
    try {
      client = new GivebutterClient();
    } catch (error) {
      logError(error, { action: "markScholarshipExpired.initClient" });
      redirectWithError("Givebutter is not configured. Try again later.");
    }

    if (!client) {
      throw new Error("Givebutter client unavailable");
    }
    const givebutterClient = client;

    try {
      const campaignId = await getActiveBaseDuesCampaignId(supabase);
      givebutterCode = await givebutterClient.updateDiscountCode(campaignId, scholarship.givebutter_discount_code_id, {
        active: false,
      });
    } catch (error) {
      logError(error, {
        action: "markScholarshipExpired.updateDiscountCode",
        extra: { scholarship_id: scholarshipId },
      });
      redirectWithError("Failed to deactivate code in Givebutter; try again.");
    }
  }

  const updateData: Record<string, unknown> = { status: "expired" };
  if (givebutterCode) {
    updateData.givebutter_active = givebutterCode.active;
    updateData.givebutter_used = givebutterCode.used;
    updateData.givebutter_last_synced_at = new Date().toISOString();
  }

  const { error } = await supabase.from("scholarships").update(updateData).eq("id", scholarshipId).select().single();

  if (error) {
    if (scholarship.givebutter_discount_code_id) {
      try {
        const campaignId = await getActiveBaseDuesCampaignId(supabase);
        await client?.updateDiscountCode(campaignId, scholarship.givebutter_discount_code_id, { active: true });
      } catch (rollbackError) {
        logError(rollbackError, {
          action: "markScholarshipExpired.rollbackReactivate",
          extra: {
            scholarship_id: scholarshipId,
            givebutter_discount_code_id: scholarship.givebutter_discount_code_id,
          },
        });
      }
    }
    logError(error, { action: "markScholarshipExpired" });
    redirectWithError(
      "Givebutter was updated, but the local scholarship row failed to sync. Please refresh and retry.",
    );
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for marking a scholarship as used manually.
 */
export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  if (resolveBackend("scholarships") === "playaos") {
    const result = await updateScholarshipStatus(scholarshipId, "used");
    if (!result.success) redirectWithError(result.error);
    return;
  }
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  redirectIfMaintenanceMode("markScholarshipUsed");

  const typedSupabase = createServiceClient();
  const supabase = typedSupabase as unknown as UntypedClient;

  const fetchResult = await supabase
    .from("scholarships")
    .select("id, user_id, year, status, givebutter_discount_code_id")
    .eq("id", scholarshipId)
    .single();

  if (fetchResult.error) {
    logError(fetchResult.error, { action: "markScholarshipUsed" });
    return;
  }

  const scholarshipForTransition = fetchResult.data as Scholarship;
  assertValidScholarshipTransition(scholarshipForTransition.status as ScholarshipStatus, "used");

  let userHasSucceededPayment = false;
  let paymentLookupFailed = false;
  try {
    userHasSucceededPayment = await hasSucceededPayment(typedSupabase, scholarshipForTransition.user_id);
  } catch (paymentLookupError) {
    logError(paymentLookupError, {
      action: "markScholarshipUsed.hasSucceededPayment",
      extra: { step: "hasSucceededPayment", scholarshipId, userId: scholarshipForTransition.user_id },
    });
    paymentLookupFailed = true;
  }

  // redirect() throws NEXT_REDIRECT internally — must live outside any try/catch.
  if (paymentLookupFailed) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(PAYMENT_LOOKUP_DEGRADED_MESSAGE)}`);
  }
  if (!userHasSucceededPayment) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(NO_SUCCEEDED_PAYMENT_MESSAGE)}`);
  }

  if (!scholarshipForTransition.givebutter_discount_code_id) {
    redirectWithError("Scholarship has no Givebutter code linked.");
  }

  let client: GivebutterClient;
  try {
    client = new GivebutterClient();
  } catch (error) {
    logError(error, { action: "markScholarshipUsed.initClient" });
    redirectWithError("Givebutter is not configured. Try again later.");
  }

  let givebutterCode: GbDiscountCode;
  try {
    const campaignId = await getActiveBaseDuesCampaignId(supabase);
    givebutterCode = await client.getDiscountCode(campaignId, scholarshipForTransition.givebutter_discount_code_id);
  } catch (error) {
    logError(error, {
      action: "markScholarshipUsed.getDiscountCode",
      extra: { scholarshipId, gb_code_id: scholarshipForTransition.givebutter_discount_code_id },
    });
    redirectWithError("Failed to verify code state in Givebutter; try again.");
  }
  try {
    assertGivebutterCodeRedeemed(givebutterCode);
  } catch (error) {
    redirectWithError(error instanceof Error ? error.message : GIVEBUTTER_CODE_NOT_REDEEMED_MESSAGE);
  }

  const { error } = await supabase
    .from("scholarships")
    .update({
      status: "used",
      used_at: new Date().toISOString(),
      ...givebutterSnapshot(givebutterCode),
    })
    .eq("id", scholarshipId)
    .select()
    .single();

  if (error) {
    logError(error, { action: "markScholarshipUsed" });
    return;
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for deleting a scholarship from the admin page.
 */
export async function deleteScholarshipFromForm(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  redirectIfMaintenanceMode("deleteScholarshipFromForm");

  const result = await deleteScholarship(scholarshipId);
  if (!result.success) {
    redirectWithError("Unable to delete scholarship. Please try again.");
  }
}

export async function deleteScholarship(scholarshipId: string) {
  if (resolveBackend("scholarships") === "playaos")
    return withErrorHandling(
      async () => {
        requireScholarshipsNotInMaintenanceMode();
        await (await requirePlayaosFinance()).scholarships.remove(scholarshipId);
        invalidateScholarshipCaches();
      },
      { action: "deleteScholarship" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      requireScholarshipsNotInMaintenanceMode();
      const supabase = createServiceClient() as unknown as UntypedClient;

      const fetchResult = await supabase
        .from("scholarships")
        .select("id, givebutter_discount_code_id")
        .eq("id", scholarshipId)
        .single();
      const existing = unwrap(fetchResult, "scholarship");

      if (existing.givebutter_discount_code_id) {
        let client: GivebutterClient;
        try {
          client = new GivebutterClient();
        } catch (error) {
          logError(error, { action: "deleteScholarship.initClient" });
          redirectWithError("Givebutter is not configured. Try again later.");
        }

        try {
          const campaignId = await getActiveBaseDuesCampaignId(supabase);
          await client.deleteDiscountCode(campaignId, existing.givebutter_discount_code_id);
        } catch (error) {
          // 404 = already gone. 422 + used/undeletable body = Givebutter refuses delete.
          // Other 422s stay fatal-ish (orphan queue + log) so we don't drop local tracking blindly.
          const isNonFatalRemoteDelete =
            error instanceof GivebutterApiError &&
            (error.status === 404 || (error.status === 422 && isUndeletableDiscountCodeError(error)));
          if (!isNonFatalRemoteDelete) {
            const { error: enqueueError } = await supabase.rpc("givebutter_queue_send", {
              target_queue: "gb_orphan_code_cleanup",
              payload: { gb_code_id: existing.givebutter_discount_code_id, attempted_at: new Date().toISOString() },
            });
            if (enqueueError) {
              logError(enqueueError, {
                action: "deleteScholarship.enqueueOrphanCleanup",
                extra: { orphan_gb_code_id: existing.givebutter_discount_code_id, level: "critical" },
              });
              throw error;
            }
            logError(error, {
              action: "deleteScholarship.remoteDelete",
              extra: { orphan_gb_code_id: existing.givebutter_discount_code_id },
            });
          }
        }
      }

      const result = await supabase.from("scholarships").delete().eq("id", scholarshipId);
      unwrapMutation(result);

      invalidateScholarshipCaches();
    },
    { action: "deleteScholarship" },
  );
}

export async function refreshScholarshipFromGivebutter(
  scholarshipId: string,
): Promise<Result<{ givebutter_active: boolean; givebutter_used: number }>> {
  if (resolveBackend("scholarships") === "playaos")
    return withErrorHandling(
      async () => {
        requireNotInMaintenanceMode();
        const row = await (await requirePlayaosFinance()).scholarships.refresh(scholarshipId);
        invalidateScholarshipCaches();
        return row;
      },
      { action: "refreshScholarshipFromGivebutter" },
    );
  return withErrorHandling(
    async () => {
      requireNotInMaintenanceMode();
      await requireAuth();
      await requireScholarshipRole();
      const supabase = createServiceClient() as unknown as UntypedClient;

      const fetchResult = await supabase
        .from("scholarships")
        .select("id, givebutter_discount_code_id")
        .eq("id", scholarshipId)
        .single();
      const scholarship = unwrap(fetchResult, "scholarship");

      if (!scholarship.givebutter_discount_code_id) {
        throw new ConflictError("No Givebutter code linked to this scholarship");
      }

      const client = new GivebutterClient();
      const campaignId = await getActiveBaseDuesCampaignId(supabase);
      const givebutterCode = await client.getDiscountCode(campaignId, scholarship.givebutter_discount_code_id);
      const updateData = givebutterSnapshot(givebutterCode);
      const updateResult = await supabase
        .from("scholarships")
        .update(updateData)
        .eq("id", scholarshipId)
        .select("id")
        .single();
      if (updateResult.error || !updateResult.data) {
        throw new Error(updateResult.error?.message ?? "Scholarship refresh update affected 0 rows");
      }

      invalidateScholarshipCaches();
      return {
        givebutter_active: givebutterCode.active,
        givebutter_used: givebutterCode.used,
      };
    },
    { action: "refreshScholarshipFromGivebutter" },
  );
}

export async function getScholarshipStats(year?: number) {
  if (resolveBackend("scholarships") === "playaos")
    return withErrorHandling(async () => (await requirePlayaosFinance()).scholarships.stats({ year }), {
      action: "getScholarshipStats",
    });
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const supabase = createServiceClient() as unknown as UntypedClient;
      const targetYear = year || new Date().getFullYear();

      const { data: scholarships, error } = await supabase
        .from("scholarships")
        .select("id, status, discount_amount")
        .eq("year", targetYear);

      if (error) throw error;

      const stats = {
        totalAssigned: scholarships?.filter((s) => s.status === "assigned").length || 0,
        totalUsed: scholarships?.filter((s) => s.status === "used").length || 0,
        totalExpired: scholarships?.filter((s) => s.status === "expired").length || 0,
        totalAmount: scholarships?.reduce((sum, s) => sum + Number(s.discount_amount), 0) || 0,
        usedAmount:
          scholarships?.filter((s) => s.status === "used").reduce((sum, s) => sum + Number(s.discount_amount), 0) || 0,
      };

      return stats;
    },
    { action: "getScholarshipStats" },
  );
}
