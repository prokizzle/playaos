// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RequirementsEditor } from "./requirements-editor";

const READ_ONLY = { success: false, code: "EVENT_READ_ONLY", error: "This event is archived and read-only" } as const;

const requirement = {
  id: "req-1",
  title: "Bring water",
  description: null,
  required: true,
  templateVersion: 1,
  completionMode: "self",
};

describe("RequirementsEditor on an event archived after the page rendered", () => {
  it("shows the read-only copy when adding an item is refused", async () => {
    const create = vi.fn().mockResolvedValue(READ_ONLY);
    render(<RequirementsEditor requirements={[]} readOnly={false} actions={{ create, update: vi.fn() }} />);

    const form = screen.getByRole("form", { name: "Add a checklist item" });
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Late item" } });
    fireEvent.submit(form);

    expect(await within(form).findByRole("alert")).toHaveTextContent("This event is archived and read-only");
  });

  it("shows the read-only copy when saving an item is refused", async () => {
    const update = vi.fn().mockResolvedValue(READ_ONLY);
    render(<RequirementsEditor requirements={[requirement]} readOnly={false} actions={{ create: vi.fn(), update }} />);

    const form = screen.getByRole("form", { name: "Edit Bring water" });
    fireEvent.submit(form);

    expect(await within(form).findByRole("alert")).toHaveTextContent("This event is archived and read-only");
  });
});
