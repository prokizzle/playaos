// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EventPicker } from "./EventPicker";

afterEach(cleanup);

describe("EventPicker when the event list is unavailable", () => {
  it("shows a notice with a reload link, not the picker or the 'no event is open' text", () => {
    render(<EventPicker events="unavailable" year={2031} />);

    expect(screen.getByRole("status").textContent).toContain("We could not load this year's events.");
    expect(screen.getByRole("link", { name: "Reload" }).getAttribute("href")).toBe("/member");
    expect(screen.queryByRole("heading", { name: "Which event are you here for?" })).toBeNull();
    expect(screen.queryByText("No event is open right now. Check back soon.")).toBeNull();
  });
});
