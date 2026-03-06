import { AbilityBuilder } from "@casl/ability";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AbilityProvider } from "@/hooks/use-ability";
import { AppAbility } from "@/lib/casl/abilities";

import { FeatureGate } from "./feature-gate";

function makeAbility(features: string[]) {
  const { can, build } = new AbilityBuilder(AppAbility);
  for (const f of features) {
    // biome-ignore lint/suspicious/noExplicitAny: test helper
    can("access", f as any);
  }
  return build();
}

describe("FeatureGate", () => {
  it("renders children when feature is accessible", () => {
    render(
      <AbilityProvider value={makeAbility(["ShelterManagement"])}>
        <FeatureGate feature="ShelterManagement">
          <div>Shelters</div>
        </FeatureGate>
      </AbilityProvider>,
    );
    expect(screen.getByText("Shelters")).toBeInTheDocument();
  });

  it("renders nothing when feature is not accessible", () => {
    render(
      <AbilityProvider value={makeAbility([])}>
        <FeatureGate feature="ShelterManagement">
          <div>Shelters</div>
        </FeatureGate>
      </AbilityProvider>,
    );
    expect(screen.queryByText("Shelters")).not.toBeInTheDocument();
  });

  it("renders fallback when provided and feature is not accessible", () => {
    render(
      <AbilityProvider value={makeAbility([])}>
        <FeatureGate feature="ShelterManagement" fallback={<div>Not available</div>}>
          <div>Shelters</div>
        </FeatureGate>
      </AbilityProvider>,
    );
    expect(screen.queryByText("Shelters")).not.toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
  });
});
