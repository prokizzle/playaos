import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  lockShiftRows: vi.fn(),
  promoteShiftWaitlist: vi.fn(),
  hasShiftStarted: vi.fn(),
  isActiveParticipationStatus: vi.fn(),
  deletes: 0,
}));

vi.mock("@playa-os/db", () => ({
  lockShiftRows: h.lockShiftRows,
  promoteShiftWaitlist: h.promoteShiftWaitlist,
  hasShiftStarted: h.hasShiftStarted,
  isActiveParticipationStatus: h.isActiveParticipationStatus,
}));

import type { Tx } from "@playa-os/db";

import { releaseEventShiftSeats } from "./release-event-seats";

const ORG = "org-1";
const PROFILE = "profile-1";
const EVENT_LOWER = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";

function fakeTx(): Tx {
  const selectChain = {
    from: () => selectChain,
    innerJoin: () => selectChain,
    where: async () => [{ shiftId: "shift-1" }],
  };
  return {
    query: {
      eventParticipations: { findFirst: async () => ({ status: "cancelled", attendanceResponse: null }) },
      events: { findFirst: async () => ({ timezone: "America/Los_Angeles" }) },
    },
    select: () => selectChain,
    delete: () => ({
      where: () => ({
        returning: async () => {
          h.deletes += 1;
          return [{ id: "signup-1", shiftId: "shift-1", waitlistedAt: null }];
        },
      }),
    }),
  } as unknown as Tx;
}

describe("releaseEventShiftSeats", () => {
  beforeEach(() => {
    h.deletes = 0;
    h.isActiveParticipationStatus.mockReset().mockReturnValue(false);
    h.hasShiftStarted.mockReset().mockReturnValue(false);
    h.promoteShiftWaitlist.mockReset().mockResolvedValue(["promoted-1"]);
    h.lockShiftRows
      .mockReset()
      .mockResolvedValue([{ id: "shift-1", event_id: EVENT_LOWER, shift_date: "2026-08-30", start_time: "09:00" }]);
  });

  it("matches the locked shift's event when the caller passes the event id in upper case", async () => {
    const result = await releaseEventShiftSeats(fakeTx(), {
      orgId: ORG,
      eventId: EVENT_LOWER.toUpperCase(),
      profileId: PROFILE,
    });

    expect(result).toEqual({ releasedSignupIds: ["signup-1"], promotedSignupIds: ["promoted-1"] });
    expect(h.deletes).toBe(1);
  });

  it("releases nothing while the participation is still active", async () => {
    h.isActiveParticipationStatus.mockReturnValue(true);

    const result = await releaseEventShiftSeats(fakeTx(), { orgId: ORG, eventId: EVENT_LOWER, profileId: PROFILE });

    expect(result).toEqual({ releasedSignupIds: [], promotedSignupIds: [] });
    expect(h.lockShiftRows).not.toHaveBeenCalled();
  });

  it("keeps shifts that have already started as history", async () => {
    h.hasShiftStarted.mockReturnValue(true);

    const result = await releaseEventShiftSeats(fakeTx(), { orgId: ORG, eventId: EVENT_LOWER, profileId: PROFILE });

    expect(result).toEqual({ releasedSignupIds: [], promotedSignupIds: [] });
    expect(h.deletes).toBe(0);
  });
});
