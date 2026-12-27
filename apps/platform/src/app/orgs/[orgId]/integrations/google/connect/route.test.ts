import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
vi.stubEnv("GOOGLE_OAUTH_STATE_SECRET", "state-secret");

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...a: unknown[]) => requirePlatformUser(...a),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccess(...a),
}));

import { GET } from "./route";

function req(url: string) {
  return new Request(url) as unknown as import("next/server").NextRequest;
}

describe("platform google connect route", () => {
  beforeEach(() => {
    requirePlatformUser.mockReset();
    requireOrgAccess.mockReset();
    requirePlatformUser.mockResolvedValue({ id: "user-1" });
  });

  it("redirects to Google OAuth when authorized", async () => {
    requireOrgAccess.mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" });

    const res = await GET(req("https://app.playaos.app/orgs/org-1/integrations/google/connect"), {
      params: Promise.resolve({ orgId: "org-1" }),
    });

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(location).toContain("state=");
  });

  it("redirects back with an error when not authorized", async () => {
    requireOrgAccess.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/orgs/org-1/integrations/google/connect"), {
      params: Promise.resolve({ orgId: "org-1" }),
    });

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?error=unauthorized");
  });
});
