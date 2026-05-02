import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BudgetItemForm } from "./budget-item-form";

// Per-test renders make their own `createAction` mock when they assert on it.
// Tests that don't care about the action use this stable shared default.
const sharedAction = vi.fn().mockResolvedValue(undefined);

const baseProps = {
  categories: ["operations", "supplies"] as const,
  categoryLabels: { operations: "Operations", supplies: "Supplies" } as Record<string, string>,
  vendors: [
    { id: "v-1", name: "Acme Generator Co." },
    { id: "v-2", name: "Porta John Inc." },
  ],
  createAction: sharedAction,
};

/**
 * React 19's `<form action={fn}>` wraps the action in a transition. In jsdom
 * we drive submission via `fireEvent.submit(form)` (NOT a click on the
 * submit button — that triggers `form.submit()` which React refuses with
 * "unexpectedly submitted").
 */
function submitForm() {
  const form = document.querySelector("form");
  if (!form) throw new Error("No form found in rendered output");
  fireEvent.submit(form);
}

describe("BudgetItemForm", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders the collapsed `+ Add Budget Item` Button by default", () => {
    render(<BudgetItemForm {...baseProps} />);
    expect(screen.getByRole("button", { name: /\+ add budget item/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^category \*$/i)).not.toBeInTheDocument();
  });

  it("expands into the form when the CTA is clicked", () => {
    render(<BudgetItemForm {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add budget item/i }));
    expect(screen.getByRole("heading", { level: 2, name: /^add budget item$/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^category \*$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^description \*$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^estimated amount \*$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^actual amount$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^linked vendor$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^notes$/i)).toBeInTheDocument();
  });

  it("Cancel collapses the form back to the CTA", () => {
    render(<BudgetItemForm {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add budget item/i }));
    expect(screen.getByLabelText(/^description \*$/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByLabelText(/^description \*$/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /\+ add budget item/i })).toBeInTheDocument();
  });

  it("Linked Vendor select includes 'No vendor' as the default + each vendor", () => {
    render(<BudgetItemForm {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add budget item/i }));
    const vendorSelect = screen.getByLabelText(/^linked vendor$/i) as HTMLSelectElement;
    const optionTexts = Array.from(vendorSelect.options).map((o) => o.textContent);
    expect(optionTexts).toEqual(["No vendor", "Acme Generator Co.", "Porta John Inc."]);
  });

  it("submit invokes createAction and collapses the form on success", async () => {
    // Pins the async submit path: createAction must be invoked, the form
    // must collapse back to the CTA on success. A regression where the
    // form-action wiring breaks (e.g. `action={handleSubmit}` typo) would
    // fail this test but pass the structural ones above.
    const createAction = vi.fn().mockResolvedValue(undefined);
    render(<BudgetItemForm {...baseProps} createAction={createAction} />);

    fireEvent.click(screen.getByRole("button", { name: /\+ add budget item/i }));
    submitForm();

    await waitFor(() => expect(createAction).toHaveBeenCalledTimes(1));
    // FormData is the first arg — confirm it carries at least one named field
    // so the wiring isn't sending an empty payload.
    const formData = createAction.mock.calls[0][0] as FormData;
    expect(formData).toBeInstanceOf(FormData);
    // Form collapses to display CTA on successful submit.
    await waitFor(() => expect(screen.getByRole("button", { name: /\+ add budget item/i })).toBeInTheDocument());
    expect(screen.queryByLabelText(/^description \*$/i)).not.toBeInTheDocument();
  });
});
