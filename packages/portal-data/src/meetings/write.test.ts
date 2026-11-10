import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetActiveYear, mockLockWriter, mockAssertWritable } = vi.hoisted(() => ({
  mockGetActiveYear: vi.fn(),
  mockLockWriter: vi.fn(),
  mockAssertWritable: vi.fn(),
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("./write-locks", () => ({ lockMeetingWriter: mockLockWriter }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: mockAssertWritable }));

import { meetings } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { createMeeting, deactivateMeeting } from "./write";

const mockMeetingValues = vi.fn();
const mockLockedMeeting = vi.fn();
const mockUpdate = vi.fn();

function makeDb() {
  const tx = {
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        if (table === meetings) mockMeetingValues(values);
        if (table === meetings) return { returning: () => Promise.resolve([{ id: "m1" }]) };
        return Promise.resolve(undefined);
      },
    }),
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: mockLockedMeeting }) }) }) }),
    update: () => ({ set: () => ({ where: mockUpdate }) }),
  };
  return { transaction: async (cb: (value: typeof tx) => Promise<unknown>) => cb(tx) } as never;
}

const ORG = "org-1";
const PROFILE = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockLockedMeeting.mockResolvedValue([{ id: "m1", eventId: null }]);
  mockUpdate.mockResolvedValue(undefined);
  mockAssertWritable.mockResolvedValue(undefined);
});

describe("createMeeting", () => {
  it("creates a meeting using the active year", async () => {
    const res = await createMeeting({
      db: makeDb(),
      orgId: ORG,
      profileId: PROFILE,
      data: { title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
    });
    expect(res).toEqual({ ok: true, value: { id: "m1" } });
  });

  it("writes the resolved event and year without reading the active year (ADR-132)", async () => {
    const EVENT = "33333333-3333-4333-8333-333333333333";
    const res = await createMeeting({
      db: makeDb(),
      orgId: ORG,
      profileId: PROFILE,
      data: { title: "Regional prep", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
      scope: { year: 2027, eventId: EVENT },
    });
    expect(res.ok).toBe(true);
    expect(mockGetActiveYear).not.toHaveBeenCalled();
    expect(mockMeetingValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2027, eventId: EVENT, orgId: ORG }));
  });

  it("keeps an annual meeting's event empty", async () => {
    await createMeeting({
      db: makeDb(),
      orgId: ORG,
      profileId: PROFILE,
      data: { title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
    });
    expect(mockMeetingValues).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, eventId: null }));
  });

  it("locks the writer, then refuses an archived event before inserting (ADR-132)", async () => {
    const EVENT = "33333333-3333-4333-8333-333333333333";
    mockAssertWritable.mockRejectedValue(new EventReadOnlyError(EVENT));
    await expect(
      createMeeting({
        db: makeDb(),
        orgId: ORG,
        profileId: PROFILE,
        data: { title: "Regional prep", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
        scope: { year: 2027, eventId: EVENT },
      }),
    ).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(mockLockWriter).toHaveBeenCalledWith(expect.anything(), ORG, PROFILE);
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT);
    expect(mockLockWriter.mock.invocationCallOrder[0]).toBeLessThan(
      mockAssertWritable.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockMeetingValues).not.toHaveBeenCalled();
  });

  it("checks an annual meeting with no event", async () => {
    await createMeeting({
      db: makeDb(),
      orgId: ORG,
      profileId: PROFILE,
      data: { title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
    });
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), ORG, null);
  });

  it("conflicts when there is no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);
    const res = await createMeeting({
      db: makeDb(),
      orgId: ORG,
      profileId: PROFILE,
      data: { title: "Kickoff", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("validates the title and date ranges", async () => {
    const db = makeDb();
    expect(
      (
        await createMeeting({
          db,
          orgId: ORG,
          profileId: PROFILE,
          data: { title: "  ", isMandatory: false, targetGroup: "all_members", dateOptions: [] },
        })
      ).ok,
    ).toBe(false);

    const badRange = await createMeeting({
      db,
      orgId: ORG,
      profileId: PROFILE,
      data: {
        title: "Kickoff",
        isMandatory: false,
        targetGroup: "all_members",
        dateOptions: [{ startsAt: "2026-06-01T18:00:00Z", endsAt: "2026-06-01T17:00:00Z" }],
      },
    });
    expect(badRange.ok).toBe(false);
    if (!badRange.ok) expect(badRange.code).toBe("validation");
  });
});

describe("deactivateMeeting", () => {
  it("locks the meeting, checks its event, then archives it", async () => {
    mockLockedMeeting.mockResolvedValue([{ id: "m1", eventId: "event-1" }]);
    const res = await deactivateMeeting({ db: makeDb(), orgId: ORG, meetingId: "m1" });
    expect(res).toEqual({ ok: true, value: { id: "m1" } });
    expect(mockLockedMeeting).toHaveBeenCalledWith("no key update");
    expect(mockAssertWritable).toHaveBeenCalledWith(expect.anything(), ORG, "event-1");
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("refuses an archived event's meeting without updating it (ADR-132)", async () => {
    mockLockedMeeting.mockResolvedValue([{ id: "m1", eventId: "event-1" }]);
    mockAssertWritable.mockRejectedValue(new EventReadOnlyError("event-1"));
    await expect(deactivateMeeting({ db: makeDb(), orgId: ORG, meetingId: "m1" })).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns not_found when nothing matched", async () => {
    mockLockedMeeting.mockResolvedValue([]);
    const res = await deactivateMeeting({ db: makeDb(), orgId: ORG, meetingId: "m1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
    expect(mockAssertWritable).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
