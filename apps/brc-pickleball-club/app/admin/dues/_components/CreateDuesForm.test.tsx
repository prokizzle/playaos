// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CreateDuesForm } from "./CreateDuesForm";
const mocks = vi.hoisted(() => ({ create: vi.fn(), reload: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("../actions", () => ({ recordManualPayment: mocks.create, reloadDuesRecords: mocks.reload }));
afterEach(cleanup);
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});
const members = [
  { id: "member", name: "Camp Member", firstName: "Camp", lastName: "Member", email: "member@test.com" },
];
it("blocks duplicate ambiguous writes and offers only canonical read retry, including parent refresh", async () => {
  mocks.create.mockResolvedValue({ ok: false, reason: "Could not confirm" });
  mocks.reload.mockResolvedValue({ ok: false, reason: "Unavailable" });
  const { container, rerender } = render(<CreateDuesForm members={members} subjectKey="camp:admin:2027" />);
  const form = container.querySelector("form");
  if (!form) throw new Error("Missing form");
  fireEvent.submit(form);
  await screen.findByText("Retry loading dues");
  rerender(<CreateDuesForm members={[]} subjectKey="camp:admin:2027" />);
  expect((container.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(form);
  expect(mocks.create).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading dues" }));
  await waitFor(() => expect(mocks.reload).toHaveBeenCalledTimes(1));
  expect((container.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.create).toHaveBeenCalledTimes(1);
});
it("shows saved only after successful canonical read", async () => {
  mocks.create.mockResolvedValue({ ok: true });
  mocks.reload.mockResolvedValue({ ok: true, members: [], payers: [] });
  const { container } = render(<CreateDuesForm members={members} subjectKey="camp:admin:2027" />);
  const form = container.querySelector("form");
  if (!form) throw new Error("Missing form");
  fireEvent.submit(form);
  await screen.findByText("Manual payment recorded and reloaded.");
  expect(mocks.refresh).not.toHaveBeenCalled();
});
