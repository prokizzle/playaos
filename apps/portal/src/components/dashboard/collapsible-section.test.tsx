// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CollapsibleSection } from "./collapsible-section";

describe("CollapsibleSection", () => {
  it("renders collapsed by default with the section title", () => {
    render(
      <CollapsibleSection id="census" title="Daily Census">
        <p>drill table</p>
      </CollapsibleSection>,
    );

    const details = document.getElementById("census");
    expect(details).toBeInstanceOf(HTMLDetailsElement);
    expect(details).not.toHaveAttribute("open");
    expect(screen.getByText("Daily Census")).toBeInTheDocument();
    expect(screen.getByText("drill table")).toBeInTheDocument();
  });

  it("shows an alert badge only when the count is positive", () => {
    const { rerender } = render(
      <CollapsibleSection id="shelters" title="Shelters" alertCount={2}>
        <p>rows</p>
      </CollapsibleSection>,
    );

    expect(screen.getByText("2")).toBeInTheDocument();

    rerender(
      <CollapsibleSection id="shelters" title="Shelters" alertCount={0}>
        <p>rows</p>
      </CollapsibleSection>,
    );
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
});
