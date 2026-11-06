import type { DbSchema } from "@playa-os/db/client";
import { PgDialect } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { describe, expect, it, vi } from "vitest";

import { cancelMeetingRsvp, MeetingRsvpNotParticipantError, setMeetingRsvp } from "./rsvp";

const context = { orgId: "org-1", profileId: "member-1", meetingId: "meeting-1" };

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

  it("skips the participation check for an annual meeting", async () => {
    const { db, query } = setup(true, null, false);
    await expect(setMeetingRsvp({ ...context, db, dateOptionId: "option-1" })).resolves.toBe(true);
    expect(query.limit).not.toHaveBeenCalled();
  });

  it("cancels only this member's response in this org and meeting", async () => {
    const where = vi.fn().mockResolvedValue([]);
    const db = { delete: vi.fn().mockReturnValue({ where }) } as unknown as PostgresJsDatabase<DbSchema>;
    await cancelMeetingRsvp({ ...context, db });
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).params).toEqual(["org-1", "member-1", "meeting-1"]);
  });
});
