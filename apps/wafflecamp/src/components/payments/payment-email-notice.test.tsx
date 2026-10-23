import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PaymentEmailNotice } from "./payment-email-notice";

describe("PaymentEmailNotice", () => {
  it("shows the address the payment will be matched on", () => {
    render(<PaymentEmailNotice email="samsample23@gmail.com" />);

    expect(screen.getByText("samsample23@gmail.com")).toBeInTheDocument();
  });

  it("explains that a different address will not be matched", () => {
    render(<PaymentEmailNotice email="member@example.com" />);

    expect(screen.getByRole("note")).toHaveTextContent(/won't be matched|unpaid/i);
  });

  it("renders nothing when the email is unknown", () => {
    const { container } = render(<PaymentEmailNotice email={null} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing for a blank email rather than an empty callout", () => {
    const { container } = render(<PaymentEmailNotice email="   " />);

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps the address selectable as text so it can be copied", () => {
    render(<PaymentEmailNotice email="member@example.com" />);

    // Rendered as real text, not an image or background — users retype it into Givebutter.
    expect(screen.getByText("member@example.com").tagName).toBe("CODE");
  });
});
