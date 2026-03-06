"use server";

import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { phoneVerifications } from "@/lib/drizzle/schema/schema";
import { logDebug, logError } from "@/lib/errors/logger";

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

export async function requestPhoneVerification(userId: string, phone: string) {
  const { orgId } = await requireOrgContext();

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
  try {
    await db
      .insert(phoneVerifications)
      .values({
        userId,
        phoneNumber: normalizedPhone,
        otpCode: otp,
        otpExpiresAt: expiresAt.toISOString(),
        verificationAttempts: 0,
        verifiedAt: null,
        orgId,
      })
      .onConflictDoUpdate({
        target: [phoneVerifications.userId],
        set: {
          phoneNumber: normalizedPhone,
          otpCode: otp,
          otpExpiresAt: expiresAt.toISOString(),
          verificationAttempts: 0,
          verifiedAt: null,
        },
      });
  } catch (err) {
    logError(err, { action: "requestPhoneVerification" });
    return { error: "Failed to send verification code. Please try again." };
  }

  // In production, send SMS via Twilio/other provider
  // For now, we'll just log it (development mode)
  logDebug(`OTP for ${normalizedPhone}: ${otp}`, { action: "requestPhoneVerification" });

  // TODO: Integrate with SMS provider
  // await sendSMS(normalizedPhone, `Your Waffles verification code is: ${otp}`);

  return { success: true };
}

export async function verifyPhoneOTP(userId: string, otp: string) {
  const { orgId } = await requireOrgContext();

  // Get verification record
  const verification = await db.query.phoneVerifications.findFirst({
    where: and(
      eq(phoneVerifications.userId, userId),
      eq(phoneVerifications.orgId, orgId),
    ),
  });

  if (!verification) {
    return { error: "Verification not found. Please request a new code." };
  }

  // Check if already verified
  if (verification.verifiedAt) {
    return { success: true, alreadyVerified: true };
  }

  // Check attempts
  if ((verification.verificationAttempts ?? 0) >= 5) {
    return { error: "Too many failed attempts. Please request a new code." };
  }

  // Check expiration
  if (!verification.otpExpiresAt || new Date(verification.otpExpiresAt) < new Date()) {
    return { error: "Code expired. Please request a new code." };
  }

  // Verify OTP
  if (verification.otpCode !== otp.trim()) {
    // Increment attempts
    await db
      .update(phoneVerifications)
      .set({ verificationAttempts: (verification.verificationAttempts ?? 0) + 1 })
      .where(and(eq(phoneVerifications.userId, userId), eq(phoneVerifications.orgId, orgId)));

    return { error: "Invalid verification code. Please try again." };
  }

  // Mark as verified
  try {
    await db
      .update(phoneVerifications)
      .set({
        verifiedAt: new Date().toISOString(),
        otpCode: null, // Clear OTP after verification
      })
      .where(and(eq(phoneVerifications.userId, userId), eq(phoneVerifications.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "verifyPhoneOTP" });
    return { error: "Failed to complete verification. Please try again." };
  }

  return { success: true };
}
