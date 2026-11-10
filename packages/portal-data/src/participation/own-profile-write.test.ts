/** A member's own profile save writes the profile and the resolved scope atomically (ADR-132). */
import { organizations } from "@playa-os/db/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  write: vi.fn(),
  log: [] as string[],
  orgRows: [] as unknown[],
  profileRows: [] as unknown[],
  statusRows: [] as unknown[],
  rolledBack: false,
}));

/** A tx whose queries log in call order, so the test can pin the lock order. */
function makeTx() {
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          for: (mode: string) => {
            const isOrg = table === organizations;
            m.log.push(`${isOrg ? "organizations" : "profiles"} for ${mode}`);
            return Promise.resolve(isOrg ? m.orgRows : m.profileRows);
          },
          limit: () => {
            m.log.push("participation status");
            return Promise.resolve(m.statusRows);
          },
        }),
      }),
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: () => {
          m.log.push(`update profiles ${JSON.stringify(values)}`);
          return Promise.resolve([]);
        },
      }),
    }),
  };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      try {
        return await fn(makeTx());
      } catch (err) {
        m.rolledBack = true;
        throw err;
      }
    },
  },
}));
vi.mock("./write", () => ({
  writeParticipation: (...args: unknown[]) => {
    m.log.push("writeParticipation");
    return m.write(...args);
  },
}));

const { writeOwnProfile, NOT_REGISTERED_MESSAGE } = await import("./own-profile-write");

const actor = { orgId: "org-1", profileId: "member-1" };
const eventA = { eventId: "event-a" };
const written = {
  annualYear: null,
  event: { status: "written", eventId: "event-a", participationId: "part-1", created: false },
  preEdit: { arrivalDate: "2026-08-20" },
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  m.write.mockReset().mockResolvedValue(written);
  m.log.length = 0;
  m.orgRows = [{ id: "org-1" }];
  m.profileRows = [{ id: "member-1" }];
  m.statusRows = [{ status: "confirmed" }];
  m.rolledBack = false;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("writeOwnProfile", () => {
  it("locks the org, then the profile, then updates it, writes the participation and checks visibility", async () => {
    // Arrange
    const patch = { arrivalDate: "2026-08-24" };

    // Act
    await writeOwnProfile(actor, eventA, { firstName: "Ada" }, patch);

    // Assert
    expect(m.log).toEqual([
      "organizations for key share",
      "profiles for update",
      'update profiles {"firstName":"Ada"}',
      "writeParticipation",
      "participation status",
    ]);
  });

  it("writes the event's participation without creating one and captures the pre-edit values", async () => {
    // Arrange
    const patch = { arrivalDate: "2026-08-24", departureDate: undefined, wantsBikeRental: false };

    // Act
    const result = await writeOwnProfile(actor, eventA, { firstName: "Ada" }, patch);

    // Assert
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: "org-1", profileId: "member-1", scope: { eventId: "event-a" } },
      patch,
      { create: false, capturePreEdit: true },
    );
    expect(result).toEqual({ preEdit: { arrivalDate: "2026-08-20" }, writtenKeys: ["arrivalDate", "wantsBikeRental"] });
  });

  it("accepts the main-event mirror result (annual row written alongside the event)", async () => {
    // Arrange
    m.write.mockResolvedValue({ ...written, annualYear: 2026 });

    // Act
    const result = await writeOwnProfile(actor, eventA, {}, { attendanceResponse: "attending" });

    // Assert
    expect(result.preEdit).toEqual({ arrivalDate: "2026-08-20" });
    expect(m.rolledBack).toBe(false);
  });

  it("rolls the profile update back when the member has no participation in the event", async () => {
    // Arrange
    m.write.mockResolvedValue({
      annualYear: null,
      event: { status: "skipped", reason: "no_participation", eventId: "event-a" },
    });

    // Act
    const save = writeOwnProfile(actor, eventA, { firstName: "Ada" }, { arrivalDate: "2026-08-24" });

    // Assert
    await expect(save).rejects.toMatchObject({ message: NOT_REGISTERED_MESSAGE });
    expect(m.log).toContain('update profiles {"firstName":"Ada"}');
    expect(m.rolledBack).toBe(true);
  });

  it("rolls back when the participation's status is hidden from members", async () => {
    // Arrange
    m.statusRows = [{ status: "declined" }];

    // Act
    const save = writeOwnProfile(actor, eventA, { firstName: "Ada" }, { arrivalDate: "2026-08-24" });

    // Assert
    await expect(save).rejects.toMatchObject({ message: NOT_REGISTERED_MESSAGE });
    expect(m.rolledBack).toBe(true);
  });

  it("writes the given annual year, not the clock's, with no visibility check", async () => {
    // Arrange
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    m.write.mockResolvedValue({ annualYear: 2026, event: { status: "skipped", reason: "no_main_event" }, preEdit: {} });

    // Act
    const result = await writeOwnProfile(actor, { year: 2026 }, { firstName: "Ada" }, { arrivalDate: "2026-08-24" });

    // Assert
    expect(m.write).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: "org-1", profileId: "member-1", scope: { year: 2026 } },
      { arrivalDate: "2026-08-24" },
      { create: false, capturePreEdit: true },
    );
    expect(m.log).not.toContain("participation status");
    expect(result.preEdit).toEqual({});
  });

  it("locks the profile row instead of an empty update for a participation-only save", async () => {
    // Act
    await writeOwnProfile(actor, eventA, {}, { arrivalDate: "2026-08-20" });

    // Assert: drizzle refuses `.set({})`; the FOR UPDATE keeps the profile lock in the same place.
    expect(m.log).toEqual([
      "organizations for key share",
      "profiles for update",
      "writeParticipation",
      "participation status",
    ]);
    expect(m.log.some((line) => line.startsWith("update profiles"))).toBe(false);
  });

  it("refuses a participation-only save for a profile outside the org", async () => {
    // Arrange
    m.profileRows = [];

    // Act
    const save = writeOwnProfile(actor, eventA, { firstName: undefined }, { arrivalDate: "2026-08-20" });

    // Assert
    await expect(save).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(m.write).not.toHaveBeenCalled();
  });

  it("does not update or write the participation when the profile row is not in the org", async () => {
    // Arrange
    m.profileRows = [];

    // Act
    const save = writeOwnProfile(actor, eventA, { firstName: "Ada" }, {});

    // Assert
    await expect(save).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(m.log.some((line) => line.startsWith("update profiles"))).toBe(false);
    expect(m.write).not.toHaveBeenCalled();
  });

  it.each([
    ["a lower", "aaaa-referrer", ["profiles for key share", "profiles for update"]],
    ["a higher", "zzzz-referrer", ["profiles for update", "profiles for key share"]],
  ])(
    "locks %s-id referrer and the profile in id order before the update (#2366 review)",
    async (_, referrer, locks) => {
      // Act
      await writeOwnProfile(actor, eventA, { referredByUserId: referrer }, {});

      // Assert: both locks precede the UPDATE, so writeParticipation's re-lock never waits on a
      // referrer's KEY SHARE held by a save that set this member as its referrer.
      expect(m.log.slice(0, 4)).toEqual([
        "organizations for key share",
        ...locks,
        `update profiles ${JSON.stringify({ referredByUserId: referrer })}`,
      ]);
    },
  );
});
