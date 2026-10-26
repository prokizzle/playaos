import { beforeEach, expect, it, vi } from "vitest";

import { loadOriginalPhoto } from "./actions";

const mocks = vi.hoisted(() => ({ requireMember: vi.fn(), read: vi.fn(), invalidate: vi.fn(), track: vi.fn() }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: mocks.requireMember }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: mocks.invalidate } }));
vi.mock("@/lib/analytics", () => ({ EVENTS: {}, identifyFromDb: vi.fn(), track: mocks.track }));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: vi.fn(() => {
    throw new Error("Unbound client forbidden");
  }),
}));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    throw new Error("Legacy fallback forbidden");
  }),
}));
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireMember.mockResolvedValue({
    member: { id: "actor-profile" },
    domains: { photos: { selfOriginal: mocks.read } },
  });
  mocks.read.mockResolvedValue({ url: "https://storage/original", fileName: "original.png" });
});
it("resolves the current actor independently for every original read with no caller subject", async () => {
  expect(await loadOriginalPhoto()).toEqual({
    success: true,
    data: { url: "https://storage/original", fileName: "original.png" },
  });
  await loadOriginalPhoto();
  expect(mocks.requireMember).toHaveBeenCalledTimes(2);
  expect(mocks.read).toHaveBeenCalledWith();
  expect(mocks.invalidate).not.toHaveBeenCalled();
  expect(mocks.track).not.toHaveBeenCalled();
});
it("serializes missing and failed source reads instead of returning an avatar fallback", async () => {
  mocks.read.mockRejectedValue(new Error("No original photo is available"));
  expect(await loadOriginalPhoto()).toMatchObject({ success: false, error: "No original photo is available" });
});
it("rejects a missing actor before any source read", async () => {
  mocks.requireMember.mockRejectedValue(new Error("Authentication required"));
  expect((await loadOriginalPhoto()).success).toBe(false);
  expect(mocks.read).not.toHaveBeenCalled();
});
