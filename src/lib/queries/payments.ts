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
 * Get a payment by ID.
 */
export function getPaymentById(supabase: Client, id: string, fields: string = PAYMENT_FIELDS.summary) {
  return supabase.from("payments").select(fields).eq("id", id).single();
}

/**
 * List payments with optional filters.
 */
export function listPayments(supabase: Client, filters: PaymentFilters = {}, fields: string = PAYMENT_FIELDS.summary) {
  let query = supabase.from("payments").select(fields);

  if (filters.userId) {
    query = query.eq("user_id", filters.userId);
  }
  if (filters.year) {
    query = query.eq("year", filters.year);
  }
  if (filters.paymentMethod) {
    query = query.eq("payment_method", filters.paymentMethod);
  }

  return query;
}

/**
 * Get total payments for a user in a given year.
 */
export function sumPaymentsForUser(supabase: Client, userId: string, year?: number) {
  let query = supabase.from("payments").select("amount").eq("user_id", userId);

  if (year) {
    query = query.eq("year", year);
  }

  return query;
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
