import type { MemberShiftSignupState } from "@playaos/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberShiftSignup } from "./member-shift-signup";

function state(patch: Partial<MemberShiftSignupState> = {}): MemberShiftSignupState {
  return {
    shiftId: "shift-a",
    signup: null,
    availability: { canSignup: true, canCancel: false, isFull: false, canWaitlist: false },
    ...patch,
  };
}
function owned(id = "signup-a", status = "signed_up"): MemberShiftSignupState {
  return state({ signup: { id, status }, availability: { ...state().availability, canCancel: true } });
}
function actions() {
  return {
    signup: vi.fn().mockResolvedValue({ signupId: "signup-a", waitlisted: false }),
    cancel: vi.fn().mockResolvedValue(undefined),
  };
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

it("uses supplied capacity flags and never enables waitlisting without canSignup", async () => {
  const mutation = actions();
  const loadState = vi.fn().mockResolvedValue(owned("signup-a", "waitlisted"));
  const full = state({ availability: { ...state().availability, isFull: true } });
  const { rerender } = render(
    <MemberShiftSignup state={full} subjectKey="member" actions={mutation} loadState={loadState} />,
  );
  expect(screen.getByRole("button", { name: "Shift Full" })).toBeDisabled();
  rerender(
    <MemberShiftSignup
      state={state({
        availability: {
          ...full.availability,
          canSignup: false,
          canWaitlist: true,
          reason: "Attendance confirmation required",
        },
      })}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
    />,
  );
  const unavailable = screen.getByRole("button", { name: "Signup unavailable" });
  expect(unavailable).toBeDisabled();
  expect(unavailable).toHaveAccessibleDescription("Attendance confirmation required");
  fireEvent.click(unavailable);
  expect(mutation.signup).not.toHaveBeenCalled();
  rerender(
    <MemberShiftSignup
      state={state({ availability: { ...full.availability, canWaitlist: true } })}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Join Waitlist" }));
  await waitFor(() => expect(screen.getByText("Waitlisted")).toBeDefined());
  expect(mutation.signup).toHaveBeenCalledWith("shift-a");
});

it("renders owned status and respects the supplied cancellation permission", async () => {
  const mutation = actions();
  const loadState = vi.fn().mockResolvedValue(state());
  const blocked = owned();
  blocked.availability.canCancel = false;
  blocked.availability.reason = "Cancellation window closed";
  const { rerender } = render(
    <MemberShiftSignup state={blocked} subjectKey="member" actions={mutation} loadState={loadState} />,
  );
  expect(screen.getByText("Signed up")).toBeDefined();
  expect(screen.getByRole("button", { name: "Cancel signup" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Sign Up" })).toBeNull();
  rerender(<MemberShiftSignup state={owned()} subjectKey="member" actions={mutation} loadState={loadState} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel signup" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled());
  expect(mutation.cancel).toHaveBeenCalledWith("signup-a");
  expect(mutation.signup).not.toHaveBeenCalled();
});

it("keeps a waitlist acknowledgement distinct from canonical signup status", async () => {
  const mutation = actions();
  mutation.signup.mockResolvedValue({ signupId: "signup-a", waitlisted: true });
  const read = deferred<MemberShiftSignupState>();
  render(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={() => read.promise} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Waitlist request received"));
  expect(screen.queryByText("Waitlisted")).toBeNull();
  // Promotion between acknowledgement and read is authoritative, not the receipt's old status.
  await act(async () => read.resolve(owned()));
  expect(screen.getByText("Signed up")).toBeDefined();
  expect(screen.queryByText("Waitlisted")).toBeNull();
});

it("serializes pending writes and still reconciles after a same-owner host snapshot", async () => {
  const write = deferred<{ signupId: string; waitlisted: boolean }>();
  const mutation = { ...actions(), signup: vi.fn(() => write.promise) };
  const oldRead = vi.fn();
  const freshRead = vi.fn().mockResolvedValue(owned());
  const { rerender } = render(
    <MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={oldRead} />,
  );
  const signup = screen.getByRole("button", { name: "Sign Up" });
  fireEvent.click(signup);
  fireEvent.click(signup);
  expect(mutation.signup).toHaveBeenCalledOnce();
  rerender(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={freshRead} />);
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await act(async () => write.resolve({ signupId: "signup-a", waitlisted: false }));
  await waitFor(() => expect(screen.getByText("Signed up")).toBeDefined());
  expect(freshRead).toHaveBeenCalledOnce();
  expect(oldRead).not.toHaveBeenCalled();
  expect(mutation.signup).toHaveBeenCalledOnce();
});

it("retains failed-write reconciliation across same-owner snapshots and clears it on identity change", async () => {
  const write = deferred<{ signupId: string; waitlisted: boolean }>();
  const mutation = { ...actions(), signup: vi.fn(() => write.promise) };
  const loadState = vi.fn().mockRejectedValue(new Error("Offline"));
  const onError = vi.fn();
  const { rerender } = render(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onError={onError}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  rerender(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onError={onError}
    />,
  );
  const rejection = new Error("Member is not eligible");
  await act(async () => write.reject(rejection));
  expect(screen.getByRole("alert")).toHaveTextContent("Member is not eligible");
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry loading signup status" })).toBeEnabled();
  expect(loadState).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(rejection);
  rerender(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Member is not eligible");
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(loadState).toHaveBeenCalledOnce());
  await screen.findByText(
    "The current signup status could not be loaded. Retry loading status before making another request.",
  );
  rerender(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />);
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry loading signup status" })).toBeEnabled();
  expect(mutation.signup).toHaveBeenCalledOnce();
  rerender(<MemberShiftSignup state={state()} subjectKey="another-member" actions={mutation} loadState={loadState} />);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("retries a failed canonical read without repeating the successful signup", async () => {
  const mutation = actions();
  const loadState = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(owned());
  const onRefresh = vi.fn();
  render(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("request was saved"));
  expect(screen.getByRole("status")).toHaveTextContent("Signup request received");
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  expect(onRefresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(screen.getByText("Signed up")).toBeDefined());
  expect(mutation.signup).toHaveBeenCalledOnce();
  expect(loadState).toHaveBeenCalledTimes(2);
  expect(onRefresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("rejects a canonical read for a different shift without exposing cancellation for its signup", async () => {
  const mutation = actions();
  const loadState = vi.fn().mockResolvedValue({ ...owned("other-signup"), shiftId: "shift-b" });
  const onError = vi.fn();
  render(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onError={onError}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("current signup status could not be loaded"));
  expect(screen.queryByText("Signed up")).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel signup" })).toBeNull();
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  expect(onError).toHaveBeenCalledWith(
    expect.objectContaining({ message: "Signup status belongs to a different shift." }),
  );
});

it("ignores old acknowledgements after switching subjects, even if the original subject returns", async () => {
  const write = deferred<{ signupId: string; waitlisted: boolean }>();
  const mutation = { ...actions(), signup: vi.fn(() => write.promise) };
  const loadState = vi.fn();
  const onRefresh = vi.fn();
  const initial = state();
  const { rerender } = render(
    <MemberShiftSignup
      state={initial}
      subjectKey="first"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  rerender(
    <MemberShiftSignup
      state={state()}
      subjectKey="second"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  rerender(
    <MemberShiftSignup
      state={initial}
      subjectKey="first"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  await act(async () => write.resolve({ signupId: "signup-a", waitlisted: false }));
  expect(loadState).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled();
});

it("ignores a pending read after the shift changes", async () => {
  const read = deferred<MemberShiftSignupState>();
  const mutation = actions();
  const loadState = vi.fn(() => read.promise);
  const onRefresh = vi.fn();
  const { rerender } = render(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(loadState).toHaveBeenCalledOnce());
  rerender(
    <MemberShiftSignup
      state={state({ shiftId: "shift-b" })}
      subjectKey="member"
      actions={mutation}
      loadState={loadState}
      onRefresh={onRefresh}
    />,
  );
  await act(async () => read.resolve(owned()));
  expect(screen.queryByText("Signed up")).toBeNull();
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled();
  expect(onRefresh).not.toHaveBeenCalled();
});

it("keeps a read-only receipt when a host snapshot interrupts reconciliation and ignores the obsolete read", async () => {
  const pendingRead = deferred<MemberShiftSignupState>();
  const mutation = actions();
  const staleRead = vi.fn(() => pendingRead.promise);
  const freshRead = vi.fn().mockResolvedValue(owned());
  const onRefresh = vi.fn();
  const { rerender } = render(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={staleRead}
      onRefresh={onRefresh}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(staleRead).toHaveBeenCalledOnce());
  rerender(
    <MemberShiftSignup
      state={state()}
      subjectKey="member"
      actions={mutation}
      loadState={freshRead}
      onRefresh={onRefresh}
    />,
  );
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Retry loading signup status" })).toBeEnabled();
  await act(async () => pendingRead.resolve(owned()));
  expect(screen.queryByText("Signed up")).toBeNull();
  expect(onRefresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(screen.getByText("Signed up")).toBeDefined());
  expect(mutation.signup).toHaveBeenCalledOnce();
  expect(freshRead).toHaveBeenCalledOnce();
});

it("clears read errors when a canonical host snapshot settles signup or cancellation", async () => {
  const mutation = actions();
  const loadState = vi.fn().mockRejectedValue(new Error("Offline"));
  const { rerender } = render(
    <MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeDefined());
  rerender(<MemberShiftSignup state={owned()} subjectKey="member" actions={mutation} loadState={loadState} />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry loading signup status" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel signup" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeDefined());
  expect(screen.getByRole("status")).toHaveTextContent("Cancellation received");
  rerender(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled();
  expect(mutation.cancel).toHaveBeenCalledOnce();
});

it("reconciles ambiguous signup failures through read-only retries without claiming a saved request", async () => {
  const mutation = { ...actions(), signup: vi.fn().mockRejectedValue(new Error("Connection closed")) };
  const loadState = vi.fn().mockRejectedValueOnce(new Error("Still offline")).mockResolvedValue(owned());
  render(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Connection closed"));
  expect(screen.getByRole("button", { name: "Sign Up" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("current signup status could not be loaded"),
  );
  expect(screen.queryByText(/request was saved|request received/i)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Connection closed");
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  expect(mutation.signup).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Cancel signup" })).toBeEnabled());
  expect(screen.getByText("Signed up", { exact: true })).toBeVisible();
  expect(mutation.signup).toHaveBeenCalledOnce();
  expect(loadState).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("alert")).toHaveTextContent("Connection closed");
});

it("refreshes a stale cancellation rejection before enabling another write", async () => {
  const mutation = { ...actions(), cancel: vi.fn().mockRejectedValue(new Error("Signup not found")) };
  const loadState = vi.fn().mockResolvedValue(state());
  render(<MemberShiftSignup state={owned()} subjectKey="member" actions={mutation} loadState={loadState} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel signup" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Signup not found"));
  expect(screen.getByRole("button", { name: "Cancel signup" })).toBeDisabled();
  expect(loadState).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Sign Up" })).toBeEnabled());
  expect(mutation.cancel).toHaveBeenCalledOnce();
  expect(mutation.signup).not.toHaveBeenCalled();
  expect(screen.queryByText("Cancellation received.")).toBeNull();
});

it("keeps rejected signup disabled when reconciliation returns canonical ineligibility", async () => {
  const mutation = { ...actions(), signup: vi.fn().mockRejectedValue(new Error("Member is not eligible")) };
  const loadState = vi
    .fn()
    .mockResolvedValue(
      state({ availability: { ...state().availability, canSignup: false, reason: "Signup eligibility changed" } }),
    );
  render(<MemberShiftSignup state={state()} subjectKey="member" actions={mutation} loadState={loadState} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Member is not eligible"));
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Signup unavailable" })).toBeDisabled());
  expect(screen.getByText("Signup eligibility changed")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Retry loading signup status" })).toBeNull();
  expect(mutation.signup).toHaveBeenCalledOnce();
});
