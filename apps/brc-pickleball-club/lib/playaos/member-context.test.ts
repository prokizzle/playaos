import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { getMyMember } from "./member";
import { readMemberCamp, readMemberCampYear } from "./member-context";

function context() {
  return {
    claims: { orgId: "camp", profileId: "profile" },
    client: {
      org: { get: vi.fn().mockResolvedValue({ id: "camp", configuredActiveCampYear: 2031 }) },
      members: { get: vi.fn().mockResolvedValue({ id: "profile", orgId: "camp" }) },
    },
  };
}

it("reads the API-resolved actor through the bound me endpoint", async () => {
  const ctx = context();
  expect(await getMyMember(ctx)).toEqual({ id: "profile", orgId: "camp" });
  expect(ctx.client.members.get).toHaveBeenCalledWith("me");
  expect(await readMemberCampYear(ctx)).toBe(2031);
});

it.each([null, undefined, 0, 2031.5])(
  "does not substitute a clock year for unavailable configuration (%s)",
  async (year) => {
    const ctx = context();
    ctx.client.org.get.mockResolvedValue({ id: "camp", configuredActiveCampYear: year });
    await expect(readMemberCampYear(ctx)).rejects.toThrow("camp year is unavailable");
  },
);

it("rejects another camp or profile and preserves upstream refusals", async () => {
  const ctx = context();
  ctx.client.org.get.mockResolvedValue({ id: "other", configuredActiveCampYear: 2031 });
  await expect(readMemberCamp(ctx)).rejects.toThrow("does not match");
  ctx.client.members.get.mockResolvedValue({ id: "other", orgId: "camp" });
  await expect(getMyMember(ctx)).rejects.toThrow("do not match");
  ctx.client.members.get.mockResolvedValue({ id: "profile", orgId: "other" });
  await expect(getMyMember(ctx)).rejects.toThrow("do not match");
  const denial = new Error("API forbidden");
  ctx.client.members.get.mockRejectedValue(denial);
  await expect(getMyMember(ctx)).rejects.toBe(denial);
});
