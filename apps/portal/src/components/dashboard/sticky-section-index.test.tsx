// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StickySectionIndex } from "./sticky-section-index";

const SECTIONS = [
  { id: "overview", label: "Overview", alertCount: 3 },
  { id: "census", label: "Daily census" },
];

describe("StickySectionIndex", () => {
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    window.history.replaceState(null, "", "/admin/logistics");
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("renders in-page links and alert badges for sections that need attention", () => {
    render(<StickySectionIndex sections={SECTIONS} />);

    expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Overview/ })).toHaveAttribute("href", "#overview");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Daily census" })).toHaveAttribute("href", "#census");
  });

  it("opens the matching collapsed section and updates the hash on click", () => {
    render(
      <>
        <StickySectionIndex sections={SECTIONS} />
        <details id="census">
          <summary>Daily Census</summary>
          <p>table</p>
        </details>
      </>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Daily census" }));

    expect(document.getElementById("census")).toHaveAttribute("open");
    expect(window.location.hash).toBe("#census");
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("opens the hashed section on mount so a shared URL lands on the drill table", () => {
    window.history.replaceState(null, "", "/admin/logistics#census");

    render(
      <>
        <StickySectionIndex sections={SECTIONS} />
        <details id="census">
          <summary>Daily Census</summary>
          <p>table</p>
        </details>
      </>,
    );

    expect(document.getElementById("census")).toHaveAttribute("open");
  });

  it("opens the matching section when the hash changes after mount", () => {
    render(
      <>
        <StickySectionIndex sections={SECTIONS} />
        <details id="census">
          <summary>Daily Census</summary>
          <p>table</p>
        </details>
      </>,
    );

    window.location.hash = "#census";
    fireEvent(window, new HashChangeEvent("hashchange"));

    expect(document.getElementById("census")).toHaveAttribute("open");
  });
});
