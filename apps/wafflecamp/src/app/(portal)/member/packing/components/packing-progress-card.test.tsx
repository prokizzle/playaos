import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PackingProgressCard } from "./packing-progress-card";

describe("PackingProgressCard", () => {
  it("renders progress and status counts", () => {
    render(
      <PackingProgressCard
        progress={42}
        stats={{
          total: 10,
          review: 2,
          campHas: 1,
          have: 3,
          need: 2,
          nope: 1,
          packed: 1,
        }}
      />,
    );

    expect(screen.getByText("42%")).toBeInTheDocument();
    expect(screen.getByText("2 to review")).toBeInTheDocument();
    expect(screen.getByText("1 camp has")).toBeInTheDocument();
    expect(screen.getByText("3 have")).toBeInTheDocument();
    expect(screen.getByText("2 need")).toBeInTheDocument();
    expect(screen.getByText("1 nope")).toBeInTheDocument();
    expect(screen.getByText("1 packed")).toBeInTheDocument();
  });
});
