import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";
const { session, checkout, privileged, capture } = vi.hoisted(() => ({
  session: vi.fn(),
  checkout: vi.fn(),
  privileged: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/client", () => ({ playaos: { payments: { page: privileged } } }));
vi.mock("@sentry/nextjs", () => ({ captureException: capture }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { getDuesPaymentUrl } from "./actions";
beforeEach(() => {
  vi.clearAllMocks();
  session
    .mockReset()
    .mockResolvedValue({ claims: { profileId: "verified-profile" }, client: { payments: { page: checkout } } });
  checkout
    .mockReset()
    .mockResolvedValue({ provider: "givebutter", url: "https://example.com/checkout", modalSupported: true });
});
it("resolves payment checkout through the request's member-bound client", async () => {
  expect(await getDuesPaymentUrl()).toMatchObject({ ok: true, provider: "givebutter" });
  expect(checkout).toHaveBeenCalledWith("verified-profile");
  expect(privileged).not.toHaveBeenCalled();
});
it("independently requires a member session before checkout", async () => {
  session.mockResolvedValue(null);
  expect(await getDuesPaymentUrl()).toMatchObject({ ok: false });
  expect(checkout).not.toHaveBeenCalled();
});
it("keeps an intentionally unconfigured provider quiet", async () => {
  checkout.mockRejectedValue(new ApiClientError(422, "NO_PROVIDER", "Provider unavailable"));
  expect(await getDuesPaymentUrl()).toMatchObject({ ok: false, reason: expect.stringContaining("not configured") });
  expect(capture).not.toHaveBeenCalled();
});
it.each(["MISSING_CONFIG", "UNSUPPORTED_PROVIDER", "UNKNOWN"])(
  "reports unexpected provider configuration failure %s without exposing its message",
  async (code) => {
    const error = new ApiClientError(422, code, "Internal provider configuration detail");
    checkout.mockRejectedValue(error);
    expect(await getDuesPaymentUrl()).toEqual({ ok: false, reason: "Could not start payment. Please try again." });
    expect(capture).toHaveBeenCalledExactlyOnceWith(error, { tags: { kind: "playaos", op: "member-payment-page" } });
  },
);
it("returns a serializable failure when identity or checkout rejects", async () => {
  session.mockRejectedValue(new Error("Identity unavailable"));
  expect(await getDuesPaymentUrl()).toMatchObject({ ok: false, reason: expect.stringContaining("Please try again") });
});
