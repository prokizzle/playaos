// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session, member } = vi.hoisted(() => ({ session: vi.fn(), member: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getSession: session }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("./_components/AdminNav", () => ({ AdminNav: () => <nav aria-label="Admin navigation" /> }));
vi.mock("./_components/SignOutButton", () => ({ SignOutButton: () => <button type="button">Sign out</button> }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
import AdminLayout from "./layout";
beforeEach(() => {
  member.mockReset().mockResolvedValue({ id: "profile", orgId: "camp", name: "Verified Admin" });
  session
    .mockReset()
    .mockResolvedValue({
      claims: { profileId: "profile", orgId: "camp", name: "Unverified fallback" },
      client: { members: { get: member } },
    });
});
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});
it("reads the verified actor as me and respects the host main landmark", async () => {
  render(<main>{await AdminLayout({ children: <p>Admin content</p> })}</main>);
  expect(member).toHaveBeenCalledExactlyOnceWith("me");
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(screen.getByText("Verified Admin")).toBeTruthy();
  expect(screen.queryByText("Unverified fallback")).toBeNull();
});
it("never falls back to claims when the private self read fails or returns a foreign profile", async () => {
  member.mockRejectedValueOnce(new Error("Unavailable"));
  await expect(AdminLayout({ children: null })).rejects.toThrow("Unavailable");
  member.mockResolvedValue({ id: "foreign", orgId: "camp", name: "Other" });
  await expect(AdminLayout({ children: null })).rejects.toThrow("do not match");
});
it("guards the layout before requesting any profile", async () => {
  session.mockResolvedValue(null);
  await expect(AdminLayout({ children: null })).rejects.toThrow("redirect:/sign-in?return_to=/admin");
  expect(member).not.toHaveBeenCalled();
});
