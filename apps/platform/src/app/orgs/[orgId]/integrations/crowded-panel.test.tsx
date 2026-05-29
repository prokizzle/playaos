import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CrowdedPanel } from "./crowded-panel";

function makeActions() {
  return {
    connectExisting: vi.fn().mockResolvedValue({ success: true }),
    submitBankingApplication: vi
      .fn()
      .mockResolvedValue({ success: true, data: { crowdedOrgId: "co1", crowdedChapterId: "cc1" } }),
  };
}

describe("CrowdedPanel", () => {
  it("shows the current crowded status", () => {
    render(
      <CrowdedPanel
        actions={makeActions()}
        initial={{
          crowdedOrgId: "co1",
          crowdedChapterId: "cc1",
          financialProvider: "crowded",
          crowdedStatus: "active",
        }}
      />,
    );
    expect(screen.getByText(/active/i)).toBeInTheDocument();
  });

  it("calls connectExisting with the entered ids", async () => {
    const actions = makeActions();
    render(
      <CrowdedPanel
        actions={actions}
        initial={{ crowdedOrgId: null, crowdedChapterId: null, financialProvider: null, crowdedStatus: null }}
      />,
    );
    fireEvent.change(screen.getByLabelText(/crowded organization id/i), { target: { value: "co1" } });
    fireEvent.change(screen.getByLabelText(/crowded chapter id/i), { target: { value: "cc1" } });
    fireEvent.click(screen.getByRole("button", { name: /connect existing/i }));
    await waitFor(() =>
      expect(actions.connectExisting).toHaveBeenCalledWith({ crowdedOrgId: "co1", crowdedChapterId: "cc1" }),
    );
  });

  const REQUIRED_LABELS = [
    "Legal name",
    "EIN",
    "Address line 1",
    "City",
    "State",
    "ZIP",
    "Officer first name",
    "Officer last name",
    "Officer email",
    "Officer phone",
    "Officer date of birth",
    "Officer address line 1",
    "Officer city",
    "Officer state",
    "Officer ZIP",
  ];

  it("keeps the banking submit disabled until every required field is filled", () => {
    render(
      <CrowdedPanel
        actions={makeActions()}
        initial={{ crowdedOrgId: null, crowdedChapterId: null, financialProvider: null, crowdedStatus: null }}
      />,
    );
    const submit = screen.getByRole("button", { name: /submit banking application/i });
    expect(submit).toBeDisabled();

    // Filling only legal name + EIN (the old gate) must NOT enable submit.
    fireEvent.change(screen.getByLabelText("Legal name"), { target: { value: "Acme Camp" } });
    fireEvent.change(screen.getByLabelText("EIN"), { target: { value: "12-3456789" } });
    expect(submit).toBeDisabled();
  });

  it("submits the banking application once all required fields are filled", async () => {
    const actions = makeActions();
    render(
      <CrowdedPanel
        actions={actions}
        initial={{ crowdedOrgId: null, crowdedChapterId: null, financialProvider: null, crowdedStatus: null }}
      />,
    );
    for (const label of REQUIRED_LABELS) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: "x" } });
    }
    const submit = screen.getByRole("button", { name: /submit banking application/i });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(actions.submitBankingApplication).toHaveBeenCalledTimes(1));
  });
});
