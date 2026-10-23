import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { DashboardChecklist } from "./DashboardChecklist";

it("preserves supplied order/status and only offers actions for unfinished requirements", () => {
  render(
    <DashboardChecklist
      items={[
        { id: "pending", label: "Manual review", status: "pending" },
        { id: "done", label: "Paid", status: "complete", href: "/payment" },
        {
          id: "todo",
          label: "Sign agreement",
          status: "incomplete",
          href: "https://camp.example/sign",
          external: true,
          actionLabel: "Review",
        },
      ]}
    />,
  );
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Manual review — Pending");
  expect(screen.getAllByRole("listitem")[1]).toHaveTextContent("Paid — Complete");
  expect(screen.queryByRole("link", { name: "Complete" })).toBeNull();
  expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute("rel", "noopener noreferrer");
});

it("omits status text and decorations when presenting optional suggestions", () => {
  render(
    <DashboardChecklist
      items={[
        { id: "suggestion", label: "Join community", status: "incomplete", href: "/community", actionLabel: "Join" },
      ]}
      showStatus={false}
      renderStatus={() => <span>Status icon</span>}
    />,
  );
  expect(screen.getByRole("listitem")).not.toHaveTextContent("Incomplete");
  expect(screen.queryByText("Status icon")).toBeNull();
  expect(screen.getByRole("link", { name: "Join" })).toHaveAttribute("href", "/community");
});
