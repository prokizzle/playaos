"use server";

import { logDebug, logError } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { isPhoneVerificationEnabled, PHONE_VERIFICATION_UNAVAILABLE_MESSAGE } from "@/lib/sms/phone-verification";
import { createClient } from "@/lib/supabase/server";

// Generate a 6-digit OTP
function generateOTP(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Normalize phone number to E.164 format
function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+${digits}`;
  }
  return phone.startsWith("+") ? phone : `+${digits}`;
}

/** SMS phone verification is hidden under PlayaOS until PLA-1272 (ADR-103 D6). */
function phoneVerificationAvailable(): boolean {
  return globalBackend() !== "playaos" && isPhoneVerificationEnabled();
}

/**
 * Creates or replaces the current user's phone verification challenge when SMS delivery is enabled.
 */
export async function requestPhoneVerification(userId: string, phone: string) {
  if (!phoneVerificationAvailable()) {
    return { error: PHONE_VERIFICATION_UNAVAILABLE_MESSAGE };
  }

  const supabase = await createClient();

  // Normalize phone number
  const normalizedPhone = normalizePhone(phone);

  // Validate phone number (basic check)
  if (normalizedPhone.length < 10) {
    return { error: "Please enter a valid phone number" };
  }

  // Generate OTP
  const otp = generateOTP();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  // Upsert phone verification record
  const { error } = await supabase.from("phone_verifications").upsert(
    {
      user_id: userId,
      phone_number: normalizedPhone,
      otp_code: otp,
      otp_expires_at: expiresAt.toISOString(),
      verification_attempts: 0,
      verified_at: null,
    },
    { onConflict: "user_id" },
  );

  if (error) {
    logError(error, { action: "requestPhoneVerification" });
    return { error: "Failed to send verification code. Please try again." };
  }

  logDebug("Phone verification OTP generated", { action: "requestPhoneVerification", userId });

  return { success: true };
}

/**
 * Validates a submitted phone verification code and marks the current challenge as verified.
 */
export async function verifyPhoneOTP(userId: string, otp: string) {
  if (!phoneVerificationAvailable()) {
    return { error: PHONE_VERIFICATION_UNAVAILABLE_MESSAGE };
  }

  const supabase = await createClient();

  // Get verification record
  const { data: verification, error: fetchError } = await supabase
    .from("phone_verifications")
    .select("*")
    .eq("user_id", userId)
    .single();

  if (fetchError || !verification) {
    return { error: "Verification not found. Please request a new code." };
  }

  // Check if already verified
  if (verification.verified_at) {
    return { success: true, alreadyVerified: true };
  }

  // Check attempts
  if ((verification.verification_attempts ?? 0) >= 5) {
    return { error: "Too many failed attempts. Please request a new code." };
  }

  // Check expiration
  if (!verification.otp_expires_at || new Date(verification.otp_expires_at) < new Date()) {
    return { error: "Code expired. Please request a new code." };
  }

  // Verify OTP
  if (verification.otp_code !== otp.trim()) {
    // Increment attempts
    await supabase
      .from("phone_verifications")
      .update({ verification_attempts: (verification.verification_attempts ?? 0) + 1 })
      .eq("user_id", userId);

    return { error: "Invalid verification code. Please try again." };
  }

  // Mark as verified
  const { error: updateError } = await supabase
    .from("phone_verifications")
    .update({
      verified_at: new Date().toISOString(),
      otp_code: null, // Clear OTP after verification
    })
    .eq("user_id", userId);

  if (updateError) {
    logError(updateError, { action: "verifyPhoneOTP" });
    return { error: "Failed to complete verification. Please try again." };
  }

  return { success: true };
}
