"use client";

import { useState } from "react";

import { isPhoneVerificationEnabled, PHONE_VERIFICATION_UNAVAILABLE_MESSAGE } from "@/lib/sms/phone-verification";

import { requestPhoneVerification, verifyPhoneOTP } from "./phone-actions";

interface PhoneVerificationProps {
  userId: string;
  existingPhone?: string | null;
}

export function PhoneVerification({ userId, existingPhone }: PhoneVerificationProps) {
  const [step, setStep] = useState<"phone" | "otp">(existingPhone ? "otp" : "phone");
  const [phone, setPhone] = useState(existingPhone || "");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleRequestOTP(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const result = await requestPhoneVerification(userId, phone);

    setLoading(false);
    if (result.error) {
      setError(result.error);
    } else {
      setStep("otp");
    }
  }

  async function handleVerifyOTP(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const result = await verifyPhoneOTP(userId, otp);

    setLoading(false);
    if (result.error) {
      setError(result.error);
    } else {
      setSuccess(true);
      // Reload the page to show verified state
      window.location.reload();
    }
  }

  if (success) {
    return (
      <div className="alert alert-success">
        <span>Phone verified successfully!</span>
      </div>
    );
  }

  if (!isPhoneVerificationEnabled()) {
    return (
      <div role="alert" className="alert alert-warning">
        <span>{PHONE_VERIFICATION_UNAVAILABLE_MESSAGE}</span>
      </div>
    );
  }

  if (step === "phone") {
    return (
      <form onSubmit={handleRequestOTP} className="space-y-4">
        <fieldset className="fieldset">
          <label htmlFor="phone-input" className="fieldset-legend">
            Phone Number
          </label>
          <input
            id="phone-input"
            type="tel"
            className="input input-bordered w-full"
            placeholder="+1 (555) 123-4567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          <p className="mt-1 text-base-content/60 text-xs">We&apos;ll send a verification code to this number.</p>
        </fieldset>

        {error && <div className="text-error text-sm">{error}</div>}

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Sending..." : "Send Verification Code"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleVerifyOTP} className="space-y-4">
      <p className="text-sm">
        We sent a verification code to <strong>{phone}</strong>
      </p>

      <fieldset className="fieldset">
        <label htmlFor="otp-input" className="fieldset-legend">
          Verification Code
        </label>
        <input
          id="otp-input"
          type="text"
          className="input input-bordered w-full"
          placeholder="123456"
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          maxLength={6}
          required
        />
      </fieldset>

      {error && <div className="text-error text-sm">{error}</div>}

      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Verifying..." : "Verify"}
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => {
            setStep("phone");
            setOtp("");
          }}
        >
          Change Number
        </button>
      </div>
    </form>
  );
}
