// @vitest-environment jsdom

import type { ButtonHTMLAttributes, ImgHTMLAttributes } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AttendanceGate } from "./attendance-gate";

const refresh = vi.fn();
const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("next/image", () => ({
  default: ({
    priority: _priority,
    alt = "",
    ...rest
  }: ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    // biome-ignore lint/performance/noImgElement: test-only Next Image shim
    return <img alt={alt} {...rest} />;
  },
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({
    children,
    variant: _variant,
    size: _size,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

describe("AttendanceGate", () => {
  it("does not render raw query text returned by the server action", async () => {
    const setAttendanceResponse = vi.fn().mockResolvedValue({
      success: false,
      error: "Failed query: insert into member_camp_years ...",
      code: "UNKNOWN",
    });

    render(<AttendanceGate memberName="Jane" actions={{ setAttendanceResponse }} />);

    fireEvent.click(screen.getByRole("button", { name: /yes, i'm attending/i }));

    await waitFor(() => {
      expect(screen.getByText("We couldn't save your attendance response. Please try again in a moment.")).toBeTruthy();
    });
    expect(screen.queryByText(/Failed query/)).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("logs thrown action failures and shows the same safe error", async () => {
    const error = new Error("Failed query: select * from member_camp_years");
    const setAttendanceResponse = vi.fn().mockRejectedValue(error);

    render(<AttendanceGate memberName="Jane" actions={{ setAttendanceResponse }} />);

    fireEvent.click(screen.getByRole("button", { name: /yes, i'm attending/i }));

    await waitFor(() => {
      expect(mockLogError).toHaveBeenCalledWith(error, { action: "attendanceGate.setAttendanceResponse" });
    });
    expect(screen.getByText("We couldn't save your attendance response. Please try again in a moment.")).toBeTruthy();
    expect(screen.queryByText(/Failed query/)).toBeNull();
  });
});
