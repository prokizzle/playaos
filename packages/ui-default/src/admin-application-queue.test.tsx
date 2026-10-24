import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AdminApplicationActions } from "./admin-application-actions";
import { AdminApplicationQueue, type AdminApplicationQueueRow } from "./admin-application-queue";

const app: AdminApplicationQueueRow = {
  id: "app",
  status: "invite_sent",
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.test",
  createdAt: "2026-01-01T00:00:00Z",
  burningManBefore: false,
  referrer: { id: "ref", name: "Grace" },
};
it("renders public applicant/referral/status data with injected routes, elapsed formatting and action composition", () => {
  render(
    <AdminApplicationQueue
      applications={[app]}
      getApplicationHref={(id) => `/review/${id}`}
      formatAppliedAt={() => "Two days ago"}
      statusClassNames={{ invite_sent: "badge-info" }}
      renderActions={(row) => <button type="button">Review {row.id}</button>}
    />,
  );
  expect(screen.getByRole("link", { name: "Ada Lovelace" })).toHaveAttribute("href", "/review/app");
  expect(screen.getByText("Grace")).toBeTruthy();
  expect(screen.getByText("Two days ago")).toBeTruthy();
  expect(screen.getByText("First-time Burner")).toBeTruthy();
  expect(screen.getByText("invite sent")).toHaveClass("badge-info");
  expect(screen.getByRole("columnheader", { name: "Applied" })).toHaveClass("hidden", "sm:table-cell");
  expect(screen.getByRole("button", { name: "Review app" })).toBeTruthy();
});
it("does not infer enabled mutations when capability metadata is missing", () => {
  render(
    <AdminApplicationQueue
      applications={[{ ...app, burningManBefore: true, referrer: null }]}
      getApplicationHref={() => "/details"}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("No referral")).toBeTruthy();
  expect(screen.queryByText("First-time Burner")).toBeNull();
  expect(screen.getByRole("link", { name: "View Details" })).toHaveAttribute("href", "/details");
});
it("keeps an empty queue and malformed applied dates accessible", () => {
  const { rerender } = render(
    <AdminApplicationQueue
      applications={[]}
      getApplicationHref={() => "/details"}
      labels={{ empty: "No matching applicants" }}
    />,
  );
  expect(screen.getByText("No matching applicants")).toBeTruthy();
  rerender(
    <AdminApplicationQueue applications={[{ ...app, createdAt: "bad-date" }]} getApplicationHref={() => "/details"} />,
  );
  expect(screen.getByText("—")).toBeTruthy();
});

const capabilities = {
  transitions: [{ to: "approved" as const, enabled: true }],
  invite: { enabled: true },
  interviewNote: { enabled: true },
  annotations: { notes: false, tags: false, scores: false },
};
function queueRow(id: string) {
  return { ...app, id, firstName: id, workflowCapabilities: capabilities };
}
function actionRegion(id: string) {
  const link = screen.getByRole("link", { name: `${id} Lovelace` });
  const row = link.closest("tr");
  if (!row) throw new Error("Missing application row");
  return within(row);
}
it("preserves another row's pending mutex through canonical queue updates and uses the latest callbacks", async () => {
  let finishInvite: ((value: { ok: true }) => void) | undefined;
  const firstInvite = vi.fn().mockImplementation(
    () =>
      new Promise((resolve) => {
        finishInvite = resolve;
      }),
  );
  const nextInvite = vi.fn().mockResolvedValue({ ok: true });
  const transition = vi.fn().mockResolvedValue({ ok: true });
  const reload = vi.fn().mockResolvedValue(undefined);
  const renderQueue = (invite: typeof firstInvite, firstStatus: string) => (
    <AdminApplicationQueue
      applications={[{ ...queueRow("a"), status: firstStatus }, queueRow("b")]}
      getApplicationHref={(id) => `/review/${id}`}
      renderActions={(row) => (
        <AdminApplicationActions
          application={row}
          actions={{ invite, transition, reload, addInterviewNote: vi.fn() }}
        />
      )}
    />
  );
  const { rerender } = render(renderQueue(firstInvite, "pending"));
  fireEvent.click(actionRegion("b").getByRole("button", { name: "Send Interview Invite" }));
  await vi.waitFor(() => expect(firstInvite).toHaveBeenCalledTimes(1));
  fireEvent.click(actionRegion("a").getByRole("button", { name: "Approve" }));
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(transition).toHaveBeenCalledWith("a", "approved", undefined);
  rerender(renderQueue(nextInvite, "approved"));
  const approve = actionRegion("b").getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  fireEvent.click(approve);
  expect(transition).toHaveBeenCalledTimes(1);
  expect(nextInvite).not.toHaveBeenCalled();
  await act(async () => {
    finishInvite?.({ ok: true });
  });
  await vi.waitFor(() => expect(approve.disabled).toBe(false));
  fireEvent.click(actionRegion("b").getByRole("button", { name: "Send Interview Invite" }));
  await vi.waitFor(() => expect(nextInvite).toHaveBeenCalledWith("b"));
  expect(firstInvite).toHaveBeenCalledTimes(1);
});
it("preserves an open interview note draft when a sibling row receives canonical data", () => {
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  const actions = { invite: vi.fn(), transition: vi.fn(), reload: vi.fn(), addInterviewNote: vi.fn() };
  const renderQueue = (status: string) => (
    <AdminApplicationQueue
      applications={[{ ...queueRow("a"), status }, queueRow("b")]}
      getApplicationHref={(id) => `/review/${id}`}
      renderActions={(row) => <AdminApplicationActions application={row} actions={actions} />}
    />
  );
  try {
    const { rerender } = render(renderQueue("pending"));
    fireEvent.click(actionRegion("b").getByRole("button", { name: "Add Note" }));
    const note = screen.getByRole("textbox", { name: "Interview note" });
    fireEvent.change(note, { target: { value: "Unsaved interview context" } });
    rerender(renderQueue("approved"));
    expect(screen.getByRole("textbox", { name: "Interview note" })).toBe(note);
    expect(note).toHaveValue("Unsaved interview context");
    expect(note.closest("dialog")).toHaveAttribute("open");
  } finally {
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  }
});
