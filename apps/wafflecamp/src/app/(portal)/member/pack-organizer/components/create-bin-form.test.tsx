import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CreateBinForm } from "./create-bin-form";

describe("CreateBinForm", () => {
  it("submits bin name and transport type", () => {
    const onSubmit = vi.fn();
    render(<CreateBinForm isPending={false} onSubmit={onSubmit} onCancel={vi.fn()} />);

    fireEvent.change(screen.getByPlaceholderText("Bin name *"), { target: { value: "My Bin" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const formData = onSubmit.mock.calls[0][0] as FormData;
    expect(formData.get("name")).toBe("My Bin");
    expect(formData.get("transport_type")).toBe("carrying");
  });

  it("calls onCancel when cancel is clicked", () => {
    const onCancel = vi.fn();
    render(<CreateBinForm isPending={false} onSubmit={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
