import type { ImportantDate as ApiImportantDate, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildImportantDatesDomain } from "./important-dates";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const API_ROW: ApiImportantDate = {
  id: "d1",
  title: "Build Week",
  description: "arrive and build",
  date: "2026-08-24",
  endDate: "2026-08-31",
  category: "event",
  year: 2026,
};

function fakeClient(list: (params?: { year?: number }) => Promise<ApiImportantDate[]>): () => PlayaOSClient {
  return () => ({ importantDates: { list } }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("important-dates domain — playaos backend", () => {
  it("uses the org active camp year without touching the legacy client", async () => {
    const get = vi.fn().mockResolvedValue({ activeCampYear: 2027 });
    const domain = buildImportantDatesDomain(() => ({ org: { get } }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.getActiveYear()).resolves.toBe(2027);
    expect(get).toHaveBeenCalledOnce();
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });
  it("reads the configured active camp year, never the API's clock-filled activeCampYear", async () => {
    const get = vi.fn().mockResolvedValue({ activeCampYear: 2026, configuredActiveCampYear: 2027 });
    const domain = buildImportantDatesDomain(() => ({ org: { get } }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.getConfiguredActiveYear()).resolves.toBe(2027);
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it.each([
    ["null", null],
    ["absent (older API)", undefined],
    ["not an integer year", 2026.5],
  ])("returns null when the configured year is %s instead of falling back to activeCampYear", async (_, configured) => {
    const get = vi.fn().mockResolvedValue({ activeCampYear: 2026, configuredActiveCampYear: configured });
    const domain = buildImportantDatesDomain(() => ({ org: { get } }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.getConfiguredActiveYear()).resolves.toBeNull();
  });

  it("reads GET /important-dates and normalizes the row", async () => {
    const list = vi.fn().mockResolvedValue([API_ROW]);
    const domain = buildImportantDatesDomain(fakeClient(list), "playaos");

    await expect(domain.list({ year: 2026 })).resolves.toEqual([
      {
        id: "d1",
        title: "Build Week",
        description: "arrive and build",
        date: "2026-08-24",
        endDate: "2026-08-31",
        category: "event",
      },
    ]);
    expect(list).toHaveBeenCalledWith({ year: 2026 });
  });

  it("passes undefined when no year is given", async () => {
    const list = vi.fn().mockResolvedValue([]);
    const domain = buildImportantDatesDomain(fakeClient(list), "playaos");

    await domain.list();

    expect(list).toHaveBeenCalledWith(undefined);
  });

  it("passes a selected event, with its year when it has one (playa-0i3qp.11.140)", async () => {
    const list = vi.fn().mockResolvedValue([]);
    const domain = buildImportantDatesDomain(fakeClient(list), "playaos");
    const eventId = "11111111-1111-4111-8111-111111111111";

    await domain.list({ eventId });
    await domain.list({ eventId, year: 2031 });

    expect(list).toHaveBeenNthCalledWith(1, { eventId });
    expect(list).toHaveBeenNthCalledWith(2, { eventId, year: 2031 });
  });
});

describe("important-dates domain — legacy backend", () => {
  it("keeps the legacy operational camp year for the configured year", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        { year: 2027, status: "archived" },
        { year: 2026, status: "planning" },
      ],
      error: null,
    });
    const select = vi.fn().mockReturnValue({ order });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);
    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");
    await expect(domain.getConfiguredActiveYear()).resolves.toBe(2026);
  });

  it("returns null for the configured year when no camp year is stored, never the clock", async () => {
    const order = vi.fn().mockResolvedValue({ data: [], error: null });
    const select = vi.fn().mockReturnValue({ order });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);
    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");
    await expect(domain.getConfiguredActiveYear()).resolves.toBeNull();
  });

  it("propagates a camp_years query error from the configured year", async () => {
    const order = vi.fn().mockResolvedValue({ data: null, error: { message: "db down" } });
    const select = vi.fn().mockReturnValue({ order });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);
    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");
    await expect(domain.getConfiguredActiveYear()).rejects.toMatchObject({ message: "db down" });
  });

  it("reads the Supabase important_dates table and maps end_date → endDate", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        {
          id: "d1",
          title: "Build Week",
          description: null,
          date: "2026-08-24",
          end_date: "2026-08-31",
          category: "event",
        },
      ],
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ order });
    const select = vi.fn().mockReturnValue({ eq });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);

    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.list({ year: 2026 })).resolves.toEqual([
      {
        id: "d1",
        title: "Build Week",
        description: null,
        date: "2026-08-24",
        endDate: "2026-08-31",
        category: "event",
      },
    ]);
    expect(eq).toHaveBeenCalledWith("year", 2026);
  });

  it("skips the year filter when no year is given", async () => {
    const order = vi.fn().mockResolvedValue({ data: [], error: null });
    const select = vi.fn().mockReturnValue({ order });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);

    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.list()).resolves.toEqual([]);
    expect(order).toHaveBeenCalledWith("date", { ascending: true });
  });

  it("throws when the query errors", async () => {
    const order = vi.fn().mockResolvedValue({ data: null, error: new Error("boom") });
    const select = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ order }) });
    mockedCreateClient.mockResolvedValue({ from: vi.fn().mockReturnValue({ select }) } as never);

    const domain = buildImportantDatesDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.list({ year: 2026 })).rejects.toThrow("boom");
  });
});
