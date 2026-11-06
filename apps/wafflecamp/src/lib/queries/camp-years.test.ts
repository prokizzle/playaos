import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { getConfiguredCampYear, getOperationalCampYear, getYearsAttended, isAttending } from "./camp-years";

type QueryClient = SupabaseClient;

function createMockClient(rows: Array<{ year: number; status: string }> | null, hasError = false): QueryClient {
  const order = vi.fn().mockResolvedValue({
    data: rows,
    error: hasError ? { message: "db error" } : null,
  });
  const select = vi.fn().mockReturnValue({ order });
  const from = vi.fn().mockReturnValue({ select });

  return { from } as unknown as QueryClient;
}

describe("getConfiguredCampYear", () => {
  it("prefers the latest planning or active year, else the latest stored year", async () => {
    expect(
      await getConfiguredCampYear(
        createMockClient([
          { year: 2027, status: "finalized" },
          { year: 2026, status: "planning" },
        ]),
      ),
    ).toBe(2026);
    expect(await getConfiguredCampYear(createMockClient([{ year: 2025, status: "finalized" }]))).toBe(2025);
  });

  it("returns null with no stored years, never the calendar year", async () => {
    expect(await getConfiguredCampYear(createMockClient([]))).toBeNull();
    expect(await getConfiguredCampYear(createMockClient(null))).toBeNull();
  });

  it("propagates a query error", async () => {
    await expect(getConfiguredCampYear(createMockClient(null, true))).rejects.toMatchObject({ message: "db error" });
  });
});

describe("getOperationalCampYear", () => {
  it("returns latest planning or active year first", async () => {
    const client = createMockClient([
      { year: 2026, status: "finalized" },
      { year: 2025, status: "planning" },
      { year: 2024, status: "active" },
    ]);

    const year = await getOperationalCampYear(client);

    expect(year).toBe(2025);
  });

  it("falls back to latest known camp year when all are finalized", async () => {
    const client = createMockClient([
      { year: 2027, status: "finalized" },
      { year: 2026, status: "finalized" },
    ]);

    const year = await getOperationalCampYear(client);

    expect(year).toBe(2027);
  });

  it("falls back to calendar year when query fails", async () => {
    const client = createMockClient(null, true);
    const currentYear = new Date().getFullYear();

    const year = await getOperationalCampYear(client);

    expect(year).toBe(currentYear);
  });

  it("falls back to calendar year when query returns empty list", async () => {
    const client = createMockClient([]);
    const currentYear = new Date().getFullYear();

    const year = await getOperationalCampYear(client);

    expect(year).toBe(currentYear);
  });
});

// ---------------------------------------------------------------------------
// getYearsAttended
// ---------------------------------------------------------------------------

function buildYearsClient(rows: Array<{ year: number }> | null, hasError = false): SupabaseClient {
  const order = vi.fn().mockResolvedValue({
    data: rows,
    error: hasError ? { message: "db error" } : null,
  });
  const eq = vi.fn().mockReturnValue({ order });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  return { from } as unknown as SupabaseClient;
}

describe("getYearsAttended", () => {
  it("returns array of years for the user", async () => {
    const client = buildYearsClient([{ year: 2024 }, { year: 2025 }]);

    const result = await getYearsAttended(client, "user-1");

    expect(result).toEqual([2024, 2025]);
  });

  it("returns empty array when data is null", async () => {
    const client = buildYearsClient(null);

    const result = await getYearsAttended(client, "user-1");

    expect(result).toEqual([]);
  });

  it("returns empty array when query errors", async () => {
    const client = buildYearsClient(null, true);

    const result = await getYearsAttended(client, "user-1");

    expect(result).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// isAttending
// ---------------------------------------------------------------------------

function buildAttendingClient(row: { attendance_response?: string | null } | null, hasError = false): SupabaseClient {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: row,
    error: hasError ? { message: "db error" } : null,
  });
  const eq2 = vi.fn().mockReturnValue({ maybeSingle });
  const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
  const select = vi.fn().mockReturnValue({ eq: eq1 });
  const from = vi.fn().mockReturnValue({ select });
  return { from } as unknown as SupabaseClient;
}

describe("isAttending", () => {
  it("returns true when attendance_response is attending", async () => {
    const client = buildAttendingClient({ attendance_response: "attending" });

    const result = await isAttending(client, "user-1", 2025);

    expect(result).toBe(true);
  });

  it("returns false when attendance_response is not attending", async () => {
    const client = buildAttendingClient({ attendance_response: "not_attending" });

    const result = await isAttending(client, "user-1", 2025);

    expect(result).toBe(false);
  });

  it("returns false when row is null (no record)", async () => {
    const client = buildAttendingClient(null);

    const result = await isAttending(client, "user-1", 2025);

    expect(result).toBe(false);
  });

  it("throws when query errors", async () => {
    const client = buildAttendingClient(null, true);

    await expect(isAttending(client, "user-1", 2025)).rejects.toMatchObject({ message: "db error" });
  });
});
