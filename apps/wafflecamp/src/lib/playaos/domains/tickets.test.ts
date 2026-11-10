import type { AdminTicketRow, PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { buildTicketsDomain } from "./tickets";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

const apiRow: AdminTicketRow = {
  id: "camp-year-1",
  orgId: "org-1",
  userId: "member-1",
  year: 2026,
  eventId: null,
  ticketStatus: "need_ticket",
  ticketConfirmationNumber: "TICKET-123",
  ticketNotes: null,
  hasWillCallTicket: false,
  vehiclePassStatus: "not_needed",
  vehiclePassConfirmation: null,
  participationStatus: null,
  attendanceResponse: null,
  member: { id: "member-1", name: "Ada Member", email: "ada@example.com" },
};

function fakeClient(tickets: Record<string, unknown>): () => PlayaOSClient {
  return () => ({ tickets }) as unknown as PlayaOSClient;
}

describe("tickets domain — PlayaOS backend", () => {
  it("maps admin ticket and vehicle-pass fields to page rows", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [apiRow], nextCursor: null, total: 1 });
    const domain = buildTicketsDomain(fakeClient({ adminList }), "playaos");

    await expect(domain.getAdminPageData(2026)).resolves.toEqual([
      {
        id: "member-1",
        name: "Ada Member",
        email: "ada@example.com",
        ticket_status: "need_ticket",
        ticket_confirmation_number: "TICKET-123",
        vehicle_pass_status: "not_needed",
        vehicle_pass_confirmation: null,
      },
    ]);
    expect(adminList).toHaveBeenCalledWith({ year: 2026, limit: 100, cursor: undefined });
  });

  it("follows cursors and preserves legacy inner-join behavior for missing profiles", async () => {
    const adminList = vi
      .fn()
      .mockResolvedValueOnce({ data: [apiRow], nextCursor: "next", total: 2 })
      .mockResolvedValueOnce({ data: [{ ...apiRow, id: "camp-year-2", member: null }], nextCursor: null, total: 2 });
    const domain = buildTicketsDomain(fakeClient({ adminList }), "playaos");

    const rows = await domain.getAdminPageData(2026);

    expect(rows).toHaveLength(1);
    expect(adminList).toHaveBeenNthCalledWith(2, { year: 2026, limit: 100, cursor: "next" });
  });
});

describe("tickets domain — legacy backend", () => {
  it("retains the member_camp_years query, profile inner join, and year filter", async () => {
    const row = {
      user_id: "member-1",
      ticket_status: "have_ticket",
      ticket_confirmation_number: null,
      vehicle_pass_status: "have_pass",
      vehicle_pass_confirmation: "PASS-1",
      profiles: { id: "member-1", name: "Ada Member", email: "ada@example.com", status: "active", role: "member" },
    };
    const eq = vi.fn().mockResolvedValue({ data: [row], error: null });
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    vi.mocked(createServiceClient).mockReturnValue({ from } as never);
    const domain = buildTicketsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getAdminPageData(2026)).resolves.toMatchObject([
      { id: "member-1", ticket_status: "have_ticket", vehicle_pass_status: "have_pass" },
    ]);
    expect(select).toHaveBeenCalledWith(
      "user_id, ticket_status, ticket_confirmation_number, vehicle_pass_status, vehicle_pass_confirmation, profiles!inner(id, name, email, status, role)",
    );
    expect(eq).toHaveBeenCalledWith("year", 2026);
  });

  it("logs and throws the existing read error", async () => {
    const error = { message: "database unavailable" };
    const eq = vi.fn().mockResolvedValue({ data: null, error });
    vi.mocked(createServiceClient).mockReturnValue({ from: vi.fn(() => ({ select: () => ({ eq }) })) } as never);
    const domain = buildTicketsDomain(() => ({}) as PlayaOSClient, "legacy");

    await expect(domain.getAdminPageData(2026)).rejects.toThrow("Failed to fetch ticket members: database unavailable");
    expect(logError).toHaveBeenCalledWith(error, { action: "fetchTicketMembers" });
  });
});

describe("ticket mutations", () => {
  it("upserts by member and year, preserving independent ticket and vehicle fields", async () => {
    const ticketUpsert = vi.fn().mockResolvedValue({});
    const passUpsert = vi.fn().mockResolvedValue({});
    const domain = buildTicketsDomain(
      () => ({ tickets: { upsert: ticketUpsert }, vehiclePasses: { upsert: passUpsert } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.updateTicket("member-1", 2027, "have_ticket", "T-1");
    await domain.updateVehiclePass("member-1", 2027, null, null);
    expect(ticketUpsert).toHaveBeenCalledWith("member-1", 2027, {
      ticketStatus: "have_ticket",
      ticketConfirmationNumber: "T-1",
    });
    expect(passUpsert).toHaveBeenCalledWith("member-1", 2027, {
      vehiclePassStatus: null,
      vehiclePassConfirmation: null,
    });
  });
});
