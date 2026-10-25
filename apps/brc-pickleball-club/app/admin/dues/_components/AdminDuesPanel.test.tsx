// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EnrichedMember } from "@/lib/playaos/members";
import { AdminDuesPanel } from "./AdminDuesPanel";
const mocks = vi.hoisted(() => ({ create: vi.fn(), reload: vi.fn() }));
vi.mock("../actions", () => ({ recordManualPayment: mocks.create, reloadDuesRecords: mocks.reload }));
afterEach(cleanup);
beforeEach(() => {
  mocks.create.mockReset();
  mocks.reload.mockReset();
});
const member = {
  id: "member",
  name: "Camp Member",
  firstName: "Camp",
  lastName: "Member",
  email: "member@test.com",
  orgId: "camp",
  role: "member",
  status: "active",
  createdAt: null,
  dues: { userId: "member", year: 2027, paymentStatus: "unpaid", amountOwed: "10", amountPaid: "0", balance: "10" },
} satisfies EnrichedMember;
const saved = {
  ...member,
  dues: { userId: "member", year: 2027, paymentStatus: "paid", amountOwed: "10", amountPaid: "10", balance: "0" },
};
it("keeps failed post-write reads local and locked, then updates table and member options from accepted read only", async () => {
  mocks.create.mockResolvedValue({ ok: true });
  mocks.reload.mockResolvedValue({ ok: false, reason: "Dues unavailable" });
  const { container, rerender } = render(
    <AdminDuesPanel
      initialMembers={[member]}
      initialPayers={[{ id: member.id, name: member.name, email: member.email, balance: 10 }]}
      subjectKey="camp:admin:2027"
    />,
  );
  const form = container.querySelector("form");
  if (!form) throw new Error("Missing create form");
  fireEvent.submit(form);
  await screen.findByRole("button", { name: "Retry loading dues" });
  expect(container.querySelector("tbody")?.textContent).toContain("unpaid");
  expect(screen.queryByText("Manual payment recorded and reloaded.")).toBeNull();
  rerender(<AdminDuesPanel initialMembers={[saved]} initialPayers={[]} subjectKey="camp:admin:2027" />);
  expect(container.querySelector("tbody")?.textContent).toContain("unpaid");
  expect((container.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(form);
  expect(mocks.create).toHaveBeenCalledTimes(1);
  mocks.reload.mockResolvedValue({ ok: true, members: [saved], payers: [] });
  fireEvent.click(screen.getByRole("button", { name: "Retry loading dues" }));
  await screen.findByText("Manual payment recorded and reloaded.");
  expect(container.querySelector("tbody")?.textContent).toContain("Camp Member");
  expect(container.querySelector("tbody")?.textContent).not.toContain("unpaid");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector('select[name="payerId"]')?.textContent).not.toContain("Camp Member");
  expect(mocks.create).toHaveBeenCalledTimes(1);
  expect(mocks.reload).toHaveBeenLastCalledWith("camp:admin:2027");
});
it("never acknowledges an ambiguous write even after a successful read", async () => {
  mocks.create.mockResolvedValue({ ok: false, reason: "Uncertain write" });
  mocks.reload.mockResolvedValue({ ok: true, members: [saved], payers: [] });
  const { container } = render(
    <AdminDuesPanel
      initialMembers={[member]}
      initialPayers={[{ id: member.id, name: member.name, email: member.email, balance: 10 }]}
      subjectKey="camp:admin:2027"
    />,
  );
  const form = container.querySelector("form");
  if (!form) throw new Error("Missing form");
  fireEvent.submit(form);
  await screen.findByRole("button", { name: "Retry loading dues" });
  fireEvent.click(screen.getByRole("button", { name: "Retry loading dues" }));
  await waitFor(() => expect(container.querySelector("tbody")?.textContent).toContain("Camp Member"));
  expect(screen.queryByText("Manual payment recorded and reloaded.")).toBeNull();
  expect(mocks.create).toHaveBeenCalledTimes(1);
});

it.each(["all missing", "partially missing"])(
  "marks financial totals unavailable when dues rows are %s",
  (scenario) => {
    const missing = { ...member, id: "missing", name: "Missing Member", dues: null };
    render(
      <AdminDuesPanel
        initialMembers={scenario === "all missing" ? [missing] : [saved, missing]}
        initialPayers={[]}
        subjectKey="camp:admin:2027"
      />,
    );
    for (const label of ["Outstanding", "Collected"]) {
      const stat = screen.getByText(label).parentElement;
      expect(stat?.textContent).toContain("Unavailable");
      expect(stat?.textContent).not.toContain("$0");
    }
  },
);
it("preserves zero totals for a genuinely empty camp", () => {
  render(<AdminDuesPanel initialMembers={[]} initialPayers={[]} subjectKey="camp:admin:2027" />);
  for (const label of ["Outstanding", "Collected"])
    expect(screen.getByText(label).parentElement?.textContent).toContain("$0");
});
