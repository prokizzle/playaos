// @vitest-environment jsdom
import { DUES_PERK_ICON_NAMES, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PerkRow } from "./perk-row";

const perk: DuesPerk = { label: "Heated Showers", icon: "ShowerHead" };

function renderRow(overrides: Partial<React.ComponentProps<typeof PerkRow>> = {}) {
  const onChange = vi.fn();
  const onMove = vi.fn();
  const onRemove = vi.fn();
  render(
    <PerkRow
      perk={perk}
      index={1}
      total={3}
      disabled={false}
      onChange={onChange}
      onMove={onMove}
      onRemove={onRemove}
      {...overrides}
    />,
  );
  return { onChange, onMove, onRemove };
}

describe("PerkRow", () => {
  it("lists the curated icon names in the select", () => {
    renderRow();
    const select = screen.getByLabelText("Icon for perk 2") as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual([...DUES_PERK_ICON_NAMES]);
  });

  it("calls onChange with the icon when the select changes", () => {
    const { onChange } = renderRow();
    fireEvent.change(screen.getByLabelText("Icon for perk 2"), { target: { value: "Wifi" } });
    expect(onChange).toHaveBeenCalledWith({ icon: "Wifi" });
  });

  it("calls onChange with the label when the input changes", () => {
    const { onChange } = renderRow();
    fireEvent.change(screen.getByLabelText("Label for perk 2"), { target: { value: "Cold Brew" } });
    expect(onChange).toHaveBeenCalledWith({ label: "Cold Brew" });
  });

  it("disables the up button at index 0", () => {
    renderRow({ index: 0 });
    expect(screen.getByLabelText("Move perk 1 up")).toBeDisabled();
  });

  it("disables the down button at the last index", () => {
    renderRow({ index: 2, total: 3 });
    expect(screen.getByLabelText("Move perk 3 down")).toBeDisabled();
  });

  it("calls onMove with the direction", () => {
    const { onMove } = renderRow();
    fireEvent.click(screen.getByLabelText("Move perk 2 up"));
    expect(onMove).toHaveBeenCalledWith(-1);
    fireEvent.click(screen.getByLabelText("Move perk 2 down"));
    expect(onMove).toHaveBeenCalledWith(1);
  });

  it("calls onRemove when the remove button is clicked", () => {
    const { onRemove } = renderRow();
    fireEvent.click(screen.getByLabelText("Remove perk 2"));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
