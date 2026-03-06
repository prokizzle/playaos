import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePaymentSuccess } from "./use-payment-success";

// Mock usePollPayments
const mockUsePollPayments = vi.fn();

vi.mock("@/hooks/use-poll-payments", () => ({
  usePollPayments: (...args: unknown[]) => mockUsePollPayments(...args),
}));

const YEAR = 2026;
const VALID_USER_ID = "00000000-0000-0000-0000-000000000000";

describe("usePaymentSuccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: no payments
    mockUsePollPayments.mockReturnValue({ data: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns false when no payments exist", () => {
    mockUsePollPayments.mockReturnValue({ data: [] });

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("returns true when a matching payment exists", () => {
    mockUsePollPayments.mockReturnValue({
      data: [{ userId: VALID_USER_ID, year: YEAR }],
    });

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(true);
  });

  it("returns false when payment is for a different user", () => {
    mockUsePollPayments.mockReturnValue({
      data: [{ userId: "other-user-id", year: YEAR }],
    });

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("returns false when payment is for a different year", () => {
    mockUsePollPayments.mockReturnValue({
      data: [{ userId: VALID_USER_ID, year: 2025 }],
    });

    const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(result.current).toBe(false);
  });

  it("passes enabled=true to usePollPayments when not yet paid", () => {
    mockUsePollPayments.mockReturnValue({ data: [] });

    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(mockUsePollPayments).toHaveBeenCalledWith({ enabled: true });
  });
});
