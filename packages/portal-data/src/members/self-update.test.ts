import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { updateMemberSelf } from "./self-update";

const base = { orgId: "org-1", profileId: "p1" } as const;

describe("updateMemberSelf", () => {
  function mockDb(returns: Array<{ id: string }>) {
    return {
      update: () => ({
        set: () => ({
          where: () => ({ returning: () => Promise.resolve(returns) }),
        }),
      }),
    } as never;
  }

  it("updates allowed fields and returns profileId", async () => {
    const res = await updateMemberSelf({
      db: mockDb([{ id: "p1" }]),
      ...base,
      payload: { bio: "hello" },
    });
    expect(res).toEqual({ ok: true, value: { profileId: "p1" } });
  });

  it("rejects disallowed fields", async () => {
    const res = await updateMemberSelf({
      db: mockDb([]),
      ...base,
      payload: { role: "admin" } as never,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });

  it("requires at least one field", async () => {
    const res = await updateMemberSelf({ db: mockDb([]), ...base, payload: {} });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });

  it("returns not_found when the member is missing in the org", async () => {
    const res = await updateMemberSelf({ db: mockDb([]), ...base, payload: { bio: "x" } });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});
