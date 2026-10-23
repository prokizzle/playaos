import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PackingStatusFilter } from "./packing-status-filter";

describe("PackingStatusFilter", () => {
  it("calls onChange when the filter changes", () => {
    const onChange = vi.fn();

    render(<PackingStatusFilter value="all" needCount={2} nopeCount={1} onChange={onChange} />);

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "need" } });

    expect(onChange).toHaveBeenCalledWith("need");
  });
});
