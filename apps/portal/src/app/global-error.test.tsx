// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  getClient: vi.fn(),
  captureException: vi.fn(),
  showReportDialog: vi.fn(),
}));
vi.mock("@sentry/nextjs", () => sdk);
vi.mock("next/error", () => ({ default: () => <p>Crash screen</p> }));

import GlobalError from "./global-error";

describe("GlobalError reporting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.getClient.mockReturnValue({
      getDsn: () => ({ publicKey: "test" }),
      getOptions: () => ({ enabled: true }),
    });
    sdk.captureException.mockReturnValue("event-id");
  });

  afterEach(cleanup);

  it.each([
    ["missing client", undefined],
    ["missing DSN", { getDsn: () => undefined, getOptions: () => ({ enabled: true }) }],
    ["disabled client", { getDsn: () => ({ publicKey: "test" }), getOptions: () => ({ enabled: false }) }],
  ])("does not offer a report for a %s", (_name, client) => {
    sdk.getClient.mockReturnValue(client);
    render(<GlobalError error={new Error("Failure")} />, { container: document });
    expect(screen.queryByRole("button", { name: "Report this problem" })).toBeNull();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("does not offer a report for a filtered exception", () => {
    render(<GlobalError error={new Error("NEXT_NOT_FOUND")} />, { container: document });
    expect(screen.queryByRole("button", { name: "Report this problem" })).toBeNull();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it("links an accepted exception to its report dialog", () => {
    const error = new Error("Failed to save member");
    render(<GlobalError error={error} />, { container: document });
    fireEvent.click(screen.getByRole("button", { name: "Report this problem" }));
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    expect(sdk.showReportDialog).toHaveBeenCalledWith({ eventId: "event-id" });
  });

  it("clears a previous report when the next exception is filtered", () => {
    const view = render(<GlobalError error={new Error("Failure")} />, { container: document });
    expect(screen.getByRole("button", { name: "Report this problem" })).toBeTruthy();
    view.rerender(<GlobalError error={new Error("NEXT_NOT_FOUND")} />);
    expect(screen.queryByRole("button", { name: "Report this problem" })).toBeNull();
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });
});
