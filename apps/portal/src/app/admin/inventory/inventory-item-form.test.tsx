import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InventoryItemForm } from "./inventory-item-form";

const mockLocations = [
  { id: "loc-b1-uuid", name: "Container B1", slug: "container_b1", sortOrder: 1 },
  { id: "loc-onsite-uuid", name: "On-site", slug: "onsite", sortOrder: 7 },
];

const baseProps = {
  categories: ["tools", "kitchen"] as const,
  categoryLabels: { tools: "Tools", kitchen: "Kitchen" } as Record<string, string>,
  locations: mockLocations,
  createAction: vi.fn(),
};

/**
 * React 19's `<form action={fn}>` wraps the action in a transition. In jsdom
 * we drive submission via `fireEvent.submit(form)` (NOT a click on the
 * submit button — that triggers `form.submit()` which React refuses with
 * "unexpectedly submitted"). This works for the error/clear paths.
 *
 * What this DOESN'T cover: the in-flight loading state (`isPending=true`,
 * Button shows `aria-busy` + "Adding..."). React 19 batches the state
 * update inside the transition such that observing it between submit and
 * resolve is timing-dependent in jsdom. The Button primitive's
 * loading↔aria-busy↔disabled coupling is pinned in `packages/ui/src/Button.test.tsx`;
 * end-to-end loading coverage on this specific form is a follow-up
 * (likely needs a Playwright integration test with a stubbed action).
 */
function submitForm() {
  const form = document.querySelector("form");
  if (!form) throw new Error("No form found in rendered output");
  fireEvent.submit(form);
}

describe("InventoryItemForm", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders the collapsed `+ Add Item` Button by default", () => {
    render(<InventoryItemForm {...baseProps} createAction={vi.fn()} />);
    expect(screen.getByRole("button", { name: /\+ add item/i })).toBeInTheDocument();
    // Form-only fields should not be in the DOM yet.
    expect(screen.queryByLabelText(/^item name \*$/i)).not.toBeInTheDocument();
  });

  it("expands into the form when the CTA is clicked", () => {
    render(<InventoryItemForm {...baseProps} createAction={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add item/i }));
    expect(screen.getByLabelText(/^item name \*$/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /^add inventory item$/i })).toBeInTheDocument();
  });

  it("renders a no-locations warning when locations is empty", () => {
    render(<InventoryItemForm {...baseProps} locations={[]} createAction={vi.fn()} />);
    // The warning uses DaisyUI's `alert` class but no role="alert" attribute
    // on the wrapper, so getByRole won't find it. Match by visible text.
    expect(screen.getByText(/no inventory locations yet/i)).toBeInTheDocument();
    // CTA Button is suppressed in this state — without a location the form
    // can't submit, so there's no path forward to expose.
    expect(screen.queryByRole("button", { name: /\+ add item/i })).not.toBeInTheDocument();
  });

  it("renders the error alert and keeps the form expanded when createAction returns an error", async () => {
    const createAction = vi.fn().mockResolvedValue({ error: "Database connection failed" });
    render(<InventoryItemForm {...baseProps} createAction={createAction} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add item/i }));
    submitForm();

    // The form-level error alert uses `role="alert"` (set inline in source).
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/database connection failed/i);
    });
    // Form should stay expanded so the user can retry without re-opening.
    expect(screen.getByLabelText(/^item name \*$/i)).toBeInTheDocument();
  });

  it("clears stale error when the user cancels back to the collapsed CTA", async () => {
    const createAction = vi.fn().mockResolvedValue({ error: "Something broke" });
    render(<InventoryItemForm {...baseProps} createAction={createAction} />);
    fireEvent.click(screen.getByRole("button", { name: /\+ add item/i }));
    submitForm();
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    // Cancel collapses + clears.
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Re-expanding: the previous error is gone (no alert flickers in).
    fireEvent.click(screen.getByRole("button", { name: /\+ add item/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
