import { beforeEach, describe, expect, it, vi } from "vitest";

const { shelterRows, assignmentFindFirst, selectCount, insertReturning, updateReturning, deleteReturning } = vi.hoisted(
  () => ({
    shelterRows: vi.fn(),
    assignmentFindFirst: vi.fn(),
    selectCount: vi.fn(),
    insertReturning: vi.fn(),
    updateReturning: vi.fn(),
    deleteReturning: vi.fn(),
  }),
);
const { eligible, eventRows, eventFindFirst } = vi.hoisted(() => ({
  eligible: vi.fn(),
  eventRows: vi.fn(),
  eventFindFirst: vi.fn(),
}));
vi.mock("./event-eligibility", () => ({ hasEventShelterEligibility: eligible }));
const profileLocks = vi.hoisted(() => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
  shelterRvPayer: vi.fn(async (): Promise<string | null> => null),
  payerRequestRequesterIds: vi.fn(async () => ["joiner", "declined", "invitee"]),
}));
vi.mock("./profile-lock", () => profileLocks);
const orgLock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: orgLock }));

import { events, shelters } from "@playa-os/db/schema";

import { inviteToShelter, joinShelter, leaveShelter, respondToInvite } from "./membership";

function makeDb() {
  const db = {
    transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(db),
    query: { shelterAssignments: { findFirst: assignmentFindFirst }, events: { findFirst: eventFindFirst } },
    select: () => ({
      from: (table: unknown) => ({
        where: () => {
          if (table === shelters) return { for: () => ({ limit: () => shelterRows() }) };
          if (table === events) return { limit: () => ({ for: () => eventRows() }) };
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
const EVENT = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  shelterRows.mockResolvedValue([{ id: "s1", ownerUserId: USER, maxOccupants: 3, eventId: null }]);
  assignmentFindFirst.mockResolvedValue(undefined);
  selectCount.mockReturnValue(0);
  insertReturning.mockResolvedValue([{ id: "a1" }]);
  updateReturning.mockResolvedValue([{ id: "a1" }]);
  deleteReturning.mockResolvedValue([{ id: "a1" }]);
  eligible.mockResolvedValue(true);
  eventRows.mockResolvedValue([{ status: "published" }]);
  eventFindFirst.mockResolvedValue({ status: "published" });
});

describe("joinShelter", () => {
  it("requests to join", async () => {
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });
  it("conflicts at capacity", async () => {
    selectCount.mockReturnValue(3);
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
  it("not_found for a missing shelter", async () => {
    shelterRows.mockResolvedValue([]);
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("inviteToShelter", () => {
  it("invites when the caller owns the shelter", async () => {
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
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
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: "other",
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("forbidden");
  });
  it("rejects an invitee outside the org", async () => {
    // The org-scoped profile lock finds only the owner.
    profileLocks.lockShelterProfiles.mockResolvedValueOnce(new Set([USER]));
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("invites a member sent as an uppercase uuid; the lock returns Postgres' lowercase ids (playa-0i3qp.11.2.55)", async () => {
    const { ProfileIdSet } = await import("../shared/profile-id-set");
    const invitee = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    profileLocks.lockShelterProfiles.mockResolvedValueOnce(new ProfileIdSet([USER, invitee]));
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: invitee.toUpperCase(),
    });
    expect(res).toMatchObject({ ok: true });
  });

  it("locks the org, then the owner's and invitee's profiles, before the shelter (playa-0i3qp.11.2.33)", async () => {
    const order: string[] = [];
    orgLock.mockImplementationOnce(async () => void order.push("org"));
    profileLocks.lockShelterProfiles.mockImplementationOnce(async (_tx, _org, ids) => {
      order.push(`profiles:${[...ids].join(",")}`);
      return new Set(ids);
    });
    shelterRows.mockImplementationOnce(async () => {
      order.push("shelter");
      return [{ id: "s1", ownerUserId: USER, maxOccupants: 3, eventId: null }];
    });
    await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(order).toEqual(["org", `profiles:${USER},u2`, "shelter"]);
  });
});

describe("joinShelter lock order (playa-0i3qp.11.2.33)", () => {
  it("locks the org, then the member's profile, before the shelter", async () => {
    const order: string[] = [];
    orgLock.mockImplementationOnce(async () => void order.push("org"));
    profileLocks.lockShelterProfiles.mockImplementationOnce(async (_tx, _org, ids) => {
      order.push(`profiles:${[...ids].join(",")}`);
      return new Set(ids);
    });
    shelterRows.mockImplementationOnce(async () => {
      order.push("shelter");
      return [{ id: "s1", ownerUserId: "other", maxOccupants: 3, eventId: null }];
    });
    await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(order).toEqual(["org", `profiles:${USER}`, "shelter"]);
  });

  it("returns not_found for a member outside the org before locking the shelter", async () => {
    profileLocks.lockShelterProfiles.mockResolvedValueOnce(new Set());
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: false, code: "not_found", error: "Member" });
    expect(shelterRows).not.toHaveBeenCalled();
  });
});

describe("lock aborts are retryable conflicts, not internal failures (playa-0i3qp.11.2.33)", () => {
  const RETRY = "This event is being changed by another request. Try again.";
  function wrapped(code: string) {
    // Drizzle wraps the driver error, so the SQLSTATE is on the cause.
    return Object.assign(new Error("Failed query: insert into shelter_assignments"), {
      cause: Object.assign(new Error("lock abort"), { code }),
    });
  }

  it.each(["40P01", "40001"])("maps %s from a join to conflict", async (code) => {
    shelterRows.mockRejectedValueOnce(wrapped(code));
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: false, code: "conflict", error: RETRY });
  });

  it("maps a deadlock from an invite to conflict", async () => {
    insertReturning.mockRejectedValueOnce(wrapped("40P01"));
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res).toEqual({ ok: false, code: "conflict", error: RETRY });
  });

  it("keeps any other database error internal", async () => {
    shelterRows.mockRejectedValueOnce(wrapped("23503"));
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: false, code: "internal", error: "Failed to join shelter" });
  });
});

describe("leaveShelter", () => {
  it("removes a non-owner assignment", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: false, eventId: null });
    const res = await leaveShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });
  it("blocks the owner from leaving", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: true, eventId: null });
    const res = await leaveShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
});

describe("respondToInvite", () => {
  it("accepts a pending invitation", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: null });
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: true,
    });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "confirmed" } });
  });
  it("declines by deleting", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: null });
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: false,
    });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "declined" } });
    expect(deleteReturning).toHaveBeenCalled();
  });
  it("rejects accepting an event invitation after the invitee is no longer eligible", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: EVENT });
    eligible.mockResolvedValue(false);
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: true,
    });
    expect(res).toEqual({ ok: false, code: "forbidden", error: "Confirmed event participation is required" });
    expect(eligible).toHaveBeenCalledWith(expect.anything(), { orgId: ORG, eventId: EVENT, profileId: USER });
    expect(updateReturning).not.toHaveBeenCalled();
  });
  it("still lets an ineligible invitee decline an event invitation", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: EVENT });
    eligible.mockResolvedValue(false);
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: false,
    });
    expect(res).toEqual({ ok: true, value: { id: "a1", status: "declined" } });
  });
  it("conflicts when not pending", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "confirmed", eventId: null });
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: true,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });
});

describe("archived events refuse every member shelter write (playa-0i3qp.11.2.33)", () => {
  const READ_ONLY = { ok: false, code: "read_only", error: "This event is archived and read-only" };

  beforeEach(() => {
    eventRows.mockResolvedValue([{ status: "archived" }]);
    shelterRows.mockResolvedValue([{ id: "s1", ownerUserId: USER, maxOccupants: 3, eventId: EVENT }]);
  });

  it("refuses a join request", async () => {
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual(READ_ONLY);
    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("refuses an invitation", async () => {
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      ownerUserId: USER,
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res).toEqual(READ_ONLY);
    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("refuses leaving", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: false, eventId: EVENT });
    const res = await leaveShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res).toEqual(READ_ONLY);
    expect(deleteReturning).not.toHaveBeenCalled();
  });

  it.each([true, false])("refuses responding to an invitation (accept: %s)", async (accept) => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: EVENT });
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: false,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept,
    });
    expect(res).toEqual(READ_ONLY);
    expect(updateReturning).not.toHaveBeenCalled();
    expect(deleteReturning).not.toHaveBeenCalled();
  });

  it("still writes a published event's rows", async () => {
    eventRows.mockResolvedValue([{ status: "published" }]);
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: false, eventId: EVENT });
    const res = await leaveShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
  });

  it("writes an annual shelter without reading an event", async () => {
    shelterRows.mockResolvedValue([{ id: "s1", ownerUserId: USER, maxOccupants: 3, eventId: null }]);
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
    expect(eventRows).not.toHaveBeenCalled();
  });
});

// ADR-128 B': a draft event's rows are admin-only, so a member's write to one reads as not-found,
// before any capacity, ownership or eligibility answer could say the row exists.
describe("draft events hidden from members", () => {
  beforeEach(() => {
    eventFindFirst.mockResolvedValue({ status: "draft" });
    shelterRows.mockResolvedValue([{ id: "s1", ownerUserId: USER, maxOccupants: 3, eventId: EVENT }]);
  });

  it("joinShelter answers not_found for a draft event's shelter", async () => {
    selectCount.mockReturnValue(3);
    const res = await joinShelter({ db: makeDb(), hideDrafts: true, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("inviteToShelter answers not_found, not forbidden, for a draft event's shelter", async () => {
    const res = await inviteToShelter({
      db: makeDb(),
      hideDrafts: true,
      orgId: ORG,
      ownerUserId: "other",
      shelterId: "s1",
      inviteeUserId: "u2",
    });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
  });

  it("leaveShelter answers not_found, not conflict, for a draft event's assignment", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", isOwner: true, eventId: EVENT });
    const res = await leaveShelter({ db: makeDb(), hideDrafts: true, orgId: ORG, userId: USER, assignmentId: "a1" });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
    expect(deleteReturning).not.toHaveBeenCalled();
  });

  it("respondToInvite answers not_found, not forbidden, for a draft event's invitation", async () => {
    assignmentFindFirst.mockResolvedValue({ id: "a1", status: "invited", eventId: EVENT });
    eligible.mockResolvedValue(false);
    const res = await respondToInvite({
      db: makeDb(),
      hideDrafts: true,
      orgId: ORG,
      userId: USER,
      assignmentId: "a1",
      accept: true,
    });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
    expect(updateReturning).not.toHaveBeenCalled();
  });

  it("lets an admin (hideDrafts false) join a draft event's shelter", async () => {
    const res = await joinShelter({ db: makeDb(), hideDrafts: false, orgId: ORG, userId: USER, shelterId: "s1" });
    expect(res).toEqual({ ok: true, value: { id: "a1" } });
    expect(eventFindFirst).not.toHaveBeenCalled();
  });
});
