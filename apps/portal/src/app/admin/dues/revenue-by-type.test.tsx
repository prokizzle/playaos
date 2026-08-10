import type { ReactNode } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { RevenueByType } from "./revenue-by-type";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
});

vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <div>
      <h2>{title}</h2>
      {children}
    </div>
  ),
}));

describe("RevenueByType", () => {
  it("opens a detail dialog with members for the clicked dues type", () => {
    render(
      <RevenueByType
        summary={[
          {
            year: 2026,
            duesType: "base_dues",
            displayName: "Base Dues",
            tierPrice: "100",
            memberCount: 1,
            totalCollected: "100",
            paymentCount: 1,
          },
        ]}
        membersByDuesType={{
          base_dues: [{ userId: "u1", name: "Ada Lovelace", email: "ada@x.com", total: 100 }],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("row", { name: /View members for Base Dues/i }));
    expect(screen.getByRole("heading", { name: "Base Dues" })).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@x.com")).toBeInTheDocument();
  });
});
