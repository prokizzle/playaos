import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FeaturesProvider } from "@/hooks/use-features";

import { FeatureGate } from "./feature-gate";

function renderWithFeatures(features: Record<string, unknown>, ui: React.ReactNode) {
  return render(<FeaturesProvider value={features}>{ui}</FeaturesProvider>);
}

describe("FeatureGate", () => {
  it("renders children when the feature is explicitly enabled", () => {
    renderWithFeatures(
      { ShelterManagement: true },
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.getByText("Shelters")).toBeInTheDocument();
  });

  it("renders fallback when the feature is explicitly disabled", () => {
    renderWithFeatures(
      { ShelterManagement: false },
      <FeatureGate feature="ShelterManagement" fallback={<div>Not available</div>}>
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.queryByText("Shelters")).not.toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
  });

  it("renders children when the flag is absent (default-allow for legacy orgs)", () => {
    // Critical invariant from PLA-238 — empty / missing-key features means
    // the feature is allowed, not denied. Existing orgs predating the toggle
    // UI must keep seeing every surface.
    renderWithFeatures(
      {},
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.getByText("Shelters")).toBeInTheDocument();
  });

  it("renders children when an unrelated flag is set but the queried flag is absent", () => {
    renderWithFeatures(
      { KitchenManagement: false },
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.getByText("Shelters")).toBeInTheDocument();
  });

  it("renders nothing (no fallback) when the feature is disabled and no fallback is given", () => {
    renderWithFeatures(
      { ShelterManagement: false },
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.queryByText("Shelters")).not.toBeInTheDocument();
  });

  it("default-allows when no FeaturesProvider wraps the gate", () => {
    // Defense-in-depth: a component rendered outside the portal layout
    // shouldn't accidentally lose features. The context default is `{}`,
    // which combined with isFeatureEnabled's default-allow path means
    // no provider = every feature visible. Pin it here so a future
    // context refactor can't silently flip the default.
    render(
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>,
    );
    expect(screen.getByText("Shelters")).toBeInTheDocument();
  });
});
