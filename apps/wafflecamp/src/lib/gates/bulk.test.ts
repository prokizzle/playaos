import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ rpc: mocks.rpc }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: mocks.logError,
}));

import { fetchAllMemberReadiness } from "./bulk";

describe("fetchAllMemberReadiness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps readiness RPC rows into gate results, onboarding flags, and outstanding items", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: "member-1",
          name: null,
          email: "member@example.com",
          role: "member",
          status: "active",
          phone: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          dietary_restrictions: null,
          tshirt_size: null,
          profile_photo_path: null,
          transport_mode: null,
          arrival_date: null,
          departure_date: null,
          whatsapp_joined_at: null,
          meownual_acknowledged_at: "2026-01-01T00:00:00.000Z",
          bike_rental_interest: null,
          has_paid_base_dues: true,
          has_paid_rv_dues: false,
          has_signed_waiver: false,
          rv_length_ft: null,
          rv_amperage: null,
          is_rv_dues_responsible: false,
          scheduling_type: null,
          external_scheduling_url: null,
          has_google_token: false,
        },
      ],
      error: null,
    });

    const [member] = await fetchAllMemberReadiness();

    expect(mocks.rpc).toHaveBeenCalledWith("fetch_all_member_readiness", { p_year: new Date().getFullYear() });
    expect(member).toMatchObject({
      id: "member-1",
      name: "Unknown",
      email: "member@example.com",
      role: "member",
      status: "active",
      onboarding: {
        whatsappJoined: false,
        meownualAcknowledged: true,
        bikeRentalInterest: null,
      },
    });
    expect(member.gateResults.photo.status).toBe("locked");
    expect(member.outstandingItems).toContain("Profile photo");
    expect(member.outstandingItems).toContain("Join WhatsApp");
    expect(member.outstandingItems).not.toContain("Read Meownual");
  });

  it("marks admin interviewer setup complete for manual scheduling", async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        {
          id: "admin-1",
          name: "Alex Admin",
          email: "admin@example.com",
          role: "admin",
          status: "active",
          phone: "555-0100",
          emergency_contact_name: "Emergency Person",
          emergency_contact_phone: "555-0199",
          dietary_restrictions: [],
          tshirt_size: "M",
          profile_photo_path: "https://example.com/avatar.jpg",
          transport_mode: "car",
          arrival_date: "2026-08-20",
          departure_date: "2026-09-02",
          whatsapp_joined_at: "2026-01-01T00:00:00.000Z",
          meownual_acknowledged_at: "2026-01-01T00:00:00.000Z",
          bike_rental_interest: false,
          has_paid_base_dues: true,
          has_paid_rv_dues: false,
          has_signed_waiver: true,
          rv_length_ft: null,
          rv_amperage: null,
          is_rv_dues_responsible: false,
          scheduling_type: "manual",
          external_scheduling_url: null,
          has_google_token: false,
        },
      ],
      error: null,
    });

    const [admin] = await fetchAllMemberReadiness();

    expect(admin.gateResults.admin.status).toBe("unlocked");
    expect(admin.outstandingItems).not.toContain("Set up interview scheduling");
  });

  it("logs and rethrows RPC errors", async () => {
    const error = new Error("database unavailable");
    mocks.rpc.mockResolvedValue({ data: null, error });

    await expect(fetchAllMemberReadiness()).rejects.toThrow("database unavailable");
    expect(mocks.logError).toHaveBeenCalledWith(error, { action: "fetchAllMemberReadiness" });
  });
});
