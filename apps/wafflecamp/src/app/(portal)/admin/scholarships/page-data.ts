import type { SupabaseClient } from "@supabase/supabase-js";

import { tryUsersWithSucceededPayment } from "@/lib/payments/succeeded-payments";
import type { Database } from "@/types/database";

export interface ScholarshipWithProfile {
  id: string;
  user_id: string;
  promo_code: string;
  discount_amount: number;
  reason: string | null;
  status: "assigned" | "used" | "expired";
  year: number;
  used_at: string | null;
  created_at: string;
  profile: { id: string; name: string | null; email: string } | null;
}

export interface MemberOption {
  id: string;
  name: string | null;
  email: string;
}

export interface DiscountAppliedRow {
  id: string;
  discount: number;
  description: string;
  created_at: string;
  profile: { id: string; name: string | null; email: string } | null;
}

export interface ScholarshipStats {
  totalAssigned: number;
  totalUsed: number;
  totalExpired: number;
  totalAmount: number;
  usedAmount: number;
}

/**
 * Untyped client shape for the joined-select queries that exceed TypeScript's
 * recursion limit. Mirrors the inline cast in `page.tsx`. Each terminal query
 * exposes `error` so the loader can surface real failures (RLS denial,
 * network) instead of silently folding them into empty arrays.
 */
export interface UntypedScholarshipsClient {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (
        col: string,
        val: unknown,
      ) => {
        order: (
          col: string,
          opts: { ascending: boolean },
        ) => Promise<{ data: ScholarshipWithProfile[] | null; error: unknown }>;
      };
      in: (
        col: string,
        vals: unknown[],
      ) => {
        order: (col: string) => Promise<{ data: MemberOption[] | null; error: unknown }>;
      };
      gt: (
        col: string,
        val: number,
      ) => {
        eq: (
          col: string,
          val: number,
        ) => {
          order: (
            col: string,
            opts: { ascending: boolean },
          ) => Promise<{ data: DiscountAppliedRow[] | null; error: unknown }>;
        };
      };
    };
  };
}

export interface AdminScholarshipsData {
  scholarships: ScholarshipWithProfile[];
  availableMembers: MemberOption[];
  usersWithSucceededPayment: Set<string>;
  paymentLookupErrorMessage: string | null;
  /** Original error from the payments lookup on failure, or null on success. */
  paymentLookupError: unknown | null;
  discountsApplied: DiscountAppliedRow[] | null;
  /** Captured errors from the joined queries — caller logs them with action context. */
  errors: {
    scholarships: unknown | null;
    members: unknown | null;
    discounts: unknown | null;
  };
  stats: ScholarshipStats;
}

/**
 * Pure data loader for the admin scholarships page. No `redirect()`, no
 * `requireAuth()`, no `logError()` — those side effects stay in `page.tsx`
 * where they're part of the request lifecycle. This keeps the loader unit
 * testable without mocking Next request internals.
 */
export async function loadAdminScholarshipsData(
  typedClient: SupabaseClient<Database>,
  supabase: UntypedScholarshipsClient,
  year: number,
): Promise<AdminScholarshipsData> {
  const { data: scholarshipsData, error: scholarshipsError } = await supabase
    .from("scholarships")
    .select(`
      id,
      user_id,
      promo_code,
      discount_amount,
      reason,
      status,
      year,
      used_at,
      created_at,
      profile:profiles!scholarships_user_id_fkey(id, name, email)
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  const scholarships = scholarshipsData ?? [];

  const { data: membersData, error: membersError } = await supabase
    .from("profiles")
    .select("id, name, email")
    .in("status", ["active"])
    .order("name");

  const members = membersData ?? [];

  // Use scholarships.user_id (not the joined profile.id) so a missing profile
  // join can't let the same member appear in the dropdown twice.
  const membersWithScholarship = new Set(scholarships.map((s) => s.user_id));
  const availableMembers = members.filter((m) => !membersWithScholarship.has(m.id));

  const assignedUserIds = scholarships.filter((s) => s.status === "assigned").map((s) => s.user_id);

  const [paymentLookup, discountsResult] = await Promise.all([
    tryUsersWithSucceededPayment(typedClient, assignedUserIds),
    supabase
      .from("dues_payments")
      .select(`
        id,
        discount,
        description,
        created_at,
        profile:profiles!dues_payments_user_id_profiles_fkey(id, name, email)
      `)
      .gt("discount", 0)
      .eq("year", year)
      .order("created_at", { ascending: false }),
  ]);

  // Single pass over the list — cheaper at scale and keeps the totals in sync if
  // a future status is ever added (only need to update one branch).
  const stats: ScholarshipStats = scholarships.reduce<ScholarshipStats>(
    (acc, s) => {
      const amount = Number(s.discount_amount);
      acc.totalAmount += amount;
      if (s.status === "assigned") acc.totalAssigned += 1;
      else if (s.status === "used") {
        acc.totalUsed += 1;
        acc.usedAmount += amount;
      } else if (s.status === "expired") acc.totalExpired += 1;
      return acc;
    },
    { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
  );

  return {
    scholarships,
    availableMembers,
    usersWithSucceededPayment: paymentLookup.users,
    paymentLookupErrorMessage: paymentLookup.errorMessage,
    paymentLookupError: paymentLookup.error,
    discountsApplied: discountsResult.data ?? null,
    errors: {
      scholarships: scholarshipsError,
      members: membersError,
      discounts: discountsResult.error,
    },
    stats,
  };
}
