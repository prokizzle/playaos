import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Stub next/script — we only need to assert that it renders, not actually load the SDK.
vi.mock("next/script", () => ({
  default: ({ src }: { src: string }) => <span data-testid="next-script" data-src={src} />,
}));

import { TurnstileWidget } from "./turnstile-widget";

describe("TurnstileWidget", () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    // Reset the global Cloudflare object stub between tests.
    (window as unknown as { turnstile?: unknown }).turnstile = undefined;
  });
  afterEach(() => cleanup());

  it("renders nothing when NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset (dev fallback)", () => {
    const { container } = render(<TurnstileWidget onVerify={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders the script + container when a site key is provided via prop", () => {
    const { getByTestId, container } = render(<TurnstileWidget onVerify={vi.fn()} siteKey="test-key-from-prop" />);

    const script = getByTestId("next-script");
    expect(script).toHaveAttribute("data-src", expect.stringContaining("challenges.cloudflare.com"));
    expect(script).toHaveAttribute("data-src", expect.stringContaining("render=explicit"));
    // No `onload=` query param — we use Script's onLoad/onReady props instead so
    // multiple widgets on a page don't fight over a shared `window` callback.
    expect(script.getAttribute("data-src")).not.toContain("onload=");

    // Container div for the widget should be present.
    expect(container.querySelector("[id^='turnstile-']")).not.toBeNull();
  });

  it("renders via NEXT_PUBLIC_TURNSTILE_SITE_KEY env var (no prop override)", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "env-test-key";
    const { getByTestId } = render(<TurnstileWidget onVerify={vi.fn()} />);
    expect(getByTestId("next-script")).toBeInTheDocument();
  });

  it("calls window.turnstile.render with the resolved key when the SDK is already loaded", () => {
    const renderMock = vi.fn(() => "widget-id-1");
    const removeMock = vi.fn();
    (window as unknown as { turnstile: object }).turnstile = {
      render: renderMock,
      reset: vi.fn(),
      remove: removeMock,
    };

    render(<TurnstileWidget onVerify={vi.fn()} siteKey="solved-key" />);

    expect(renderMock).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      // Asserting `callback` here too: a regression that drops the wiring
      // would otherwise produce a widget that renders but never fires onVerify.
      expect.objectContaining({
        sitekey: "solved-key",
        size: "flexible",
        callback: expect.any(Function),
      }),
    );
  });

  it("removes the widget on unmount", () => {
    const removeMock = vi.fn();
    (window as unknown as { turnstile: object }).turnstile = {
      render: vi.fn(() => "widget-id-2"),
      reset: vi.fn(),
      remove: removeMock,
    };

    const { unmount } = render(<TurnstileWidget onVerify={vi.fn()} siteKey="x" />);
    unmount();

    expect(removeMock).toHaveBeenCalledWith("widget-id-2");
  });
});
