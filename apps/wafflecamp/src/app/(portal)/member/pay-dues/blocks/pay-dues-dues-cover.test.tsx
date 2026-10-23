import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";

import { PayDuesDuesCover } from "./pay-dues-dues-cover";

describe("PayDuesDuesCover", () => {
  const blok = {
    _uid: "budget",
    component: "pay_dues_dues_cover",
  } satisfies PayDuesBlok;

  it("shows the budget anchor, base contribution gap, and category breakdown", () => {
    render(<PayDuesDuesCover blok={blok} />);

    expect(screen.getByRole("heading", { name: "What it costs to run camp" })).toBeInTheDocument();
    expect(screen.getByText("$90,900")).toBeInTheDocument();
    expect(screen.getByText("$2,020")).toBeInTheDocument();
    expect(screen.getByText("$46,125 short")).toBeInTheDocument();
    expect(screen.getByText("Power and fuel")).toBeInTheDocument();
    expect(screen.getByText("Leave no trace")).toBeInTheDocument();
    expect(screen.queryByText("The Whipped Cream Dream")).not.toBeInTheDocument();
  });
});
