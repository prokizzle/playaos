import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import type { Database } from "@/types/database";

import { MCP_INTERNAL, MCP_INVALID_PARAMS } from "../../errors";
import { assignOneItemToBin, normalizeAssignFailure } from "./bin-helpers";

const logErrorMock = vi.fn();
vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => logErrorMock(...args),
}));

type MaybeRow<T> = { data: T | null; error: { message: string } | null };

function makeSupabase(opts: {
  binFound?: boolean;
  binError?: { message: string };
  customOwned?: boolean;
  existingItemRow?: { id: string } | null;
  existingError?: { message: string };
  insertId?: string;
  insertError?: { message: string };
  updateId?: string;
  insertSpy?: Mock<(payload: unknown) => void>;
  updateSpy?: Mock<(payload: unknown) => void>;
}): SupabaseClient<Database> {
  const binResult: MaybeRow<{ id: string; name: string; year: number }> = opts.binError
    ? { data: null, error: opts.binError }
    : opts.binFound !== false
      ? { data: { id: "b1", name: "Blue", year: 2026 }, error: null }
      : { data: null, error: null };
  const customResult: MaybeRow<{ id: string }> =
    opts.customOwned !== false ? { data: { id: "owned" }, error: null } : { data: null, error: null };
  const existingResult: MaybeRow<{ id: string }> = opts.existingError
    ? { data: null, error: opts.existingError }
    : { data: opts.existingItemRow ?? null, error: null };
  const insertResult: MaybeRow<{ id: string }> = opts.insertError
    ? { data: null, error: opts.insertError }
    : { data: { id: opts.insertId ?? "ins-new" }, error: null };

  // Partial mock — only methods the helper actually calls are implemented.
  return {
    from: (table: string) => {
      if (table === "pack_bins") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => Promise.resolve(binResult),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "member_custom_packing_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () => Promise.resolve(customResult),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "pack_bin_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: () => Promise.resolve(existingResult),
                  }),
                }),
              }),
            }),
          }),
          insert: (payload: unknown) => {
            opts.insertSpy?.(payload);
            return {
              select: () => ({
                single: () => Promise.resolve(insertResult),
              }),
            };
          },
          update: (payload: unknown) => {
            opts.updateSpy?.(payload);
            return {
              eq: () => ({
                select: () => ({
                  single: () => Promise.resolve({ data: { id: opts.updateId ?? "upd-existing" }, error: null }),
                }),
              }),
            };
          },
        };
      }
      throw new Error(`makeSupabase: unmocked table "${table}"`);
    },
  } as unknown as SupabaseClient<Database>;
}

describe("assignOneItemToBin", () => {
  it("inserts when no prior assignment exists (default item → item_id payload)", async () => {
    const insertSpy = vi.fn();
    const updateSpy = vi.fn();
    const supabase = makeSupabase({ insertId: "bi-1", insertSpy, updateSpy });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000i1",
      is_custom: false,
    });
    expect(r).toEqual({ ok: true, bin_item_id: "bi-1", bin_name: "Blue" });
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        year: 2026,
        item_id: "00000000-0000-0000-0000-0000000000i1",
      }),
    );
    expect(insertSpy.mock.calls[0][0]).not.toHaveProperty("custom_item_id");
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("inserts with custom_item_id (not item_id) when is_custom=true", async () => {
    const insertSpy = vi.fn();
    const updateSpy = vi.fn();
    const supabase = makeSupabase({ insertId: "bi-c1", insertSpy, updateSpy });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000c1",
      is_custom: true,
    });
    expect(r).toEqual({ ok: true, bin_item_id: "bi-c1", bin_name: "Blue" });
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        bin_id: "00000000-0000-0000-0000-0000000000b1",
        year: 2026,
        custom_item_id: "00000000-0000-0000-0000-0000000000c1",
      }),
    );
    expect(insertSpy.mock.calls[0][0]).not.toHaveProperty("item_id");
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("updates when an existing assignment row exists (carries {bin_id, year}; insert not called)", async () => {
    const insertSpy = vi.fn();
    const updateSpy = vi.fn();
    const supabase = makeSupabase({
      existingItemRow: { id: "bi-existing" },
      updateId: "bi-existing",
      insertSpy,
      updateSpy,
    });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b2",
      item_id: "00000000-0000-0000-0000-0000000000i2",
      is_custom: false,
    });
    expect(r).toEqual({ ok: true, bin_item_id: "bi-existing", bin_name: "Blue" });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith({
      bin_id: "00000000-0000-0000-0000-0000000000b2",
      year: 2026,
    });
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it(`returns code=${MCP_INVALID_PARAMS} when bin not found`, async () => {
    const supabase = makeSupabase({ binFound: false });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b9",
      item_id: "00000000-0000-0000-0000-0000000000i1",
      is_custom: false,
    });
    expect(r).toEqual({
      ok: false,
      code: MCP_INVALID_PARAMS,
      error: "Bin 00000000-0000-0000-0000-0000000000b9 not found for the current camp year",
    });
  });

  it(`returns code=${MCP_INVALID_PARAMS} when custom item not owned`, async () => {
    const supabase = makeSupabase({ customOwned: false });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000c9",
      is_custom: true,
    });
    expect(r).toEqual(expect.objectContaining({ ok: false, code: MCP_INVALID_PARAMS }));
  });

  it(`returns code=${MCP_INTERNAL} with raw Postgres message when the bin lookup errors`, async () => {
    const supabase = makeSupabase({ binError: { message: "PG ERROR: relation pack_bins does not exist" } });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000i1",
      is_custom: false,
    });
    expect(r).toEqual({
      ok: false,
      code: MCP_INTERNAL,
      error: "PG ERROR: relation pack_bins does not exist",
    });
  });
});

describe("normalizeAssignFailure", () => {
  beforeEach(() => {
    logErrorMock.mockClear();
  });

  it("returns MCP_INVALID_PARAMS failures unchanged and does not log", () => {
    const out = normalizeAssignFailure(
      { ok: false, code: MCP_INVALID_PARAMS, error: "Bin xyz not found for the current camp year" },
      "assign_item_to_bin",
    );
    expect(out).toEqual({
      code: MCP_INVALID_PARAMS,
      error: "Bin xyz not found for the current camp year",
    });
    expect(logErrorMock).not.toHaveBeenCalled();
  });

  it("logs MCP_INTERNAL failures via logError and returns a sanitized message", () => {
    const out = normalizeAssignFailure(
      { ok: false, code: MCP_INTERNAL, error: "PG ERROR: relation pack_bins does not exist" },
      "assign_item_to_bin",
    );
    expect(out).toEqual({
      code: MCP_INTERNAL,
      error: "Internal error in assign_item_to_bin. The error has been logged.",
    });
    expect(logErrorMock).toHaveBeenCalledTimes(1);
    const [errArg, ctxArg] = logErrorMock.mock.calls[0];
    expect(errArg).toBeInstanceOf(Error);
    expect((errArg as Error).message).toBe("PG ERROR: relation pack_bins does not exist");
    expect(ctxArg).toEqual({ action: "assign_item_to_bin", extra: { source: "mcp" } });
  });
});
