"use client";

import { useState } from "react";

import { Button, Field, Input } from "@playaos/ui-kit";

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

  if (step === "phone") {
    return (
      <form onSubmit={handleRequestOTP} className="space-y-4">
        <Field htmlFor="phone-input" label="Phone Number" helper="We'll send a verification code to this number.">
          <Input
            id="phone-input"
            type="tel"
            placeholder="+1 (555) 123-4567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
        </Field>

        {error && <div className="text-error text-sm">{error}</div>}

        <Button type="submit" variant="primary" loading={loading} loadingLabel="Sending...">
          Send Verification Code
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={handleVerifyOTP} className="space-y-4">
      <p className="text-sm">
        We sent a verification code to <strong>{phone}</strong>
      </p>

      <Field htmlFor="otp-input" label="Verification Code">
        <Input
          id="otp-input"
          type="text"
          placeholder="123456"
          value={otp}
          onChange={(e) => setOtp(e.target.value)}
          maxLength={6}
          required
        />
      </Field>

      {error && <div className="text-error text-sm">{error}</div>}

      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={loading} loadingLabel="Verifying...">
          Verify
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setStep("phone");
            setOtp("");
          }}
        >
          Change Number
        </Button>
      </div>
    </form>
  );
}
