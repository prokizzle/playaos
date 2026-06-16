// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-ui/ui/copy-button", () => ({
  CopyButton: ({ text }: { text: string }) => (
    <button type="button" data-testid="copy">
      {text}
    </button>
  ),
}));

import { ReferralLink } from "./referral-link";

describe("ReferralLink", () => {
  it("renders the URL inside the code block", () => {
    const { container } = render(<ReferralLink url="https://wafflecamp.playaos.app/apply?ref=abc" />);
    const code = container.querySelector("code");
    expect(code).toHaveTextContent("https://wafflecamp.playaos.app/apply?ref=abc");
  });

  it("hands the URL to the CopyButton", () => {
    render(<ReferralLink url="https://wafflecamp.playaos.app/apply?ref=abc" />);
    expect(screen.getByTestId("copy")).toHaveTextContent("https://wafflecamp.playaos.app/apply?ref=abc");
  });

  it("renders the section heading", () => {
    render(<ReferralLink url="https://example.com" />);
    expect(screen.getByText("Your Referral Link")).toBeInTheDocument();
  });
});
