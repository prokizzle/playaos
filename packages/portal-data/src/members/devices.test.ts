import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { deleteMemberDevice, listMemberDevices, registerMemberDevice } from "./devices";

const base = { orgId: "org-1", profileId: "p1" } as const;

const ROW = {
  id: "d1",
  token: "tok-1",
  platform: "ios",
  environment: "production",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function mockDb({
  findMany = [ROW],
  inserted = [{ id: "d1" }],
}: {
  findMany?: unknown[];
  inserted?: Array<{ id: string }>;
} = {}) {
  const captured: { conflictSet?: Record<string, unknown>; values?: Record<string, unknown> } = {};
  return {
    captured,
    query: { deviceTokens: { findMany: vi.fn().mockResolvedValue(findMany) } },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        captured.values = v;
        return {
          onConflictDoUpdate: (u: { set: Record<string, unknown> }) => {
            captured.conflictSet = u.set;
            return { returning: () => Promise.resolve(inserted) };
          },
        };
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  } as never;
}

describe("member devices", () => {
  it("lists active devices", async () => {
    const res = await listMemberDevices({ db: mockDb(), ...base });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value[0]?.token).toBe("tok-1");
  });

  it("registers a device", async () => {
    const res = await registerMemberDevice({
      db: mockDb(),
      ...base,
      token: "tok-1",
      platform: "ios",
      environment: "production",
    });
    expect(res).toEqual({ ok: true, value: { id: "d1" } });
  });

  it("refreshes platform/environment when a token is re-registered with new metadata", async () => {
    // A device moving sandbox → production (or iOS rebuild changing platform reporting) must not
    // keep stale routing metadata: the conflict arm is a re-registration, not just a re-activation.
    const db = mockDb();
    const { captured } = db as unknown as {
      captured: { conflictSet?: Record<string, unknown>; values?: Record<string, unknown> };
    };
    const res = await registerMemberDevice({
      db,
      ...base,
      token: "tok-1",
      platform: "android",
      environment: "production",
    });
    expect(res).toEqual({ ok: true, value: { id: "d1" } });
    expect(captured.values).toMatchObject({ platform: "android", environment: "production" });
    expect(captured.conflictSet).toMatchObject({ platform: "android", environment: "production" });
  });

  it("deactivates a device", async () => {
    const res = await deleteMemberDevice({ db: mockDb(), ...base, token: "tok-1" });
    expect(res).toEqual({ ok: true, value: { unregistered: true } });
  });
});
