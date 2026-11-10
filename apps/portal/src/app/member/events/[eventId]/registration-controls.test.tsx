// @vitest-environment jsdom

import type { MemberChecklistItem } from "@playa-os/portal-data/members/event-checklist";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PreparationChecklist } from "./preparation-checklist";
import { RegistrationControls } from "./registration-controls";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

function deferred<T>() {
  const { promise, resolve } = Promise.withResolvers<T>();
  return { promise, resolve };
}

describe("RegistrationControls", () => {
  it("disables the button while saving so a double click sends one request, then announces the result", async () => {
    const pending = deferred<{ success: true; data: { status: "confirmed"; changed: boolean } }>();
    const register = vi.fn(() => pending.promise);
    render(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus={null}
        outcome="confirm"
        actions={{ register, cancel: vi.fn() }}
      />,
    );

    const button = screen.getByRole("button", { name: "Register" });
    fireEvent.click(button);
    await waitFor(() => expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole("button"));
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith(EVENT_ID);

    await act(async () => pending.resolve({ success: true, data: { status: "confirmed", changed: true } }));

    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe("Saved. Your status: Registered.");
  });

  it("reports a duplicate submission as already registered", async () => {
    const register = vi.fn().mockResolvedValue({ success: true, data: { status: "confirmed", changed: false } });
    render(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus="cancelled"
        outcome="confirm"
        actions={{ register, cancel: vi.fn() }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Register again" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("You are already registered."));
  });

  it("announces a server error in an alert", async () => {
    const register = vi
      .fn()
      .mockResolvedValue({ success: false, error: "Registration has closed.", code: "VALIDATION" });
    render(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus={null}
        outcome="waitlist"
        actions={{ register, cancel: vi.fn() }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Registration has closed.");
  });

  it("offers cancel to an active registration and no self re-register after a decline", () => {
    const { rerender } = render(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus="waitlisted"
        outcome="waitlist"
        actions={{ register: vi.fn(), cancel: vi.fn() }}
      />,
    );
    expect(screen.getByRole("button", { name: "Cancel registration" })).toBeTruthy();

    rerender(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus="declined"
        outcome="confirm"
        actions={{ register: vi.fn(), cancel: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/organizer declined/)).toBeTruthy();
  });

  it("shows no register button for an invite-only event", () => {
    render(
      <RegistrationControls
        eventId={EVENT_ID}
        participationStatus={null}
        outcome="invite_only"
        actions={{ register: vi.fn(), cancel: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/invite-only/)).toBeTruthy();
  });
});

describe("PreparationChecklist", () => {
  const item: MemberChecklistItem = {
    id: "r-1",
    title: "Read the safety briefing",
    description: null,
    required: true,
    completionMode: "self_attest",
    templateVersion: 3,
    completed: false,
    completedAt: null,
    selfCompletable: true,
  };

  it("acknowledges an item at the version shown, once, and announces it", async () => {
    const pending = deferred<{ success: true; data: undefined }>();
    const complete = vi.fn(() => pending.promise);
    render(
      <PreparationChecklist
        items={[item]}
        notice="This is a preparation checklist. It is not a legal waiver and does not sign anything."
        readOnly={false}
        completedLabels={{}}
        actions={{ complete }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "I have read or done this" }));
    await waitFor(() => expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole("button"));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith("r-1", 3);

    await act(async () => pending.resolve({ success: true, data: undefined }));
    expect(screen.getByRole("status").textContent).toBe("Saved: Read the safety briefing.");
    expect(screen.getByText(/not a legal waiver/)).toBeTruthy();
  });

  it("does not offer self-completion for an organizer-confirmed item", () => {
    render(
      <PreparationChecklist
        items={[{ ...item, completionMode: "admin_confirm", selfCompletable: false }]}
        notice="notice"
        readOnly={false}
        completedLabels={{}}
        actions={{ complete: vi.fn() }}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("An organizer confirms this item.")).toBeTruthy();
  });
});
