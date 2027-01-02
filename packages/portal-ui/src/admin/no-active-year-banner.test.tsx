// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { NoActiveYearBanner } from "./no-active-year-banner";

afterEach(cleanup);

describe("NoActiveYearBanner", () => {
  it("points at Camp Years when every year is finalized, where the next one starts", () => {
    render(<NoActiveYearBanner hasPlanningYear={false} />);
    expect(screen.getByText(/Start the next one in Camp Years/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Camp Years" }).getAttribute("href")).toBe("/admin/settings/years");
  });

  it("points at Bookkeeping when a year is in planning", () => {
    render(<NoActiveYearBanner hasPlanningYear />);
    expect(screen.getByRole("link", { name: "Go to Bookkeeping" }).getAttribute("href")).toBe("/admin/bookkeeping");
  });

  it("renders the page's own action instead of a link", () => {
    render(<NoActiveYearBanner hasPlanningYear action={<button type="button">Make 2031 active</button>} />);
    expect(screen.getByRole("button", { name: "Make 2031 active" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
