import type { DuesEngagementFunnelData } from "@playa-os/portal-data/queries/dues-attendance-segments";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DuesEngagementFunnel } from "./dues-engagement-funnel";

const funnel: DuesEngagementFunnelData = {
  totalMembers: 20,
  attending: 12,
  attendingPaidBase: 9,
  attendingRate: 60,
  attendingPaidRate: 75,
};

describe("DuesEngagementFunnel", () => {
  it("renders the three funnel stages with counts", () => {
    render(<DuesEngagementFunnel funnel={funnel} />);
    expect(screen.getByText("Total members")).toBeInTheDocument();
    expect(screen.getByText("Confirmed attending")).toBeInTheDocument();
    expect(screen.getByText("Attending & paid base dues")).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
  });

  it("shows stage-over-previous percentages for non-baseline stages", () => {
    render(<DuesEngagementFunnel funnel={funnel} />);
    expect(screen.getByText("60% of previous")).toBeInTheDocument();
    expect(screen.getByText("75% of previous")).toBeInTheDocument();
  });

  it("renders an empty-state note when there are no members", () => {
    render(
      <DuesEngagementFunnel
        funnel={{ totalMembers: 0, attending: 0, attendingPaidBase: 0, attendingRate: 0, attendingPaidRate: 0 }}
      />,
    );
    expect(screen.getByText("No members for the active year yet.")).toBeInTheDocument();
  });
});
