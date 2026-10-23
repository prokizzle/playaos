import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CreateBinForm } from "./create-bin-form";

describe("account container form", () => {
  it("offers a name without unsupported transport controls", () => {
    render(<CreateBinForm accountContainers isPending={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByPlaceholderText("Bin name *")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
