import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { ForgetEventSelection, RememberEventSelection } from "./remember-event-selection";

const EVENT_A = "11111111-1111-4111-8111-111111111111:2027";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

describe("RememberEventSelection (#2509 review)", () => {
  afterEach(() => cleanup());

  it("submits a selection once across re-renders that pass a new actions object", () => {
    const remember = vi.fn().mockResolvedValue(undefined);
    const view = render(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    // What the layout does after the cookie write re-renders it: same selection, new actions object.
    view.rerender(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    view.rerender(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    expect(remember).toHaveBeenCalledTimes(1);
    expect(remember).toHaveBeenCalledWith(EVENT_A);
  });

  it("submits again only when the selection changes", () => {
    const remember = vi.fn().mockResolvedValue(undefined);
    const view = render(<RememberEventSelection value={EVENT_A} actions={{ rememberEventSelection: remember }} />);
    view.rerender(<RememberEventSelection value={EVENT_B} actions={{ rememberEventSelection: remember }} />);
    expect(remember.mock.calls).toEqual([[EVENT_A], [EVENT_B]]);
  });
});

describe("ForgetEventSelection (#2509 review round 4)", () => {
  afterEach(() => cleanup());

  it("clears the refused remembered value once across re-renders", () => {
    const forget = vi.fn().mockResolvedValue(undefined);
    const view = render(<ForgetEventSelection value={EVENT_A} actions={{ forgetEventSelection: forget }} />);
    view.rerender(<ForgetEventSelection value={EVENT_A} actions={{ forgetEventSelection: forget }} />);
    expect(forget.mock.calls).toEqual([[EVENT_A]]);
  });
});
