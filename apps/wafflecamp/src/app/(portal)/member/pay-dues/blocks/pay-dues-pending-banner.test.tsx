import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PayDuesPendingBanner } from "./pay-dues-pending-banner";

describe("PayDuesPendingBanner", () => {
  it("calls out an ACH transfer with its clearing window and amount", () => {
    render(<PayDuesPendingBanner amount={3247} paymentMethod="ach" />);

    expect(screen.getByRole("heading", { name: "Payment processing" })).toBeInTheDocument();
    expect(screen.getByText(/bank transfer \(ACH\)/)).toBeInTheDocument();
    expect(screen.getByText(/3–5 business days/)).toBeInTheDocument();
    expect(screen.getByText("$3,247")).toBeInTheDocument();
    expect(screen.getByText(/No need to pay again/)).toBeInTheDocument();
  });

  it("uses a generic message for non-ACH methods", () => {
    render(<PayDuesPendingBanner amount={50} paymentMethod={null} />);

    expect(screen.getByRole("heading", { name: "Payment processing" })).toBeInTheDocument();
    expect(screen.getByText("$50")).toBeInTheDocument();
    expect(screen.queryByText(/ACH/)).not.toBeInTheDocument();
    expect(screen.queryByText(/business days/)).not.toBeInTheDocument();
  });
});
