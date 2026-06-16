// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HeroWelcome } from "./hero-welcome";

describe("HeroWelcome", () => {
  it("greets the member by first name", () => {
    render(<HeroWelcome firstName="Nick" daysToGate={null} hasPaidDues={true} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome back, Nick!");
  });

  it("shows days-to-gate when set", () => {
    render(<HeroWelcome firstName="Nick" daysToGate={42} hasPaidDues={true} />);
    expect(screen.getByText("42 days to gate")).toBeInTheDocument();
  });

  it("uses the singular 'day' when daysToGate is 1", () => {
    render(<HeroWelcome firstName="Nick" daysToGate={1} hasPaidDues={true} />);
    expect(screen.getByText("1 day to gate")).toBeInTheDocument();
  });

  it("shows fallback copy when daysToGate is null", () => {
    render(<HeroWelcome firstName="Nick" daysToGate={null} hasPaidDues={true} />);
    expect(screen.getByText(/Here's your camp status/)).toBeInTheDocument();
  });

  it("shows the pay-dues CTA only when dues are unpaid", () => {
    const { rerender } = render(<HeroWelcome firstName="Nick" daysToGate={null} hasPaidDues={true} />);
    expect(screen.queryByRole("link", { name: /pay dues/i })).not.toBeInTheDocument();
    rerender(<HeroWelcome firstName="Nick" daysToGate={null} hasPaidDues={false} />);
    expect(screen.getByRole("link", { name: /pay dues/i })).toHaveAttribute("href", "/member/pay-dues");
  });

  it("always shows the View Shifts link", () => {
    render(<HeroWelcome firstName="Nick" daysToGate={null} hasPaidDues={true} />);
    expect(screen.getByRole("link", { name: /view shifts/i })).toHaveAttribute("href", "/member/shifts");
  });
});
