import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequestPhoneVerification, mockVerifyPhoneOTP } = vi.hoisted(() => ({
  mockRequestPhoneVerification: vi.fn(),
  mockVerifyPhoneOTP: vi.fn(),
}));

vi.mock("@/lib/sms/phone-verification", () => ({
  PHONE_VERIFICATION_UNAVAILABLE_MESSAGE:
    "Phone verification is temporarily unavailable because SMS delivery is not configured.",
  isPhoneVerificationEnabled: () => true,
}));

vi.mock("./phone-actions", () => ({
  requestPhoneVerification: mockRequestPhoneVerification,
  verifyPhoneOTP: mockVerifyPhoneOTP,
}));

import { PhoneVerification } from "./phone-verification";

describe("PhoneVerification enabled flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("submits a phone number and moves to OTP entry", async () => {
    mockRequestPhoneVerification.mockResolvedValue({ success: true });

    render(<PhoneVerification userId="user-1" />);

    fireEvent.change(screen.getByLabelText("Phone Number"), { target: { value: "(555) 123-4567" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    await screen.findByLabelText("Verification Code");
    expect(mockRequestPhoneVerification).toHaveBeenCalledWith("user-1", "(555) 123-4567");
  });

  it("shows OTP verification errors", async () => {
    mockRequestPhoneVerification.mockResolvedValue({ success: true });
    mockVerifyPhoneOTP.mockResolvedValue({ error: "Invalid verification code. Please try again." });

    render(<PhoneVerification userId="user-1" />);

    fireEvent.change(screen.getByLabelText("Phone Number"), { target: { value: "+15551234567" } });
    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));
    await screen.findByLabelText("Verification Code");

    fireEvent.change(screen.getByLabelText("Verification Code"), { target: { value: "111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));

    await waitFor(() => {
      expect(mockVerifyPhoneOTP).toHaveBeenCalledWith("user-1", "111111");
    });
    expect(screen.getByText("Invalid verification code. Please try again.")).toBeInTheDocument();
  });
});
