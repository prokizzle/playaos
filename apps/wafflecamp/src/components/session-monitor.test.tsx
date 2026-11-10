import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/navigation
const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => "/admin/dashboard",
}));

// Mock supabase client
const unsubscribeMock = vi.fn();
const onAuthStateChangeMock = vi.fn((_callback: (event: string) => void) => ({
  data: { subscription: { unsubscribe: unsubscribeMock } },
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { onAuthStateChange: onAuthStateChangeMock },
  }),
}));

import { SessionMonitor } from "./session-monitor";

describe("SessionMonitor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "location", {
      value: { pathname: "/admin/dashboard" },
      writable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders nothing", () => {
    const { container } = render(<SessionMonitor />);
    expect(container.innerHTML).toBe("");
  });

  it("redirects to login on SIGNED_OUT event", () => {
    render(<SessionMonitor />);
    const callback = onAuthStateChangeMock.mock.calls[0][0];
    callback("SIGNED_OUT");
    expect(replaceMock).toHaveBeenCalledWith("/login?redirect=%2Fadmin%2Fdashboard");
  });

  it("does not redirect on non-SIGNED_OUT events (line 29 false branch)", () => {
    render(<SessionMonitor />);
    const callback = onAuthStateChangeMock.mock.calls[0][0];
    callback("TOKEN_REFRESHED");
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("does not redirect on SIGNED_OUT if already on /login", () => {
    Object.defineProperty(window, "location", {
      value: { pathname: "/login" },
      writable: true,
    });
    render(<SessionMonitor />);
    const callback = onAuthStateChangeMock.mock.calls[0][0];
    callback("SIGNED_OUT");
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("redirects on unhandledrejection with the server-action error", () => {
    render(<SessionMonitor />);
    const event = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(event, "reason", {
      value: new Error("An unexpected response was received from the server."),
    });
    event.preventDefault = vi.fn();

    window.dispatchEvent(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(replaceMock).toHaveBeenCalledWith("/login?redirect=%2Fadmin%2Fdashboard");
  });

  it("does not redirect on unhandledrejection for other errors", () => {
    render(<SessionMonitor />);
    const event = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(event, "reason", {
      value: new Error("Something else went wrong"),
    });

    window.dispatchEvent(event);

    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("does not redirect on unhandledrejection if already on /login", () => {
    Object.defineProperty(window, "location", {
      value: { pathname: "/login" },
      writable: true,
    });
    render(<SessionMonitor />);
    const event = new Event("unhandledrejection") as PromiseRejectionEvent;
    Object.defineProperty(event, "reason", {
      value: new Error("An unexpected response was received from the server."),
    });
    event.preventDefault = vi.fn();

    window.dispatchEvent(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("cleans up listeners on unmount", () => {
    const removeListenerSpy = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<SessionMonitor />);

    unmount();

    expect(unsubscribeMock).toHaveBeenCalled();
    expect(removeListenerSpy).toHaveBeenCalledWith("unhandledrejection", expect.any(Function));
    removeListenerSpy.mockRestore();
  });

  describe("under PLAYAOS_BACKEND=playaos", () => {
    it("never creates the legacy client or listens for legacy auth events", () => {
      const { unmount } = render(<SessionMonitor backend="playaos" />);

      expect(onAuthStateChangeMock).not.toHaveBeenCalled();
      unmount();
      expect(unsubscribeMock).not.toHaveBeenCalled();
    });

    it("keeps the server-action safety net", () => {
      render(<SessionMonitor backend="playaos" />);
      const event = new Event("unhandledrejection") as PromiseRejectionEvent;
      Object.defineProperty(event, "reason", {
        value: new Error("An unexpected response was received from the server."),
      });
      event.preventDefault = vi.fn();

      window.dispatchEvent(event);

      expect(replaceMock).toHaveBeenCalledWith("/login?redirect=%2Fadmin%2Fdashboard");
    });
  });
});
