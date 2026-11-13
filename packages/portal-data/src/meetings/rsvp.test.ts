import type { DbSchema } from "@playa-os/db/client";
import { PgDialect } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLockWriter, mockAssertWritable } = vi.hoisted(() => ({
  mockLockWriter: vi.fn(),
  mockAssertWritable: vi.fn(),
}));
vi.mock("./write-locks", () => ({ lockMeetingWriter: mockLockWriter }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mockAssertWritable }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";

import { cancelMeetingRsvp, MeetingRsvpNotParticipantError, setMeetingRsvp } from "./rsvp";

const context = { orgId: "org-1", profileId: "member-1", meetingId: "meeting-1", hideDrafts: false };

function setup(found = true, eventId: string | null = null, participant = true) {
  const query = {
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    for: vi.fn().mockResolvedValue(found ? [{ id: "option-1", eventId }] : []),
    limit: vi.fn().mockResolvedValue(participant ? [{ id: "participation-1" }] : []),
  };
  const write = {
    values: vi.fn().mockReturnThis(),
    onConflictDoUpdate: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue([{ id: "rsvp-1" }]),
  };
  const tx = { select: vi.fn().mockReturnValue(query), insert: vi.fn().mockReturnValue(write) };
  const db = { transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
  return { db: db as unknown as PostgresJsDatabase<DbSchema>, query, write, tx };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockLockWriter.mockResolvedValue(undefined);
  mockAssertWritable.mockResolvedValue(undefined);
});

describe("meeting RSVP ownership", () => {
  it("rejects a missing or foreign date option before writing", async () => {
    const { db, tx } = setup(false);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "foreign" })).resolves.toBe(false);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("binds option lookup to the meeting and org, and upsert to the acting profile", async () => {
    const { db, query, write } = setup();
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).resolves.toBe(true);
    const dialect = new PgDialect();
    const lookup = dialect.sqlToQuery(query.where.mock.calls[0][0]);
    expect(lookup.params).toEqual(["option-1", "meeting-1", "org-1", true]);
    expect(query.for).toHaveBeenCalledWith("share");
    expect(write.values).toHaveBeenCalledWith({
      meetingId: "meeting-1",
      dateOptionId: "option-1",
      userId: "member-1",
      orgId: "org-1",
    });
    const conflict = write.onConflictDoUpdate.mock.calls[0][0];
    expect(conflict.set).toEqual({ dateOptionId: "option-1" });
    expect(dialect.sqlToQuery(conflict.setWhere).params).toEqual(["org-1"]);
  });

  it("cannot overwrite an inconsistent existing assignment from another org", async () => {
    const { db, write } = setup();
    write.returning.mockResolvedValue([]);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).resolves.toBe(false);
  });

  it("refuses an event meeting the member does not take part in, before writing", async () => {
    const { db, query, tx } = setup(true, "event-1", false);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).rejects.toBeInstanceOf(
      MeetingRsvpNotParticipantError,
    );
    const participation = new PgDialect().sqlToQuery(query.where.mock.calls[1][0]);
    expect(participation.params).toEqual([
      "org-1",
      "event-1",
      "member-1",
      "pending",
      "confirmed",
      "waitlisted",
      "legacy_unknown",
    ]);
    const eventJoin = new PgDialect().sqlToQuery(query.innerJoin.mock.calls[1][1]);
    expect(eventJoin.params).toEqual(["org-1", "published"]);
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("records an event meeting RSVP for a participant of that event", async () => {
    const { db, write } = setup(true, "event-1", true);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).resolves.toBe(true);
    expect(write.values).toHaveBeenCalled();
  });

  // playa-0i3qp.11.138: a hidden draft is the unknown option's not-found, before the 403 participation refusal.
  it("answers not found for a draft event's meeting the caller may not see, before the participation read", async () => {
    const { db, query, tx } = setup(true, "event-1", false);
    mockAssertWritable.mockRejectedValue(new NotFoundError("Event", "event-1"));
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1", hideDrafts: true })).resolves.toBe(false);
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1", { hideDrafts: true });
    expect(query.limit).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it("skips the participation check for an annual meeting", async () => {
    const { db, query } = setup(true, null, false);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).resolves.toBe(true);
    expect(query.limit).not.toHaveBeenCalled();
  });

  it("locks the member, then checks the option's event before the participation read (ADR-132)", async () => {
    const { db, query } = setup(true, "event-1", true);
    await setMeetingRsvp({ ...context, db, dateOptionId: "option-1" });
    expect(mockLockWriter).toHaveBeenCalledWith(expect.anything(), "org-1", "member-1");
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1", { hideDrafts: false });
    expect(mockLockWriter.mock.invocationCallOrder[0]).toBeLessThan(query.for.mock.invocationCallOrder[0] ?? 0);
    expect(query.for.mock.invocationCallOrder[0]).toBeLessThan(mockAssertWritable.mock.invocationCallOrder[0] ?? 0);
    expect(mockAssertWritable.mock.invocationCallOrder[0]).toBeLessThan(query.limit.mock.invocationCallOrder[0] ?? 0);
  });

  it("refuses a response on an archived event's meeting before writing", async () => {
    const { db, query, tx } = setup(true, "event-1", true);
    mockAssertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    expect(query.limit).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  function cancelSetup(meeting: { eventId: string | null } | undefined) {
    const lock = vi.fn().mockResolvedValue(meeting ? [meeting] : []);
    const read = { from: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(), limit: () => ({ for: lock }) };
    const where = vi.fn().mockResolvedValue([]);
    const tx = { select: vi.fn().mockReturnValue(read), delete: vi.fn().mockReturnValue({ where }) };
    const db = { transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)) };
    return { db: db as unknown as PostgresJsDatabase<DbSchema>, lock, where };
  }

  it("cancels only this member's response in this org and meeting", async () => {
    const { db, lock, where } = cancelSetup({ eventId: null });
    await cancelMeetingRsvp({ ...context, db });
    expect(lock).toHaveBeenCalledWith("share");
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), "org-1", null, { hideDrafts: false });
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual(["org-1", "member-1", "meeting-1"]);
  });

  // playa-0i3qp.11.138: a hidden draft event's meeting is an unknown one, so cancelling deletes nothing.
  it("deletes nothing for a draft event's meeting the caller may not see", async () => {
    const { db, where } = cancelSetup({ eventId: "event-1" });
    mockAssertWritable.mockRejectedValue(new NotFoundError("Event", "event-1"));
    await expect(cancelMeetingRsvp({ ...context, db, hideDrafts: true })).resolves.toBeUndefined();
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1", { hideDrafts: true });
    expect(where).not.toHaveBeenCalled();
  });

  it("refuses cancelling a response on an archived event's meeting", async () => {
    const { db, where } = cancelSetup({ eventId: "event-1" });
    mockAssertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
    await expect(cancelMeetingRsvp({ ...context, db })).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(where).not.toHaveBeenCalled();
  });
});
