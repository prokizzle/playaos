import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DustjunkieReservation, InterestedNotReserved } from "@/lib/dustjunkie/reservations";
import { ok } from "@/lib/errors/result";

import { DustjunkieReservationsSection } from "./dustjunkie-reservations-section";
import { InterestedNotReservedSection } from "./interested-not-reserved-section";

const sendLinkActions = () => ({
  sendBikeBookingLink: vi.fn().mockResolvedValue(ok({ sent: true as const })),
});

const reservation = (overrides: Partial<DustjunkieReservation> = {}): DustjunkieReservation => ({
  id: "r1",
  name: "Bennett Lane",
  email: "bennettlane@example.com",
  reservationType: "pedal_bike",
  bikeSummary: "Step-Thru Playa Cruiser",
  paymentAmount: 699.99,
  paymentStatus: "Pending",
  rentalStatus: "Reserved",
  waiverStatus: "Not Signed",
  depositStatus: "Pending",
  deliveryType: "camp_delivery",
  reservedAt: "2026-06-12T15:09:55Z",
  ...overrides,
});

describe("DustjunkieReservationsSection", () => {
  it("renders reservation rows with renter, amount, and status", () => {
    render(<DustjunkieReservationsSection reservations={[reservation()]} />);
    // Renter/amount appear in both the mobile card and the sm+ table layout.
    expect(screen.getAllByText("Bennett Lane").length).toBeGreaterThan(0);
    expect(screen.getAllByText("bennettlane@example.com").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$699.99").length).toBeGreaterThan(0);
  });

  it("shows an empty state when there are no reservations", () => {
    render(<DustjunkieReservationsSection reservations={[]} />);
    expect(screen.getByText(/No reservations found/i)).toBeInTheDocument();
  });

  it("shows an error alert when the load failed", () => {
    render(<DustjunkieReservationsSection reservations={[]} loadError />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn't reach DustJunkie/i);
  });
});

const member = (overrides: Partial<InterestedNotReserved> = {}): InterestedNotReserved => ({
  userId: "u1",
  name: "Cat Moreau",
  email: "cat.moreau@example.com",
  bikeTypePreference: "ebike",
  arrivalDate: "2026-08-25",
  unmatchable: false,
  ...overrides,
});

describe("InterestedNotReservedSection", () => {
  it("lists interested members with a send-booking-link button", () => {
    render(<InterestedNotReservedSection members={[member()]} actions={sendLinkActions()} />);
    expect(screen.getByText("Cat Moreau")).toBeInTheDocument();
    expect(screen.getByText("cat.moreau@example.com")).toBeInTheDocument();
    expect(screen.getByText("ebike")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send booking link/i })).toBeEnabled();
  });

  it("disables the button for members with no email", () => {
    render(
      <InterestedNotReservedSection
        members={[member({ email: null, unmatchable: true })]}
        actions={sendLinkActions()}
      />,
    );
    expect(screen.getByText(/No email on file/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send booking link/i })).toBeDisabled();
  });

  it("shows the all-clear empty state", () => {
    render(<InterestedNotReservedSection members={[]} actions={sendLinkActions()} />);
    expect(screen.getByText(/Everyone who wants a bike has a reservation/i)).toBeInTheDocument();
  });

  it("warns when interest or reservation data is unavailable", () => {
    render(<InterestedNotReservedSection members={[member()]} actions={sendLinkActions()} dataUnavailable />);
    expect(screen.getByText(/reservations couldn't load/i)).toBeInTheDocument();
  });
});
