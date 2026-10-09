import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ list: vi.fn(), year: vi.fn() }));
vi.mock("@playa-os/portal-data/queries/bike-interest-admin", () => ({ listAdminBikeInterest: mocks.list }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveCampYear: mocks.year }));
vi.mock("../../middleware/with-api-key", () => ({ withApiKeyAndMember: () => [] }));

import { errorHandler } from "../../middleware/error-handler";
import { bikeInterestAdminRouter } from "./bike-interest-admin";

let role: "member" | "admin" = "admin";
let status = "active";
let member = true;
let scope: "members:read" | "members:write" = "members:read";
function request(query = "") {
  const app = new OpenAPIHono();
  app.onError(errorHandler);
  app.use("*", async (c, next) => {
    c.set("apiKey", { orgId: "camp-a", scopes: [scope], keyId: "key", plan: "free" });
    if (member) c.set("member", { role, status, profileId: "profile", supabaseUserId: "sub", email: null });
    await next();
  });
  app.route("/", bikeInterestAdminRouter);
  return app.request(`/admin/bikes/interest${query}`);
}
beforeEach(() => {
  vi.resetAllMocks();
  role = "admin";
  status = "active";
  member = true;
  scope = "members:read";
  mocks.year.mockResolvedValue(2027);
  mocks.list.mockResolvedValue([]);
});
it("uses requested year and verified camp and preserves readiness rows", async () => {
  const data = [
    {
      userId: "member",
      hasConfirmedShelter: true,
      hasUnsignedDocuments: true,
      profiles: { phone: "1", dietaryRestrictions: ["vegan"] },
    },
  ];
  mocks.list.mockResolvedValue(data);
  expect(await (await request("?year=2028")).json()).toEqual({ year: 2028, data });
  expect(mocks.list).toHaveBeenCalledWith("camp-a", 2028);
  expect(mocks.year).not.toHaveBeenCalled();
});
it("defaults to the camp active year", async () => {
  expect((await request()).status).toBe(200);
  expect(mocks.year).toHaveBeenCalledWith("camp-a");
  expect(mocks.list).toHaveBeenCalledWith("camp-a", 2027);
});
it("fails closed for org-only credentials, non-admin and inactive admin", async () => {
  member = false;
  expect((await request()).status).toBe(401);
  member = true;
  role = "member";
  expect((await request()).status).toBe(403);
  role = "admin";
  status = "inactive";
  expect((await request()).status).toBe(403);
  expect(mocks.list).not.toHaveBeenCalled();
});
it("requires read scope and rejects malformed years", async () => {
  scope = "members:write";
  expect((await request()).status).toBe(403);
  scope = "members:read";
  expect((await request("?year=bad")).status).toBe(400);
  expect(mocks.list).not.toHaveBeenCalled();
});
