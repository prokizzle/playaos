import { useAdminRecordAction } from "@playaos/ui";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AdminApplicationActions } from "./admin-application-actions";

const application = {
  id: "a",
  status: "pending",
  workflowCapabilities: {
    transitions: [
      { to: "approved" as const, enabled: true },
      { to: "rejected" as const, enabled: false },
    ],
    invite: { enabled: true },
    interviewNote: { enabled: true },
    annotations: { notes: true, tags: true, scores: true },
  },
};
const actions = () => ({
  invite: vi.fn().mockResolvedValue({ ok: true }),
  transition: vi.fn().mockResolvedValue({ ok: true }),
  addInterviewNote: vi.fn().mockResolvedValue({ ok: true }),
  reload: vi.fn().mockResolvedValue(undefined),
});
it("renders only server-allowed actions and keeps older API responses read-only", () => {
  const a = actions();
  const { rerender } = render(<AdminApplicationActions application={application} actions={a} detailsHref="/detail" />);
  expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  rerender(<AdminApplicationActions application={{ id: "a", status: "pending" }} actions={a} detailsHref="/detail" />);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getByText(/Actions unavailable/)).toBeTruthy();
  expect(a.transition).not.toHaveBeenCalled();
});
it("keeps acknowledged writes locked until a failed refresh is retried without another write", async () => {
  const a = actions();
  a.reload.mockRejectedValueOnce(new Error("Offline"));
  render(<AdminApplicationActions application={application} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: "Send Interview Invite" }));
  await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Changes saved"));
  expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
  await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(2));
  expect(a.invite).toHaveBeenCalledTimes(1);
});

it("locks sibling writes throughout a deferred invite and its canonical reload", async () => {
  let acknowledgeInvite: ((value: { ok: true }) => void) | undefined;
  let finishRead: (() => void) | undefined;
  const a = actions();
  a.invite.mockImplementation(
    () =>
      new Promise((resolve) => {
        acknowledgeInvite = resolve;
      }),
  );
  a.reload.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishRead = resolve;
      }),
  );
  render(<AdminApplicationActions application={application} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: "Send Interview Invite" }));
  await vi.waitFor(() => expect(a.invite).toHaveBeenCalledTimes(1));
  const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Add Note" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(approve);
  expect(a.transition).not.toHaveBeenCalled();
  expect(a.reload).not.toHaveBeenCalled();
  await act(async () => {
    acknowledgeInvite?.({ ok: true });
  });
  await vi.waitFor(() => expect(a.reload).toHaveBeenCalledTimes(1));
  expect(approve.disabled).toBe(true);
  fireEvent.click(approve);
  expect(a.transition).not.toHaveBeenCalled();
  await act(async () => {
    finishRead?.();
  });
  await vi.waitFor(() => expect(approve.disabled).toBe(false));
  expect(a.invite).toHaveBeenCalledTimes(1);
  expect(a.transition).not.toHaveBeenCalled();
});

it("portals rejection dialogs outside the dropdown visibility subtree", () => {
  const allowed = {
    ...application,
    workflowCapabilities: {
      ...application.workflowCapabilities,
      transitions: [{ to: "rejected" as const, enabled: true }],
    },
  };
  const { container } = render(<AdminApplicationActions application={allowed} actions={actions()} />);
  const dialog = screen.getByText("Reject this application?").closest("dialog");
  expect(dialog).toBeTruthy();
  expect(dialog?.parentElement?.parentElement).toBe(document.body);
  expect(dialog?.closest("[data-admin-application-id]")?.getAttribute("data-admin-application-id")).toBe(
    application.id,
  );
  expect(container.querySelector(".dropdown dialog")).toBeNull();
});

it("allows touch cancellation after a rejected write and reconciles through read-only retry", async () => {
  const restoreDialogs = installDialogStubs();
  try {
    const a = actions();
    a.transition.mockResolvedValue({ ok: false, error: "Rejection is no longer allowed" });
    const allowed = {
      ...application,
      workflowCapabilities: {
        ...application.workflowCapabilities,
        transitions: [{ to: "rejected" as const, enabled: true }],
      },
    };
    render(<AdminApplicationActions application={allowed} actions={a} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
    fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: "Retained reason" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
    await vi.waitFor(() => expect(a.transition).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Reject application" })).toBeDisabled());
    const cancel = screen.getByRole("button", { name: "Cancel", exact: true }) as HTMLButtonElement;
    await vi.waitFor(() => expect(cancel.disabled).toBe(false));
    expect(cancel.closest("fieldset")).toBeNull();
    expect((screen.getByLabelText("Rejection reason") as HTMLTextAreaElement).value).toBe("Retained reason");
    fireEvent.click(cancel);
    expect(screen.getByRole("alert").textContent).toContain("Rejection is no longer allowed");
    fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
    await vi.waitFor(() => expect(a.reload).toHaveBeenCalledOnce());
    expect(a.transition).toHaveBeenCalledOnce();
  } finally {
    restoreDialogs();
  }
});

function installDialogStubs() {
  const previous = ["showModal", "close"].map(
    (name) => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)] as const,
  );
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
  return () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
  };
}

it("focuses read-only retry when a saved note cannot refresh", async () => {
  const restoreDialogs = installDialogStubs();
  try {
    const a = actions();
    a.reload.mockRejectedValue(new Error("Offline"));
    render(<AdminApplicationActions application={application} actions={a} />);
    fireEvent.click(screen.getByRole("button", { name: "Add Note", exact: true }));
    fireEvent.change(screen.getByLabelText("Interview note"), { target: { value: "Saved note" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Note", exact: true }));
    await vi.waitFor(() => expect(a.reload).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Retry refresh" })));
    expect((screen.getByRole("button", { name: "Add Note", exact: true }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("Changes saved, but refresh failed");
  } finally {
    restoreDialogs();
  }
});

it("shares one injected coordinator with adjacent record controls through canonical refresh", async () => {
  let complete: ((value: { ok: true }) => void) | undefined;
  const adjacent = vi.fn().mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const callbacks = actions();
  function Record() {
    const controller = useAdminRecordAction({ ownerKey: application.id, reload: callbacks.reload });
    return (
      <>
        <button
          type="button"
          disabled={controller.busy || controller.needsReload}
          onClick={() => void controller.execute(adjacent)}
        >
          Save annotation
        </button>
        <AdminApplicationActions application={application} actions={callbacks} controller={controller} />
      </>
    );
  }
  render(<Record />);
  fireEvent.click(screen.getByRole("button", { name: "Save annotation" }));
  await vi.waitFor(() => expect(adjacent).toHaveBeenCalledOnce());
  expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(callbacks.transition).not.toHaveBeenCalled();
  await act(async () => {
    complete?.({ ok: true });
  });
  await vi.waitFor(() => expect(callbacks.reload).toHaveBeenCalledOnce());
  await vi.waitFor(() =>
    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(false),
  );
});
