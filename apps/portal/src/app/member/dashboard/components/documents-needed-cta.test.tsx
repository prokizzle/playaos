// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocumentsNeededCta } from "./documents-needed-cta";

describe("DocumentsNeededCta", () => {
  it("renders nothing for zero", () => {
    const { container } = render(<DocumentsNeededCta count={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("uses singular copy for one document", () => {
    render(<DocumentsNeededCta count={1} />);
    expect(screen.getByText(/You have 1 document that needs your attention/)).toBeInTheDocument();
  });

  it("uses plural copy for multiple documents", () => {
    render(<DocumentsNeededCta count={4} />);
    expect(screen.getByText(/You have 4 documents that need your attention/)).toBeInTheDocument();
  });

  it("links to the documents page", () => {
    render(<DocumentsNeededCta count={2} />);
    const link = screen.getByRole("link", { name: /view documents/i });
    expect(link).toHaveAttribute("href", "/member/documents");
  });
});
