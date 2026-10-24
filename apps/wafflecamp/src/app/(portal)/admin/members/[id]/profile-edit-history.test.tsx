import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProfileEditHistory } from "./profile-edit-history";

describe("shared member profile edit history", () => {
  it("preserves host field/value formatting in the shared activity feed", () => {
    render(
      <ProfileEditHistory
        logs={[
          {
            id: "edit",
            editorName: "Camp Admin",
            createdAt: "2027-08-25T12:00:00Z",
            changes: {
              first_name: { from: "Jane", to: "Janet" },
              has_epipen: { from: false, to: true },
              team_interests: { from: [], to: ["kitchen", "power"] },
              social_media: { from: null, to: { instagram: "camper" } },
            },
          },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "Edit History" })).toBeInTheDocument();
    expect(screen.getByText("Camp Admin")).toBeInTheDocument();
    expect(screen.getByText("First Name")).toBeInTheDocument();
    expect(screen.getByText("Jane")).toHaveClass("line-through");
    expect(screen.getByText("Janet")).toBeInTheDocument();
    expect(screen.getByText("No")).toBeInTheDocument();
    expect(screen.getByText("Yes")).toBeInTheDocument();
    expect(screen.getByText("kitchen, power")).toBeInTheDocument();
    expect(screen.getByText('{"instagram":"camper"}')).toBeInTheDocument();
    expect(screen.getByText(/Aug 25, 2027/)).toBeInTheDocument();
  });

  it("distinguishes unavailable history from a successful empty history", () => {
    const { rerender } = render(<ProfileEditHistory logs={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Edit history is unavailable");
    expect(screen.queryByText("No activity yet.")).not.toBeInTheDocument();
    rerender(<ProfileEditHistory logs={[]} />);
    expect(screen.queryByRole("heading", { name: "Edit History" })).not.toBeInTheDocument();
  });
});
