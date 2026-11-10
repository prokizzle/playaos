import type {
  DuesSummaryRow as ApiDuesSummaryRow,
  DuesTypePayor as ApiDuesTypePayor,
  MemberDuesStatus as ApiMemberDuesStatus,
  PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient, createServiceClient } from "@/lib/supabase/server";

import { buildDuesDomain } from "./dues";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);
const mockedCreateServiceClient = vi.mocked(createServiceClient);

const API_MEMBER: ApiMemberDuesStatus = {
  userId: "u1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  memberStatus: "active",
  year: 2026,
  hasPaidBaseDues: true,
  hasPaidRvDues: false,
  rvType: null,
  totalPaid: "100.00",
  totalDonations: "10.00",
  ownsRvShelter: false,
  rvAmperage: null,
  attendanceResponse: "attending",
  hasLoggedIn: null,
};

const API_SUMMARY: ApiDuesSummaryRow = {
  year: 2026,
  duesType: "base_dues",
  displayName: "Base Dues",
  tierPrice: "100.00",
  memberCount: 3,
  totalCollected: "300.00",
  paymentCount: 3,
};

const API_PAYOR: ApiDuesTypePayor = {
  id: "dp-1",
  userId: "u1",
  name: "Ada Lovelace",
  email: "ada@example.com",
  amount: "100.00",
  paidAt: "2026-04-01T00:00:00.000Z",
};

function fakeDuesClient(client: {
  status?: (params?: unknown) => Promise<ApiMemberDuesStatus[]>;
  summary?: (params?: unknown) => Promise<ApiDuesSummaryRow[]>;
  payors?: (params?: unknown) => Promise<ApiDuesTypePayor[]>;
}): () => PlayaOSClient {
  return () => ({ admin: { dues: client } }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("dues domain — playaos backend (PLA-1336)", () => {
  it("maps the member dues status view, converting numeric strings to numbers", async () => {
    const status = vi.fn().mockResolvedValue([API_MEMBER]);
    const domain = buildDuesDomain(fakeDuesClient({ status }), "playaos");

    const rows = await domain.listStatus();

    expect(status).toHaveBeenCalledWith();
    expect(rows[0]).toMatchObject({
      user_id: "u1",
      name: "Ada Lovelace",
      member_status: "active",
      has_paid_base_dues: true,
      total_paid: 100,
      total_donations: 10,
      attendance_response: "attending",
    });
  });

  it("maps the dues summary and defaults to the current year", async () => {
    const summary = vi.fn().mockResolvedValue([API_SUMMARY]);
    const domain = buildDuesDomain(fakeDuesClient({ summary }), "playaos");

    const rows = await domain.listSummary();

    expect(summary).toHaveBeenCalledWith({ year: new Date().getFullYear() });
    expect(rows[0]).toMatchObject({ dues_type: "base_dues", tier_price: 100, total_collected: 300, member_count: 3 });
  });

  it("passes an explicit year through to the summary read", async () => {
    const summary = vi.fn().mockResolvedValue([]);
    const domain = buildDuesDomain(fakeDuesClient({ summary }), "playaos");

    await domain.listSummary({ year: 2025 });

    expect(summary).toHaveBeenCalledWith({ year: 2025 });
  });

  it("maps and name-sorts the dues-type payors", async () => {
    const payors = vi.fn().mockResolvedValue([{ ...API_PAYOR, id: "dp-2", name: "Zoe" }, API_PAYOR]);
    const domain = buildDuesDomain(fakeDuesClient({ payors }), "playaos");

    const rows = await domain.listTypePayors({ duesType: "base_dues", year: 2026 });

    expect(payors).toHaveBeenCalledWith({ duesType: "base_dues", year: 2026 });
    expect(rows.map((r) => r.name)).toEqual(["Ada Lovelace", "Zoe"]);
    expect(rows[0]).toMatchObject({ id: "dp-1", user_id: "u1", amount: 100, paid_at: API_PAYOR.paidAt });
  });
});

describe("dues domain — legacy backend", () => {
  it("reads the member dues status view through the untyped client", async () => {
    const order = vi.fn().mockResolvedValue({ data: [API_MEMBER] });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ order })) })),
    } as never);
    const domain = buildDuesDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.listStatus()).resolves.toEqual([API_MEMBER]);
    expect(mockedCreateClient).toHaveBeenCalled();
  });

  it("reads the dues summary filtered to the year", async () => {
    const eq = vi.fn().mockResolvedValue({ data: [API_SUMMARY] });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq })) })),
    } as never);
    const domain = buildDuesDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.listSummary({ year: 2025 })).resolves.toEqual([API_SUMMARY]);
    expect(eq).toHaveBeenCalledWith("year", 2025);
  });

  it("filters payors to succeeded payments and name-sorts them", async () => {
    const rows = [
      {
        id: "dp-1",
        total: 100,
        profile: { id: "u1", name: "Ada", email: null },
        payment: { payment_status: "succeeded", payment_date: "2026-04-01" },
      },
      {
        id: "dp-2",
        total: 50,
        profile: { id: "u2", name: "Zoe", email: null },
        payment: { payment_status: "failed", payment_date: null },
      },
    ];
    const secondEq = vi.fn().mockResolvedValue({ data: rows, error: null });
    const firstEq = vi.fn(() => ({ eq: secondEq }));
    mockedCreateServiceClient.mockReturnValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: firstEq })) })),
    } as never);
    const domain = buildDuesDomain(() => ({}) as PlayaOSClient, "legacy");

    const payors = await domain.listTypePayors({ duesType: "base_dues", year: 2026 });

    expect(payors).toHaveLength(1);
    expect(payors[0]).toMatchObject({ id: "dp-1", name: "Ada", amount: 100, paid_at: "2026-04-01" });
  });

  it("throws when the payors read errors", async () => {
    const secondEq = vi.fn().mockResolvedValue({ data: null, error: { message: "boom" } });
    const firstEq = vi.fn(() => ({ eq: secondEq }));
    mockedCreateServiceClient.mockReturnValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: firstEq })) })),
    } as never);
    const domain = buildDuesDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.listTypePayors({ duesType: "base_dues", year: 2026 })).rejects.toThrow("boom");
  });
});
