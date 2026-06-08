import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WaiverSigner } from "./WaiverSigner";

const noop = vi.fn();

describe("WaiverSigner", () => {
  it("renders canvas and Sign button", () => {
    render(<WaiverSigner waiverId="w-1" applicationId="a-1" action={noop} />);
    expect(screen.getByLabelText("Signature canvas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  it("accepts signerName prop", () => {
    render(<WaiverSigner waiverId="w-1" applicationId="a-1" signerName="Playa" action={noop} />);
    expect(screen.getByLabelText("Signature canvas")).toBeInTheDocument();
  });

  it("renders Clear button", () => {
    render(<WaiverSigner waiverId="w-1" applicationId="a-1" action={noop} />);
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });
});
