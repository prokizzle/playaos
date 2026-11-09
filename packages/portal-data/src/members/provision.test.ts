import { ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ writeParticipation: vi.fn() }));
vi.mock("../participation/write", () => ({ writeParticipation: m.writeParticipation }));

import { provisionMembership, requiresParticipationScope } from "./provision";

/** Minimal drizzle-shaped mock: the only insert is the profile. */
function createDb(opts: { profileInsertReturns?: Array<{ id: string }>; existingProfile?: { id: string } | null }) {
  const db = {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: () => Promise.resolve(opts.profileInsertReturns ?? [{ id: "profile-new" }]),
        }),
      }),
    }),
    query: {
      profiles: {
        findFirst: () => Promise.resolve(opts.existingProfile ?? null),
      },
    },
  };

  return db as never;
}

const BASE_INPUT = {
  supabaseUserId: "sb-1",
  email: "buyer@example.com",
  firstName: "Pat",
  lastName: "Camper",
  orgId: "org-1",
} as const;

beforeEach(() => {
  m.writeParticipation.mockReset();
  m.writeParticipation.mockResolvedValue({ participationId: "p-1", created: true });
});

describe("requiresParticipationScope", () => {
  it("is true for a member-tier role with an active or registered status", () => {
    expect(requiresParticipationScope("member", "active")).toBe(true);
    expect(requiresParticipationScope("admin", "registered")).toBe(true);
    expect(requiresParticipationScope("super_admin", "active")).toBe(true);
  });

  it("is false for invite_sent, applicants and non-member roles", () => {
    // Givebutter auto-link uses invite_sent: participation is created later by gates.
    expect(requiresParticipationScope("member", "invite_sent")).toBe(false);
    expect(requiresParticipationScope("member", "applicant")).toBe(false);
    expect(requiresParticipationScope("applicant", "active")).toBe(false);
  });
});

describe("provisionMembership", () => {
  it("writes an approved participation in the given event for an active member", async () => {
    const db = createDb({ profileInsertReturns: [{ id: "profile-new" }] });

    const result = await provisionMembership(db, {
      ...BASE_INPUT,
      role: "member",
      status: "active",
      scope: { eventId: "event-1" },
    });

    expect(result).toEqual({ profileId: "profile-new" });
    expect(m.writeParticipation).toHaveBeenCalledWith(
      db,
      { orgId: "org-1", profileId: "profile-new", scope: { eventId: "event-1" } },
      {},
      { create: "approved" },
    );
  });

  it("refuses a member-tier profile with no scope, and reads no year or clock to fill one", async () => {
    const db = createDb({});

    await expect(provisionMembership(db, { ...BASE_INPUT, role: "member", status: "active" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(m.writeParticipation).not.toHaveBeenCalled();
  });

  it("provisions an invite_sent profile without a scope and writes no participation (Givebutter)", async () => {
    const db = createDb({ profileInsertReturns: [{ id: "profile-linked" }] });

    await expect(provisionMembership(db, { ...BASE_INPUT, role: "member", status: "invite_sent" })).resolves.toEqual({
      profileId: "profile-linked",
    });
    expect(m.writeParticipation).not.toHaveBeenCalled();
  });

  it("resolves the existing profile id on insert conflict and writes its participation", async () => {
    const db = createDb({ profileInsertReturns: [], existingProfile: { id: "profile-existing" } });

    const result = await provisionMembership(db, {
      ...BASE_INPUT,
      role: "member",
      status: "registered",
      scope: { year: 2026 },
    });

    expect(result).toEqual({ profileId: "profile-existing" });
    expect(m.writeParticipation).toHaveBeenCalledWith(
      db,
      { orgId: "org-1", profileId: "profile-existing", scope: { year: 2026 } },
      {},
      { create: "approved" },
    );
  });

  it("throws when the insert conflicted but no profile row exists for the auth link", async () => {
    const db = createDb({ profileInsertReturns: [], existingProfile: null });

    await expect(
      provisionMembership(db, {
        ...BASE_INPUT,
        role: "member",
        status: "invite_sent",
      }),
    ).rejects.toThrow("provisionMembership: insert conflict but no existing profile found");
  });
});
