import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BulkEditShiftsDialog } from "./bulk-edit-shifts-dialog";

describe("BulkEditShiftsDialog copy results", () => {
  it.each([
    { copiedCount: 2, skippedCount: 1 },
    { copiedCount: 0, skippedCount: 3 },
  ])("shows the actual copied and skipped counts ($copiedCount, $skippedCount)", async (data) => {
    const copy = vi.fn().mockResolvedValue({ success: true, data });
    const { container } = render(
      <BulkEditShiftsDialog
        eventStartDate="2026-08-25"
        eventEndDate="2026-08-26"
        onClearDay={vi.fn()}
        onCopyDay={copy}
      />,
    );
    // The native dialog's display state is irrelevant to its form event behavior in jsdom.
    const mode = screen.getByText("Copy Day");
    fireEvent.click(mode);
    fireEvent.change(screen.getByLabelText("Source Date (copy from)"), { target: { value: "2026-08-25" } });
    fireEvent.change(screen.getByLabelText("Target Date (copy to)"), { target: { value: "2026-08-26" } });
    const form = container.querySelector("form");
    if (!form) throw new Error("Missing copy form");
    fireEvent.submit(form);
    expect(
      await screen.findByText(
        `Copied ${data.copiedCount} shifts from 2026-08-25 to 2026-08-26; skipped ${data.skippedCount} existing shifts. New copies are visible to members.`,
      ),
    ).toBeTruthy();
    expect(copy).toHaveBeenCalledWith("2026-08-25", "2026-08-26");
  });
});

it("shows the actual number of cleared shifts from the server action result", async () => {
  const clear = vi.fn().mockResolvedValue({ success: true, data: { deletedCount: 4 } });
  const { container } = render(
    <BulkEditShiftsDialog
      eventStartDate="2026-08-25"
      eventEndDate="2026-08-26"
      onClearDay={clear}
      onCopyDay={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Date to Clear"), { target: { value: "2026-08-25" } });
  const form = container.querySelector("form");
  if (!form) throw new Error("Missing clear form");
  fireEvent.submit(form);
  expect(await screen.findByText("Cleared 4 shifts from 2026-08-25")).toBeTruthy();
  expect(clear).toHaveBeenCalledWith("2026-08-25");
});
