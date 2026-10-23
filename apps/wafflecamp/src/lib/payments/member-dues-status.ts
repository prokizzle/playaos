import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = Pick<SupabaseClient<Database>, "from">;

export interface MemberDuesStatus {
  has_paid_base_dues: boolean;
  has_paid_rv_dues: boolean;
  owns_rv_shelter: boolean;
  rv_amperage: number | null;
  rv_type: string | null;
  total_paid: number;
}

export const DEFAULT_MEMBER_DUES_STATUS: MemberDuesStatus = {
  has_paid_base_dues: false,
  has_paid_rv_dues: false,
  owns_rv_shelter: false,
  rv_amperage: null,
  rv_type: null,
  total_paid: 0,
};

interface GetMemberDuesStatusResult {
  data: MemberDuesStatus;
  error: PostgrestError | null;
  wasMissing: boolean;
}

const BASE_DUES_TYPES = ["base_dues", "standard_dues", "supporter_dues", "patron_dues"] as const;
const RV_DUES_TYPES = ["rv_30amp", "rv_50amp"] as const;
const TRACKED_DUES_TYPES = [...BASE_DUES_TYPES, ...RV_DUES_TYPES] as const;

/**
 * Compute dues status directly from payments + dues_payments tables.
 * Used when member_dues_status view returns null — which happens when the member
 * has no member_camp_years row for the current year (the view uses INNER JOIN).
 * This ensures members who paid before registering camp details still see their correct status.
 *
 * Parallel `dues_payments` and `shelters` queries must propagate PostgREST errors —
 * callers must not treat failed queries as "no dues rows".
 */
async function computeDuesStatusFromTables(
  supabase: Client,
  userId: string,
): Promise<{ data: MemberDuesStatus; error: PostgrestError | null }> {
  const currentYear = new Date().getFullYear();

  const [{ data: duesPayments, error: duesError }, { data: shelter, error: shelterError }] = await Promise.all([
    // Query dues_payments directly by user_id (the dues recipient, not the payer) so dues paid
    // on behalf of this member by another member are included. Include NULL/false refunded rows,
    // which excludes rows that applyRefundToPayment has marked as refunded=true. The
    // payments!inner + payment_status='succeeded' filter excludes rows whose parent payment
    // is still pending — processGivebutterTicket writes the dues_payment at ticket.created time,
    // but the payment row only flips to 'succeeded' when transaction.succeeded arrives.
    supabase
      .from("dues_payments")
      .select("dues_type, total, payments!inner(payment_status)")
      .eq("user_id", userId)
      .eq("year", currentYear)
      .eq("payments.payment_status", "succeeded")
      .or("refunded.is.null,refunded.eq.false"),
    supabase
      .from("shelters")
      .select("rv_amperage")
      .eq("owner_user_id", userId)
      .in("shelter_type", ["rv", "trailer"])
      .eq("year", currentYear)
      .limit(1)
      .maybeSingle(),
  ]);

  if (duesError) return { data: { ...DEFAULT_MEMBER_DUES_STATUS }, error: duesError };
  if (shelterError) return { data: { ...DEFAULT_MEMBER_DUES_STATUS }, error: shelterError };

  let hasPaidBaseDues = false;
  let hasPaidRvDues = false;
  let totalPaid = 0;
  let rvType: string | null = null;

  for (const dp of duesPayments ?? []) {
    const duesType = dp.dues_type as string;
    if ((BASE_DUES_TYPES as readonly string[]).includes(duesType)) {
      hasPaidBaseDues = true;
    }
    if ((RV_DUES_TYPES as readonly string[]).includes(duesType)) {
      hasPaidRvDues = true;
      rvType = duesType;
    }
    if ((TRACKED_DUES_TYPES as readonly string[]).includes(duesType)) {
      totalPaid += Number(dp.total);
    }
  }

  return {
    data: {
      has_paid_base_dues: hasPaidBaseDues,
      has_paid_rv_dues: hasPaidRvDues,
      owns_rv_shelter: !!shelter,
      rv_amperage: shelter?.rv_amperage ?? null,
      rv_type: rvType,
      total_paid: totalPaid,
    },
    error: null,
  };
}

/**
 * Fetch a member's dues status from the member_dues_status view.
 *
 * The view uses INNER JOIN member_camp_years, so it only includes members who have
 * created a camp year record for the current year. When the view returns no row,
 * we fall back to querying payment tables directly so members who paid before
 * creating their camp year record still see their correct dues status.
 */
export async function getMemberDuesStatus(supabase: Client, userId: string): Promise<GetMemberDuesStatusResult> {
  const { data, error } = await supabase
    .from("member_dues_status")
    .select("has_paid_base_dues, has_paid_rv_dues, owns_rv_shelter, rv_amperage, rv_type, total_paid")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    return { data: { ...DEFAULT_MEMBER_DUES_STATUS }, error, wasMissing: false };
  }

  if (data) {
    return {
      data: {
        has_paid_base_dues: data.has_paid_base_dues ?? DEFAULT_MEMBER_DUES_STATUS.has_paid_base_dues,
        has_paid_rv_dues: data.has_paid_rv_dues ?? DEFAULT_MEMBER_DUES_STATUS.has_paid_rv_dues,
        owns_rv_shelter: data.owns_rv_shelter ?? DEFAULT_MEMBER_DUES_STATUS.owns_rv_shelter,
        rv_amperage: data.rv_amperage ?? DEFAULT_MEMBER_DUES_STATUS.rv_amperage,
        rv_type: data.rv_type ?? DEFAULT_MEMBER_DUES_STATUS.rv_type,
        total_paid: data.total_paid ?? DEFAULT_MEMBER_DUES_STATUS.total_paid,
      },
      error: null,
      wasMissing: false,
    };
  }

  // Member not in member_dues_status view — fall back to direct table queries.
  const { data: fallbackData, error: fallbackError } = await computeDuesStatusFromTables(supabase, userId);
  return { data: fallbackData, error: fallbackError, wasMissing: true };
}
