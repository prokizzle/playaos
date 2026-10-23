import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";

import { getCurrentBmYear, isValidDateString, parsePageSize } from "./bm-helpers";

// ---------------------------------------------------------------------------
// isValidDateString
// ---------------------------------------------------------------------------

describe("isValidDateString", () => {
  it("returns true for valid YYYY-MM-DD dates", () => {
    expect(isValidDateString("2025-08-01")).toBe(true);
    expect(isValidDateString("2000-01-01")).toBe(true);
  });

  it("returns false for invalid formats", () => {
    expect(isValidDateString("01-01-2025")).toBe(false);
    expect(isValidDateString("2025/08/01")).toBe(false);
    expect(isValidDateString("2025-8-1")).toBe(false);
    expect(isValidDateString("")).toBe(false);
    expect(isValidDateString("not-a-date")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// parsePageSize
// ---------------------------------------------------------------------------

describe("parsePageSize", () => {
  it("returns parsed value for valid numeric strings", () => {
    expect(parsePageSize("25", 10)).toBe(25);
    expect(parsePageSize("1", 10)).toBe(1);
  });

  it("clamps to max of 100", () => {
    expect(parsePageSize("200", 10)).toBe(100);
    expect(parsePageSize("100", 10)).toBe(100);
  });

  it("returns defaultSize for null input", () => {
    expect(parsePageSize(null, 20)).toBe(20);
  });

  it("returns defaultSize for NaN input", () => {
    expect(parsePageSize("abc", 15)).toBe(15);
  });

  it("returns defaultSize for values less than 1", () => {
    expect(parsePageSize("0", 10)).toBe(10);
    expect(parsePageSize("-5", 10)).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// getCurrentBmYear
// ---------------------------------------------------------------------------

function buildSupabaseMock(result: { data: { value: string } | null; error: Error | null }) {
  const maybeSingle = vi.fn().mockResolvedValue(result);
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { from } as unknown as SupabaseClient;
}

describe("getCurrentBmYear", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the parsed year from bm_sync_meta when the row exists", async () => {
    const supabase = buildSupabaseMock({ data: { value: "2027" }, error: null });

    const result = await getCurrentBmYear(supabase);

    expect(result).toBe(2027);
  });

  it("falls back to current calendar year when row is null", async () => {
    const supabase = buildSupabaseMock({ data: null, error: null });

    const result = await getCurrentBmYear(supabase);

    expect(result).toBe(new Date().getFullYear());
    expect(vi.mocked(logError)).not.toHaveBeenCalled();
  });

  it("logs error and falls back to current year when query fails", async () => {
    const dbError = new Error("DB unavailable");
    const supabase = buildSupabaseMock({ data: null, error: dbError });

    const result = await getCurrentBmYear(supabase);

    expect(result).toBe(new Date().getFullYear());
    expect(vi.mocked(logError)).toHaveBeenCalledWith(dbError, expect.objectContaining({ action: "getCurrentBmYear" }));
  });

  it("falls back to current year when row value is not a valid number", async () => {
    const supabase = buildSupabaseMock({ data: { value: "not-a-year" }, error: null });

    const result = await getCurrentBmYear(supabase);

    expect(result).toBe(new Date().getFullYear());
    expect(vi.mocked(logError)).not.toHaveBeenCalled();
  });
});
