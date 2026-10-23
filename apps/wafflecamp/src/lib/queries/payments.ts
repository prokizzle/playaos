import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

type Client = SupabaseClient<Database>;

/** Common field sets for payment queries */
export const PAYMENT_FIELDS = {
  summary: "id, user_id, amount, payment_method, created_at",
  withProfile: "id, user_id, amount, payment_method, created_at, profile:profiles!user_id(id, name, email)",
  full: "*",
} as const;

export const FEE_ASSIGNMENT_FIELDS = {
  summary: "id, user_id, year, fee_tier_id, assigned_at",
  withTier: "id, user_id, year, assigned_at, fee_tier:fee_tiers!fee_tier_id(id, name, display_name, amount)",
  full: "*",
} as const;

type PaymentFilters = {
  userId?: string;
  year?: number;
  paymentMethod?: string;
};

type FeeAssignmentFilters = {
  userId?: string;
  year?: number;
  feeTierId?: string;
};

/**
 * PostgREST embed key for year filters, e.g. `alias:dues_payments!inner(year)` → filter `alias.year`.
 */
function duesPaymentsEmbedKeyForYearFilter(selectFields: string): string {
  const aliasMatch = selectFields.match(/(\w+)\s*:\s*dues_payments(?:![^(\s]+)?\s*\(/);
  if (aliasMatch) return aliasMatch[1];
  return "dues_payments";
}

/**
 * Get a payment by ID.
 */
export function getPaymentById(supabase: Client, id: string, fields: string = PAYMENT_FIELDS.summary) {
  return supabase.from("payments").select(fields).eq("id", id).single();
}

/**
 * List payments with optional filters.
 */
export function listPayments(supabase: Client, filters: PaymentFilters = {}, fields: string = PAYMENT_FIELDS.summary) {
  let selectFields = fields;
  if (filters.year) {
    // Normalize all dues_payments embed variants to include FK hint + !inner.
    // Handles: plain dues_payments(...), aliased alias:dues_payments(...),
    // FK-hinted dues_payments!fk(...), and already-normalized forms (idempotent).
    if (selectFields.includes("dues_payments")) {
      selectFields = selectFields.replace(
        /((?:\w+\s*:\s*)?dues_payments)(?:![^(\s]+)*\(/g,
        "$1!payment_line_items_payment_id_fkey!inner(",
      );
    } else {
      selectFields = `${selectFields}, dues_payments!payment_line_items_payment_id_fkey!inner(year)`;
    }
  }

  const duesPaymentsKey = filters.year ? duesPaymentsEmbedKeyForYearFilter(selectFields) : null;

  let query = supabase.from("payments").select(selectFields);

  if (filters.userId) {
    query = query.eq("user_id", filters.userId);
  }
  if (filters.year && duesPaymentsKey) {
    query = query.eq(`${duesPaymentsKey}.year`, filters.year);
  }
  if (filters.paymentMethod) {
    query = query.eq("payment_method", filters.paymentMethod);
  }

  return query;
}

/**
 * Query builder for payment rows used to compute totals for a user.
 *
 * - Without `year`: each row includes `payments.amount` (full payment).
 * - With `year`: each row embeds matching `dues_payments` lines for that year; sum `dues_payments.total`
 *   (per row or in aggregate)—do not use `payments.amount` for year-scoped math when a payment spans years.
 */
export function queryUserPaymentsForTotals(supabase: Client, userId: string, year?: number) {
  if (year) {
    return supabase
      .from("payments")
      .select("dues_payments!payment_line_items_payment_id_fkey!inner(total, year)")
      .eq("user_id", userId)
      .eq("dues_payments.year", year);
  }

  return supabase.from("payments").select("amount").eq("user_id", userId);
}

/**
 * Get fee assignment for a user.
 */
export function getFeeAssignment(
  supabase: Client,
  userId: string,
  year: number,
  fields: string = FEE_ASSIGNMENT_FIELDS.withTier,
) {
  return supabase.from("fee_assignments").select(fields).eq("user_id", userId).eq("year", year).single();
}

/**
 * List fee assignments with optional filters.
 */
export function listFeeAssignments(
  supabase: Client,
  filters: FeeAssignmentFilters = {},
  fields: string = FEE_ASSIGNMENT_FIELDS.withTier,
) {
  let query = supabase.from("fee_assignments").select(fields);

  if (filters.userId) {
    query = query.eq("user_id", filters.userId);
  }
  if (filters.year) {
    query = query.eq("year", filters.year);
  }
  if (filters.feeTierId) {
    query = query.eq("fee_tier_id", filters.feeTierId);
  }

  return query;
}

/**
 * Get user payment status view data.
 * This view combines fee assignments, payments, and calculates balance.
 */
export function getUserPaymentStatus(supabase: Client, userId?: string, year?: number) {
  let query = supabase.from("user_payment_status").select("*");

  if (userId) {
    query = query.eq("user_id", userId);
  }
  if (year) {
    query = query.eq("year", year);
  }

  return query;
}
