import { beforeEach, describe, expect, it, vi } from "vitest";

import { PAYMENT_LOOKUP_DEGRADED_MESSAGE } from "@/lib/payments/succeeded-payments";

import { loadAdminScholarshipsData, type ScholarshipWithProfile } from "./page-data";

interface QueueResult {
  data: unknown;
  error: unknown;
}

function makeUntypedClient(queues: Record<string, QueueResult[]>) {
  const fromMock = vi.fn((table: string) => {
    const next = (): QueueResult => {
      const q = queues[table];
      return q && q.length > 0 ? (q.shift() as QueueResult) : { data: null, error: null };
    };
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      in: vi.fn(() => chain),
      gt: vi.fn(() => chain),
      order: vi.fn(() => Promise.resolve(next())),
    };
    return chain;
  });
  return { from: fromMock };
}

function makeTypedClient(paymentRows: { user_id: string }[] | null, paymentError: { message: string } | null = null) {
  // Mirrors the chain used by usersWithSucceededPayment:
  //   from("payments").select("user_id").in("user_id", ids).eq("payment_status", "succeeded")
  const result = Promise.resolve({ data: paymentRows, error: paymentError });
  return {
    from: vi.fn(() => {
      const chain = {
        select: vi.fn(() => chain),
        in: vi.fn(() => chain),
        eq: vi.fn(() => result),
      };
      return chain;
    }),
  };
}

const baseScholarship: ScholarshipWithProfile = {
  id: "s1",
  user_id: "u1",
  promo_code: "SCHOLAR2026",
  discount_amount: 400,
  reason: "hardship",
  status: "assigned",
  year: 2026,
  used_at: null,
  created_at: "2026-04-01T00:00:00Z",
  profile: { id: "u1", name: "Alice", email: "alice@example.com" },
};

describe("loadAdminScholarshipsData", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns populated data on the happy path", async () => {
    const scholarships: ScholarshipWithProfile[] = [
      baseScholarship,
      { ...baseScholarship, id: "s2", user_id: "u2", status: "used", profile: { id: "u2", name: "Bob", email: "b@x" } },
    ];
    const members = [
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u3", name: "Carol", email: "carol@example.com" },
    ];
    const discounts = [{ id: "d1", discount: 50, description: "Promo", created_at: "now", profile: null }];

    const supabase = makeUntypedClient({
      scholarships: [{ data: scholarships, error: null }],
      profiles: [{ data: members, error: null }],
      dues_payments: [{ data: discounts, error: null }],
    });
    const typedClient = makeTypedClient([{ user_id: "u1" }]);

    const result = await loadAdminScholarshipsData(typedClient as never, supabase as never, 2026);

    expect(result.scholarships).toEqual(scholarships);
    expect(result.availableMembers).toEqual([
      // u1 is filtered out (already has scholarship), u3 remains
      { id: "u3", name: "Carol", email: "carol@example.com" },
    ]);
    expect(Array.from(result.usersWithSucceededPayment)).toEqual(["u1"]);
    expect(result.paymentLookupErrorMessage).toBeNull();
    expect(result.paymentLookupError).toBeNull();
    expect(result.discountsApplied).toEqual(discounts);
    expect(result.stats).toEqual({
      totalAssigned: 1,
      totalUsed: 1,
      totalExpired: 0,
      totalAmount: 800,
      usedAmount: 400,
    });
  });

  it("returns sensible defaults when there are no scholarships", async () => {
    const supabase = makeUntypedClient({
      scholarships: [{ data: [], error: null }],
      profiles: [{ data: [], error: null }],
      dues_payments: [{ data: [], error: null }],
    });
    const typedClient = makeTypedClient([]);

    const result = await loadAdminScholarshipsData(typedClient as never, supabase as never, 2026);

    expect(result.scholarships).toEqual([]);
    expect(result.availableMembers).toEqual([]);
    expect(result.usersWithSucceededPayment.size).toBe(0);
    expect(result.discountsApplied).toEqual([]);
    expect(result.stats).toEqual({
      totalAssigned: 0,
      totalUsed: 0,
      totalExpired: 0,
      totalAmount: 0,
      usedAmount: 0,
    });
    // No assigned scholarships → no payment query attempted (helper short-circuits).
    expect(typedClient.from).not.toHaveBeenCalled();
  });

  it("degrades gracefully when the payment lookup fails", async () => {
    const supabase = makeUntypedClient({
      scholarships: [{ data: [baseScholarship], error: null }],
      profiles: [{ data: [], error: null }],
      dues_payments: [{ data: [], error: null }],
    });
    const lookupError = { message: "permission denied" };
    const typedClient = makeTypedClient(null, lookupError);

    const result = await loadAdminScholarshipsData(typedClient as never, supabase as never, 2026);

    expect(result.usersWithSucceededPayment.size).toBe(0);
    expect(result.paymentLookupErrorMessage).toBe(PAYMENT_LOOKUP_DEGRADED_MESSAGE);
    expect(result.paymentLookupError).toEqual(lookupError);
    // Page still receives the rest of the data — only the payment lookup degraded.
    expect(result.scholarships).toEqual([baseScholarship]);
  });

  it("returns null discounts when the discounts query errors (page can render an empty table)", async () => {
    const supabase = makeUntypedClient({
      scholarships: [{ data: [baseScholarship], error: null }],
      profiles: [{ data: [], error: null }],
      dues_payments: [{ data: null, error: { message: "rls denied" } }],
    });
    const typedClient = makeTypedClient([{ user_id: "u1" }]);

    const result = await loadAdminScholarshipsData(typedClient as never, supabase as never, 2026);

    // discountsApplied falls back to null when the query errors so the page
    // can still render its other sections.
    expect(result.discountsApplied).toBeNull();
    // Other data still flows through unaffected.
    expect(result.scholarships).toEqual([baseScholarship]);
    expect(result.paymentLookupErrorMessage).toBeNull();
  });

  it("uses scholarships.user_id (not profile.id) so a missing profile join can't cause drift", async () => {
    // Scholarship with a null profile join — the action gates on user_id, so
    // the page must too. Otherwise the same member could re-appear in the
    // "Assign Scholarship" dropdown.
    const driftScholarship: ScholarshipWithProfile = { ...baseScholarship, profile: null };
    const members = [
      // u1 already has a scholarship (via user_id) — must NOT appear in availableMembers
      { id: "u1", name: "Alice", email: "alice@example.com" },
      { id: "u2", name: "Bob", email: "bob@example.com" },
    ];

    const supabase = makeUntypedClient({
      scholarships: [{ data: [driftScholarship], error: null }],
      profiles: [{ data: members, error: null }],
      dues_payments: [{ data: [], error: null }],
    });
    const typedClient = makeTypedClient([]);

    const result = await loadAdminScholarshipsData(typedClient as never, supabase as never, 2026);

    expect(result.availableMembers).toEqual([{ id: "u2", name: "Bob", email: "bob@example.com" }]);
  });
});
