import { beforeEach, describe, expect, it, vi } from "vitest";

import { type FakeTx, renderWhere } from "../__test-support__/fake-tx";

const mocks = vi.hoisted(() => ({ comparisonYear: vi.fn(), priorAttendance: vi.fn(), logInfo: vi.fn() }));

vi.mock("@playa-os/db/client", async () => {
  const { createFakeTx } = await import("../__test-support__/fake-tx");
  const fake = createFakeTx();
  return { dbAdmin: fake.tx, __fake: fake };
});
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo: mocks.logInfo }));
vi.mock("../members/event-requirement-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../members/event-requirement-status")>()),
  loadEventComparisonYear: mocks.comparisonYear,
  listProfilesWithPriorAttendance: mocks.priorAttendance,
}));

import * as client from "@playa-os/db/client";

import {
  createEventRequirement,
  getEventRequirementReadiness,
  listEventRequirementsForAdmin,
  updateEventRequirement,
} from "./event-requirement-writes";

const fake = (client as unknown as { __fake: FakeTx }).__fake;

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REQ = "e1111111-1111-4111-8111-111111111111";
const REQ_2 = "e2222222-2222-4222-8222-222222222222";
const ADMIN = "99999999-9999-4999-8999-999999999999";
const CTX = { orgId: ORG, actorProfileId: ADMIN };

const STORED = {
  id: REQ,
  orgId: ORG,
  eventId: EVENT,
  title: "Read the survival guide",
  description: null,
  required: true,
  templateVersion: 3,
};

const writesTo = (table: string) => fake.writes().filter((w) => w.table === table);

beforeEach(() => {
  fake.reset();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.comparisonYear.mockResolvedValue(2027);
  mocks.priorAttendance.mockResolvedValue(new Set());
});

describe("createEventRequirement", () => {
  it("adds a trimmed, required, self-attested item to the event under an event share lock", async () => {
    fake.queue("select", "events", [{ status: "published" }]);
    fake.queue("insert", "event_requirements", [{ ...STORED, templateVersion: 1 }]);

    await createEventRequirement(CTX, EVENT, { title: "  Read the survival guide  ", description: "  " });

    const [insert] = writesTo("event_requirements");
    expect(insert?.values).toMatchObject({
      orgId: ORG,
      eventId: EVENT,
      title: "Read the survival guide",
      description: null,
      required: true,
      completionMode: "self_attest",
    });
    expect(insert?.values).not.toHaveProperty("templateVersion");
    expect(fake.log[0]).toBe("lock:events:share");
    expect(fake.queries[0]?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT]));
  });

  it("creates an optional item when asked", async () => {
    fake.queue("select", "events", [{ status: "draft" }]);
    fake.queue("insert", "event_requirements", [STORED]);
    await createEventRequirement(CTX, EVENT, { title: "Bring a headlamp", required: false });
    expect(writesTo("event_requirements")[0]?.values).toMatchObject({ required: false });
  });

  it.each([
    ["an empty title", { title: "   " }],
    ["a 201-character title", { title: "x".repeat(201) }],
    ["an over-long description", { title: "Ok", description: "x".repeat(2001) }],
  ])("rejects %s before touching the database", async (_label, input) => {
    await expect(createEventRequirement(CTX, EVENT, input)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(fake.queries).toHaveLength(0);
  });

  it("accepts a 200-character title", async () => {
    fake.queue("select", "events", [{ status: "published" }]);
    fake.queue("insert", "event_requirements", [STORED]);
    await expect(createEventRequirement(CTX, EVENT, { title: "x".repeat(200) })).resolves.toBeDefined();
  });

  it("is blocked on an archived event", async () => {
    fake.queue("select", "events", [{ status: "archived" }]);
    await expect(createEventRequirement(CTX, EVENT, { title: "Late item" })).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      message: "This event is archived and read-only",
    });
    expect(fake.writes()).toHaveLength(0);
  });

  it("is a 404 for an event of another org", async () => {
    await expect(createEventRequirement(CTX, EVENT, { title: "Item" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fake.writes()).toHaveLength(0);
  });
});

describe("updateEventRequirement", () => {
  function arrange(eventStatus = "published", stored: Record<string, unknown> | null = STORED) {
    fake.queue("select", "events", [{ status: eventStatus }]);
    fake.queue("select", "event_requirements", stored ? [stored] : []);
    fake.queue("update", "event_requirements", [STORED]);
  }

  it("edits the text without bumping the version", async () => {
    arrange();
    await updateEventRequirement(CTX, EVENT, REQ, { title: "Read the whole guide", description: "Before you drive" });

    const [update] = writesTo("event_requirements");
    expect(update?.set).toMatchObject({ title: "Read the whole guide", description: "Before you drive" });
    expect(update?.set).not.toHaveProperty("templateVersion");
    expect(update?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT, REQ]));
    expect(fake.log).toEqual(["lock:events:share", "lock:event_requirements:update", "update:event_requirements"]);
  });

  it("never bumps the version for a required-flag toggle alone", async () => {
    arrange();
    await updateEventRequirement(CTX, EVENT, REQ, { required: false });
    const [update] = writesTo("event_requirements");
    expect(update?.set).toMatchObject({ required: false });
    expect(update?.set).not.toHaveProperty("templateVersion");
  });

  it("bumps the version by one only when re-acknowledgment is required", async () => {
    arrange();
    await updateEventRequirement(CTX, EVENT, REQ, { requireReacknowledgment: true });
    const [update] = writesTo("event_requirements");
    expect(update?.set).toHaveProperty("templateVersion");
    expect(renderWhere(update?.set?.templateVersion)?.sql).toBe('"event_requirements"."template_version" + 1');
    expect(mocks.logInfo).toHaveBeenCalledWith(
      "Event requirement update",
      expect.objectContaining({ extra: expect.objectContaining({ versionBumped: true, actorProfileId: ADMIN }) }),
    );
  });

  it("writes nothing when nothing changes", async () => {
    arrange();
    await expect(
      updateEventRequirement(CTX, EVENT, REQ, { title: STORED.title, required: true, requireReacknowledgment: false }),
    ).resolves.toEqual(STORED);
    expect(fake.writes()).toHaveLength(0);
    expect(mocks.logInfo).not.toHaveBeenCalled();
  });

  it("is blocked on an archived event", async () => {
    arrange("archived");
    await expect(updateEventRequirement(CTX, EVENT, REQ, { title: "New" })).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
    });
    expect(fake.writes()).toHaveLength(0);
  });

  it("is a 404 for an item outside the event", async () => {
    arrange("published", null);
    await expect(updateEventRequirement(CTX, EVENT, REQ, { title: "New" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(fake.writes()).toHaveLength(0);
  });

  it("rejects an invalid title", async () => {
    await expect(updateEventRequirement(CTX, EVENT, REQ, { title: "" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("listEventRequirementsForAdmin", () => {
  it("lists one event's items, scoped to the org", async () => {
    fake.queue("select", "event_requirements", [STORED]);
    await expect(listEventRequirementsForAdmin(ORG, EVENT)).resolves.toEqual([STORED]);
    expect(fake.queries[0]?.where?.params).toEqual([ORG, EVENT]);
  });
});

describe("getEventRequirementReadiness", () => {
  const P1 = "c1111111-1111-4111-8111-111111111111";
  const P2 = "c2222222-2222-4222-8222-222222222222";

  function arrange() {
    fake.queue("select", "events", [{ startDate: "2027-08-25" }]);
    fake.queue("select", "event_requirements", [
      { ...STORED, firstTimerOnly: false, completionMode: "self_attest", templateVersion: 3 },
      {
        ...STORED,
        id: REQ_2,
        title: "First-timer orientation",
        firstTimerOnly: true,
        completionMode: "admin_confirm",
        templateVersion: 1,
      },
    ]);
    fake.queue("select", "event_participations", [
      { participationId: "pa-1", profileId: P1, name: "Ada", email: "ada@x", status: "confirmed" },
      { participationId: "pa-2", profileId: P2, name: "Bo", email: "bo@x", status: "waitlisted" },
    ]);
    fake.queue("select", "event_requirement_completions", [
      { profileId: P1, requirementId: REQ, requirementVersion: 3, completedAt: "2027-07-01", completedByProfileId: P1 },
      {
        profileId: P1,
        requirementId: REQ_2,
        requirementVersion: 1,
        completedAt: "2027-07-02",
        completedByProfileId: ADMIN,
      },
      { profileId: P2, requirementId: REQ, requirementVersion: 2, completedAt: "2027-06-01", completedByProfileId: P2 },
    ]);
    fake.queue("select", "profiles", [{ id: ADMIN, name: "Organizer" }]);
  }

  it("crosses each active participant with each applicable item, version-matched, with who and when", async () => {
    arrange();
    mocks.priorAttendance.mockResolvedValue(new Set([P2]));

    const readiness = await getEventRequirementReadiness(ORG, EVENT);

    expect(readiness.requirements.map((r) => r.id)).toEqual([REQ, REQ_2]);
    const [ada, bo] = readiness.participants;
    expect(ada).toMatchObject({ profileId: P1, status: "confirmed", missingCount: 0 });
    expect(ada?.items).toEqual([
      expect.objectContaining({
        requirementId: REQ,
        completed: true,
        completedAt: "2027-07-01",
        completedByName: "Ada",
      }),
      expect.objectContaining({
        requirementId: REQ_2,
        completed: true,
        completedByProfileId: ADMIN,
        completedByName: "Organizer",
      }),
    ]);
    // Bo is returning, so the first-timer item drops; his completion is an older version.
    expect(bo).toMatchObject({ profileId: P2, missingCount: 1 });
    expect(bo?.items).toEqual([expect.objectContaining({ requirementId: REQ, completed: false, completedAt: null })]);

    const participantQuery = fake.queries.find((q) => q.table === "event_participations");
    expect(participantQuery?.where?.params).toEqual([ORG, EVENT, "pending", "confirmed", "waitlisted"]);
    for (const query of fake.queries.filter((q) => q.table !== "profiles")) {
      expect(query.where?.params).toEqual(expect.arrayContaining([ORG, EVENT]));
    }
    expect(fake.queries.find((q) => q.table === "profiles")?.where?.params).toEqual([ORG, ADMIN]);
  });

  it("is a 404 for an unknown event", async () => {
    await expect(getEventRequirementReadiness(ORG, EVENT)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
