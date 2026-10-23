import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createWidget: vi.fn(), setUser: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({
  setUser: mocks.setUser,
  getFeedback: () => ({ createWidget: mocks.createWidget }),
}));

import { SentryFeedbackWidget } from "./sentry-feedback-widget";

it("mounts and removes feedback as viewport crosses desktop breakpoint", () => {
  const removeFromDom = vi.fn();
  mocks.createWidget.mockReturnValue({ removeFromDom });
  let listener: (() => void) | undefined;
  const media = {
    matches: false,
    addEventListener: vi.fn((_: string, fn: () => void) => {
      listener = fn;
    }),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal("matchMedia", () => media);
  const { unmount } = render(<SentryFeedbackWidget user={{ id: "1", name: "Member", email: "m@example.com" }} />);
  expect(mocks.createWidget).not.toHaveBeenCalled();
  act(() => {
    media.matches = true;
    listener?.();
  });
  expect(mocks.createWidget).toHaveBeenCalledOnce();
  act(() => {
    media.matches = false;
    listener?.();
  });
  expect(removeFromDom).toHaveBeenCalledOnce();
  unmount();
  expect(media.removeEventListener).toHaveBeenCalled();
  vi.unstubAllGlobals();
});
