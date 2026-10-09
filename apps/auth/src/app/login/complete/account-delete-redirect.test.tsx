// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), clear: vi.fn(), platformAppUrl: vi.fn() }));
vi.mock("@/lib/stored-login-params", () => ({
  readStoredLoginParams: mocks.read,
  clearStoredLoginParams: mocks.clear,
}));
vi.mock("@/lib/host-url", () => ({ platformAppUrl: mocks.platformAppUrl }));
vi.mock("../actions", () => ({ resolveNeutralLoginRedirect: vi.fn() }));

import NeutralCompleteLoginPage from "./page";

afterEach(() => vi.unstubAllGlobals());
it("returns account-deletion login to this auth host instead of the platform host", () => {
  const location = { href: "", search: "" };
  vi.stubGlobal("window", { location });
  mocks.read.mockReturnValue({ slug: null, mode: "session", returnTo: "/account/delete" });
  render(<NeutralCompleteLoginPage />);
  expect(location.href).toBe("/account/delete");
  expect(mocks.platformAppUrl).not.toHaveBeenCalled();
});
