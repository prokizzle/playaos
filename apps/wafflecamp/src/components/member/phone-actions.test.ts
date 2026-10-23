import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockIsPhoneVerificationEnabled, mockLogDebug, mockLogError } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockIsPhoneVerificationEnabled: vi.fn(),
  mockLogDebug: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/sms/phone-verification", () => ({
  PHONE_VERIFICATION_UNAVAILABLE_MESSAGE:
    "Phone verification is temporarily unavailable because SMS delivery is not configured.",
  isPhoneVerificationEnabled: mockIsPhoneVerificationEnabled,
}));

vi.mock("@/lib/errors/logger", () => ({
  logDebug: mockLogDebug,
  logError: mockLogError,
}));

import { PHONE_VERIFICATION_UNAVAILABLE_MESSAGE } from "@/lib/sms/phone-verification";

import { requestPhoneVerification, verifyPhoneOTP } from "./phone-actions";

describe("phone verification actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsPhoneVerificationEnabled.mockReturnValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not create OTP rows when SMS delivery is unavailable", async () => {
    const result = await requestPhoneVerification("user-1", "+15551234567");

    expect(result).toEqual({ error: PHONE_VERIFICATION_UNAVAILABLE_MESSAGE });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("does not verify OTPs when SMS delivery is unavailable", async () => {
    const result = await verifyPhoneOTP("user-1", "123456");

    expect(result).toEqual({ error: PHONE_VERIFICATION_UNAVAILABLE_MESSAGE });
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("validates phone numbers when SMS delivery is enabled", async () => {
    mockIsPhoneVerificationEnabled.mockReturnValue(true);
    const from = vi.fn();
    mockCreateClient.mockResolvedValue({ from });

    const result = await requestPhoneVerification("user-1", "123");

    expect(result).toEqual({ error: "Please enter a valid phone number" });
    expect(from).not.toHaveBeenCalled();
  });

  it("stores normalized OTP requests when SMS delivery is enabled", async () => {
    mockIsPhoneVerificationEnabled.mockReturnValue(true);
    vi.spyOn(Math, "random").mockReturnValue(0.123456);
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => ({ upsert }));
    mockCreateClient.mockResolvedValue({ from });

    const result = await requestPhoneVerification("user-1", "(555) 123-4567");

    expect(result).toEqual({ success: true });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        phone_number: "+15551234567",
        otp_code: "211110",
        verification_attempts: 0,
        verified_at: null,
      }),
      { onConflict: "user_id" },
    );
    expect(mockLogDebug).toHaveBeenCalledWith("Phone verification OTP generated", {
      action: "requestPhoneVerification",
      userId: "user-1",
    });
  });

  it("verifies matching OTPs when SMS delivery is enabled", async () => {
    mockIsPhoneVerificationEnabled.mockReturnValue(true);
    const verification = {
      verified_at: null,
      verification_attempts: 0,
      otp_expires_at: new Date(Date.now() + 60_000).toISOString(),
      otp_code: "123456",
    };
    const single = vi.fn().mockResolvedValue({ data: verification, error: null });
    const fetchEq = vi.fn(() => ({ single }));
    const select = vi.fn(() => ({ eq: fetchEq }));
    const updateEq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq: updateEq }));
    const from = vi.fn(() => ({ select, update }));
    mockCreateClient.mockResolvedValue({ from });

    const result = await verifyPhoneOTP("user-1", "123456");

    expect(result).toEqual({ success: true });
    expect(update).toHaveBeenCalledWith({
      verified_at: expect.any(String),
      otp_code: null,
    });
    expect(updateEq).toHaveBeenCalledWith("user_id", "user-1");
  });
});
