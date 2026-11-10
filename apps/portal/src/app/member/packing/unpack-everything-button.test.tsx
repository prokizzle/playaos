// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UnpackEverythingButton, unpackConfirmMessage } from "./unpack-everything-button";

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

describe("UnpackEverythingButton (playa-0i3qp.11.64)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("names the year and the cross-event, cross-camp reach in the confirmation", () => {
    const message = unpackConfirmMessage(2027);
    expect(message).toContain("2027");
    expect(message).toContain("every event that year");
    expect(message).toContain("every camp you belong to");
  });

  it("does nothing when the member cancels", () => {
    vi.stubGlobal(
      "confirm",
      vi.fn(() => false),
    );
    const unpackEverything = vi.fn();
    render(<UnpackEverythingButton year={2027} actions={{ unpackEverything }} />);
    fireEvent.click(screen.getByRole("button"));
    expect(unpackEverything).not.toHaveBeenCalled();
  });

  it("unpacks after confirmation and reports the count", async () => {
    const confirmMock = vi.fn(() => true);
    vi.stubGlobal("confirm", confirmMock);
    const unpackEverything = vi
      .fn()
      .mockResolvedValue({ success: true, data: { unpacked: 3, unplaced: 2, year: 2027 } });
    render(<UnpackEverythingButton year={2027} actions={{ unpackEverything }} />);
    fireEvent.click(screen.getByRole("button"));
    expect(confirmMock).toHaveBeenCalledWith(unpackConfirmMessage(2027));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Unpacked 3 items for 2027."));
  });

  it("shows the action's error", async () => {
    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );
    const unpackEverything = vi.fn().mockResolvedValue({ success: false, error: "Event is not available" });
    render(<UnpackEverythingButton year={2027} actions={{ unpackEverything }} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Event is not available"));
  });
});
