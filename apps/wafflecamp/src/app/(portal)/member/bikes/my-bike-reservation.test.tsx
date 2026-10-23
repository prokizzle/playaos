import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DustjunkieReservation } from "@/lib/dustjunkie/reservations";

import { MyBikeReservation } from "./my-bike-reservation";

const reservation = (overrides: Partial<DustjunkieReservation> = {}): DustjunkieReservation => ({
  id: "r1",
  name: "Cat Moreau",
  email: "cat@example.com",
  reservationType: "ebike",
  bikeSummary: "Classic Playa Cruiser",
  paymentAmount: 939.98,
  paymentStatus: "Paid",
  rentalStatus: "Reserved",
  waiverStatus: "Not Signed",
  depositStatus: "Held",
  deliveryType: "individual_pickup",
  reservedAt: "2026-06-12T15:09:55Z",
  ...overrides,
});

describe("MyBikeReservation", () => {
  it("renders the member's reservation with bike, amount, and statuses", () => {
    render(<MyBikeReservation reservations={[reservation()]} />);
    expect(screen.getByText("Classic Playa Cruiser")).toBeInTheDocument();
    expect(screen.getByText("$939.98")).toBeInTheDocument();
    expect(screen.getByText(/Payment: Paid/)).toBeInTheDocument();
    expect(screen.getByText(/Waiver: Not Signed/)).toBeInTheDocument();
  });

  it("colors negative statuses as warnings even when they embed a positive word", () => {
    render(<MyBikeReservation reservations={[reservation({ waiverStatus: "Not Signed", paymentStatus: "Paid" })]} />);
    expect(screen.getByText(/Waiver: Not Signed/)).toHaveClass("badge-warning");
    expect(screen.getByText(/Payment: Paid/)).toHaveClass("badge-success");
  });

  it("prompts to book when there is no reservation", () => {
    render(<MyBikeReservation reservations={[]} />);
    expect(screen.getByText(/don't have a bike reservation yet/i)).toBeInTheDocument();
  });

  it("warns when the reservation lookup failed", () => {
    render(<MyBikeReservation reservations={[]} loadError />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn't load your DustJunkie reservation/i);
  });
});
