"use server";

import { EVENTS, track } from "@/lib/analytics";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertValidScholarshipTransition, type ScholarshipStatus } from "@/lib/contracts";
import { ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrap, unwrapMutation } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { deactivateDiscountCode, reactivateDiscountCode, syncDiscountCodeUsage } from "@/lib/services/scholarship-sync";
import { createServiceClient } from "@/lib/supabase/server";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
}

// Interface for scholarship data (until migration is applied and types regenerated)
interface Scholarship {
  id: string;
  user_id: string;
  promo_code: string;
  discount_amount: number;
  discount_code_id: string | null;
  reason: string | null;
  status: "assigned" | "used" | "expired";
  year: number;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}

interface DiscountCode {
  id: string;
  code: string;
}

// Helper type for untyped Supabase client to avoid TypeScript recursion issues
// with new tables not yet in generated types
type UntypedClient = {
  from: (table: string) => {
    insert: (data: Record<string, unknown>) => {
      select: () => {
        single: () => Promise<{
          data: Scholarship | DiscountCode | null;
          error: { message: string; code?: string } | null;
        }>;
      };
    };
    update: (data: Record<string, unknown>) => {
      eq: (
        col: string,
        val: string,
      ) => {
        select: () => {
          single: () => Promise<{ data: Scholarship | null; error: { message: string } | null }>;
        };
      } & Promise<{ error: { message: string } | null }>;
    };
    upsert: (
      data: Record<string, unknown>,
      opts?: { onConflict: string },
    ) => Promise<{ error: { message: string } | null }>;
    delete: () => {
      eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
    };
    select: (cols: string) => {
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

async function requireScholarshipRole() {
  const allowed = await hasAdminRole("finance");
  if (!allowed) throw new ForbiddenError("Finance admin access required");
}

function invalidateScholarshipCaches() {
  invalidate.adminScholarships();
  invalidate.settingsDiscounts();
}

export async function createScholarship(input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const supabase = createServiceClient() as unknown as UntypedClient;

      const year = input.year || new Date().getFullYear();
      const code = input.promoCode.toUpperCase();

      // 1. Create the discount_code entry first
      const codeResult = await supabase
        .from("discount_codes")
        .insert({
          code,
          description: "Scholarship discount",
          discount_type: "fixed",
          discount_value: input.discountAmount,
          applies_to: ["base_dues"],
          max_uses: 1,
          current_uses: 0,
          year,
          is_active: true,
        })
        .select()
        .single();

      if (codeResult.error) {
        // Unique violation on code → friendly error
        if (codeResult.error.code === "23505" || codeResult.error.message.includes("duplicate")) {
          throw new ConflictError(`Promo code "${code}" already exists`);
        }
        throw codeResult.error;
      }

      const discountCode = codeResult.data as DiscountCode;

      // 2. Create the scholarship linked to the discount code
      const result = await supabase
        .from("scholarships")
        .insert({
          user_id: input.userId,
          promo_code: code,
          discount_amount: input.discountAmount,
          discount_code_id: discountCode.id,
          reason: input.reason || null,
          year,
          status: "assigned",
        })
        .select()
        .single();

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
    logError(result.error, { action: "createScholarshipFromForm" });
  }
}

export async function updateScholarshipStatus(scholarshipId: string, status: "assigned" | "used" | "expired") {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const supabase = createServiceClient() as unknown as UntypedClient;

      // Fetch scholarship to get discount_code_id
      const fetchResult = await supabase
        .from("scholarships")
        .select("id, user_id, year, discount_code_id, status")
        .eq("id", scholarshipId)
        .single();
      const existing = unwrap(fetchResult, "scholarship");

      // Contract: Validate scholarship status transition
      assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);

      const updateData: Record<string, unknown> = { status };

      // Set used_at when marking as used
      if (status === "used") {
        updateData.used_at = new Date().toISOString();
      } else {
        updateData.used_at = null;
      }

      const result = await supabase.from("scholarships").update(updateData).eq("id", scholarshipId).select().single();

      const scholarship = unwrap(result, "scholarship");

      // Sync linked discount_code lifecycle
      if (existing.discount_code_id) {
        if (status === "used") {
          await syncDiscountCodeUsage(supabase, existing.discount_code_id, existing.user_id, existing.year);
        } else if (status === "expired") {
          await deactivateDiscountCode(supabase, existing.discount_code_id);
        } else if (status === "assigned") {
          await reactivateDiscountCode(supabase, existing.discount_code_id);
        }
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
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  const supabase = createServiceClient() as unknown as UntypedClient;

  // Fetch scholarship to get discount_code_id and current status
  const fetchResult = await supabase
    .from("scholarships")
    .select("id, discount_code_id, status")
    .eq("id", scholarshipId)
    .single();

  if (fetchResult.error) {
    logError(fetchResult.error, { action: "markScholarshipExpired" });
    return;
  }

  // Contract: Validate scholarship status transition
  const scholarship = fetchResult.data as Scholarship;
  assertValidScholarshipTransition(scholarship.status as ScholarshipStatus, "expired");

  const { error } = await supabase
    .from("scholarships")
    .update({ status: "expired" })
    .eq("id", scholarshipId)
    .select()
    .single();

  if (error) {
    logError(error, { action: "markScholarshipExpired" });
    return;
  }
  if (scholarship?.discount_code_id) {
    await deactivateDiscountCode(supabase, scholarship.discount_code_id);
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for marking a scholarship as used manually.
 */
export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  const supabase = createServiceClient() as unknown as UntypedClient;

  // Fetch scholarship to get discount_code_id, user info, and current status
  const fetchResult = await supabase
    .from("scholarships")
    .select("id, user_id, year, discount_code_id, status")
    .eq("id", scholarshipId)
    .single();

  if (fetchResult.error) {
    logError(fetchResult.error, { action: "markScholarshipUsed" });
    return;
  }

  // Contract: Validate scholarship status transition
  const scholarshipForTransition = fetchResult.data as Scholarship;
  assertValidScholarshipTransition(scholarshipForTransition.status as ScholarshipStatus, "used");

  const { error } = await supabase
    .from("scholarships")
    .update({ status: "used", used_at: new Date().toISOString() })
    .eq("id", scholarshipId)
    .select()
    .single();

  if (error) {
    logError(error, { action: "markScholarshipUsed" });
    return;
  }

  // Sync linked discount code usage
  const scholarship = fetchResult.data as Scholarship;
  if (scholarship?.discount_code_id) {
    await syncDiscountCodeUsage(supabase, scholarship.discount_code_id, scholarship.user_id, scholarship.year);
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for deleting a scholarship from the admin page.
 */
export async function deleteScholarshipFromForm(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  const result = await deleteScholarship(scholarshipId);
  if (!result.success) {
    logError(result.error, { action: "deleteScholarshipFromForm" });
  }
}

export async function deleteScholarship(scholarshipId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const supabase = createServiceClient() as unknown as UntypedClient;

      // Fetch scholarship first to get discount_code_id
      const fetchResult = await supabase
        .from("scholarships")
        .select("id, discount_code_id")
        .eq("id", scholarshipId)
        .single();
      const existing = unwrap(fetchResult, "scholarship");

      const result = await supabase.from("scholarships").delete().eq("id", scholarshipId);

      unwrapMutation(result);

      // Deactivate linked discount code (don't delete — preserve audit trail)
      if (existing.discount_code_id) {
        await deactivateDiscountCode(supabase, existing.discount_code_id);
      }

      invalidateScholarshipCaches();
    },
    { action: "deleteScholarship" },
  );
}

export async function getScholarshipStats(year?: number) {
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
