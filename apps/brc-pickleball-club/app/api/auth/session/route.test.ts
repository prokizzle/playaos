import { beforeEach, expect, it, vi } from "vitest";
const { raw, clear, revoke } = vi.hoisted(() => ({ raw: vi.fn(), clear: vi.fn(), revoke: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getRawSession: raw, clearSessionCookie: clear }));
vi.mock("@/lib/playaos/oauth", () => ({ revokeSession: revoke }));
import { DELETE } from "./route";
beforeEach(() => {
  vi.clearAllMocks();
  raw.mockResolvedValue({ accessToken: "token" });
  revoke.mockResolvedValue(true);
});
it("refuses a foreign Origin even when Referer claims this site", async () => {
  const response = await DELETE(
    new Request("https://brc.example.test/api/auth/session", {
      method: "DELETE",
      headers: { host: "brc.example.test", origin: "https://evil.example", referer: "https://brc.example.test/member" },
    }),
  );
  expect(response.status).toBe(403);
  expect(clear).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();
});
it("revokes the acting session and clears local cookies on same-origin logout", async () => {
  revoke.mockResolvedValue(false);
  const response = await DELETE(
    new Request("https://brc.example.test/api/auth/session", {
      method: "DELETE",
      headers: { host: "brc.example.test", origin: "https://brc.example.test" },
    }),
  );
  expect(response.status).toBe(200);
  expect(revoke).toHaveBeenCalledWith("token");
  expect(clear).toHaveBeenCalled();
});
