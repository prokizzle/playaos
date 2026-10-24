import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StatusTransition } from "./StatusTransition";

const noop = vi.fn();
const showModalDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
beforeEach(() => {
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
});
afterEach(() => {
  for (const [name, descriptor] of [
    ["showModal", showModalDescriptor],
    ["close", closeDescriptor],
  ] as const) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

describe("StatusTransition", () => {
  it("renders a button for each available transition", () => {
    render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved", "rejected"]}
        action={noop}
      />,
    );

    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
  });

  it("calls onTransition on success", async () => {
    const onTransition = vi.fn();
    render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved"]}
        action={vi.fn()}
        onTransition={onTransition}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    // onTransition fires after async action resolves
    await vi.waitFor(() => expect(onTransition).toHaveBeenCalledWith("approved"));
  });

  it("shows confirm for destructive transitions", () => {
    const { container } = render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["rejected"]}
        action={noop}
      />,
    );

    expect(container.querySelector("dialog")).toBeInTheDocument();
  });

  it("does not show confirm for non-destructive transitions", () => {
    const { container } = render(
      <StatusTransition
        applicationId="app-1"
        currentStatus="pending"
        availableTransitions={["approved"]}
        action={noop}
      />,
    );

    expect(container.querySelector("dialog")).toBeNull();
  });
});

it("serializes sibling actions and includes the interviewed transition", async () => {
  let resolve: () => void = () => undefined;
  const action = vi.fn(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  render(
    <StatusTransition
      applicationId="one"
      currentStatus="pending"
      availableTransitions={["approved", "interviewed"]}
      action={action}
    />,
  );
  const approve = screen.getByRole("button", { name: "Approve" });
  const interviewed = screen.getByRole("button", { name: "Mark Interview Complete" });
  fireEvent.click(approve);
  fireEvent.click(interviewed);
  expect(action).toHaveBeenCalledOnce();
  expect(approve).toBeDisabled();
  expect(interviewed).toBeDisabled();
  await act(async () => resolve());
  expect(interviewed).toBeEnabled();
});

it("requires a rejection reason, preserves failed drafts and scopes the submitted payload", async () => {
  const action = vi.fn().mockRejectedValueOnce(new Error("Rejection unavailable")).mockResolvedValue(undefined);
  const onTransition = vi.fn();
  render(
    <StatusTransition
      applicationId="one"
      currentStatus="interviewed"
      availableTransitions={["rejected"]}
      rejectionReasonRequired
      action={action}
      onTransition={onTransition}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
  const reason = screen.getByLabelText("Rejection reason");
  expect(reason).toBeRequired();
  fireEvent.change(reason, { target: { value: "Capacity is unavailable" } });
  fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Rejection unavailable");
  expect(reason).toHaveValue("Capacity is unavailable");
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(onTransition).not.toHaveBeenCalled();
  const payload = action.mock.calls[0]?.[0] as FormData;
  expect(payload.get("reason")).toBe("Capacity is unavailable");
  expect(payload.get("id")).toBe("one");
  expect(payload.get("to")).toBe("rejected");
  expect(payload.get("currentStatus")).toBe("interviewed");
  fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
  await vi.waitFor(() => expect(onTransition).toHaveBeenCalledWith("rejected"));
});

it("cancels a required-reason dialog and restores trigger focus without writing", () => {
  const action = vi.fn();
  render(
    <StatusTransition
      applicationId="one"
      currentStatus="pending"
      availableTransitions={["rejected"]}
      rejectionReasonRequired
      action={action}
    />,
  );
  const reject = screen.getByRole("button", { name: "Reject", exact: true });
  reject.focus();
  fireEvent.click(reject);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(reject).toHaveFocus();
  expect(action).not.toHaveBeenCalled();
});

it("ignores a successful response after the application context changes", async () => {
  let resolve: () => void = () => undefined;
  const action = vi.fn(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  const onTransition = vi.fn();
  const { rerender } = render(
    <StatusTransition
      applicationId="one"
      currentStatus="pending"
      availableTransitions={["approved"]}
      action={action}
      onTransition={onTransition}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  rerender(
    <StatusTransition
      applicationId="two"
      currentStatus="pending"
      availableTransitions={["approved"]}
      action={action}
      onTransition={onTransition}
    />,
  );
  await act(async () => resolve());
  expect(onTransition).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
});

it("keeps the reason dialog open on Escape while its rejection is saving", async () => {
  let resolve: () => void = () => undefined;
  const action = vi.fn(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  render(
    <StatusTransition
      applicationId="one"
      currentStatus="pending"
      availableTransitions={["rejected", "approved"]}
      rejectionReasonRequired
      action={action}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
  fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: "Reason" } });
  fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
  const cancel = new Event("cancel", { cancelable: true });
  screen.getByRole("dialog").dispatchEvent(cancel);
  expect(cancel.defaultPrevented).toBe(true);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await act(async () => resolve());
});

it("restores rejection focus after the async write and host disabled state settle", async () => {
  let resolve: () => void = () => undefined;
  const action = () =>
    new Promise<void>((done) => {
      resolve = done;
    });
  const props = {
    applicationId: "one",
    currentStatus: "pending",
    availableTransitions: ["rejected" as const],
    rejectionReasonRequired: true,
    action,
  };
  const { rerender } = render(<StatusTransition {...props} />);
  const reject = screen.getByRole("button", { name: "Reject", exact: true });
  fireEvent.click(reject);
  fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: "Reason" } });
  fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
  rerender(<StatusTransition {...props} disabled />);
  await act(async () => resolve());
  expect(reject).not.toHaveFocus();
  rerender(<StatusTransition {...props} />);
  expect(reject).toHaveFocus();
});

it("finishes a transition without post-await optimistic warnings", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const onTransition = vi.fn();
  try {
    render(
      <StatusTransition
        applicationId="one"
        currentStatus="pending"
        availableTransitions={["approved"]}
        action={async () => undefined}
        onTransition={onTransition}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await vi.waitFor(() => expect(onTransition).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled());
    expect(errors.mock.calls.flat().map(String).join(" ")).not.toMatch(
      /optimistic state update.*outside|outside.*transition or action/i,
    );
  } finally {
    errors.mockRestore();
  }
});

it("uses an available recovery focus fallback while host reconciliation keeps writes disabled", async () => {
  const action = async () => {
    throw new Error("Refresh required");
  };
  const focusFallback = () => document.getElementById("recovery-focus")?.focus();
  const props = {
    applicationId: "one",
    currentStatus: "pending",
    availableTransitions: ["rejected" as const],
    rejectionReasonRequired: true,
    action,
    focusFallback,
  };
  const { rerender } = render(
    <>
      <button type="button" id="recovery-focus">
        Retry refresh
      </button>
      <StatusTransition {...props} />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Reject", exact: true }));
  fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: "Reason" } });
  fireEvent.click(screen.getByRole("button", { name: "Reject application" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Refresh required");
  rerender(
    <>
      <button type="button" id="recovery-focus">
        Retry refresh
      </button>
      <StatusTransition {...props} disabled />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(screen.getByRole("button", { name: "Retry refresh" })).toHaveFocus();
});
