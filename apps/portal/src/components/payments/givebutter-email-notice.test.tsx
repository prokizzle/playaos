import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GivebutterEmailNotice } from "./givebutter-email-notice";

describe("GivebutterEmailNotice", () => {
  it("renders the email to use at checkout", () => {
    render(<GivebutterEmailNotice email="member@example.com" />);
    expect(screen.getByText("member@example.com")).toBeInTheDocument();
    expect(screen.getByText(/at checkout/i)).toBeInTheDocument();
  });

  it("renders nothing when email is null (lookup failed or signed out)", () => {
    const { container } = render(<GivebutterEmailNotice email={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
