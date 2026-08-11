// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TurnstileWidget } from "./turnstile-widget";

const renderMock = vi.fn();
const removeMock = vi.fn();

vi.mock("next/script", () => ({
  default: ({ onReady, onLoad }: { onReady?: () => void; onLoad?: () => void }) => {
    onReady?.();
    onLoad?.();
    return null;
  },
}));

describe("TurnstileWidget", () => {
  beforeEach(() => {
    renderMock.mockReset();
    removeMock.mockReset();
    renderMock.mockReturnValue("widget-id-1");
    window.turnstile = {
      render: renderMock,
      reset: vi.fn(),
      remove: removeMock,
    };
  });

  afterEach(() => {
    delete window.turnstile;
  });

  it("renders nothing when no site key is configured", () => {
    const { container } = render(<TurnstileWidget onVerify={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    expect(renderMock).not.toHaveBeenCalled();
  });

  it("mounts Turnstile with verify and expire callbacks", async () => {
    const onVerify = vi.fn();
    const onExpire = vi.fn();

    render(<TurnstileWidget siteKey="test-site-key" onVerify={onVerify} onExpire={onExpire} />);

    await waitFor(() => expect(renderMock).toHaveBeenCalledTimes(1));

    const options = renderMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(options).toMatchObject({
      sitekey: "test-site-key",
      size: "flexible",
    });
    expect(typeof options.callback).toBe("function");
    expect(typeof options["expired-callback"]).toBe("function");
    expect(typeof options["error-callback"]).toBe("function");

    (options.callback as (token: string) => void)("token-abc");
    expect(onVerify).toHaveBeenCalledWith("token-abc");

    (options["expired-callback"] as () => void)();
    (options["error-callback"] as () => void)();
    expect(onExpire).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[id^='turnstile-']")).toBeInTheDocument();
  });

  it("removes the widget on unmount", async () => {
    const { unmount } = render(<TurnstileWidget siteKey="test-site-key" onVerify={vi.fn()} />);

    await waitFor(() => expect(renderMock).toHaveBeenCalled());
    unmount();

    expect(removeMock).toHaveBeenCalledWith("widget-id-1");
  });
});
