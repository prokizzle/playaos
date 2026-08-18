import { useEffect } from "react";

import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, useToast } from "./toast";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.clearAllTimers();
  vi.useRealTimers();
});

function Consumer(): null {
  const { toast } = useToast();
  useEffect(() => {
    toast("hello", "success");
  }, [toast]);
  return null;
}

describe("useToast", () => {
  it("throws when used outside ToastProvider", () => {
    const Bad = (): null => {
      useToast();
      return null;
    };

    expect(() => render(<Bad />)).toThrow("useToast must be used within <ToastProvider>");
  });
});

describe("ToastProvider", () => {
  it("shows a toast and removes it after the variant duration", async () => {
    render(
      <ToastProvider>
        <Consumer />
      </ToastProvider>,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(screen.getByRole("alert").className).toContain("slide-in-from-bottom-2");

    await act(async () => {
      vi.advanceTimersByTime(4000);
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("dismisses when the close button is clicked", async () => {
    const DismissTest = (): null => {
      const { toast } = useToast();
      useEffect(() => {
        toast("dismiss-me", "info");
      }, [toast]);
      return null;
    };

    render(
      <ToastProvider>
        <DismissTest />
      </ToastProvider>,
    );

    await act(async () => {
      screen.getByRole("button", { name: "Dismiss" }).click();
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
