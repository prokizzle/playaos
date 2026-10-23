import { beforeEach, describe, expect, it, vi } from "vitest";

const { backend, createClient, previewJoinRequest, decideJoinRequest, createServiceClient, verifyToken } = vi.hoisted(
  () => ({
    backend: { value: "playaos" },
    createClient: vi.fn(),
    previewJoinRequest: vi.fn(),
    decideJoinRequest: vi.fn(),
    createServiceClient: vi.fn(),
    verifyToken: vi.fn(),
  }),
);
vi.mock("@playaos/api-client", () => ({ createClient }));
vi.mock("./env", () => ({ getPlayaosApiKey: () => "server-key", getPlayaosApiUrl: () => "https://api.example" }));
vi.mock("./flag", () => ({ resolveBackend: () => backend.value }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient }));
vi.mock("@/lib/tokens/shelter-invite", () => ({ verifyShelterInviteToken: verifyToken }));

import * as confirmation from "./signed-shelter-confirmation";

beforeEach(() => {
  vi.clearAllMocks();
  backend.value = "playaos";
  createClient.mockReturnValue({ shelters: { previewJoinRequest, decideJoinRequest } });
});
describe("signed shelter confirmation capability", () => {
  it("exports only token-bound operations, never a raw org client", () => {
    expect(Object.keys(confirmation).sort()).toEqual(["decide", "preview"]);
    expect(createClient).not.toHaveBeenCalled();
  });
  it("forwards signed token and decision to scoped API endpoints without a member session", async () => {
    const result = { requesterName: "Member", shelterName: "Tent", status: "pending" };
    previewJoinRequest.mockResolvedValueOnce(result);
    expect(await confirmation.preview("signed-token")).toEqual(result);
    await confirmation.decide("signed-token", { approved: true });
    expect(createClient).toHaveBeenCalledWith({ baseUrl: "https://api.example", apiKey: "server-key" });
    expect(previewJoinRequest).toHaveBeenCalledWith("signed-token");
    expect(decideJoinRequest).toHaveBeenCalledWith({ token: "signed-token", approved: true });
    expect(createServiceClient).not.toHaveBeenCalled();
    expect(verifyToken).not.toHaveBeenCalled();
  });
  it("rejects API failures without trying legacy verification or writes", async () => {
    const error = new Error("Invalid token");
    decideJoinRequest.mockRejectedValueOnce(error);
    await expect(confirmation.decide("invalid", { approved: false })).rejects.toBe(error);
    expect(createServiceClient).not.toHaveBeenCalled();
    expect(verifyToken).not.toHaveBeenCalled();
  });
  it("legacy flag uses local signature check without constructing REST client", async () => {
    backend.value = "legacy";
    verifyToken.mockReturnValue(null);
    await expect(confirmation.preview("invalid")).rejects.toThrow("Invalid or expired confirmation link.");
    await expect(confirmation.decide("invalid", { approved: true })).rejects.toThrow(
      "Invalid or expired confirmation link.",
    );
    expect(createClient).not.toHaveBeenCalled();
    expect(createServiceClient).not.toHaveBeenCalled();
  });
});
