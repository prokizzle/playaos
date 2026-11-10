import { describe, expect, it, vi } from "vitest";

import { DEFAULT_MEMBER_DUES_STATUS, getMemberDuesStatus } from "./member-dues-status";

/**
 * A thenable mock builder where every chainable method (select, eq, in, limit)
 * returns itself, and the chain resolves with `resolvedValue` when either
 * `.maybeSingle()` is called or the chain is directly awaited.
 */
function createBuilder(resolvedValue: { data: unknown; error: unknown }) {
  const self: Record<string, unknown> = {};
  const returnSelf = vi.fn(() => self);
  self.select = returnSelf;
  self.eq = returnSelf;
  self.neq = returnSelf;
  self.or = returnSelf;
  self.in = returnSelf;
  self.limit = returnSelf;
  self.maybeSingle = vi.fn().mockResolvedValue(resolvedValue);
  // Lets chains without a terminal .maybeSingle() be awaited directly.
  // biome-ignore lint/suspicious/noThenProperty: intentional thenable for mocking Supabase query builder
  self.then = (onfulfilled: (v: unknown) => unknown) => Promise.resolve(resolvedValue).then(onfulfilled);
  return self;
}

/** Mock for tests that only exercise the view path (no fallback). */
function buildViewSupabase(viewResult: { data: unknown; error: unknown }) {
  const builder = createBuilder(viewResult);
  return { from: vi.fn(() => builder) } as unknown as Parameters<typeof getMemberDuesStatus>[0];
}

interface FallbackOptions {
  shelter: { data: { rv_amperage: number | null } | null; error?: unknown };
  duesPayments: { data: Array<{ dues_type: string; total: number | string }> | null; error?: unknown };
}

/** Mock for tests where the view returns null and the fallback tables are queried. */
function buildFallbackSupabase(options: FallbackOptions) {
  const builders: Record<string, ReturnType<typeof createBuilder>> = {
    member_dues_status: createBuilder({ data: null, error: null }),
    shelters: createBuilder({ data: options.shelter.data, error: options.shelter.error ?? null }),
    dues_payments: createBuilder({ data: options.duesPayments.data, error: options.duesPayments.error ?? null }),
  };
  return {
    from: vi.fn((table: string) => builders[table]),
  } as unknown as Parameters<typeof getMemberDuesStatus>[0];
}

describe("getMemberDuesStatus", () => {
  it("returns the stored dues status when the view row exists", async () => {
    const supabase = buildViewSupabase({
      data: {
        has_paid_base_dues: true,
        has_paid_rv_dues: true,
        owns_rv_shelter: true,
        rv_amperage: 50,
        rv_type: "rv_50amp",
        total_paid: 725,
      },
      error: null,
    });

    const result = await getMemberDuesStatus(supabase, "user-1");

    expect(result).toEqual({
      data: {
        has_paid_base_dues: true,
        has_paid_rv_dues: true,
        owns_rv_shelter: true,
        rv_amperage: 50,
        rv_type: "rv_50amp",
        total_paid: 725,
      },
      error: null,
      wasMissing: false,
    });
  });

  it("falls back to defaults for null/undefined fields in the row", async () => {
    const supabase = buildViewSupabase({
      data: {
        // has_paid_base_dues and has_paid_rv_dues omitted → undefined → ?? false
        rv_amperage: null, // null → ?? null (DEFAULT)
        rv_type: null, // null → ?? null (DEFAULT)
        // total_paid omitted → undefined → ?? 0
      },
      error: null,
    });

    const result = await getMemberDuesStatus(supabase, "user-1");

    expect(result.data.has_paid_base_dues).toBe(false);
    expect(result.data.has_paid_rv_dues).toBe(false);
    expect(result.data.owns_rv_shelter).toBe(false);
    expect(result.data.rv_amperage).toBeNull();
    expect(result.data.rv_type).toBeNull();
    expect(result.data.total_paid).toBe(0);
    expect(result.wasMissing).toBe(false);
  });

  it("preserves unexpected view errors and returns safe defaults", async () => {
    const error = { message: "permission denied" };
    const supabase = buildViewSupabase({ data: null, error });

    const result = await getMemberDuesStatus(supabase, "user-1");

    expect(result.data.has_paid_base_dues).toBe(false);
    expect(result.error).toBe(error);
    expect(result.wasMissing).toBe(false);
  });

  describe("fallback (view returns no row — member has no member_camp_years record)", () => {
    it("returns unpaid defaults when member has no payments", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: null },
        duesPayments: { data: [] },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result).toEqual({
        data: {
          has_paid_base_dues: false,
          has_paid_rv_dues: false,
          owns_rv_shelter: false,
          rv_amperage: null,
          rv_type: null,
          total_paid: 0,
        },
        error: null,
        wasMissing: true,
      });
    });

    it("returns correct status when member has a base dues payment", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: null },
        duesPayments: { data: [{ dues_type: "base_dues", total: 350 }] },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result).toEqual({
        data: {
          has_paid_base_dues: true,
          has_paid_rv_dues: false,
          owns_rv_shelter: false,
          rv_amperage: null,
          rv_type: null,
          total_paid: 350,
        },
        error: null,
        wasMissing: true,
      });
    });

    it("returns correct status with base dues and RV dues payment", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: { rv_amperage: 50 } },
        duesPayments: {
          data: [
            { dues_type: "base_dues", total: 350 },
            { dues_type: "rv_50amp", total: 200 },
          ],
        },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result).toEqual({
        data: {
          has_paid_base_dues: true,
          has_paid_rv_dues: true,
          owns_rv_shelter: true,
          rv_amperage: 50,
          rv_type: "rv_50amp",
          total_paid: 550,
        },
        error: null,
        wasMissing: true,
      });
    });

    it("reflects rv shelter ownership even when member has no payments", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: { rv_amperage: 30 } },
        duesPayments: { data: [] },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result.data.owns_rv_shelter).toBe(true);
      expect(result.data.rv_amperage).toBe(30);
      expect(result.data.has_paid_base_dues).toBe(false);
      expect(result.wasMissing).toBe(true);
    });

    it("accumulates total_paid across multiple dues_payment rows", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: null },
        duesPayments: {
          data: [
            { dues_type: "patron_dues", total: 500 },
            { dues_type: "rv_30amp", total: 150 },
          ],
        },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result.data.total_paid).toBe(650);
      expect(result.data.has_paid_base_dues).toBe(true);
      expect(result.data.has_paid_rv_dues).toBe(true);
      expect(result.data.rv_type).toBe("rv_30amp");
    });

    it("coerces PostgREST numeric strings before adding totals", async () => {
      const supabase = buildFallbackSupabase({
        shelter: { data: null },
        duesPayments: {
          data: [
            { dues_type: "base_dues", total: "350.00" },
            { dues_type: "rv_30amp", total: "150.00" },
          ],
        },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result.data.total_paid).toBe(500);
    });

    it("propagates dues_payments query error and returns safe defaults", async () => {
      const error = { message: "permission denied on dues_payments", code: "42501" };
      const supabase = buildFallbackSupabase({
        shelter: { data: null },
        duesPayments: { data: null, error },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result.error).toBe(error);
      expect(result.data).toEqual({ ...DEFAULT_MEMBER_DUES_STATUS });
      expect(result.wasMissing).toBe(true);
    });

    it("propagates shelters query error and returns safe defaults", async () => {
      const error = { message: "permission denied on shelters", code: "42501" };
      const supabase = buildFallbackSupabase({
        shelter: { data: null, error },
        duesPayments: { data: [] },
      });

      const result = await getMemberDuesStatus(supabase, "user-1");

      expect(result.error).toBe(error);
      expect(result.data).toEqual({ ...DEFAULT_MEMBER_DUES_STATUS });
      expect(result.wasMissing).toBe(true);
    });
  });
});
