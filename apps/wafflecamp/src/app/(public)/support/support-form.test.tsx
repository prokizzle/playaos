import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SUPPORT_TOPICS } from "./constants";
import { SupportForm, type SupportFormActions } from "./support-form";

type SubmitSupportRequest = SupportFormActions["submitSupportRequest"];

function renderSupportForm(actions: Partial<SupportFormActions> = {}) {
  return render(
    <SupportForm
      actions={{
        submitSupportRequest: vi.fn<SubmitSupportRequest>(async () => ({ success: true, data: undefined })),
        ...actions,
      }}
    />,
  );
}

function fillRequiredFields() {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada Lovelace" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@example.com" } });
  fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Other" } });
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: "I need help with the mobile app." },
  });
}

describe("SupportForm", () => {
  it("renders topic options from the shared support topic list", { timeout: 15_000 }, () => {
    renderSupportForm();

    for (const topic of SUPPORT_TOPICS) {
      expect(screen.getByRole("option", { name: topic })).toBeInTheDocument();
    }
  });

  it("submits form data through the provided action and shows success", async () => {
    const submitSupportRequest = vi.fn(async () => ({ success: true as const, data: undefined }));
    renderSupportForm({ submitSupportRequest });

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: "Send Support Request" }));

    await waitFor(() => expect(submitSupportRequest).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your support request was sent");
  });

  it("shows server-action validation errors", async () => {
    renderSupportForm({
      submitSupportRequest: vi.fn<SubmitSupportRequest>(async () => ({
        success: false as const,
        error: "Message must be at least 10 characters.",
        code: "VALIDATION",
      })),
    });

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: "Send Support Request" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Message must be at least 10 characters.");
  });

  it("keeps visible text while submit is pending", async () => {
    let resolveAction: ((value: { success: true; data: undefined }) => void) | undefined;
    renderSupportForm({
      submitSupportRequest: vi.fn<SubmitSupportRequest>(
        () =>
          new Promise((resolve) => {
            resolveAction = resolve;
          }),
      ),
    });

    fillRequiredFields();
    fireEvent.click(screen.getByRole("button", { name: "Send Support Request" }));

    expect(await screen.findByRole("button", { name: "Sending..." })).toBeDisabled();
    resolveAction?.({ success: true, data: undefined });
    expect(await screen.findByRole("alert")).toHaveTextContent("Your support request was sent");
  });
});
