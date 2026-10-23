import type { PlayaOSClient } from "@playaos/api-client";

import { createClient, createServiceClient } from "@/lib/supabase/server";
import type { Enums } from "@/types/database";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Admin dues rows. The admin dues page already consumes the legacy snake_case
 * shape (`member_dues_status`, `dues_summary`), so the facade's normalized shape
 * matches it — the swap must not rewrite the page tree (PLA-1189).
 *
 * PostgREST returns `numeric` as a JSON number, but `/api/v1` returns it as a
 * string (arbitrary precision); both halves normalize to a number here so the
 * page's `sum + (total_collected || 0)` arithmetic is stable.
 */
export interface AdminDuesMemberRow {
  user_id: string | null;
  name: string | null;
  email: string | null;
  member_status: string | null;
  has_paid_base_dues: boolean | null;
  has_paid_rv_dues: boolean | null;
  rv_type: string | null;
  total_paid: number | null;
  total_donations: number | null;
  year: number | null;
  owns_rv_shelter: boolean | null;
  rv_amperage: number | null;
  attendance_response: string | null;
}

export interface AdminDuesSummaryRow {
  year: number | null;
  dues_type: string | null;
  display_name: string | null;
  tier_price: number | null;
  member_count: number | null;
  total_collected: number | null;
  payment_count: number | null;
}

/** A member who paid a given dues type (legacy shape the drill-down consumes). */
export interface DuesTypePayor {
  id: string;
  user_id: string;
  name: string;
  email: string | null;
  amount: number;
  paid_at: string | null;
}

export interface DuesDomain {
  /** Per-member dues state from `member_dues_status` (active-year). */
  listStatus(): Promise<AdminDuesMemberRow[]>;
  /** Per-tier totals from `dues_summary`, optionally pinned to a year. */
  listSummary(input?: { year?: number }): Promise<AdminDuesSummaryRow[]>;
  /** Members who paid one dues type in a year. */
  listTypePayors(input: { duesType: string; year: number }): Promise<DuesTypePayor[]>;
}

function toNumber(value: string | null | undefined): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/** The admin dues view is current-cycle; keep parity with the legacy calendar-year read. */
function currentYear(): number {
  return new Date().getFullYear();
}

function fromApiMember(row: {
  userId: string | null;
  name: string | null;
  email: string | null;
  memberStatus: string | null;
  hasPaidBaseDues: boolean | null;
  hasPaidRvDues: boolean | null;
  rvType: string | null;
  totalPaid: string | null;
  totalDonations: string | null;
  year: number | null;
  ownsRvShelter: boolean | null;
  rvAmperage: number | null;
  attendanceResponse: string | null;
}): AdminDuesMemberRow {
  return {
    user_id: row.userId,
    name: row.name,
    email: row.email,
    member_status: row.memberStatus,
    has_paid_base_dues: row.hasPaidBaseDues,
    has_paid_rv_dues: row.hasPaidRvDues,
    rv_type: row.rvType,
    total_paid: toNumber(row.totalPaid),
    total_donations: toNumber(row.totalDonations),
    year: row.year,
    owns_rv_shelter: row.ownsRvShelter,
    rv_amperage: row.rvAmperage,
    attendance_response: row.attendanceResponse,
  };
}

function fromApiSummary(row: {
  year: number | null;
  duesType: string | null;
  displayName: string | null;
  tierPrice: string | null;
  memberCount: number | null;
  totalCollected: string | null;
  paymentCount: number | null;
}): AdminDuesSummaryRow {
  return {
    year: row.year,
    dues_type: row.duesType,
    display_name: row.displayName,
    tier_price: toNumber(row.tierPrice),
    member_count: row.memberCount,
    total_collected: toNumber(row.totalCollected),
    payment_count: row.paymentCount,
  };
}

/** PlayaOS over REST: `/admin/dues/status`, `/summary`, `/payors` (PLA-1336). */
function playaosDues(getClient: () => PlayaOSClient): DuesDomain {
  return {
    async listStatus() {
      return (await getClient().admin.dues.status()).map(fromApiMember);
    },
    async listSummary(input) {
      return (await getClient().admin.dues.summary({ year: input?.year ?? currentYear() })).map(fromApiSummary);
    },
    async listTypePayors({ duesType, year }) {
      const payors = await getClient().admin.dues.payors({ duesType, year });
      return payors
        .map((row) => ({
          id: row.id,
          user_id: row.userId ?? "",
          name: row.name ?? "Unknown",
          email: row.email,
          amount: toNumber(row.amount) ?? 0,
          paid_at: row.paidAt,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}

/** Legacy: the page's Supabase reads, moved behind the operations. */
function legacyDues(): DuesDomain {
  return {
    async listStatus() {
      // The generated view type nests deep enough to trip TypeScript's
      // instantiation depth limit, so read through a minimal untyped client —
      // same as the page did before the swap (PLA-1189).
      const supabase = (await createClient()) as unknown as {
        from: (table: string) => {
          select: (columns: string) => { order: (column: string) => Promise<{ data: AdminDuesMemberRow[] | null }> };
        };
      };
      const { data } = await supabase.from("member_dues_status").select("*").order("name");
      return data ?? [];
    },

    async listSummary(input) {
      const supabase = (await createClient()) as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            eq: (column: string, value: number) => Promise<{ data: AdminDuesSummaryRow[] | null }>;
          };
        };
      };
      const { data } = await supabase
        .from("dues_summary")
        .select("*")
        .eq("year", input?.year ?? currentYear());
      return data ?? [];
    },

    async listTypePayors({ duesType, year }) {
      const supabase = createServiceClient();
      const { data, error } = await supabase
        .from("dues_payments")
        .select(
          `
          id,
          total,
          profile:profiles!dues_payments_user_id_profiles_fkey(id, name, email),
          payment:payments!payment_line_items_payment_id_fkey!inner(payment_date, payment_status)
        `,
        )
        .eq("dues_type", duesType as Enums<"dues_type">)
        .eq("year", year);
      if (error) throw error;

      return (data ?? [])
        .filter((row) => {
          const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
          const payment = Array.isArray(row.payment) ? row.payment[0] : row.payment;
          return !!profile?.id && payment?.payment_status === "succeeded";
        })
        .map((row) => {
          const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
          const payment = Array.isArray(row.payment) ? row.payment[0] : row.payment;
          return {
            id: row.id,
            user_id: profile?.id ?? "",
            name: profile?.name ?? "Unknown",
            email: profile?.email ?? null,
            amount: row.total ?? 0,
            paid_at: payment?.payment_date ?? null,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}

export function buildDuesDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("dues"),
): DuesDomain {
  return backend === "playaos" ? playaosDues(getClient) : legacyDues();
}
