import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildMemberShelterOperations } from "./member-shelters";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    throw new Error("Legacy database touched");
  }),
}));

describe("member shelter REST membership", () => {
  it("uses bound member for join, invite, leave and response", async () => {
    const shelters = { join: vi.fn(), invite: vi.fn(), leave: vi.fn(), respond: vi.fn() };
    const domain = buildMemberShelterOperations(() => ({ shelters }) as unknown as PlayaOSClient, "playaos");
    await domain.join("legacy-id", "shelter");
    await domain.invite("legacy-id", "shelter", "invitee");
    await domain.leave("legacy-id", "assignment");
    await domain.respond("legacy-id", "assignment", false);
    expect(shelters.join).toHaveBeenCalledWith("shelter");
    expect(shelters.invite).toHaveBeenCalledWith("shelter", "invitee");
    expect(shelters.leave).toHaveBeenCalledWith("assignment");
    expect(shelters.respond).toHaveBeenCalledWith("assignment", false);
  });
  it("propagates capacity and authorization failures without legacy fallback", async () => {
    const error = new Error("Shelter is at capacity");
    const shelters = { join: vi.fn().mockRejectedValue(error) };
    const domain = buildMemberShelterOperations(() => ({ shelters }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.join("member", "shelter")).rejects.toBe(error);
  });
});

describe("member shelter payer workflow", () => {
  it("uses year-scoped payer requests and preserves request ids for decisions", async () => {
    const requests = [{ assignmentId: "request-id", userId: "requester", name: "A Member" }];
    const shelters = {
      requestPayer: vi.fn().mockResolvedValue({ existingShelterId: null }),
      pendingPayerRequests: vi.fn().mockResolvedValue({ data: requests }),
      resolvePayerRequests: vi.fn().mockResolvedValue({ success: true }),
    };
    const domain = buildMemberShelterOperations(() => ({ shelters }) as unknown as PlayaOSClient, "playaos");
    expect(await domain.requestPayer("legacy-id", "payer", 2027)).toEqual({ existingShelterId: null });
    expect(await domain.pendingPayerRequests("legacy-id", 2027)).toEqual(requests);
    const decisions = [{ assignmentId: "request-id", approved: true }];
    await domain.resolvePayerRequests("legacy-id", "shelter", decisions);
    expect(shelters.requestPayer).toHaveBeenCalledWith({ payerUserId: "payer", year: 2027 });
    expect(shelters.pendingPayerRequests).toHaveBeenCalledWith({ year: 2027 });
    expect(shelters.resolvePayerRequests).toHaveBeenCalledWith({ shelterId: "shelter", decisions });
  });
});

describe("member shelter owner and wizard REST operations", () => {
  it("creates owner shelter and wizard invitations in one request with nominated payer", async () => {
    const createForMember = vi
      .fn()
      .mockResolvedValue({ shelterId: "shelter", shareUrl: "https://listings.example/rv" });
    const domain = buildMemberShelterOperations(
      () => ({ shelters: { createForMember } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const result = await domain.createWizardRvShelter(
      "legacy-id",
      {
        name: "RV",
        rv_length_ft: 25,
        rv_amperage: 30,
        max_occupants: 4,
        rv_dues_payer_user_id: "payer",
        mate_user_ids: ["mate"],
        hasSpaceForOthers: true,
        askingPrice: 200,
      },
      2027,
    );
    expect(result).toEqual({ shelterId: "shelter", shareUrl: "https://listings.example/rv" });
    expect(createForMember).toHaveBeenCalledExactlyOnceWith({
      name: "RV",
      shelterType: "rv",
      maxOccupants: 4,
      rvLengthFt: 25,
      rvAmperage: 30,
      payerUserId: "payer",
      mateUserIds: ["mate"],
      year: 2027,
      completeWizard: true,
      hasSpaceForOthers: true,
      askingPrice: 200,
    });
  });
  it("preserves wizard completion result when listing is unavailable", async () => {
    const createForMember = vi.fn().mockResolvedValue({ shelterId: "shelter", shareUrl: null });
    const domain = buildMemberShelterOperations(
      () => ({ shelters: { createForMember } }) as unknown as PlayaOSClient,
      "playaos",
    );
    expect(
      await domain.createWizardShelter("member", { name: "Tent", shelter_type: "tent", max_occupants: 2 }, 2027),
    ).toEqual({ shareUrl: null });
    expect(createForMember).toHaveBeenCalledWith({
      name: "Tent",
      shelterType: "tent",
      maxOccupants: 2,
      year: 2027,
      completeWizard: true,
      hasSpaceForOthers: undefined,
    });
  });
  it("preserves null and false update values and delegates deletion effects upstream", async () => {
    const updateForMember = vi.fn();
    const deleteForMember = vi.fn().mockResolvedValue({ shelterType: "rv" });
    const domain = buildMemberShelterOperations(
      () => ({ shelters: { updateForMember, deleteForMember } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.update("legacy-id", "shelter", { name: null, rv_amperage: 30, needs_power: false });
    expect(updateForMember).toHaveBeenCalledWith(
      "shelter",
      expect.objectContaining({ name: null, rvAmperage: 30, needsPower: false }),
    );
    expect(await domain.delete("legacy-id", "shelter")).toEqual({ shelterType: "rv" });
    // No event sent: no scope, so only annual shelters match (ADR-132).
    expect(deleteForMember).toHaveBeenCalledWith("shelter", undefined);
  });
  // playa-0i3qp.11.83
  it("scopes create and delete to the mobile app's event, sending no year with it", async () => {
    const createForMember = vi.fn().mockResolvedValue({ shelterId: "shelter", shareUrl: null });
    const deleteForMember = vi.fn().mockResolvedValue({ shelterType: "tent" });
    const domain = buildMemberShelterOperations(
      () => ({ shelters: { createForMember, deleteForMember } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const input = {
      year: 2041,
      name: "Tent",
      shelterType: "tent",
      maxOccupants: 2,
      rvLengthFt: null,
      rvAmperage: null,
      shelterLengthFt: null,
      shelterWidthFt: null,
      shelterHeightFt: null,
      needsPower: false,
      needsPumping: false,
      shelterDescription: null,
    };
    await domain.create("legacy-id", { ...input, eventId: "event-2041" });
    expect(createForMember.mock.calls[0][0]).toMatchObject({ eventId: "event-2041", name: "Tent" });
    expect(createForMember.mock.calls[0][0]).not.toHaveProperty("year");
    await domain.create("legacy-id", input);
    expect(createForMember.mock.calls[1][0]).toMatchObject({ year: 2041 });
    expect(createForMember.mock.calls[1][0]).not.toHaveProperty("eventId");
    await domain.delete("legacy-id", "shelter", "event-2041");
    expect(deleteForMember).toHaveBeenCalledWith("shelter", { eventId: "event-2041" });
  });
  it("preserves invite-candidate display names and scopes member lookup at API", async () => {
    const shelters = {
      inviteCandidates: vi.fn().mockResolvedValue({
        data: [
          {
            id: "invitee",
            firstName: "Alex",
            lastName: "Smith",
            name: "Alex Smith",
            email: "alex@example.com",
            profilePhotoPath: null,
          },
        ],
      }),
      searchMembers: vi.fn().mockResolvedValue({ data: [{ id: "invitee", name: "Alex Smith" }] }),
    };
    const domain = buildMemberShelterOperations(() => ({ shelters }) as unknown as PlayaOSClient, "playaos");
    expect(await domain.inviteCandidates("legacy-id", "shelter")).toEqual([
      expect.objectContaining({ id: "invitee", displayName: "Alex S.", email: "alex@example.com", photoUrl: null }),
    ]);
    expect(await domain.searchMembers("legacy-id", "Alex")).toEqual([{ id: "invitee", name: "Alex Smith" }]);
    expect(shelters.inviteCandidates).toHaveBeenCalledWith("shelter");
    expect(shelters.searchMembers).toHaveBeenCalledWith({ q: "Alex" });
  });
});
