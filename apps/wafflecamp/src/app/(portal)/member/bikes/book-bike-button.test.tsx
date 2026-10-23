import type { ReactElement } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { BikeCatalogItem } from "@/lib/dustjunkie/bikes";
import { DUSTJUNKIE_WAIVER_CHECKBOXES, DUSTJUNKIE_WAIVER_TEXT } from "@/lib/dustjunkie/waiver";
import { ok } from "@/lib/errors/result";

import { BookBikeButton } from "./book-bike-button";
import { WaiverContentProvider } from "./waiver-content-context";

// jsdom lacks <dialog> showModal/close — stub them, restoring the originals so
// this doesn't leak into other test files (order-dependent failures).
const realShowModal = HTMLDialogElement.prototype.showModal;
const realClose = HTMLDialogElement.prototype.close;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
  });
});

afterAll(() => {
  HTMLDialogElement.prototype.showModal = realShowModal;
  HTMLDialogElement.prototype.close = realClose;
});

const pedal: BikeCatalogItem = {
  model: "Single Speed Cruiser",
  bikeType: "pedal_bike",
  price: 170,
  deposit: 50,
  total: 52,
  ready: 50,
};

// Fill phone + billing so the form's required-fields gate is satisfied.
const fillBillingDetails = () => {
  fireEvent.change(screen.getByLabelText(/^phone$/i), { target: { value: "555-123-4567" } });
  fireEvent.change(screen.getByLabelText(/billing address/i), { target: { value: "123 Esplanade" } });
  fireEvent.change(screen.getByLabelText(/billing city/i), { target: { value: "Black Rock City" } });
  fireEvent.change(screen.getByLabelText(/billing state/i), { target: { value: "NV" } });
  fireEvent.change(screen.getByLabelText(/billing zip/i), { target: { value: "89412" } });
};

// Check every waiver acceptance checkbox.
const acceptWaiver = () => {
  for (const box of screen.getAllByRole("checkbox")) {
    fireEvent.click(box);
  }
};

const renderModal = (ui: ReactElement) =>
  render(
    <WaiverContentProvider text={DUSTJUNKIE_WAIVER_TEXT} checkboxes={DUSTJUNKIE_WAIVER_CHECKBOXES}>
      {ui}
    </WaiverContentProvider>,
  );

describe("BookBikeButton", () => {
  it("submits a reservation request with the profile name once billing + waiver are complete", async () => {
    const createMyBikeReservation = vi.fn().mockResolvedValue(ok({ requestId: "req_1", status: "pending" }));
    renderModal(
      <BookBikeButton
        item={pedal}
        member={{ firstName: "Cat", lastName: "Moreau" }}
        actions={{ createMyBikeReservation }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /request this bike/i }));
    // Estimated total is shown (170 + 50 + 39.99) but is explicitly an estimate.
    expect(screen.getByText("$259.99")).toBeInTheDocument();
    expect(screen.queryByLabelText(/first name/i)).not.toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: /submit reservation request/i });
    expect(submitBtn).toBeDisabled();

    fillBillingDetails();
    acceptWaiver();
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);

    await waitFor(() => expect(createMyBikeReservation).toHaveBeenCalledTimes(1));
    expect(createMyBikeReservation).toHaveBeenCalledWith({
      model: "Single Speed Cruiser",
      firstName: "Cat",
      lastName: "Moreau",
      phone: "555-123-4567",
      billingStreet: "123 Esplanade",
      billingCity: "Black Rock City",
      billingState: "NV",
      billingPostalCode: "89412",
      billingCountry: "United States",
      agreementConfirmed: true,
    });

    // Success confirmation (no payment iframe — DustJunkie contacts the member).
    expect(await screen.findByText(/request submitted/i)).toBeInTheDocument();
    expect(screen.queryByTitle("DustJunkie checkout")).not.toBeInTheDocument();
  });

  it("keeps submit disabled until the waiver boxes are all checked", async () => {
    const createMyBikeReservation = vi.fn().mockResolvedValue(ok({ requestId: "r", status: "pending" }));
    renderModal(
      <BookBikeButton
        item={pedal}
        member={{ firstName: "Cat", lastName: "Moreau" }}
        actions={{ createMyBikeReservation }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /request this bike/i }));
    fillBillingDetails();

    const submitBtn = screen.getByRole("button", { name: /submit reservation request/i });
    // Billing filled but waiver unchecked → still blocked.
    expect(submitBtn).toBeDisabled();

    const boxes = screen.getAllByRole("checkbox");
    // Check all but the last — still blocked.
    boxes.slice(0, -1).forEach((b) => {
      fireEvent.click(b);
    });
    expect(submitBtn).toBeDisabled();

    fireEvent.click(boxes[boxes.length - 1]);
    expect(submitBtn).toBeEnabled();
  });

  it("prompts for a missing name before allowing submission", async () => {
    const createMyBikeReservation = vi.fn().mockResolvedValue(ok({ requestId: "r", status: "pending" }));
    renderModal(
      <BookBikeButton
        item={pedal}
        member={{ firstName: null, lastName: null }}
        actions={{ createMyBikeReservation }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /request this bike/i }));
    const submitBtn = screen.getByRole("button", { name: /submit reservation request/i });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: " Cat " } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "Moreau" } });
    fillBillingDetails();
    acceptWaiver();
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(createMyBikeReservation).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: "Cat", lastName: "Moreau" }),
      ),
    );
  });

  it("surfaces an error and stays on the form when the action fails", async () => {
    const createMyBikeReservation = vi
      .fn()
      .mockResolvedValue({ success: false, error: "DustJunkie unavailable", code: "UNKNOWN" });
    renderModal(
      <BookBikeButton
        item={pedal}
        member={{ firstName: "Cat", lastName: "Moreau" }}
        actions={{ createMyBikeReservation }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /request this bike/i }));
    fillBillingDetails();
    acceptWaiver();
    fireEvent.click(screen.getByRole("button", { name: /submit reservation request/i }));

    expect(await screen.findByText(/DustJunkie unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/request submitted/i)).not.toBeInTheDocument();
  });

  it("disables the request button when the bike option is sold out", () => {
    const createMyBikeReservation = vi.fn();
    renderModal(
      <BookBikeButton
        item={{ ...pedal, ready: 0, total: 0 }}
        member={{ firstName: "Cat", lastName: "Moreau" }}
        actions={{ createMyBikeReservation }}
      />,
    );

    const button = screen.getByRole("button", { name: /sold out/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(createMyBikeReservation).not.toHaveBeenCalled();
  });
});
