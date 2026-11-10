import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./dismiss-duplicate", () => ({ dismissDuplicate: vi.fn() }));
vi.mock("./merge-accounts", () => ({ mergeAccounts: vi.fn() }));
vi.mock("./merge-wizard", () => ({ MergeWizard: () => null }));

import type { DuplicateGroup, DuplicateProfile } from "./detect-duplicates";
import { DuplicatesTab } from "./duplicates-tab";

function profile(id: string, firstName: string, lastName: string): DuplicateProfile {
  return {
    id,
    firstName,
    lastName,
    email: "jane@example.com",
    status: "active",
    role: "member",
    supabaseUserId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    applicationCount: 0,
    campYears: [],
  };
}

describe("DuplicatesTab (playa-0i3qp.11.77)", () => {
  it("labels an email group and shows the email as written", () => {
    const groups: DuplicateGroup[] = [
      {
        normalizedName: "jane@example.com",
        distance: 0,
        matchedBy: "email",
        profiles: [profile("p1", "Jane", "Doe"), profile("p2", "Janie", "Smith")],
      },
    ];
    render(<DuplicatesTab groups={groups} />);

    expect(screen.getByText("Same email")).toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "jane@example.com" });
    expect(heading).not.toHaveClass("capitalize");
  });

  it("does not label a name group as an email match", () => {
    const groups: DuplicateGroup[] = [
      {
        normalizedName: "jane doe",
        distance: 0,
        matchedBy: "name",
        profiles: [profile("p1", "Jane", "Doe"), profile("p2", "Jane", "Doe")],
      },
    ];
    render(<DuplicatesTab groups={groups} />);

    expect(screen.queryByText("Same email")).toBeNull();
    expect(screen.getByRole("heading", { name: "jane doe" })).toHaveClass("capitalize");
  });

  it("names both profiles in each pair action of a three-profile email group", () => {
    const groups: DuplicateGroup[] = [
      {
        normalizedName: "jane@example.com",
        distance: 0,
        matchedBy: "email",
        profiles: [profile("p1", "Jane", "Doe"), profile("p2", "Janie", "Smith"), profile("p3", "J", "Roe")],
      },
    ];
    render(<DuplicatesTab groups={groups} />);

    const labels = ["Jane Doe", "Janie Smith", "J Roe"].map((name) => `${name} (jane@example.com)`);
    for (const [a, b] of [
      [labels[0], labels[1]],
      [labels[0], labels[2]],
      [labels[1], labels[2]],
    ]) {
      // The arrow sits in its own span, so match the label span's whole text.
      const label = `${a} <-> ${b}`;
      expect(screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === label)).toBeInTheDocument();
    }
  });
});
