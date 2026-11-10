import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Result } from "@/lib/errors/result";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

import type { AttendanceGateActions } from "./attendance-gate";
import { AttendanceGate } from "./attendance-gate";

function makeActions(overrides?: { setAttendanceResponse?: (r: string) => Promise<Result<void>> }) {
  return {
    setAttendanceResponse: vi
      .fn<AttendanceGateActions["setAttendanceResponse"]>()
      .mockResolvedValue({ success: true, data: undefined }),
    ...overrides,
  };
}

describe("AttendanceGate", () => {
  beforeEach(() => mockRefresh.mockClear());

  it("renders welcome message with member name", () => {
    render(<AttendanceGate memberName="Alice" actions={makeActions()} />);
    expect(screen.getByText(/welcome back/i)).toBeDefined();
    expect(screen.getByText(/hi, alice/i)).toBeDefined();
  });

  it("renders welcome message without name when empty string", () => {
    render(<AttendanceGate memberName="" actions={makeActions()} />);
    expect(screen.getByText(/welcome back/i)).toBeDefined();
  });

  it("renders all three response buttons", () => {
    render(<AttendanceGate memberName="Bob" actions={makeActions()} />);
    expect(screen.getByRole("button", { name: /yes, i'm attending/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /not this year/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /not sure yet/i })).toBeDefined();
  });

  it("calls setAttendanceResponse with 'attending' and refreshes on success", async () => {
    const actions = makeActions();
    render(<AttendanceGate memberName="Bob" actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /yes, i'm attending/i }));
    await waitFor(() => {
      expect(actions.setAttendanceResponse).toHaveBeenCalledWith("attending");
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
  });

  it("calls setAttendanceResponse with 'not_attending'", async () => {
    const actions = makeActions();
    render(<AttendanceGate memberName="Bob" actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /not this year/i }));
    await waitFor(() => {
      expect(actions.setAttendanceResponse).toHaveBeenCalledWith("not_attending");
    });
  });

  it("calls setAttendanceResponse with 'undecided'", async () => {
    const actions = makeActions();
    render(<AttendanceGate memberName="Bob" actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /not sure yet/i }));
    await waitFor(() => {
      expect(actions.setAttendanceResponse).toHaveBeenCalledWith("undecided");
    });
  });

  it("shows error message when action fails", async () => {
    const actions = makeActions({
      setAttendanceResponse: vi.fn().mockResolvedValue({
        success: false,
        error: "Network error",
        code: "UNKNOWN",
      }),
    });
    render(<AttendanceGate memberName="Bob" actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /not this year/i }));
    await waitFor(() => {
      expect(screen.getByText(/network error/i)).toBeDefined();
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("shows fallback error when error field is missing", async () => {
    const actions = makeActions({
      // biome-ignore lint/suspicious/noExplicitAny: test mock
      setAttendanceResponse: vi.fn().mockResolvedValue({ success: false, code: "UNKNOWN" } as any),
    });
    render(<AttendanceGate memberName="Bob" actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /not this year/i }));
    await waitFor(() => {
      expect(screen.getByText(/something went wrong/i)).toBeDefined();
    });
  });

  it("disables buttons while submitting", async () => {
    let resolve!: (v: Result<void>) => void;
    const pending = new Promise<Result<void>>((r) => {
      resolve = r;
    });
    const actions = makeActions({ setAttendanceResponse: vi.fn().mockReturnValue(pending) });
    render(<AttendanceGate memberName="Bob" actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /not this year/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /not this year/i })).toHaveProperty("disabled", true);
    });

    resolve({ success: true, data: undefined });
  });
});
