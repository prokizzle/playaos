// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DietaryInfo } from "./dietary-info";

describe("DietaryInfo", () => {
  it("renders nothing when no restrictions, no other allergies, no epipen", () => {
    const { container } = render(<DietaryInfo restrictions={[]} otherAllergies={null} hasEpipen={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when restrictions only contain 'none'", () => {
    const { container } = render(<DietaryInfo restrictions={["none"]} otherAllergies={null} hasEpipen={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders mapped labels for known restrictions", () => {
    render(<DietaryInfo restrictions={["vegan", "gluten_free"]} otherAllergies={null} hasEpipen={false} />);
    expect(screen.getByText("Vegan")).toBeInTheDocument();
    expect(screen.getByText("Gluten-free")).toBeInTheDocument();
  });

  it("falls back to the raw key for unknown restrictions", () => {
    render(<DietaryInfo restrictions={["pescatarian"]} otherAllergies={null} hasEpipen={false} />);
    expect(screen.getByText("pescatarian")).toBeInTheDocument();
  });

  it("renders the otherAllergies badge", () => {
    render(<DietaryInfo restrictions={[]} otherAllergies="shellfish" hasEpipen={false} />);
    expect(screen.getByText("shellfish")).toBeInTheDocument();
  });

  it("renders the EpiPen badge when hasEpipen", () => {
    render(<DietaryInfo restrictions={[]} otherAllergies={null} hasEpipen={true} />);
    expect(screen.getByText("Carries EpiPen")).toBeInTheDocument();
  });
});
