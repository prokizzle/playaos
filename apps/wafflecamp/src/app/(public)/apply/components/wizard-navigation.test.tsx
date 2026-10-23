import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WizardNavigation } from "./wizard-navigation";

describe("WizardNavigation", () => {
  it("shows validation feedback near the primary action", () => {
    render(
      <WizardNavigation
        currentStep={1}
        totalSteps={6}
        onBack={vi.fn()}
        onNext={vi.fn()}
        isSubmitting={false}
        validationErrorCount={2}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain("Fix 2 highlighted fields");
  });

  it("uses singular validation copy for one highlighted field", () => {
    render(
      <WizardNavigation
        currentStep={1}
        totalSteps={6}
        onBack={vi.fn()}
        onNext={vi.fn()}
        isSubmitting={false}
        validationErrorCount={1}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Fix the highlighted field before continuing.");
  });

  it("omits validation feedback when there are no highlighted fields", () => {
    render(<WizardNavigation currentStep={1} totalSteps={6} onBack={vi.fn()} onNext={vi.fn()} isSubmitting={false} />);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("disables navigation and shows progress while advancing", () => {
    const onBack = vi.fn();
    const onNext = vi.fn();

    render(
      <WizardNavigation
        currentStep={1}
        totalSteps={6}
        onBack={onBack}
        onNext={onNext}
        isSubmitting={false}
        isNavigating
      />,
    );

    expect(screen.getByRole("button", { name: /continuing/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /back/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /continuing/i }));
    fireEvent.click(screen.getByRole("button", { name: /back/i }));

    expect(onNext).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
  });

  it("hides the back button on the first step", () => {
    render(<WizardNavigation currentStep={0} totalSteps={6} onBack={vi.fn()} onNext={vi.fn()} isSubmitting={false} />);

    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue/i })).toBeInTheDocument();
  });

  it("uses submit labels on the last step", () => {
    const { rerender } = render(
      <WizardNavigation currentStep={5} totalSteps={6} onBack={vi.fn()} onNext={vi.fn()} isSubmitting={false} />,
    );

    expect(screen.getByRole("button", { name: /submit application/i })).toBeInTheDocument();

    rerender(<WizardNavigation currentStep={5} totalSteps={6} onBack={vi.fn()} onNext={vi.fn()} isSubmitting />);

    expect(screen.getByRole("button", { name: /submitting/i })).toBeDisabled();
  });
});
