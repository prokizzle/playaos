import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { ShelterWizardActions } from "../shelter-wizard.types";
import { PendingRequestsConfirmation } from "./pending-requests-confirmation";
import { RvForm } from "./rv-form";
import { TentForm } from "./tent-form";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("../flow-context", () => ({ useOnboardingNavigation: () => ({ refresh }) }));
const ok = async () => ({ success: true as const, data: undefined });
function actions(): ShelterWizardActions {
  return {
    markShelterWizardDone: vi.fn(ok),
    createShelterAndMarkWizardDone: vi.fn(async () => ({ success: true as const, data: { shareUrl: null } })),
    createRvShelterAndMarkWizardDone: vi.fn(async () => ({
      success: true as const,
      data: { shelterId: "rv", shareUrl: null },
    })),
    searchMembers: vi.fn(async () => []),
    searchShelters: vi.fn(async () => []),
    requestJoinShelter: vi.fn(ok),
    requestPayerShelter: vi.fn(async () => ({ success: true as const, data: { existingShelterId: null } })),
    getPendingPayerRequests: vi.fn(async () => []),
    resolvePendingPayerRequests: vi.fn(ok),
  };
}
beforeEach(() => refresh.mockReset().mockResolvedValue(false));
it("shows a pending-request read failure and lets the payer retry before editing", async () => {
  const a = actions();
  vi.mocked(a.getPendingPayerRequests).mockRejectedValueOnce(new Error("Unavailable"));
  render(<RvForm actions={a} onBack={vi.fn()} firstName="Camper" />);
  fireEvent.click(screen.getByRole("button", { name: "I'm paying" }));
  await waitFor(() => expect(screen.getByText(/could not load pending requests/i)).toBeDefined());
  expect(screen.queryByLabelText("Name your home")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "I'm paying" }));
  await waitFor(() => expect(screen.getByLabelText("Name your home")).toBeDefined());
  expect(a.getPendingPayerRequests).toHaveBeenCalledTimes(2);
});
it.each(["tent", "rv"])("does not repeat a saved %s creation when progress cannot refresh", async (kind) => {
  const a = actions();
  render(
    kind === "tent" ? (
      <TentForm actions={a} onBack={vi.fn()} firstName="Camper" />
    ) : (
      <RvForm actions={a} onBack={vi.fn()} firstName="Camper" />
    ),
  );
  if (kind === "rv") fireEvent.click(screen.getByRole("button", { name: "I'm paying" }));
  await waitFor(() => expect(screen.getByLabelText("Name your home")).toBeDefined());
  const input = screen.getByLabelText("Name your home");
  fireEvent.change(input, { target: { value: "Dust Haven" } });
  const form = input.closest("form");
  if (!form) throw new Error("Missing shelter form");
  fireEvent.submit(form);
  await waitFor(() => expect(screen.getByText("Your shelter is saved")).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Continue to Dashboard" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(
    kind === "tent" ? a.createShelterAndMarkWizardDone : a.createRvShelterAndMarkWizardDone,
  ).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole("button", { name: "Continue to Dashboard" })).not.toBeDisabled());
});

it("does not repeat saved request decisions when continuation fails", async () => {
  const resolve = vi.fn(ok);
  const complete = vi.fn().mockRejectedValueOnce(new Error("Refresh unavailable")).mockResolvedValueOnce(undefined);
  render(
    <PendingRequestsConfirmation
      requests={[{ assignmentId: "request", userId: "member", name: "Camper" }]}
      shelterId="rv"
      resolvePendingPayerRequests={resolve}
      onComplete={complete}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Continue" }));
  await waitFor(() => expect(screen.getByText(/progress could not be refreshed/i)).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Confirm & Continue" }));
  await waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
  expect(resolve).toHaveBeenCalledOnce();
});
