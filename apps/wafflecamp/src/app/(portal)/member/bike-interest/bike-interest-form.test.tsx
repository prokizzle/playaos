import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BikeInterestForm } from "./bike-interest-form";

describe("BikeInterestForm", () => {
  it("renders Yes/No radios with neither selected initially", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
    expect(screen.queryByLabelText(/ebike/i)).not.toBeInTheDocument();
  });

  it("reveals type radio when Yes is selected", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    expect(screen.getByLabelText(/ebike/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/pedal/i)).toBeInTheDocument();
  });

  it("hides and clears type when No is selected after Yes+ebike", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByLabelText(/no thanks/i));
    expect(screen.queryByLabelText(/ebike/i)).not.toBeInTheDocument();
  });

  it("pre-fills from initial values", () => {
    render(
      <BikeInterestForm
        initial={{ wants_bike_rental: true, bike_type_preference: "pedal" }}
        actions={{ submitBikeInterest: vi.fn() }}
      />,
    );
    expect(screen.getByLabelText(/yes, i.d like one/i)).toBeChecked();
    expect(screen.getByLabelText(/pedal/i)).toBeChecked();
  });

  it("calls submitBikeInterest with right payload on submit (Yes+ebike)", async () => {
    const submitBikeInterest = vi.fn().mockResolvedValue({ success: true, data: { year: 2026 } });
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(submitBikeInterest).toHaveBeenCalledWith({
        wants_bike_rental: true,
        bike_type_preference: "ebike",
      });
    });
  });

  it("submits with the nudge link's scope", async () => {
    const submitBikeInterest = vi.fn().mockResolvedValue({ success: true, data: { year: null } });
    const scope = { eventId: "11111111-1111-4111-8111-111111111111" };
    render(<BikeInterestForm initial={null} scope={scope} actions={{ submitBikeInterest }} />);
    fireEvent.click(screen.getByLabelText(/no thanks/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(submitBikeInterest).toHaveBeenCalledWith({ wants_bike_rental: false }, scope);
    });
  });

  it("recovers when submitBikeInterest throws", async () => {
    const submitBikeInterest = vi.fn().mockRejectedValue(new Error("network down"));
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    expect(await screen.findByText(/network down/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save/i })).not.toBeDisabled();
  });

  it("disables submit until a Yes/No choice is made", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });

  it("disables submit when Yes is chosen but no type pref", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });

  it("ignores stale bike_type_preference when wants_bike_rental is not true", () => {
    render(
      <BikeInterestForm
        initial={{ wants_bike_rental: false, bike_type_preference: "ebike" }}
        actions={{ submitBikeInterest: vi.fn() }}
      />,
    );
    // Yes radio should not be checked
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    // No radio is the active selection
    expect(screen.getByLabelText(/no thanks/i)).toBeChecked();
    // Type radios should not be visible (only shown when wants === "yes")
    expect(screen.queryByLabelText(/ebike/i)).not.toBeInTheDocument();
    // Flipping No → Yes should reveal the type radios with neither preselected
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    expect(screen.getByLabelText(/ebike/i)).not.toBeChecked();
    expect(screen.getByLabelText(/pedal/i)).not.toBeChecked();
  });
});
