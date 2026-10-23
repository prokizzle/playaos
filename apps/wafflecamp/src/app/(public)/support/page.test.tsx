import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import SupportPage, { metadata } from "./page";

describe("SupportPage", () => {
  it("renders public support information and useful links", () => {
    render(<SupportPage />);

    expect(screen.getByRole("heading", { name: "Wafflecamp Support" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "info@wafflecamp.com" })).toHaveAttribute(
      "href",
      "mailto:info@wafflecamp.com",
    );
    expect(screen.getByRole("heading", { name: "Contact Support" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Delete account or data" })).toHaveAttribute("href", "/delete-account");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
  });

  it("exports App Store review-friendly metadata", () => {
    expect(metadata).toMatchObject({
      title: "Support | Waffles & House",
      description: "Get help with the Wafflecamp mobile app and Waffles & House member portal.",
    });
  });
});
