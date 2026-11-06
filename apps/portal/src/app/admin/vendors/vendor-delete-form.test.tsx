// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VendorDeleteForm } from "./vendor-delete-form";

const CONFLICT = "Vendor has quotes, payments or budget items outside this event and cannot be deleted here";

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
}

afterEach(cleanup);

describe("VendorDeleteForm", () => {
  it("shows the refusal message when the delete is refused", async () => {
    const deleteAction = vi.fn().mockResolvedValue({ success: false, error: CONFLICT, code: "CONFLICT" });
    render(<VendorDeleteForm vendorId="vendor-1" scope="event-a" deleteAction={deleteAction} />);

    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(CONFLICT);
    const sent = deleteAction.mock.calls[0]?.[0] as FormData;
    expect(sent.get("vendorId")).toBe("vendor-1");
    expect(sent.get("scope")).toBe("event-a");
  });

  it("shows no message when the delete succeeds", async () => {
    const deleteAction = vi.fn().mockResolvedValue({ success: true, data: undefined });
    render(<VendorDeleteForm vendorId="vendor-1" scope="event-a" deleteAction={deleteAction} />);

    submit();

    await waitFor(() => expect(deleteAction).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
