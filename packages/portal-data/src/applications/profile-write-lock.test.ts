import { ConflictError, EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  orgLock: vi.fn(),
  profileLock: vi.fn(),
  applicationLock: vi.fn(),
  eventCheck: vi.fn(),
  unlockedRows: [] as unknown[][],
}));

vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async (...args: unknown[]) => {
    mocks.calls.push("org");
    return mocks.orgLock(...args);
  },
}));
vi.mock("../shelters/profile-lock", () => ({
  lockShelterProfiles: async (...args: unknown[]) => {
    mocks.calls.push("profiles");
    return mocks.profileLock(...args);
  },
}));
vi.mock("./event-write-lock", () => ({
  lockApplicationForEventWrite: async (...args: unknown[]) => {
    mocks.calls.push("application");
    return mocks.applicationLock(...args);
  },
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: async (...args: unknown[]) => {
    mocks.calls.push("event");
    return mocks.eventCheck(...args);
  },
}));

import {
  lockApplicationProfiles,
  lockApplicationProfilesForWrite,
  lockApplicationWithApplicant,
} from "./profile-write-lock";

const tx = {
  select: () => ({
    from: () => ({
      where: async () => {
        mocks.calls.push("read");
        return mocks.unlockedRows.shift() ?? [];
      },
    }),
  }),
  // biome-ignore lint/suspicious/noExplicitAny: a minimal Tx stand-in for the lock helpers
} as any;

describe("profile-write-lock (playa-0i3qp.11.2.33)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.calls.length = 0;
    mocks.unlockedRows.length = 0;
    mocks.profileLock.mockImplementation(async (_tx: unknown, _org: string, ids: string[]) => new Set(ids));
    mocks.applicationLock.mockResolvedValue({ eventId: "event-1", userId: "applicant" });
    mocks.eventCheck.mockResolvedValue(undefined);
  });

  it("locks org, then the profiles without nulls, then the application", async () => {
    const result = await lockApplicationProfiles(tx, "org-1", "app-1", ["b", null, undefined, "a"]);

    expect(mocks.calls).toEqual(["org", "profiles", "application"]);
    expect(mocks.profileLock).toHaveBeenCalledWith(tx, "org-1", ["b", "a"]);
    expect(result).toEqual({ eventId: "event-1", userId: "applicant", profiles: new Set(["a", "b"]) });
  });

  it("throws NotFoundError when the application is not in the org", async () => {
    mocks.applicationLock.mockResolvedValueOnce(null);

    await expect(lockApplicationProfiles(tx, "org-1", "app-1", [])).rejects.toBeInstanceOf(NotFoundError);
  });

  it("checks the event last in the write variant, and propagates an archived event", async () => {
    await lockApplicationProfilesForWrite(tx, "org-1", "app-1", ["a"]);
    expect(mocks.calls).toEqual(["org", "profiles", "application", "event"]);
    expect(mocks.eventCheck).toHaveBeenCalledWith(tx, "org-1", "event-1");

    mocks.eventCheck.mockRejectedValueOnce(new EventReadOnlyError("event-1"));
    await expect(lockApplicationProfilesForWrite(tx, "org-1", "app-1", [])).rejects.toBeInstanceOf(EventReadOnlyError);
  });

  describe("lockApplicationWithApplicant", () => {
    it("reads the applicant unlocked, then locks it with the other profiles", async () => {
      mocks.unlockedRows.push([{ userId: "applicant" }]);

      const result = await lockApplicationWithApplicant(tx, "org-1", "app-1", ["interviewer"], {
        eventWritable: true,
      });

      expect(mocks.calls).toEqual(["read", "org", "profiles", "application", "event"]);
      expect(mocks.profileLock).toHaveBeenCalledWith(tx, "org-1", ["applicant", "interviewer"]);
      expect(result?.userId).toBe("applicant");
    });

    it("skips the event check when the write is allowed on an archived event", async () => {
      mocks.unlockedRows.push([{ userId: "applicant" }]);

      await lockApplicationWithApplicant(tx, "org-1", "app-1", [], { eventWritable: false });

      expect(mocks.calls).not.toContain("event");
    });

    it("returns null for a missing application without taking a lock", async () => {
      expect(await lockApplicationWithApplicant(tx, "org-1", "app-1", [], { eventWritable: true })).toBeNull();
      expect(mocks.calls).toEqual(["read"]);
    });

    it("throws ConflictError when the applicant changed before the lock", async () => {
      mocks.unlockedRows.push([{ userId: "someone-else" }]);

      await expect(
        lockApplicationWithApplicant(tx, "org-1", "app-1", [], { eventWritable: true }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });
});
