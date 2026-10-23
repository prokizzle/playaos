import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sms/phone-verification", () => ({
  PHONE_VERIFICATION_UNAVAILABLE_MESSAGE:
    "Phone verification is temporarily unavailable because SMS delivery is not configured.",
  isPhoneVerificationEnabled: () => false,
}));

vi.mock("./phone-actions", () => ({
  requestPhoneVerification: vi.fn(),
  verifyPhoneOTP: vi.fn(),
}));

import { PHONE_VERIFICATION_UNAVAILABLE_MESSAGE } from "@/lib/sms/phone-verification";

import { PhoneVerification } from "./phone-verification";

describe("PhoneVerification", () => {
  it("shows explicit unavailable copy while SMS delivery is not configured", () => {
    render(<PhoneVerification userId="user-1" />);

    expect(screen.getByText(PHONE_VERIFICATION_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send Verification Code" })).not.toBeInTheDocument();
  });
});
