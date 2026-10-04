// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GateShellLayout } from "./gate-shell-layout";

function renderShell(step?: { index: number; total: number; label: string }) {
  return render(
    <GateShellLayout navbarLogo={<span>Camp</span>} userMenuSlot={<span>User</span>} step={step}>
      <p>gate content</p>
    </GateShellLayout>,
  );
}

describe("GateShellLayout", () => {
  it("shows onboarding progress when a step is provided", () => {
    renderShell({ index: 2, total: 5, label: "Sign required documents" });

    expect(screen.getByTestId("gate-progress")).toBeInTheDocument();
    expect(screen.getByText("Step 2 of 5")).toBeInTheDocument();
    expect(screen.getByText("Sign required documents")).toBeInTheDocument();
  });

  it("renders no progress indicator without a step", () => {
    renderShell();

    expect(screen.queryByTestId("gate-progress")).not.toBeInTheDocument();
    expect(screen.getByText("gate content")).toBeInTheDocument();
  });
});
