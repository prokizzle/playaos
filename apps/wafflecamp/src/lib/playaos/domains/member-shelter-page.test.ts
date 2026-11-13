import type { PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, fetchGateCheckInput, checkShelterGate } = vi.hoisted(() => ({
  createClient: vi.fn(),
  fetchGateCheckInput: vi.fn(),
  checkShelterGate: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient }));
vi.mock("@/lib/gates/server", () => ({ fetchGateCheckInput }));
vi.mock("@/lib/gates", () => ({ checkShelterGate }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { memberShelterPage } from "./member-shelter-page";

beforeEach(() => {
  vi.clearAllMocks();
  checkShelterGate.mockReturnValue({ status: "locked", requirements: [{ id: "rv_fees", status: "incomplete" }] });
});
describe("member shelter page", () => {
  it("maps member-safe cards and keeps gate requirements and invitation identity", async () => {
    const shelter = {
      id: "shelter",
      name: "RV",
      shelterType: "rv",
      maxOccupants: 3,
      rvLengthFt: 25,
      rvAmperage: 30,
      shelterLengthFt: null,
      shelterWidthFt: null,
      shelterHeightFt: null,
      needsPower: true,
      needsPumping: null,
      shelterDescription: null,
      members: [{ id: "member", name: null, isOwner: true, assignmentId: "owner-row", status: "confirmed" }],
    };
    const invite = {
      id: "invite-row",
      shelter: { id: "other", name: "Other", shelterType: "tent", ownerName: "Owner" },
    };
    const memberPage = vi.fn().mockResolvedValue({
      currentAssignment: { id: "owner-row", isOwner: true, shelter },
      availableShelters: [shelter],
      pendingInvites: [invite],
    });
    const dashboard = vi.fn().mockResolvedValue({ gateInput: { ownsRvShelter: true } });
    const load = memberShelterPage(
      () => ({ shelters: { memberPage }, members: { dashboard } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const result = await load("legacy-id", 2027);
    expect(memberPage).toHaveBeenCalledWith({ year: 2027 });
    expect(dashboard).toHaveBeenNthCalledWith(1, undefined);
    // playa-0i3qp.11.83: the app's event replaces the year.
    await load("legacy-id", 2027, { eventId: "event-2041" });
    expect(memberPage).toHaveBeenLastCalledWith({ eventId: "event-2041" });
    expect(dashboard).toHaveBeenLastCalledWith({ eventId: "event-2041" });
    // #2509 review r4560678056: an undated event's selected year reaches both requests, and the
    // fallback year (2027) is not substituted for it.
    await load("legacy-id", 2027, { eventId: "event-2041", year: 2031 });
    expect(memberPage).toHaveBeenLastCalledWith({ eventId: "event-2041", year: 2031 });
    expect(dashboard).toHaveBeenLastCalledWith({ eventId: "event-2041", year: 2031 });
    expect(result.currentShelter).toMatchObject({
      id: "shelter",
      shelter_type: "rv",
      rv_amperage: 30,
      members: [{ id: "member", name: "Unknown", is_owner: true, assignment_id: "owner-row", status: "confirmed" }],
    });
    expect(result.pendingInvites).toEqual([invite]);
    expect(result.shelterGate.status).toBe("locked");
    expect(checkShelterGate).toHaveBeenCalledWith({ ownsRvShelter: true });
    expect(createClient).not.toHaveBeenCalled();
  });
  it("does not turn API failures into empty shelters or bypassed gates", async () => {
    const error = new Error("Forbidden");
    const load = memberShelterPage(
      () =>
        ({
          shelters: { memberPage: vi.fn().mockRejectedValue(error) },
          members: { dashboard: vi.fn().mockResolvedValue({ gateInput: {} }) },
        }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(load("member", 2027)).rejects.toBe(error);
    expect(createClient).not.toHaveBeenCalled();
  });
  it("legacy reads stay pinned to acting member and selected year", async () => {
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    const from = vi.fn(() => {
      const query = { select: vi.fn(), eq: vi.fn(), in: vi.fn(), order: vi.fn(), limit: vi.fn(), maybeSingle: vi.fn() };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.in.mockReturnValue(query);
      query.limit.mockReturnValue(query);
      query.order.mockReturnValue(query);
      query.maybeSingle.mockResolvedValue({ data: null, error: null });
      queries.push(query);
      return query;
    });
    const supabase = { from };
    createClient.mockResolvedValue(supabase);
    fetchGateCheckInput.mockResolvedValue({ ownsRvShelter: false });
    const load = memberShelterPage(() => {
      throw new Error("REST touched");
    }, "legacy");
    expect((await load("member", 2027)).currentShelter).toBeNull();
    expect(queries[0].eq).toHaveBeenCalledWith("user_id", "member");
    expect(queries[0].eq).toHaveBeenCalledWith("shelter.year", 2027);
    expect(queries[1].eq).toHaveBeenCalledWith("year", 2027);
    expect(queries[2].eq).toHaveBeenCalledWith("user_id", "member");
    expect(fetchGateCheckInput).toHaveBeenCalledWith(supabase, "member");
  });
});
