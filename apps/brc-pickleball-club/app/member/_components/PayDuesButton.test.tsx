// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { MemberPaymentProps } from "@playaos/ui-kit/payments";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { action, launcher } = vi.hoisted(() => ({ action: vi.fn(), launcher: vi.fn((_props: unknown) => null) }));
vi.mock("../actions", () => ({ getDuesPaymentUrl: action }));
vi.mock("@playaos/ui-kit/payments", () => ({ MemberPayment: launcher }));
import { PayDuesButton } from "./PayDuesButton";
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);
function props() {
  return launcher.mock.calls.at(-1)?.[0] as unknown as MemberPaymentProps;
}
it("delegates amount label, actor identity and canonical checkout to the shared launcher", async () => {
  action.mockResolvedValue({ ok: true, provider: "crowded", url: "https://example.com/pay", modalSupported: false });
  render(<PayDuesButton amount={35} ownerKey="camp:self" />);
  expect(props().label).toBe("Pay dues ($35)");
  expect(props().ownerKey).toBe("camp:self");
  expect(await props().actions.getCheckout()).toEqual({
    provider: "crowded",
    url: "https://example.com/pay",
    modalSupported: false,
  });
});
it("unwraps a provider-unconfigured result into a displayable client rejection", async () => {
  action.mockResolvedValue({ ok: false, reason: "Online dues payments are not configured" });
  render(<PayDuesButton amount={35} />);
  await expect(props().actions.getCheckout()).rejects.toThrow("not configured");
});
it.each([NaN, -1, 0])("keeps an invalid or nonpayable amount disabled (%s)", (amount) => {
  render(<PayDuesButton amount={amount} />);
  expect(props().disabled).toBe(true);
  expect(props().unavailableReason).toBeTruthy();
});
