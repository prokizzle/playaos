import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { buildMobileDashboardDomain } from "./mobile-dashboard";

vi.mock("../env", () => ({ getPlayaosApiUrl: () => "https://canonical.test/", getPlayaosApiKey: () => "pk_server" }));
const data = {
  year: 2027,
  failedSections: ["documents"],
  profile: {
    id: "me",
    name: "Cat",
    email: null,
    role: "member",
    status: "active",
    playaName: null,
    homeCity: null,
    profilePhotoUrl: null,
    isAttendingThisYear: true,
  },
  hasPaidBaseDues: false,
  payment: { status: "unpaid", amountOwed: null, amountPaid: null, remaining: null },
  shelter: null,
  upcomingShifts: [],
  unsignedDocumentsCount: 0,
  importantDates: [],
  referralLink: null,
};
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => vi.unstubAllGlobals());
it("binds server credentials and member token to the self route without recipient or year inputs", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ ...data, profile: { ...data.profile, secretToken: "private" } }));
  const result = await buildMobileDashboardDomain("member-token").read("2027-08-19");
  expect(fetch).toHaveBeenCalledWith("https://canonical.test/api/v1/members/me/mobile-dashboard?dateFrom=2027-08-19", {
    cache: "no-store",
    headers: { Authorization: "Bearer pk_server", "X-PlayaOS-Member-Token": "member-token" },
  });
  expect(result.failedSections).toEqual(["documents"]);
  expect(result.payment?.remaining).toBeNull();
  expect(result.profile).not.toHaveProperty("secretToken");
});
it.each([401, 403, 409, 429, 500])("preserves upstream %s without fallback", async (status) => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ error: "Rejected", code: "REJECTED" }, { status }));
  await expect(buildMobileDashboardDomain("token").read("2027-08-19")).rejects.toMatchObject({
    status,
    code: "REJECTED",
  });
  expect(fetch).toHaveBeenCalledOnce();
});
it("rejects missing metadata and missing member credentials", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({ ...data, failedSections: undefined }));
  await expect(buildMobileDashboardDomain("token").read("2027-08-19")).rejects.toMatchObject({ status: 502 });
  await expect(buildMobileDashboardDomain("").read("2027-08-19")).rejects.toThrow("member token");
  expect(fetch).toHaveBeenCalledOnce();
});
