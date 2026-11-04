// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ParticipationRoster, type RosterEntry } from "./participation-roster";

const rows: RosterEntry[] = [
  {
    id: "p-1",
    name: "Ada",
    email: "ada@x",
    status: "legacy_unknown",
    decisions: ["confirmed", "waitlisted", "declined"],
  },
  { id: "p-2", name: "Bo", email: "bo@x", status: "confirmed", decisions: [] },
];

describe("ParticipationRoster", () => {
  it("offers only the decisions each row allows, labelled per participant", () => {
    render(<ParticipationRoster eventId="event-1" rows={rows} actions={{ decide: vi.fn() }} />);

    expect(screen.getByRole("button", { name: "Confirm Ada" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Waitlist Ada" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decline Ada" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bo$/ })).toBeNull();
    expect(screen.getByText("Status unknown (imported)")).toBeTruthy();
  });

  it("sends the rendered event with the decision", async () => {
    const decide = vi.fn().mockResolvedValue({ success: true, data: {} });
    render(<ParticipationRoster eventId="event-1" rows={rows} actions={{ decide }} />);

    fireEvent.click(screen.getByRole("button", { name: "Confirm Ada" }));

    await waitFor(() => expect(decide).toHaveBeenCalledWith("event-1", "p-1", "confirmed"));
  });

  it("shows the action's error", async () => {
    const decide = vi
      .fn()
      .mockResolvedValue({ success: false, error: "A declined participation cannot be confirmed." });
    render(<ParticipationRoster eventId="event-1" rows={rows} actions={{ decide }} />);

    fireEvent.click(screen.getByRole("button", { name: "Decline Ada" }));

    expect((await screen.findByRole("alert")).textContent).toContain("cannot be confirmed");
  });

  it("keeps an earlier row disabled while a later row's decision is pending", async () => {
    const pending = [rows[0], { ...rows[0], id: "p-3", name: "Cy", email: "cy@x" }];
    const resolvers = new Map<string, (value: { success: true }) => void>();
    const decide = vi.fn(
      (_eventId: string, participationId: string) =>
        new Promise<{ success: true }>((resolve) => resolvers.set(participationId, resolve)),
    );
    render(<ParticipationRoster eventId="event-1" rows={pending} actions={{ decide }} />);

    fireEvent.click(screen.getByRole("button", { name: "Confirm Ada" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Cy" }));

    await waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Confirm Ada" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Confirm Cy" }).hasAttribute("disabled")).toBe(true);

    resolvers.get("p-3")?.({ success: true });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Confirm Cy" }).hasAttribute("disabled")).toBe(false),
    );
    expect(screen.getByRole("button", { name: "Confirm Ada" }).hasAttribute("disabled")).toBe(true);
  });

  it("explains an empty roster", () => {
    render(<ParticipationRoster eventId="event-1" rows={[]} actions={{ decide: vi.fn() }} />);
    expect(screen.getByText(/No one is participating/)).toBeTruthy();
  });
});
