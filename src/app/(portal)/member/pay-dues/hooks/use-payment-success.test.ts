import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePaymentSuccess } from "./use-payment-success";

// Mock Supabase client
const mockSubscribe = vi.fn();
const mockRemoveChannel = vi.fn();

const mockOn = vi.fn().mockImplementation(() => ({
  on: mockOn,
  subscribe: mockSubscribe,
}));

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
});

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
  }),
}));

const YEAR = 2026;
const VALID_USER_ID = "00000000-0000-0000-0000-000000000000";

describe("usePaymentSuccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("subscribes to dues_payments for a valid UUID userId", () => {
    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(mockChannel).toHaveBeenCalledWith(`dues-paid-${VALID_USER_ID}`);
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "dues_payments",
        filter: `user_id=eq.${VALID_USER_ID}`,
      },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("does not subscribe when userId is not a valid UUID (e.g. Storyblok preview)", () => {
    renderHook(() => usePaymentSuccess("preview", YEAR));

    expect(mockChannel).not.toHaveBeenCalled();
    expect(mockOn).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
    expect(mockRemoveChannel).not.toHaveBeenCalled();
  });
});
