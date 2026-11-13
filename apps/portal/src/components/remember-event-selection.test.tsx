// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError }));

import { RememberEventSelection } from "./remember-event-selection";

const EVENT_A = "11111111-1111-4111-8111-111111111111";

describe("RememberEventSelection (playa-0i3qp.11.124)", () => {
  afterEach(() => {
    cleanup();
    logError.mockReset();
  });

  it("submits a value once across re-renders that pass a new actions object", () => {
    const remember = vi.fn().mockResolvedValue(undefined);
    const view = render(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    // What the layout does after the cookie write re-renders it: same value, new actions object.
    view.rerender(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    view.rerender(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    expect(remember).toHaveBeenCalledTimes(1);
    expect(remember).toHaveBeenCalledWith(EVENT_A);
  });

  it("submits again only when the value changes, a clear included", () => {
    const remember = vi.fn().mockResolvedValue(undefined);
    const view = render(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    view.rerender(<RememberEventSelection value="year:2026" actions={{ rememberEventSelection: remember }} />);
    view.rerender(<RememberEventSelection value="" actions={{ rememberEventSelection: remember }} />);
    expect(remember.mock.calls).toEqual([[EVENT_A], ["year:2026"], [""]]);
  });

  it("uses the latest actions for a new value", () => {
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);
    const view = render(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: first }} />);
    view.rerender(<RememberEventSelection value="year:2026" actions={{ rememberEventSelection: second }} />);
    expect(first.mock.calls).toEqual([[EVENT_A]]);
    expect(second.mock.calls).toEqual([["year:2026"]]);
  });

  it("logs a failed write instead of throwing", async () => {
    const failure = new Error("cookie write failed");
    render(
      <RememberEventSelection
        value={EVENT_A}
        actions={{ rememberEventSelection: vi.fn().mockRejectedValue(failure) }}
      />,
    );
    await waitFor(() => expect(logError).toHaveBeenCalledWith(failure, { action: "RememberEventSelection" }));
  });
});
