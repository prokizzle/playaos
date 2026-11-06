import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeTx } from "../__test-support__/fake-tx";

const mocks = vi.hoisted(() => ({
  writeParticipation: vi.fn(),
  mainEventYear: vi.fn(),
  lockMemberYear: vi.fn(),
  countConfirmed: vi.fn(),
  release: vi.fn(),
}));

vi.mock("@playa-os/db/client", async () => {
  const { createFakeTx } = await import("../__test-support__/fake-tx");
  const fake = createFakeTx();
  return { dbAdmin: fake.tx, __fake: fake };
});
vi.mock("../participation/write", () => ({
  writeParticipation: mocks.writeParticipation,
  mainEventYear: mocks.mainEventYear,
}));
vi.mock("../participation/mirror", () => ({ lockMemberYear: mocks.lockMemberYear }));
vi.mock("./event-participation-status", () => ({ countConfirmedParticipations: mocks.countConfirmed }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: mocks.release }));

import * as client from "@playa-os/db/client";

import {
  cancelEventRegistration,
  getRegisterableEvent,
  listRegisterableEvents,
  registerForEvent,
  registrationOutcome,
} from "./event-registration";

const fake = (client as unknown as { __fake: FakeTx }).__fake;

const ORG = "11111111-1111-4111-8111-111111111111";
const PROFILE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EVENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVENT_B = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PART = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TARGET = { orgId: ORG, profileId: PROFILE, eventId: EVENT_A };

interface EventRules {
  status?: string;
  registrationMode?: string;
  capacity?: number | null;
  windowState?: string;
}

function arrange(event: EventRules | null, participation?: { status: string }) {
  fake.queue("select", "organizations", [{ id: ORG }]);
  fake.queue("select", "profiles", [{ id: PROFILE }]);
  fake.queue(
    "select",
    "events",
    event ? [{ status: "published", registrationMode: "open", capacity: null, windowState: "open", ...event }] : [],
  );
  fake.queue("select", "event_participations", participation ? [{ id: PART, ...participation }] : []);
}

function created(participationId = PART) {
  mocks.writeParticipation.mockResolvedValue({
    annualYear: null,
    event: { status: "written", eventId: EVENT_A, participationId, created: true },
  });
}

const participationUpdates = () =>
  fake.writes().filter((w) => w.kind === "update" && w.table === "event_participations");

beforeEach(() => {
  fake.reset();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.mainEventYear.mockResolvedValue(null);
  mocks.countConfirmed.mockResolvedValue(0);
  mocks.lockMemberYear.mockImplementation(async () => {
    fake.log.push("memberYear");
  });
  fake.queue("update", "event_participations", [{ id: PART }]);
});

describe("registrationOutcome", () => {
  const rules = { status: "published", registrationMode: "open", capacity: null, windowState: "open" } as const;

  it("confirms in open mode, and waitlists once every seat is confirmed", () => {
    expect(registrationOutcome(rules, 10)).toBe("confirm");
    expect(registrationOutcome({ ...rules, capacity: 3 }, 2)).toBe("confirm");
    expect(registrationOutcome({ ...rules, capacity: 3 }, 3)).toBe("waitlist");
  });

  it("requests approval, refuses invite-only, and respects the window and archive", () => {
    expect(registrationOutcome({ ...rules, registrationMode: "approval", capacity: 1 }, 5)).toBe("request");
    expect(registrationOutcome({ ...rules, registrationMode: "invite_only" }, 0)).toBe("invite_only");
    expect(registrationOutcome({ ...rules, windowState: "not_yet_open" }, 0)).toBe("not_yet_open");
    expect(registrationOutcome({ ...rules, windowState: "closed" }, 0)).toBe("closed");
    expect(registrationOutcome({ ...rules, status: "archived" }, 0)).toBe("archived");
  });
});

describe("registerForEvent", () => {
  it("confirms an open-mode registration through the shared writer, taking locks in the shared order", async () => {
    mocks.mainEventYear.mockResolvedValue(2027);
    arrange({});
    created();

    await expect(registerForEvent(TARGET)).resolves.toEqual({
      participationId: PART,
      status: "confirmed",
      changed: true,
    });

    expect(mocks.writeParticipation).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: ORG, profileId: PROFILE, scope: { eventId: EVENT_A } },
      {},
      { create: "approved" },
    );
    expect(mocks.lockMemberYear).toHaveBeenCalledWith(expect.anything(), {
      orgId: ORG,
      profileId: PROFILE,
      year: 2027,
    });
    expect(fake.log).toEqual([
      "lock:organizations:key share",
      "lock:profiles:update",
      "memberYear",
      "lock:events:update",
      "lock:event_participations:no key update",
    ]);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("skips the member-year lock when the event is no year's main event", async () => {
    arrange({});
    created();
    await registerForEvent(TARGET);
    expect(mocks.lockMemberYear).not.toHaveBeenCalled();
  });

  it("leaves an approval-mode registration pending, whatever the capacity", async () => {
    arrange({ registrationMode: "approval", capacity: 1 });
    mocks.countConfirmed.mockResolvedValue(1);
    created();

    await expect(registerForEvent(TARGET)).resolves.toMatchObject({ status: "pending" });
    expect(mocks.writeParticipation.mock.calls[0]?.[3]).toEqual({ create: "pending" });
    expect(participationUpdates()).toHaveLength(0);
  });

  it("waitlists an open-mode registration when every seat is confirmed", async () => {
    arrange({ capacity: 2 });
    mocks.countConfirmed.mockResolvedValue(2);
    created();

    await expect(registerForEvent(TARGET)).resolves.toMatchObject({ status: "waitlisted", changed: true });
    expect(mocks.countConfirmed).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_A);
    expect(mocks.writeParticipation.mock.calls[0]?.[3]).toEqual({ create: "pending" });
    const [update] = participationUpdates();
    expect(update?.set).toEqual({ status: "waitlisted" });
    expect(update?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT_A, PART, "pending"]));
  });

  it("confirms while a seat is still free", async () => {
    arrange({ capacity: 2 });
    mocks.countConfirmed.mockResolvedValue(1);
    created();
    await expect(registerForEvent(TARGET)).resolves.toMatchObject({ status: "confirmed" });
  });

  it("refuses self-registration for an invite-only event", async () => {
    arrange({ registrationMode: "invite_only" });
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
    expect(fake.writes()).toHaveLength(0);
  });

  it.each(["not_yet_open", "closed"])("refuses registration outside the window (%s)", async (windowState) => {
    arrange({ windowState });
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(fake.writes()).toHaveLength(0);
  });

  it("does not let a declined volunteer re-register", async () => {
    arrange({}, { status: "declined" });
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fake.writes()).toHaveLength(0);
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
  });

  it.each(["pending", "confirmed", "waitlisted"])("is an idempotent no-op while %s", async (status) => {
    arrange({ registrationMode: "invite_only", windowState: "closed" }, { status });
    await expect(registerForEvent(TARGET)).resolves.toEqual({ participationId: PART, status, changed: false });
    expect(fake.writes()).toHaveLength(0);
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
  });

  it("returns a cancelled volunteer to the mode's status with a guarded update", async () => {
    arrange({ capacity: 5 }, { status: "cancelled" });
    mocks.countConfirmed.mockResolvedValue(5);

    await expect(registerForEvent(TARGET)).resolves.toEqual({
      participationId: PART,
      status: "waitlisted",
      changed: true,
    });
    expect(mocks.writeParticipation).not.toHaveBeenCalled();
    const [update] = participationUpdates();
    expect(update?.set).toEqual({ status: "waitlisted" });
    expect(update?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT_A, PART, "cancelled"]));
  });

  it("reports a conflict when the guarded update finds the row changed", async () => {
    fake.reset();
    arrange({}, { status: "cancelled" });
    fake.queue("update", "event_participations", []);
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects any write to an archived event", async () => {
    arrange({ status: "archived" }, { status: "confirmed" });
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fake.writes()).toHaveLength(0);
  });

  it.each([{ status: "draft" }, null])("treats a draft or unknown event as missing (%o)", async (event) => {
    arrange(event);
    await expect(registerForEvent(TARGET)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fake.writes()).toHaveLength(0);
  });

  it("treats a malformed event id as missing without querying", async () => {
    await expect(registerForEvent({ ...TARGET, eventId: "nope" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(fake.queries).toHaveLength(0);
  });

  it("writes only the requested event, and never the volunteer's profile role or status", async () => {
    arrange({ capacity: 1 });
    mocks.countConfirmed.mockResolvedValue(1);
    created();

    await registerForEvent(TARGET);

    for (const query of fake.queries.filter((q) => q.table !== "profiles" && q.table !== "organizations")) {
      expect(query.where?.params).toContain(EVENT_A);
      expect(query.where?.params).not.toContain(EVENT_B);
    }
    expect(fake.writes().filter((w) => w.table === "profiles")).toHaveLength(0);
    expect(fake.writes().every((w) => w.table === "event_participations")).toBe(true);
    expect(mocks.writeParticipation.mock.calls[0]?.[1]).toEqual({
      orgId: ORG,
      profileId: PROFILE,
      scope: { eventId: EVENT_A },
    });
  });
});

describe("cancelEventRegistration", () => {
  it.each(["pending", "confirmed", "waitlisted"])(
    "cancels a %s registration without deleting it, then calls the release seam",
    async (status) => {
      arrange({}, { status });

      await expect(cancelEventRegistration(TARGET)).resolves.toEqual({
        participationId: PART,
        status: "cancelled",
        changed: true,
      });

      const [update] = participationUpdates();
      expect(update?.set).toEqual({ status: "cancelled" });
      expect(update?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT_A, PART, status]));
      expect(fake.writes().filter((w) => w.kind === "delete")).toHaveLength(0);
      expect(fake.writes().filter((w) => w.table === "event_requirement_completions")).toHaveLength(0);
      expect(mocks.release).toHaveBeenCalledTimes(1);
      expect(mocks.release).toHaveBeenCalledWith(expect.anything(), {
        orgId: ORG,
        eventId: EVENT_A,
        profileId: PROFILE,
      });
      // The event row is share-locked, so a concurrent archive cannot slip in under the cancel.
      expect(fake.log).toEqual([
        "lock:organizations:key share",
        "lock:profiles:update",
        "lock:events:share",
        "lock:event_participations:no key update",
        "update:event_participations",
      ]);
    },
  );

  it("locks the member year before the participation, and releases seats after cancelling", async () => {
    mocks.mainEventYear.mockResolvedValue(2027);
    mocks.release.mockImplementation(async () => {
      fake.log.push("releaseSeats");
      return { releasedSignupIds: [], promotedSignupIds: [] };
    });
    arrange({}, { status: "confirmed" });

    await cancelEventRegistration(TARGET);

    expect(fake.log).toEqual([
      "lock:organizations:key share",
      "lock:profiles:update",
      "memberYear",
      "lock:events:share",
      "lock:event_participations:no key update",
      "update:event_participations",
      "releaseSeats",
    ]);
  });

  it("is a no-op when already cancelled", async () => {
    arrange({}, { status: "cancelled" });
    await expect(cancelEventRegistration(TARGET)).resolves.toMatchObject({ status: "cancelled", changed: false });
    expect(fake.writes()).toHaveLength(0);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it.each(["declined", "legacy_unknown"])("refuses to cancel a %s participation", async (status) => {
    arrange({}, { status });
    await expect(cancelEventRegistration(TARGET)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fake.writes()).toHaveLength(0);
  });

  it("is a 404 without a registration", async () => {
    arrange({});
    await expect(cancelEventRegistration(TARGET)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects cancelling on an archived event", async () => {
    arrange({ status: "archived" }, { status: "confirmed" });
    await expect(cancelEventRegistration(TARGET)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fake.writes()).toHaveLength(0);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("treats a draft event as missing", async () => {
    arrange({ status: "draft" }, { status: "confirmed" });
    await expect(cancelEventRegistration(TARGET)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("participant reads", () => {
  it("lists only published and archived events of the org, with the viewer's own status", async () => {
    fake.queue("select", "events", [
      { id: EVENT_A, name: "Burn", participationStatus: "confirmed" },
      { id: EVENT_B, name: "Work weekend", participationStatus: null },
    ]);

    const rows = await listRegisterableEvents(ORG, PROFILE);

    expect(rows.map((row) => row.participationStatus)).toEqual(["confirmed", null]);
    const where = fake.queries[0]?.where;
    expect(where?.params).toEqual(expect.arrayContaining([ORG, "published", "archived"]));
    expect(where?.params).not.toContain("draft");
  });

  it("returns a published event with its confirmed count and what registering would do", async () => {
    fake.queue("select", "events", [
      { id: EVENT_A, status: "published", registrationMode: "open", capacity: 2, windowState: "open" },
    ]);
    mocks.countConfirmed.mockResolvedValue(2);

    await expect(getRegisterableEvent(ORG, PROFILE, EVENT_A)).resolves.toMatchObject({
      confirmedCount: 2,
      outcome: "waitlist",
      participationStatus: null,
    });
    expect(fake.queries[0]?.where?.params).toEqual(expect.arrayContaining([ORG, EVENT_A, "published", "archived"]));
  });

  it("is a 404 for a draft, unknown or other-org event", async () => {
    await expect(getRegisterableEvent(ORG, PROFILE, EVENT_A)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
