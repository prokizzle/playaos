import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetActiveYear } = vi.hoisted(() => ({ mockGetActiveYear: vi.fn() }));
vi.mock("../queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));

import { meetings } from "@playa-os/db/schema";

import { createMeeting, deactivateMeeting } from "./write";

const mockUpdateReturning = vi.fn();
const mockMeetingValues = vi.fn();

function makeDb() {
  return {
    transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        insert: (table: unknown) => ({
          values: (values: unknown) => {
            if (table === meetings) mockMeetingValues(values);
            if (table === meetings) return { returning: () => Promise.resolve([{ id: "m1" }]) };
            return Promise.resolve(undefined);
          },
        }),
      }),
    update: () => ({ set: () => ({ where: () => ({ returning: mockUpdateReturning }) }) }),
  } as never;
}

const ORG = "org-1";
const PROFILE = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockUpdateReturning.mockResolvedValue([{ id: "m1" }]);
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
  it("archives an existing meeting", async () => {
    const res = await deactivateMeeting({ db: makeDb(), orgId: ORG, meetingId: "m1" });
    expect(res).toEqual({ ok: true, value: { id: "m1" } });
  });

  it("returns not_found when nothing matched", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    const res = await deactivateMeeting({ db: makeDb(), orgId: ORG, meetingId: "m1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});
