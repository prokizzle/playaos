import { beforeEach, describe, expect, it, vi } from "vitest";

const updateOrg = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-data/org/admin", () => ({ updateOrg }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: vi.fn().mockResolvedValue({ orgId: "org-1", role: "admin", error: null }),
}));
vi.mock("../../../middleware/with-api-key", () => ({
  withApiKeyAndMember: () => [(_c: unknown, next: () => Promise<void>) => next()],
}));
vi.mock("../../../middleware/api-key-auth", () => ({ requireApiScope: () => ({ orgId: "org-1" }) }));
vi.mock("../../../middleware/require-admin-member", () => ({ requireAdminMember: vi.fn() }));

const { orgRouter } = await import("../org");
const { embedAdminOrg } = await import("../../embed/admin/org");

const patch = (name: string) => ({
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name }),
});

describe.each([
  ["PATCH /api/v1/org", (name: string) => orgRouter.request("/org", patch(name))],
  ["PATCH /api/embed/v1/admin/org", (name: string) => embedAdminOrg.request("/", patch(name))],
])("%s camp name", (_route, send) => {
  beforeEach(() => {
    updateOrg.mockReset().mockResolvedValue({ orgId: "org-1" });
  });

  it("rejects a name that reads as PlayaOS and writes nothing", async () => {
    const res = await send("Playa OS");
    expect(res.status).toBe(400);
    expect(updateOrg).not.toHaveBeenCalled();
  });

  it("saves an ordinary name", async () => {
    const res = await send("Playa Oscar");
    expect(res.status).toBe(200);
    expect(updateOrg).toHaveBeenCalledWith({}, "org-1", { name: "Playa Oscar" });
  });
});
