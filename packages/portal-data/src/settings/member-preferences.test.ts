import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { getMemberPreferences, updateMemberPreferences } from "./member-preferences";

const base = { orgId: "org-1", profileId: "p1" } as const;

type ProfileRow = { emailMarketingOptIn: boolean | null; adminNotificationPrefs: unknown; role: string | null };

function mockDb(profile: ProfileRow | null, updated: Array<{ id: string }> = [{ id: "p1" }]) {
  const sets: Array<Record<string, unknown>> = [];
  const db = {
    query: { profiles: { findFirst: vi.fn().mockResolvedValue(profile) } },
    update: () => ({
      set: (u: Record<string, unknown>) => {
        sets.push(u);
        return { where: () => ({ returning: () => Promise.resolve(updated) }) };
      },
    }),
  };
  return Object.assign(db, { __sets: sets }) as never;
}

describe("getMemberPreferences", () => {
  it("returns email opt-in for a member without admin prefs", async () => {
    const res = await getMemberPreferences({
      db: mockDb({ emailMarketingOptIn: true, adminNotificationPrefs: {}, role: "member" }),
      ...base,
    });
    expect(res).toEqual({ ok: true, value: { emailMarketingOptIn: true } });
  });

  it("includes admin notification prefs, defaulted, for an admin", async () => {
    const res = await getMemberPreferences({
      db: mockDb({ emailMarketingOptIn: false, adminNotificationPrefs: { applications: false }, role: "admin" }),
      ...base,
    });
    expect(res.ok).toBe(true);
    if (res.ok)
      expect(res.value.adminNotifications).toEqual({
        applications: false,
        payments: true,
        shifts: true,
        logistics: true,
      });
  });

  it("returns not_found when the profile is missing", async () => {
    const res = await getMemberPreferences({ db: mockDb(null), ...base });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("updateMemberPreferences", () => {
  it("updates the marketing opt-in and returns the refreshed preferences", async () => {
    const res = await updateMemberPreferences({
      db: mockDb({ emailMarketingOptIn: true, adminNotificationPrefs: {}, role: "member" }),
      ...base,
      emailMarketingOptIn: true,
    });
    expect(res).toEqual({ ok: true, value: { emailMarketingOptIn: true } });
  });

  it("forbids admin notifications from a non-admin", async () => {
    const res = await updateMemberPreferences({
      db: mockDb({ emailMarketingOptIn: false, adminNotificationPrefs: {}, role: "member" }),
      ...base,
      emailMarketingOptIn: false,
      adminNotifications: { applications: false, payments: false, shifts: false, logistics: false },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("forbidden");
  });

  it("returns not_found when the update matches no row", async () => {
    const res = await updateMemberPreferences({
      db: mockDb({ emailMarketingOptIn: false, adminNotificationPrefs: {}, role: "member" }, []),
      ...base,
      emailMarketingOptIn: true,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("does not rewrite opt-in/opt-out timestamps when the opt-in value is unchanged (Seer 17080623/0)", async () => {
    const db = mockDb({ emailMarketingOptIn: true, adminNotificationPrefs: {}, role: "admin" });
    const res = await updateMemberPreferences({
      db,
      ...base,
      emailMarketingOptIn: true,
      adminNotifications: { applications: false, payments: true, shifts: true, logistics: true },
    });
    expect(res.ok).toBe(true);
    const sets = (db as unknown as { __sets: Array<Record<string, unknown>> }).__sets;
    expect(sets).toHaveLength(1);
    expect(sets[0]).not.toHaveProperty("marketingOptInAt");
    expect(sets[0]).not.toHaveProperty("marketingOptOutAt");
    expect(sets[0]).not.toHaveProperty("emailMarketingOptIn");
    expect(sets[0].adminNotificationPrefs).toEqual({
      applications: false,
      payments: true,
      shifts: true,
      logistics: true,
    });
  });

  it("stamps marketingOptInAt only when the opt-in flips to true", async () => {
    const db = mockDb({ emailMarketingOptIn: false, adminNotificationPrefs: {}, role: "member" });
    const res = await updateMemberPreferences({ db, ...base, emailMarketingOptIn: true });
    expect(res.ok).toBe(true);
    const sets = (db as unknown as { __sets: Array<Record<string, unknown>> }).__sets;
    expect(sets[0].emailMarketingOptIn).toBe(true);
    expect(sets[0]).toHaveProperty("marketingOptInAt");
    expect(sets[0]).not.toHaveProperty("marketingOptOutAt");
  });

  it("stamps marketingOptOutAt only when the opt-in flips to false", async () => {
    const db = mockDb({ emailMarketingOptIn: true, adminNotificationPrefs: {}, role: "member" });
    const res = await updateMemberPreferences({ db, ...base, emailMarketingOptIn: false });
    expect(res.ok).toBe(true);
    const sets = (db as unknown as { __sets: Array<Record<string, unknown>> }).__sets;
    expect(sets[0].emailMarketingOptIn).toBe(false);
    expect(sets[0]).toHaveProperty("marketingOptOutAt");
    expect(sets[0]).not.toHaveProperty("marketingOptInAt");
  });

  it("skips the write entirely when nothing changes", async () => {
    const db = mockDb({ emailMarketingOptIn: true, adminNotificationPrefs: {}, role: "member" });
    const res = await updateMemberPreferences({ db, ...base, emailMarketingOptIn: true });
    expect(res).toEqual({ ok: true, value: { emailMarketingOptIn: true } });
    expect((db as unknown as { __sets: Array<Record<string, unknown>> }).__sets).toHaveLength(0);
  });
});
