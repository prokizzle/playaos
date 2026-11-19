import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  select: vi.fn(),
  shelter: vi.fn(),
  assignment: vi.fn(),
  profile: vi.fn(),
  org: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  email: vi.fn(),
  upsert: vi.fn(),
  verify: vi.fn(),
  sign: vi.fn(),
  eligible: vi.fn(),
  writable: vi.fn(),
  event: vi.fn(),
  participation: vi.fn(),
  draftEvent: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: mocks.transaction,
    select: mocks.select,
    delete: mocks.remove,
    query: { shelters: { findFirst: mocks.shelter }, events: { findFirst: mocks.draftEvent } },
  },
}));
vi.mock("../email/client", () => ({ sendEmail: mocks.email }));
vi.mock("../participation/write", () => ({ writeParticipation: mocks.upsert }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./event-eligibility", () => ({ hasEventShelterEligibility: mocks.eligible }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mocks.writable }));
vi.mock("./join-token", () => ({ verifyShelterJoinToken: mocks.verify, signShelterJoinToken: mocks.sign }));
const profileLocks = vi.hoisted(() => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
  shelterRvPayer: vi.fn(async (): Promise<string | null> => null),
  payerRequestRequesterIds: vi.fn(async () => ["joiner", "declined", "invitee"]),
}));
vi.mock("./profile-lock", () => profileLocks);
const orgLock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: orgLock }));

import {
  decideShelterJoin,
  listShelterInviteCandidates,
  previewShelterJoin,
  requestShelterJoin,
  searchShelterMembers,
} from "./social";

const actor = { orgId: "org-1", userId: "requester-1", shelterId: "shelter-1", hideDrafts: false };
const shelter = {
  id: actor.shelterId,
  ownerUserId: "owner-1",
  orgId: actor.orgId,
  eventId: null,
  name: "Tent",
  year: 2027,
  maxOccupants: 2,
};
let selections: unknown[][];
const tx = {
  select: mocks.select,
  query: {
    profiles: { findFirst: mocks.profile },
    organizations: { findFirst: mocks.org },
    shelterAssignments: { findFirst: mocks.assignment },
    events: { findFirst: mocks.event },
    eventParticipations: { findFirst: mocks.participation },
  },
  insert: mocks.insert,
  update: mocks.update,
  delete: mocks.remove,
};
beforeEach(() => {
  vi.resetAllMocks();
  selections = [];
  mocks.transaction.mockImplementation(async (callback) => callback(tx));
  mocks.verify.mockReturnValue({
    orgId: actor.orgId,
    assignmentId: "assignment-1",
    shelterId: actor.shelterId,
    ownerUserId: "owner-1",
  });
  mocks.shelter.mockResolvedValue(shelter);
  mocks.sign.mockReturnValue("signed-token");
  mocks.email.mockResolvedValue({ success: true });
  mocks.profile.mockResolvedValue({ id: "profile", email: "owner@example.com", firstName: "Owner", name: "Member" });
  mocks.org.mockResolvedValue({ slug: "camp", customDomain: "camp.example.com", customDomainVerifiedAt: "2026-01-01" });
  mocks.select.mockImplementation(() => {
    const rows = selections.shift() ?? [];
    const chain = {
      from: () => chain,
      where: () => chain,
      for: () => Promise.resolve(rows),
      innerJoin: () => chain,
      // biome-ignore lint/suspicious/noThenProperty: Intentional awaitable Drizzle query mock.
      then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
    };
    return chain;
  });
  mocks.insert.mockReturnValue({ values: () => ({ returning: () => Promise.resolve([{ id: "assignment-1" }]) }) });
  mocks.update.mockReturnValue({ set: () => ({ where: () => Promise.resolve() }) });
  mocks.remove.mockReturnValue({ where: () => Promise.resolve() });
  mocks.upsert.mockReset().mockResolvedValue({ event: { status: "written" } });
});

describe("shelter social workflows", () => {
  it("rolls back reservation when email fails", async () => {
    selections = [[shelter], [{ userId: "owner-1" }]];
    mocks.email.mockResolvedValue({ success: false });
    await expect(requestShelterJoin(actor)).rejects.toThrow("Failed to send");
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
  it("keeps a committed, emailed request when marking the wizard done fails", async () => {
    selections = [[shelter], [{ userId: "owner-1" }]];
    mocks.upsert.mockRejectedValue(new Error("connection dropped"));
    expect(await requestShelterJoin(actor)).toEqual({ id: "assignment-1" });
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("sends the owner email only after the reservation transaction commits", async () => {
    selections = [[shelter], [{ userId: "owner-1" }]];
    let inTransaction = false;
    mocks.transaction.mockImplementation(async (callback) => {
      inTransaction = true;
      try {
        return await callback(tx);
      } finally {
        inTransaction = false;
      }
    });
    mocks.email.mockImplementation(async () => {
      expect(inTransaction).toBe(false);
      return { success: true };
    });
    expect(await requestShelterJoin(actor)).toEqual({ id: "assignment-1" });
    expect(mocks.email).toHaveBeenCalledTimes(1);
  });
  it("completes wizard for shelter year after signed email succeeds", async () => {
    selections = [[shelter], [{ userId: "owner-1" }]];
    expect(await requestShelterJoin(actor)).toEqual({ id: "assignment-1" });
    expect(mocks.sign).toHaveBeenCalledWith({
      assignmentId: "assignment-1",
      shelterId: shelter.id,
      ownerUserId: shelter.ownerUserId,
      orgId: actor.orgId,
    });
    expect(mocks.upsert).toHaveBeenCalledWith(
      tx,
      { orgId: actor.orgId, profileId: actor.userId, scope: { year: 2027 } },
      { shelterWizardDone: true },
      { create: false },
    );
  });
  it("rejects capacity before inserting or emailing", async () => {
    selections = [[shelter], [{ userId: "owner-1" }, { userId: "other" }]];
    await expect(requestShelterJoin(actor)).rejects.toThrow("capacity");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("rejects invalid/wrong-org tokens before database access", async () => {
    mocks.verify.mockReturnValue(null);
    await expect(previewShelterJoin({ orgId: "foreign", token: "token" })).rejects.toThrow("Invalid or expired");
    await expect(decideShelterJoin({ orgId: "foreign", token: "token", approved: true })).rejects.toThrow(
      "Invalid or expired",
    );
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("invalidates emailed capability when ownership changes", async () => {
    selections = [[{ ...shelter, ownerUserId: "new-owner" }]];
    await expect(decideShelterJoin({ orgId: actor.orgId, token: "token", approved: true })).rejects.toThrow(
      "not found",
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("approval replay is idempotent and cannot reverse confirmed state", async () => {
    selections = [[shelter], [shelter]];
    mocks.assignment.mockResolvedValue({ id: "assignment-1", status: "confirmed" });
    expect(await decideShelterJoin({ orgId: actor.orgId, token: "token", approved: true })).toEqual({
      success: true,
      status: "confirmed",
    });
    await expect(decideShelterJoin({ orgId: actor.orgId, token: "token", approved: false })).rejects.toThrow(
      "already resolved",
    );
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("rejects approving an event request after the requester is no longer eligible", async () => {
    mocks.verify.mockReturnValue({
      orgId: actor.orgId,
      assignmentId: "assignment-1",
      shelterId: actor.shelterId,
      ownerUserId: "owner-1",
      eventId: "event-1",
    });
    selections = [[shelter]];
    mocks.assignment.mockResolvedValue({ id: "assignment-1", status: "pending", userId: "requester-1" });
    mocks.eligible.mockResolvedValue(false);
    await expect(decideShelterJoin({ orgId: actor.orgId, token: "token", approved: true })).rejects.toThrow(
      "confirmed participation",
    );
    expect(mocks.eligible).toHaveBeenCalledWith(tx, {
      orgId: actor.orgId,
      eventId: "event-1",
      profileId: "requester-1",
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("decline frees reservation instead of leaving capacity-consuming declined row", async () => {
    selections = [[shelter]];
    mocks.assignment.mockResolvedValue({ id: "assignment-1", status: "pending" });
    expect(await decideShelterJoin({ orgId: actor.orgId, token: "token", approved: false })).toEqual({
      success: true,
      status: "declined",
    });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])(
    "refuses deciding a request on an archived event inside the transaction (approved: %s, playa-0i3qp.11.2.33)",
    async (approved) => {
      const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
      mocks.verify.mockReturnValue({
        orgId: actor.orgId,
        assignmentId: "assignment-1",
        shelterId: actor.shelterId,
        ownerUserId: "owner-1",
        eventId: "event-1",
      });
      selections = [[{ ...shelter, eventId: "event-1" }]];
      mocks.writable.mockRejectedValue(new EventReadOnlyError());
      await expect(decideShelterJoin({ orgId: actor.orgId, token: "token", approved })).rejects.toBeInstanceOf(
        EventReadOnlyError,
      );
      expect(mocks.writable).toHaveBeenCalledWith(tx, actor.orgId, "event-1");
      expect(mocks.assignment).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
    },
  );
  it("refuses a join request on an archived event before reading its status or reserving (playa-0i3qp.11.2.33)", async () => {
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");
    const eventShelter = { ...shelter, eventId: "event-1", year: null };
    mocks.shelter.mockResolvedValue(eventShelter);
    selections = [[eventShelter]];
    mocks.writable.mockRejectedValueOnce(new EventReadOnlyError());
    await expect(requestShelterJoin({ ...actor, eventId: "event-1" })).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(mocks.writable).toHaveBeenCalledWith(tx, actor.orgId, "event-1");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });
  it("releases an unsent event join request in a fresh transaction that locks the shelter, then checks the event", async () => {
    // Arrange: the reservation passes, then the email fails.
    const eventShelter = { ...shelter, eventId: "event-1", year: null };
    mocks.shelter.mockResolvedValue(eventShelter);
    selections = [[eventShelter], [{ userId: "owner-1" }], [{ id: eventShelter.id }]];
    mocks.event.mockResolvedValue({ status: "published" });
    mocks.participation.mockResolvedValue({ id: "participation-1" });
    mocks.email.mockResolvedValue({ success: false });

    // Act
    await expect(requestShelterJoin({ ...actor, eventId: "event-1" })).rejects.toThrow("Failed to send");

    // Assert: two transactions, and the release checks the event (after its shelter lock) before deleting.
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.writable).toHaveBeenCalledTimes(2);
    expect(mocks.writable).toHaveBeenLastCalledWith(tx, actor.orgId, "event-1");
    expect(mocks.select.mock.invocationCallOrder[2]).toBeLessThan(mocks.writable.mock.invocationCallOrder[1]);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.writable.mock.invocationCallOrder[1]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
  });
  it("keeps an unsent request when its event was archived during the email, and still reports the failure (playa-0i3qp.11.2.33)", async () => {
    // Arrange: the archive commits while the email is sending.
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    const { logError } = await import("@playa-os/portal-infra/errors/logger");
    const eventShelter = { ...shelter, eventId: "event-1", year: null };
    mocks.shelter.mockResolvedValue(eventShelter);
    selections = [[eventShelter], [{ userId: "owner-1" }], [{ id: eventShelter.id }]];
    mocks.event.mockResolvedValue({ status: "published" });
    mocks.participation.mockResolvedValue({ id: "participation-1" });
    mocks.email.mockResolvedValue({ success: false });
    mocks.writable.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new EventReadOnlyError("event-1"));

    // Act
    await expect(requestShelterJoin({ ...actor, eventId: "event-1" })).rejects.toThrow("Failed to send");

    // Assert
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(EventReadOnlyError),
      expect.objectContaining({ action: "requestShelterJoin.releaseUnsent" }),
    );
  });
  it("skips the event check for an annual join request", async () => {
    selections = [[shelter], [{ userId: "owner-1" }]];
    expect(await requestShelterJoin(actor)).toEqual({ id: "assignment-1" });
    expect(mocks.writable).not.toHaveBeenCalled();
  });
  it("does not expose invitation candidate emails to non-owner", async () => {
    mocks.shelter.mockResolvedValue(shelter);
    await expect(listShelterInviteCandidates(actor)).rejects.toThrow("Only the owner");
    expect(mocks.select).not.toHaveBeenCalled();
  });
});

// ADR-128 B': a draft event's shelters are admin-only, so a member's request reads as not-found,
// before the owner check or any transaction could say the shelter exists.
describe("draft events hidden from members", () => {
  const draftShelter = { ...shelter, eventId: "event-draft" };
  const member = { ...actor, hideDrafts: true };
  beforeEach(() => {
    mocks.transaction.mockReset();
    mocks.select.mockReset();
    mocks.shelter.mockReset().mockResolvedValue(draftShelter);
    mocks.draftEvent.mockReset().mockResolvedValue({ status: "draft" });
  });

  it("requestShelterJoin answers not_found for a draft event's shelter", async () => {
    await expect(requestShelterJoin(member)).rejects.toMatchObject({ code: "not_found" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("listShelterInviteCandidates answers not_found, not the owner refusal, for a draft event's shelter", async () => {
    await expect(listShelterInviteCandidates(member)).rejects.toMatchObject({ code: "not_found" });
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it("does not read the event's status for an admin (hideDrafts false)", async () => {
    await expect(listShelterInviteCandidates(actor)).rejects.toThrow("Only the owner");
    expect(mocks.draftEvent).not.toHaveBeenCalled();
  });
});

describe("searchShelterMembers (ADR-130)", () => {
  it("matches names with the shared accent-insensitive, fuzzy predicate", async () => {
    let where: unknown;
    mocks.select.mockReturnValue({
      from: () => ({
        where: (condition: unknown) => {
          where = condition;
          return { orderBy: () => ({ limit: async () => [] }) };
        },
      }),
    });

    await searchShelterMembers({ orgId: "org-1", userId: "requester-1", q: " Zoë_ " });

    const query = new PgDialect().sqlToQuery(where as never);
    expect(query.sql).toContain("strpos(lower(public.immutable_unaccent(");
    expect(query.sql).toContain("public.word_similarity");
    expect(query.sql).not.toContain("ilike");
    expect(query.params).toEqual(expect.arrayContaining(["org-1", "requester-1", "Zoë_"]));
  });
});
