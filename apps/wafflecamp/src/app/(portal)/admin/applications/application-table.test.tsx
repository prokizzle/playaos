import type { ReactNode } from "react";

import { type AdminRecordActionResult, useAdminRecordAction } from "@playaos/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createPortal } from "react-dom";
import { beforeEach, expect, it, vi } from "vitest";

import type { AdminApplicationRow } from "@/lib/playaos/domains/applications";

const { load, refresh, actionProps } = vi.hoisted(() => ({ load: vi.fn(), refresh: vi.fn(), actionProps: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./application-queue-actions", () => ({ loadApplicationQueue: load }));
vi.mock("@playaos/ui-kit/admin", () => ({
  AdminApplicationQueue: ({
    applications,
    renderActions,
  }: {
    applications: { id: string; firstName: string }[];
    renderActions: (app: unknown) => ReactNode;
  }) => (
    <div>
      {applications.map((app) => (
        <div key={app.id}>
          {app.firstName}
          {renderActions(app)}
        </div>
      ))}
    </div>
  ),
  AdminApplicationActions: (props: RowActions) => {
    actionProps(props);
    const state = useAdminRecordAction({ ownerKey: props.application.id, reload: props.actions.reload });
    return (
      <div data-admin-application-id={props.application.id}>
        <button type="button">Row actions</button>
        <button
          type="button"
          disabled={state.busy || state.needsReload}
          onClick={() => void state.execute(() => props.actions.invite(props.application.id))}
        >
          Invite {props.application.id}
        </button>
        <button
          type="button"
          disabled={state.busy || state.needsReload}
          onClick={() => void state.execute(() => props.actions.transition(props.application.id, "approved"))}
        >
          Approve {props.application.id}
        </button>
        {state.needsReload && (
          <button type="button" disabled={state.busy} onClick={() => void state.retryRead()}>
            Retry {props.application.id}
          </button>
        )}
        {state.error && <p role="alert">{state.error}</p>}
        {createPortal(
          <div data-admin-application-id={props.application.id}>
            <dialog open aria-label={`Rejection dialog ${props.application.id}`}>
              <textarea aria-label={`Rejection reason ${props.application.id}`} />
            </dialog>
          </div>,
          document.body,
        )}
      </div>
    );
  },
}));

import { ApplicationTable } from "./application-table";

const app: AdminApplicationRow = {
  id: "app",
  status: "pending",
  why_join: null,
  burning_man_before: false,
  assigned_interviewer_id: "interviewer",
  interviewer_notes: [],
  created_at: "2026-01-01T00:00:00Z",
  profile: { id: "self", name: "Ada Lovelace", email: "ada@example.test", phone: null },
  referred_by: null,
};
const actions = {
  sendInterviewInvite: vi.fn(),
  approveApplication: vi.fn(),
  rejectApplication: vi.fn(),
  addInterviewNote: vi.fn(),
};
interface RowActions {
  application: { id: string; workflowCapabilities?: unknown };
  actions: {
    invite: (id: string) => Promise<AdminRecordActionResult>;
    transition: (id: string, to: string, reason?: string) => Promise<AdminRecordActionResult>;
    reload: () => Promise<void>;
  };
}
function props() {
  return actionProps.mock.calls.at(-1)?.[0] as RowActions;
}
beforeEach(() => {
  vi.clearAllMocks();
  load.mockReset().mockResolvedValue({ success: true, data: [app] });
});
it("keeps missing API capabilities read-only instead of deriving policy from status", () => {
  render(<ApplicationTable applications={[app]} actions={actions} />);
  expect(props().application.workflowCapabilities).toBeUndefined();
  expect(screen.getByText("Ada Lovelace")).toBeTruthy();
});
it("translates host action results without leaking app Result into public action props", async () => {
  actions.sendInterviewInvite.mockResolvedValue({ success: false, error: "Capacity changed", code: "CONFLICT" });
  actions.rejectApplication.mockResolvedValue({ success: true, data: undefined });
  render(<ApplicationTable applications={[app]} actions={actions} />);
  expect(await props().actions.invite("app")).toEqual({ ok: false, error: "Capacity changed" });
  expect(await props().actions.transition("app", "rejected", "Not this year")).toEqual({ ok: true });
  expect(actions.rejectApplication).toHaveBeenCalledWith("app", "Not this year");
});
it("performs a real canonical filtered read before refreshing the route", async () => {
  const filters = { status: "pending", search: "ada", virginBurner: true, hasReferral: false };
  render(<ApplicationTable applications={[app]} actions={actions} filters={filters} />);
  await act(() => props().actions.reload());
  expect(load).toHaveBeenCalledWith(filters);
  expect(load.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]);
});
it("leaves canonical reload failures visible to the shared retry-only controller", async () => {
  load.mockResolvedValue({ success: false, error: "Reload unavailable", code: "UNKNOWN" });
  render(<ApplicationTable applications={[app]} actions={actions} />);
  await expect(props().actions.reload()).rejects.toThrow("Reload unavailable");
  expect(refresh).not.toHaveBeenCalled();
});
it("restores stable queue focus when the updated row leaves the filtered group", async () => {
  load.mockResolvedValue({ success: true, data: [] });
  render(<ApplicationTable applications={[app]} actions={actions} filters={{ status: "pending" }} />);
  const trigger = screen.getByRole("button", { name: "Row actions" });
  trigger.focus();
  await act(() => props().actions.reload());
  await waitFor(() => expect(screen.queryByRole("button", { name: "Row actions" })).toBeNull());
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Applications");
});

it("keeps a row retry-only when another row supersedes its canonical reload", async () => {
  const second = {
    ...app,
    id: "second",
    profile: { id: "other", name: "Grace Hopper", email: "grace@example.test", phone: null },
  };
  let finishFirst: ((value: { success: true; data: AdminApplicationRow[] }) => void) | undefined;
  let finishSecond: ((value: { success: false; error: string; code: string }) => void) | undefined;
  load
    .mockReset()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSecond = resolve;
        }),
    );
  actions.sendInterviewInvite.mockResolvedValue({ success: true, data: undefined });
  render(<ApplicationTable applications={[app, second]} actions={actions} />);
  fireEvent.click(screen.getByRole("button", { name: "Invite app" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Invite second" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await act(async () => {
    finishFirst?.({ success: true, data: [app, second] });
  });
  await waitFor(() => expect(screen.getByText(/list changed during refresh/)).toBeTruthy());
  const approve = screen.getByRole("button", { name: "Approve app" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  fireEvent.click(approve);
  fireEvent.click(screen.getByRole("button", { name: "Invite app" }));
  expect(actions.approveApplication).not.toHaveBeenCalled();
  expect(actions.sendInterviewInvite).toHaveBeenCalledTimes(2);
  expect((screen.getByRole("button", { name: "Retry app" }) as HTMLButtonElement).disabled).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
  await act(async () => {
    finishSecond?.({ success: false, error: "Offline", code: "UNKNOWN" });
  });
  expect(approve.disabled).toBe(true);
  expect(actions.sendInterviewInvite).toHaveBeenCalledTimes(2);
});

it("restores queue focus when a focused portaled rejection dialog leaves with its row", async () => {
  load.mockResolvedValue({ success: true, data: [] });
  render(<ApplicationTable applications={[app]} actions={actions} filters={{ status: "pending" }} />);
  const reason = screen.getByRole("textbox", { name: "Rejection reason app" });
  const dialog = reason.closest("dialog");
  expect(dialog?.parentElement?.parentElement).toBe(document.body);
  reason.focus();
  expect(document.activeElement).toBe(reason);
  await act(() => props().actions.reload());
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Rejection reason app" })).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Applications" }));
});

it("preserves a pending record across filter changes and retries only with the current filters", async () => {
  let acknowledge: ((value: { success: true; data: undefined }) => void) | undefined;
  actions.sendInterviewInvite.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
  );
  const initial = { status: "pending", search: "ada" };
  const current = { status: "pending", search: "lovelace", hasReferral: false };
  const { rerender } = render(<ApplicationTable applications={[app]} actions={actions} filters={initial} />);
  fireEvent.click(screen.getByRole("button", { name: "Invite app" }));
  await waitFor(() => expect(actions.sendInterviewInvite).toHaveBeenCalledTimes(1));
  rerender(<ApplicationTable applications={[app]} actions={actions} filters={current} />);
  const invite = screen.getByRole("button", { name: "Invite app" }) as HTMLButtonElement;
  expect(invite.disabled).toBe(true);
  fireEvent.click(invite);
  expect(actions.sendInterviewInvite).toHaveBeenCalledTimes(1);
  await act(async () => {
    acknowledge?.({ success: true, data: undefined });
  });
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Application filters changed"));
  expect(load).not.toHaveBeenCalled();
  expect(invite.disabled).toBe(true);
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry app" }));
  await waitFor(() => expect(load).toHaveBeenCalledWith(current));
  await waitFor(() => expect(invite.disabled).toBe(false));
  expect(load).toHaveBeenCalledTimes(1);
  expect(actions.sendInterviewInvite).toHaveBeenCalledTimes(1);
});
