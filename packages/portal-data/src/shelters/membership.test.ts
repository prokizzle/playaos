import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  shelterRows,
  inviteeRows,
  assignmentFindFirst,
  selectCount,
  insertReturning,
  updateReturning,
  deleteReturning,
} = vi.hoisted(() => ({
  shelterRows: vi.fn(),
  inviteeRows: vi.fn(),
  assignmentFindFirst: vi.fn(),
  selectCount: vi.fn(),
  insertReturning: vi.fn(),
  updateReturning: vi.fn(),
  deleteReturning: vi.fn(),
}));
const { eligible } = vi.hoisted(() => ({ eligible: vi.fn() }));
vi.mock("./event-eligibility", () => ({ hasEventShelterEligibility: eligible }));

import { profiles, shelters } from "@playa-os/db/schema";

import { inviteToShelter, joinShelter, leaveShelter, respondToInvite } from "./membership";

function makeDb() {
  const db = {
    transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(db),
    query: { shelterAssignments: { findFirst: assignmentFindFirst } },
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === shelters) return { for: () => ({ limit: () => shelterRows() }) };
          if (table === profiles) return { limit: () => inviteeRows() };
          return Promise.resolve([{ count: selectCount() }]);
        },
      }),
    }),
    insert: () => ({ values: () => ({ returning: insertReturning }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: updateReturning }) }) }),
    delete: () => ({ where: () => ({ returning: deleteReturning }) }),
  };
  return db as never;
}

const ORG = "org-1";
const USER = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  shelterRows.mockResolvedValue([{ id: "s1", ownerUserId: USER, maxOccupants: 3 }]);
  inviteeRows.mockResolvedValue([{ id: "u2" }]);
  assignmentFindFirst.mockResolvedValue(undefined);
  selectCount.mockReturnValue(0);
  insertReturning.mockResolvedValue([{ id: "a1" }]);
  updateReturning.mockResolvedValue([{ id: "a1" }]);
  deleteReturning.mockResolvedValue([{ id: "a1" }]);
  eligible.mockResolvedValue(true);
});

describe("joinShelter", () => {
  it("requests to join", async () => {
    const res = await joinShelter({ db: makeDb(), orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });
  it("conflicts at capacity", async () => {
    selectCount.mockReturnValue(3);
    const res = await joinShelter({ db: makeDb(), orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
  it("not_found for a missing shelter", async () => {
    shelterRows.mockResolvedValue([]);
    const res = await joinShelter({ db: makeDb(), orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("inviteToShelter", () => {
  it("invites when the caller owns the shelter", async () => {
    const res = await inviteToShelter({
      db: makeDb(),
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });
  it("forbids a non-owner", async () => {
    const res = await inviteToShelter({
      db: makeDb(),
      orgId: ORG,
      ownerUserId: "other",
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("forbidden");
  });
  it("rejects an invitee outside the org", async () => {
    inviteeRows.mockResolvedValue([]);
    const res = await inviteToShelter({
      db: makeDb(),
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("leaveShelter", () => {
  it("removes a non-owner assignment", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: false });
    const res = await leaveShelter({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });
  it("blocks the owner from leaving", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: true });
    const res = await leaveShelter({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
});

describe("respondToInvite", () => {
  it("accepts a pending invitation", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited" });
    const res = await respondToInvite({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1", accept: true });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "confirmed" } });
  });
  it("declines by deleting", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited" });
    const res = await respondToInvite({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1", accept: false });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "declined" } });
    expect(deleteReturning).toHaveBeenCalled();
  });
  it("rejects accepting an event invitation after the invitee is no longer eligible", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: "e1" });
    eligible.mockResolvedValue(false);
    const res = await respondToInvite({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1", accept: true });
    expect(res).toEqual({ ok: false, code: "forbidden", error: "Confirmed event participation is required" });
    expect(eligible).toHaveBeenCalledWith(expect.anything(), { orgId: ORG, eventId: "e1", profileId: USER });
    expect(updateReturning).not.toHaveBeenCalled();
  });
  it("still lets an ineligible invitee decline an event invitation", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: "e1" });
    eligible.mockResolvedValue(false);
    const res = await respondToInvite({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1", accept: false });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "declined" } });
  });
  it("conflicts when not pending", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "confirmed" });
    const res = await respondToInvite({ db: makeDb(), orgId: ORG, userId: USER, assignmentId: "a1", accept: true });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
});
