// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session, load, hub } = vi.hoisted(() => ({ session: vi.fn(), load: vi.fn(), hub: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("./actions", () => ({ loadDocuments: load }));
vi.mock("./_components/MemberDocuments", () => ({
  MemberDocuments: (props: unknown) => {
    hub(props);
    return <p>Document hub</p>;
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
import DocumentsPage from "./page";
import WaiversPage from "../waivers/page";
beforeEach(() => {
  vi.clearAllMocks();
  session.mockResolvedValue({ claims: {} });
});
// This app disables Vitest globals, so RTL cannot register its automatic cleanup.
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});

it.each([
  ["documents", DocumentsPage],
  ["waivers", WaiversPage],
] as const)("preserves the local %s route with canonical signed records", async (_route, Page) => {
  const page = {
    defaultLegalName: "Ada",
    documents: [{ id: "signed", isSigned: true, signatureId: "receipt" }],
    pastYearGroups: [{ year: 2024, documents: [] }],
  };
  load.mockResolvedValue({ success: true, data: page });
  render(await Page());
  expect(hub).toHaveBeenCalledWith({ page });
  expect(screen.getByText("Document hub")).toBeTruthy();
});
it.each([
  ["documents", DocumentsPage],
  ["waivers", WaiversPage],
] as const)("shows %s outages as unavailable rather than unsigned or empty", async (_route, Page) => {
  load.mockResolvedValue({ success: false, error: "Documents unavailable" });
  render(await Page());
  expect(screen.getByRole("alert").textContent).toContain("Documents unavailable");
  expect(hub).not.toHaveBeenCalled();
});
it.each([
  ["documents", DocumentsPage],
  ["waivers", WaiversPage],
] as const)("requires member authentication on %s", async (route, Page) => {
  session.mockResolvedValue(null);
  await expect(Page()).rejects.toThrow(`redirect:/sign-in?return_to=/member/${route}`);
  expect(load).not.toHaveBeenCalled();
});
