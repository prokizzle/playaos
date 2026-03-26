import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePaymentSuccess } from "./use-payment-success";

// Mock useRealtimePayments
const mockUseRealtimePayments = vi.fn();

vi.mock("@/hooks/use-realtime-payments", () => ({
  useRealtimePayments: (...args: unknown[]) => mockUseRealtimePayments(...args),
}));

const YEAR = 2026;
const VALID_USER_ID = "00000000-0000-0000-0000-000000000000";

describe("usePaymentSuccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: no payments
    mockUseRealtimePayments.mockReturnValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns false when no payments exist", () => {
    mockUseRealtimePayments.mockReturnValue([]);

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("returns true when a matching payment exists", () => {
    mockUseRealtimePayments.mockReturnValue([{ userId: VALID_USER_ID, year: YEAR }]);

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(true);
  });

  it("returns false when payment is for a different user", () => {
    mockUseRealtimePayments.mockReturnValue([{ userId: "other-user-id", year: YEAR }]);

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("returns false when payment is for a different year", () => {
    mockUseRealtimePayments.mockReturnValue([{ userId: VALID_USER_ID, year: 2025 }]);

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("passes enabled=true to useRealtimePayments when not yet paid", () => {
    mockUseRealtimePayments.mockReturnValue([]);

    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(mockUseRealtimePayments).toHaveBeenCalledWith({ initialData: [], userId: VALID_USER_ID, enabled: true });
  });

  it("passes enabled=false to useRealtimePayments after payment is detected", () => {
    // First render returns a matching payment, triggering paid=true
    mockUseRealtimePayments.mockReturnValue([{ userId: VALID_USER_ID, year: YEAR }]);

    const { rerender } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    // After detecting the payment, the hook should call useRealtimePayments with enabled=false
    rerender();

    const calls = mockUseRealtimePayments.mock.calls;
    const lastCall = calls[calls.length - 1][0] as { enabled: boolean };
    expect(lastCall.enabled).toBe(false);
  });
});
