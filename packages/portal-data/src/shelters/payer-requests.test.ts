import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  year: vi.fn(),
  shelter: vi.fn(),
  select: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  upsert: vi.fn(),
  conflictOptions: vi.fn(),
  email: vi.fn(),
  lockOrg: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
vi.mock("../participation/write", () => ({ writeParticipation: mocks.upsert }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mocks.lockOrg }));
vi.mock("../email/client", () => ({ sendEmail: mocks.email }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
const { eligible, eligibleIds, assertWritable } = vi.hoisted(() => ({
  eligible: vi.fn(),
  eligibleIds: vi.fn(),
  assertWritable: vi.fn(),
}));
vi.mock("../org/event-writable", () => ({ assertEventWritable: assertWritable }));
vi.mock("./event-eligibility", () => ({
  hasEventShelterEligibility: eligible,
  eligibleEventShelterProfileIds: eligibleIds,
}));
const profileLocks = vi.hoisted(() => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _orgId: string, ids: readonly string[]) => new Set(ids)),
  shelterRvPayer: vi.fn(async (): Promise<string | null> => null),
  payerRequestRequesterIds: vi.fn(async () => ["joiner", "declined", "invitee"]),
}));
vi.mock("./profile-lock", () => profileLocks);

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { requestPayerShelter, resolvePayerRequests } from "./payer-requests";

const actor = { orgId: "org-1", userId: "owner-1" };
const conditions: unknown[] = [];
let selections: unknown[][];
let insertValues: unknown[];
const tx = {
  query: { campYears: { findFirst: mocks.year }, shelters: { findFirst: mocks.shelter } },
  select: mocks.select,
  insert: mocks.insert,
  delete: mocks.remove,
};
beforeEach(() => {
  vi.resetAllMocks();
  conditions.length = 0;
  selections = [];
  insertValues = [];
  mocks.transaction.mockImplementation((callback) => callback(tx));
  mocks.year.mockResolvedValue({ year: 2027 });
  mocks.shelter.mockResolvedValue(undefined);
  mocks.email.mockResolvedValue({ success: true });
  mocks.upsert.mockResolvedValue({ event: { status: "written" } });
  mocks.select.mockImplementation(() => {
    const rows = selections.shift() ?? [];
    const chain = {
      from: () => chain,
      where: (condition: unknown) => {
        conditions.push(condition);
        return chain;
      },
      orderBy: () => chain,
      for: () => Promise.resolve(rows),
      // biome-ignore lint/suspicious/noThenProperty: Drizzle query builders are intentionally awaitable.
      then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
    };
    return chain;
  });
  mocks.insert.mockImplementation(() => ({
    values: (values: unknown) => {
      insertValues.push(values);
      return {
        onConflictDoNothing: () => ({ returning: () => Promise.resolve([{ id: "new" }]) }),
        onConflictDoUpdate: (options: unknown) => {
          mocks.conflictOptions(options);
          return Promise.resolve();
        },
      };
    },
  }));
  mocks.remove.mockReturnValue({ where: () => Promise.resolve() });
});

describe("pre-shelter payer requests", () => {
  it("validates both members in the tenant before creating request", async () => {
    selections = [[{ id: actor.userId, name: "Owner" }]];
    expect(await requestPayerShelter({ ...actor, year: 2026, payerUserId: "foreign" })).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("preserves existing shelter redirect without completing wizard", async () => {
    selections = [[{ id: actor.userId }, { id: "payer" }]];
    mocks.shelter.mockResolvedValue({ id: "shelter-1" });
    expect(await requestPayerShelter({ ...actor, year: 2026, payerUserId: "payer" })).toEqual({
      ok: true,
      value: { existingShelterId: "shelter-1" },
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("inserts year-scoped request and wizard flag in same transaction", async () => {
    selections = [
      [
        { id: actor.userId, name: "Owner" },
        { id: "payer", email: "payer@example.com", name: "Payer" },
      ],
    ];
    expect(await requestPayerShelter({ ...actor, year: 2026, payerUserId: "payer" })).toEqual({
      ok: true,
      value: { existingShelterId: null },
    });
    expect(insertValues).toEqual([{ orgId: actor.orgId, requesterId: actor.userId, payerId: "payer", year: 2027 }]);
    expect(mocks.upsert).toHaveBeenCalledWith(
      tx,
      { orgId: actor.orgId, profileId: actor.userId, scope: { year: 2027 } },
      { shelterWizardDone: true },
      { create: false },
    );
    // The org first, in the same transaction, before the profiles FOR UPDATE (lock lattice).
    expect(mocks.lockOrg).toHaveBeenCalledWith(tx, actor.orgId);
    expect(mocks.lockOrg.mock.invocationCallOrder[0]).toBeLessThan(mocks.select.mock.invocationCallOrder[0]);
    expect(mocks.email).toHaveBeenCalledWith(expect.objectContaining({ orgId: actor.orgId, memberId: "payer" }));
  });
  it("rejects self requests", async () => {
    expect(await requestPayerShelter({ ...actor, year: 2026, payerUserId: actor.userId })).toMatchObject({
      ok: false,
      code: "validation",
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("requires owned shelter before resolving", async () => {
    selections = [[{ id: "shelter", ownerUserId: "other" }]];
    expect(
      await resolvePayerRequests({
        ...actor,
        shelterId: "shelter",
        decisions: [{ assignmentId: "request", approved: true }],
      }),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("validates every request is addressed to actor in same tenant/year", async () => {
    selections = [[{ id: "shelter", ownerUserId: actor.userId, eventId: null, year: 2027 }], []];
    expect(
      await resolvePayerRequests({
        ...actor,
        shelterId: "shelter",
        decisions: [{ assignmentId: "foreign", approved: true }],
      }),
    ).toMatchObject({ ok: false, code: "not_found" });
    const query = new PgDialect().sqlToQuery(conditions[1] as Parameters<PgDialect["sqlToQuery"]>[0]);
    // Annual scope first (event_id IS NULL and the shelter's year), then tenant and payer.
    expect(query.params).toEqual([2027, actor.orgId, actor.userId, "foreign"]);
    expect(query.sql).toContain('"event_id" is null');
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("rejects capacity overflow before any decisions mutate", async () => {
    selections = [
      [{ id: "shelter", ownerUserId: actor.userId, eventId: null, year: 2027, maxOccupants: 1 }],
      [{ id: "request", requesterId: "joiner" }],
      [{ userId: actor.userId }],
    ];
    expect(
      await resolvePayerRequests({
        ...actor,
        shelterId: "shelter",
        decisions: [{ assignmentId: "request", approved: true }],
      }),
    ).toMatchObject({ ok: false, code: "conflict" });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("confirms approved requests and consumes rejected ones atomically", async () => {
    selections = [
      [{ id: "shelter", ownerUserId: actor.userId, eventId: null, year: 2027, maxOccupants: 2 }],
      [
        { id: "yes", requesterId: "joiner" },
        { id: "no", requesterId: "declined" },
      ],
      [{ userId: actor.userId }],
    ];
    expect(
      await resolvePayerRequests({
        ...actor,
        shelterId: "shelter",
        decisions: [
          { assignmentId: "yes", approved: true },
          { assignmentId: "no", approved: false },
        ],
      }),
    ).toEqual({ ok: true, value: { success: true } });
    expect(insertValues).toEqual([
      {
        orgId: actor.orgId,
        shelterId: "shelter",
        eventId: null,
        userId: "joiner",
        isOwner: false,
        status: "confirmed",
      },
    ]);
    expect(mocks.conflictOptions).toHaveBeenCalledWith(expect.objectContaining({ targetWhere: expect.anything() }));
    expect(mocks.remove).toHaveBeenCalledTimes(2);
  });
  it("checks event eligibility for an approved requester who already holds an invitation", async () => {
    eligibleIds.mockResolvedValue(new Set());
    selections = [
      [{ id: "shelter", ownerUserId: actor.userId, eventId: "event-a", year: null, maxOccupants: 2 }],
      [{ id: "request", requesterId: "invitee" }],
      [{ userId: actor.userId }, { userId: "invitee" }],
    ];
    expect(
      await resolvePayerRequests({
        ...actor,
        shelterId: "shelter",
        decisions: [{ assignmentId: "request", approved: true }],
      }),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(eligibleIds).toHaveBeenCalledWith(expect.anything(), {
      orgId: actor.orgId,
      eventId: "event-a",
      profileIds: ["invitee"],
    });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});

describe("payer request decisions on an archived event (playa-0i3qp.11.2.33)", () => {
  const eventShelter = { id: "shelter", ownerUserId: actor.userId, eventId: "event-a", year: null, maxOccupants: 2 };

  it.each([true, false])("refuses approved=%s with read_only before any write", async (approved) => {
    assertWritable.mockRejectedValueOnce(new EventReadOnlyError());
    selections = [[eventShelter], [{ id: "request", requesterId: "joiner" }], [{ userId: actor.userId }]];

    const result = await resolvePayerRequests({
      ...actor,
      shelterId: "shelter",
      decisions: [{ assignmentId: "request", approved }],
    });

    expect(result).toEqual({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    expect(assertWritable).toHaveBeenCalledWith(tx, actor.orgId, "event-a");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("checks only after ownership, so a non-owner still gets forbidden", async () => {
    selections = [[{ ...eventShelter, ownerUserId: "other" }]];
    const result = await resolvePayerRequests({
      ...actor,
      shelterId: "shelter",
      decisions: [{ assignmentId: "request", approved: false }],
    });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(assertWritable).not.toHaveBeenCalled();
  });

  it("rethrows an unexpected failure from the check instead of hiding it", async () => {
    const boom = new Error("connection lost");
    assertWritable.mockRejectedValueOnce(boom);
    selections = [[eventShelter]];
    await expect(
      resolvePayerRequests({ ...actor, shelterId: "shelter", decisions: [{ assignmentId: "r", approved: true }] }),
    ).rejects.toBe(boom);
  });
});

describe("event payer requests: event lock before eligibility (playa-0i3qp.11.2.33)", () => {
  const request = () => requestPayerShelter({ ...actor, year: 2026, payerUserId: "payer", eventId: "event-a" });
  beforeEach(() => {
    selections = [
      [
        { id: actor.userId, name: "Owner" },
        { id: "payer", email: "payer@example.com", name: "Payer" },
      ],
    ];
  });

  it("returns read_only for an archived event before the eligibility query or any write", async () => {
    assertWritable.mockRejectedValueOnce(new EventReadOnlyError());
    expect(await request()).toMatchObject({ ok: false, code: "read_only" });
    expect(assertWritable).toHaveBeenCalledWith(tx, actor.orgId, "event-a");
    expect(eligible).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rethrows any other error from the event check", async () => {
    const boom = new Error("boom");
    assertWritable.mockRejectedValueOnce(boom);
    await expect(request()).rejects.toBe(boom);
  });

  it("locks the event before the eligibility query", async () => {
    eligible.mockResolvedValue(false);
    expect(await request()).toMatchObject({ ok: false, code: "forbidden" });
    const [lock] = assertWritable.mock.invocationCallOrder;
    const [eligibility] = eligible.mock.invocationCallOrder;
    expect(lock).toBeLessThan(eligibility as number);
  });
});
