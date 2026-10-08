import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signShelterJoinToken, verifyShelterJoinToken } from "./join-token";

const payload = {
  assignmentId: "11111111-1111-4111-8111-111111111111",
  shelterId: "22222222-2222-4222-8222-222222222222",
  ownerUserId: "33333333-3333-4333-8333-333333333333",
  orgId: "44444444-4444-4444-8444-444444444444",
};
beforeEach(() => {
  vi.stubEnv("TOKEN_SECRET", "test-only-secret");
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("shelter approval capability", () => {
  it("binds signature to assignment, owner, shelter and org", () => {
    const token = signShelterJoinToken(payload);
    expect(verifyShelterJoinToken(token, payload.orgId)).toMatchObject(payload);
    expect(verifyShelterJoinToken(token, "wrong-org")).toBeNull();
    expect(verifyShelterJoinToken(`x${token}`, payload.orgId)).toBeNull();
    expect(verifyShelterJoinToken(`${token}.extra`, payload.orgId)).toBeNull();
  });
  it("expires at seven days exactly", () => {
    const token = signShelterJoinToken(payload);
    vi.advanceTimersByTime(7 * 24 * 3600 * 1000);
    expect(verifyShelterJoinToken(token, payload.orgId)).toBeNull();
  });
});
