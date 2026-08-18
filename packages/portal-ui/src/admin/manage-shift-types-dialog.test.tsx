import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ManageShiftTypesDialog } from "./manage-shift-types-dialog";

afterEach(() => {
  cleanup();
});

describe("ManageShiftTypesDialog", () => {
  const proto = HTMLDialogElement.prototype;
  const hadShowModal = Object.hasOwn(proto, "showModal");
  const hadClose = Object.hasOwn(proto, "close");
  const originalShowModal = proto.showModal;
  const originalClose = proto.close;

  beforeAll(() => {
    proto.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    proto.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  afterAll(() => {
    if (hadShowModal) proto.showModal = originalShowModal;
    else Reflect.deleteProperty(proto, "showModal");
    if (hadClose) proto.close = originalClose;
    else Reflect.deleteProperty(proto, "close");
  });

  it("offers a Service select for shift-capable camp services", async () => {
    const onCreate = vi.fn().mockResolvedValue({ success: true });

    render(
      <ManageShiftTypesDialog
        shiftTypes={[]}
        campServices={[
          { id: "svc-kitchen", slug: "kitchen", name: "Kitchen", has_shifts: true },
          { id: "svc-ice", slug: "ice", name: "Ice", has_shifts: false },
        ]}
        onCreate={onCreate}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /manage types/i }));
    fireEvent.click(screen.getByRole("button", { name: /add shift type/i }));

    expect(screen.getByLabelText(/^service$/i)).toBeTruthy();
    expect(screen.getByRole("option", { name: "Kitchen" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Ice" })).toBeNull();
  });
});
