import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PaymentHistory } from "./payment-history";

const payment = { id: "p1", amount: 450, payment_method: "card", payment_status: "succeeded" };

describe("PaymentHistory", () => {
  it("renders a placeholder for a payment with no date, not Invalid Date (#2361 review)", () => {
    render(<PaymentHistory payments={[{ ...payment, payment_date: null }]} />);

    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText(/invalid date/i)).not.toBeInTheDocument();
    expect(screen.getByText("$450.00")).toBeInTheDocument();
  });

  it("formats a recorded payment date", () => {
    render(<PaymentHistory payments={[{ ...payment, payment_date: "2031-05-01T12:00:00Z" }]} />);

    expect(screen.getByText(new Date("2031-05-01T12:00:00Z").toLocaleDateString())).toBeInTheDocument();
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });
});
