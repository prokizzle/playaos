import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";
import MemberDetailPage from "./page";
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  year: vi.fn(),
  get: vi.fn(),
  dues: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: vi.fn(() => {
    throw new Error("REDIRECT");
  }),
}));
vi.mock("@/lib/playaos/session", () => ({ getSession: mocks.session }));
vi.mock("@/lib/playaos/admin-context", () => ({ readAdminCampYear: mocks.year }));
vi.mock("@/lib/sheetdb/read", () => ({ sheetdbRowsByEmail: vi.fn().mockResolvedValue(new Map()) }));
vi.mock("@playaos/ui-kit", () => ({ MemberProfileSummary: () => null }));
beforeEach(() => {
  for (const mock of [mocks.session, mocks.year, mocks.get, mocks.dues]) mock.mockReset();
  mocks.notFound.mockClear();
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp" },
    client: { members: { get: mocks.get }, dues: { list: mocks.dues } },
  });
  mocks.year.mockResolvedValue(2027);
  mocks.get.mockResolvedValue({
    id: "profile",
    orgId: "camp",
    name: "Member",
    firstName: "Member",
    email: "",
    yearsAttended: [],
  });
  mocks.dues.mockResolvedValue({ data: [], nextCursor: null });
});
it("uses configured annual scope and bound profile ID", async () => {
  await MemberDetailPage({ params: Promise.resolve({ id: "profile" }) });
  expect(mocks.get).toHaveBeenCalledWith("profile");
  expect(mocks.dues).toHaveBeenCalledWith({ userId: "profile", year: 2027, cursor: undefined });
});
it("does not disguise forbidden or unavailable profile reads as not found", async () => {
  for (const status of [403, 503]) {
    mocks.get.mockRejectedValue(new ApiClientError(status, "UNAVAILABLE", "Unavailable"));
    await expect(MemberDetailPage({ params: Promise.resolve({ id: "profile" }) })).rejects.toThrow("Unavailable");
  }
  expect(mocks.notFound).not.toHaveBeenCalled();
});
it("rejects cross-org projections before reading financial data", async () => {
  mocks.get.mockResolvedValue({ id: "profile", orgId: "other" });
  await expect(MemberDetailPage({ params: Promise.resolve({ id: "profile" }) })).rejects.toThrow("another camp");
  expect(mocks.dues).not.toHaveBeenCalled();
});
it("keeps financial read failures distinct from no dues", async () => {
  mocks.dues.mockRejectedValue(new Error("Dues unavailable"));
  await expect(MemberDetailPage({ params: Promise.resolve({ id: "profile" }) })).rejects.toThrow("Dues unavailable");
});
