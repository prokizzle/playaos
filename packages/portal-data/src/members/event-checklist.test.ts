import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeTx } from "../__test-support__/fake-tx";

const mocks = vi.hoisted(() => ({ comparisonYear: vi.fn(), priorAttendance: vi.fn() }));

vi.mock("@playa-os/db/client", async () => {
  const { createFakeTx } = await import("../__test-support__/fake-tx");
  const fake = createFakeTx();
  return { dbAdmin: fake.tx, __fake: fake };
});
vi.mock("./event-requirement-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-requirement-status")>()),
  loadEventComparisonYear: mocks.comparisonYear,
  listProfilesWithPriorAttendance: mocks.priorAttendance,
}));

import * as client from "@playa-os/db/client";

import { completeEventChecklistItem, getMemberEventChecklist, PREPARATION_CHECKLIST_NOTICE } from "./event-checklist";

const fake = (client as unknown as { __fake: FakeTx }).__fake;

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REQ_1 = "e1111111-1111-4111-8111-111111111111";
const REQ_2 = "e2222222-2222-4222-8222-222222222222";
const REQ_3 = "e3333333-3333-4333-8333-333333333333";

const requirement = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  title: `Item ${id.slice(0, 2)}`,
  description: null,
  required: true,
  firstTimerOnly: false,
  completionMode: "self_attest",
  templateVersion: 1,
  ...overrides,
});

beforeEach(() => {
  fake.reset();
  mocks.comparisonYear.mockReset().mockResolvedValue(2027);
  mocks.priorAttendance.mockReset().mockResolvedValue(new Set());
});

describe("PREPARATION_CHECKLIST_NOTICE", () => {
  it("says the checklist is not a legal waiver", () => {
    expect(PREPARATION_CHECKLIST_NOTICE).toMatch(/preparation checklist/i);
    expect(PREPARATION_CHECKLIST_NOTICE).toMatch(/not a legal waiver/i);
  });
});

describe("getMemberEventChecklist", () => {
  function arrange(eventStatus: string | null, participationStatus: string | null) {
    fake.queue("select", "events", eventStatus ? [{ status: eventStatus, startDate: "2027-08-25" }] : []);
    fake.queue("select", "event_participations", participationStatus ? [{ status: participationStatus }] : []);
    fake.queue("select", "event_requirements", [
      requirement(REQ_1, { templateVersion: 2 }),
      requirement(REQ_2, { required: false }),
      requirement(REQ_3, { completionMode: "admin_confirm" }),
    ]);
    fake.queue("select", "event_requirement_completions", [
      { requirementId: REQ_1, requirementVersion: 1, completedAt: "2027-07-01T00:00:00Z" },
      { requirementId: REQ_2, requirementVersion: 1, completedAt: "2027-07-02T00:00:00Z" },
    ]);
  }

  it("shows every item with version-matched completion for an active registration", async () => {
    arrange("published", "waitlisted");

    const checklist = await getMemberEventChecklist(ORG, PROFILE, EVENT);

    expect(checklist).toMatchObject({ eventId: EVENT, participationStatus: "waitlisted", readOnly: false });
    expect(checklist?.items).toEqual([
      expect.objectContaining({
        id: REQ_1,
        completed: false,
        completedAt: null,
        required: true,
        selfCompletable: true,
      }),
      expect.objectContaining({
        id: REQ_2,
        completed: true,
        completedAt: "2027-07-02T00:00:00Z",
        required: false,
        selfCompletable: true,
      }),
      expect.objectContaining({ id: REQ_3, completed: false, selfCompletable: false }),
    ]);
    const params = fake.queries.flatMap((query) => query.where?.params ?? []);
    expect(params).toEqual(expect.arrayContaining([ORG, EVENT, PROFILE]));
  });

  it("drops first-timer items for a returning volunteer", async () => {
    fake.queue("select", "events", [{ status: "published", startDate: "2027-08-25" }]);
    fake.queue("select", "event_participations", [{ status: "confirmed" }]);
    fake.queue("select", "event_requirements", [requirement(REQ_1, { firstTimerOnly: true }), requirement(REQ_2)]);
    mocks.priorAttendance.mockResolvedValue(new Set([PROFILE]));

    const checklist = await getMemberEventChecklist(ORG, PROFILE, EVENT);
    expect(checklist?.items.map((item) => item.id)).toEqual([REQ_2]);
  });

  it("is read-only on an archived event", async () => {
    arrange("archived", "confirmed");
    const checklist = await getMemberEventChecklist(ORG, PROFILE, EVENT);
    expect(checklist?.readOnly).toBe(true);
    expect(checklist?.items.every((item) => !item.selfCompletable)).toBe(true);
  });

  it.each([null, "cancelled", "declined"])("is null without an active registration (%s)", async (status) => {
    arrange("published", status);
    await expect(getMemberEventChecklist(ORG, PROFILE, EVENT)).resolves.toBeNull();
  });

  it("is a 404 for a draft or unknown event", async () => {
    arrange(null, "confirmed");
    await expect(getMemberEventChecklist(ORG, PROFILE, EVENT)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fake.queries[0]?.where?.params).toEqual(expect.arrayContaining(["published", "archived"]));
  });
});

describe("completeEventChecklistItem", () => {
  const INPUT = { orgId: ORG, profileId: PROFILE, eventId: EVENT, requirementId: REQ_1, requirementVersion: 2 };

  function arrange(eventStatus: string | null, participationStatus: string | null, req?: Record<string, unknown>) {
    fake.queue("select", "profiles", [{ id: PROFILE }]);
    fake.queue("select", "events", eventStatus ? [{ status: eventStatus }] : []);
    fake.queue("select", "event_participations", participationStatus ? [{ status: participationStatus }] : []);
    fake.queue(
      "select",
      "event_requirements",
      req === undefined ? [{ completionMode: "self_attest", templateVersion: 2 }] : [req],
    );
  }

  const completionWrites = () => fake.writes().filter((w) => w.table === "event_requirement_completions");

  it.each(["pending", "confirmed", "waitlisted"])(
    "records the volunteer, version and time for a %s registration",
    async (status) => {
      arrange("published", status);

      await completeEventChecklistItem(INPUT);

      expect(completionWrites()).toEqual([
        expect.objectContaining({
          kind: "insert",
          values: {
            orgId: ORG,
            eventId: EVENT,
            requirementId: REQ_1,
            profileId: PROFILE,
            completedByProfileId: PROFILE,
            requirementVersion: 2,
          },
        }),
      ]);
      // The profile first, in the registration order, so a concurrent register or cancel of the
      // same volunteer cannot form a lock cycle with the completion insert's foreign-key share.
      // The requirement is share-locked before the upsert, so a version bump cannot slip between
      // the version check and the write.
      expect(fake.log).toEqual([
        "lock:profiles:key share",
        "lock:events:share",
        "lock:event_participations:share",
        "lock:event_requirements:share",
        "insert:event_requirement_completions",
      ]);
      const profileLock = fake.queries.find((q) => q.table === "profiles");
      expect(profileLock?.where?.params).toEqual(expect.arrayContaining([ORG, PROFILE]));
    },
  );

  it("rejects completion on an archived event", async () => {
    arrange("archived", "confirmed");
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(completionWrites()).toHaveLength(0);
  });

  it.each(["draft", null])("treats a %s event as missing", async (status) => {
    arrange(status, "confirmed");
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(completionWrites()).toHaveLength(0);
  });

  it.each([null, "cancelled", "declined", "legacy_unknown"])(
    "needs an active registration of the caller (%s)",
    async (status) => {
      arrange("published", status);
      await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(completionWrites()).toHaveLength(0);
    },
  );

  it("does not let a volunteer self-complete an organizer-confirmed item", async () => {
    arrange("published", "confirmed", { completionMode: "admin_confirm", templateVersion: 2 });
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(completionWrites()).toHaveLength(0);
  });

  it("asks for a refresh when the item's version moved on", async () => {
    arrange("published", "confirmed", { completionMode: "self_attest", templateVersion: 3 });
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(completionWrites()).toHaveLength(0);
  });

  it("answers a deadlock with a retryable conflict instead of a raw database error", async () => {
    arrange("published", "confirmed");
    const transaction = vi
      .spyOn(fake.tx, "transaction")
      .mockRejectedValueOnce(Object.assign(new Error("deadlock detected"), { code: "40P01" }));
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "CONFLICT" });
    transaction.mockRestore();
  });

  it("is a 404 for an item of another event", async () => {
    fake.queue("select", "profiles", [{ id: PROFILE }]);
    fake.queue("select", "events", [{ status: "published" }]);
    fake.queue("select", "event_participations", [{ status: "confirmed" }]);
    await expect(completeEventChecklistItem(INPUT)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
