import { dbAdmin } from "@playa-os/db/client";
import { phoneVerifications, profiles } from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, sql } from "drizzle-orm";

import { isDemoMode } from "./demo-mode";
import { getSmsSender, isSmsConfigured } from "./sms/providers/resolve";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Member phone verification via SMS OTP (PLA-1272).
 *
 * Ports the Waffles flow: generate a 6-digit code, deliver it by SMS, store only
 * an HMAC hash, and verify with expiry + attempt limits. The whole flow is inert
 * unless PHONE_VERIFICATION_ENABLED is "true" AND Twilio credentials AND the HMAC
 * secret are all set.
 *
 * The challenge is reserved (upsert) BEFORE the SMS is sent, so a delivered code
 * always has a stored hash, and the reserve doubles as the atomic resend-cooldown
 * guard. A failed send deletes the reservation.
 */

export const PHONE_VERIFICATION_UNAVAILABLE_MESSAGE =
  "Phone verification is temporarily unavailable because SMS delivery is not configured.";

const OTP_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
/** E.164: `+`, a nonzero first digit, then 1–14 more digits. */
const E164 = /^\+[1-9]\d{1,14}$/;

export function isPhoneVerificationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    !isDemoMode(env) &&
    env.PHONE_VERIFICATION_ENABLED === "true" &&
    isSmsConfigured(env) &&
    Boolean(env.PHONE_VERIFICATION_HMAC_SECRET)
  );
}

/** Normalize a phone number to E.164 (NANP default), stripping all formatting. */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (phone.trim().startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return `+${digits}`;
}

function assertValidE164(phoneNumber: string): void {
  if (!E164.test(phoneNumber)) {
    throw new ValidationError("Please enter a valid phone number");
  }
}

function assertEnabled(env: NodeJS.ProcessEnv): void {
  if (!isPhoneVerificationEnabled(env)) {
    throw new ValidationError(PHONE_VERIFICATION_UNAVAILABLE_MESSAGE);
  }
}

/** HMAC-SHA256 of the OTP — the only form persisted. */
export function hashOtp(otp: string, secret: string): string {
  return createHmac("sha256", secret).update(otp).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "hex");
  const bBuf = Buffer.from(b, "hex");
  return aBuf.length === bBuf.length && timingSafeEqual(aBuf, bBuf);
}

export interface RequestPhoneVerificationInput {
  orgId: string;
  profileId: string;
  phone: string;
  /** Human camp name for the SMS copy; falls back to a generic phrase. */
  campName?: string;
  env?: NodeJS.ProcessEnv;
}

export async function requestPhoneVerification(
  input: RequestPhoneVerificationInput,
): Promise<{ sent: true; alreadyVerified?: boolean }> {
  const env = input.env ?? process.env;
  assertEnabled(env);

  // The profile must belong to the org. The DB unique is on `user_id` alone, so
  // an org-mismatched profile would otherwise upsert another tenant's row.
  const member = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)),
  });
  if (!member) throw new NotFoundError("Member", input.profileId);

  const phoneNumber = normalizePhone(input.phone);
  assertValidE164(phoneNumber);

  const existing = await dbAdmin.query.phoneVerifications.findFirst({
    where: and(eq(phoneVerifications.orgId, input.orgId), eq(phoneVerifications.userId, input.profileId)),
  });

  // Already verified for THIS number — nothing to resend. A different number
  // falls through and re-verifies.
  if (existing?.verifiedAt && existing.phoneNumber === phoneNumber) {
    return { sent: true, alreadyVerified: true };
  }

  const secret = env.PHONE_VERIFICATION_HMAC_SECRET as string;
  const sender = getSmsSender(env);
  if (!sender) throw new ValidationError(PHONE_VERIFICATION_UNAVAILABLE_MESSAGE);

  const otp = randomInt(100_000, 1_000_000).toString();
  const now = new Date();
  const values = {
    orgId: input.orgId,
    userId: input.profileId,
    phoneNumber,
    otpCode: hashOtp(otp, secret),
    otpExpiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    verificationAttempts: 0,
    verifiedAt: null,
    createdAt: now.toISOString(),
  };

  // Reserve the challenge before sending. `setWhere` makes the resend cooldown
  // atomic: on conflict the update only lands past the cooldown (or over a
  // verified row), otherwise no row is returned and we know a code is in flight.
  const [reserved] = await dbAdmin
    .insert(phoneVerifications)
    .values(values)
    .onConflictDoUpdate({
      target: phoneVerifications.userId,
      set: values,
      // Cooldown blocks a rapid resend; a verified row is only replaced when the
      // NUMBER changed (so a concurrent verify for the same number is not undone).
      setWhere: sql`(phone_verifications.verified_at IS NULL AND (phone_verifications.created_at IS NULL OR phone_verifications.created_at < now() - make_interval(secs => ${RESEND_COOLDOWN_MS / 1000}))) OR (phone_verifications.verified_at IS NOT NULL AND phone_verifications.phone_number <> ${phoneNumber})`,
    })
    .returning({ id: phoneVerifications.id });

  if (!reserved) {
    // The reserve was skipped (cooldown, or a concurrent request). Distinguish an
    // already-verified number from a genuine cooldown so the message is accurate.
    const current = await dbAdmin.query.phoneVerifications.findFirst({
      where: and(eq(phoneVerifications.orgId, input.orgId), eq(phoneVerifications.userId, input.profileId)),
    });
    if (current?.verifiedAt && current.phoneNumber === phoneNumber) return { sent: true, alreadyVerified: true };
    throw new ConflictError("Please wait a minute before requesting another code.");
  }

  try {
    await sender.send(
      phoneNumber,
      `${otp} is your ${input.campName ?? "camp"} verification code. It expires in 10 minutes.`,
    );
  } catch (err) {
    // No delivered code should be verifiable. If a prior challenge (possibly a
    // verified number) was replaced by this upsert, restore it rather than delete
    // — otherwise a failed change would drop the member's existing verification.
    // Match our hash so a slow request cannot clobber a NEWER reservation.
    const ours = and(
      eq(phoneVerifications.id, reserved.id),
      eq(phoneVerifications.otpCode, values.otpCode),
      // If it was verified while we were mid-send, leave that verification alone.
      sql`phone_verifications.verified_at IS NULL`,
    );
    if (existing) {
      await dbAdmin
        .update(phoneVerifications)
        .set({
          phoneNumber: existing.phoneNumber,
          otpCode: existing.otpCode,
          otpExpiresAt: existing.otpExpiresAt,
          verificationAttempts: existing.verificationAttempts ?? 0,
          verifiedAt: existing.verifiedAt,
          createdAt: existing.createdAt ?? values.createdAt,
        })
        .where(ours);
    } else {
      await dbAdmin.delete(phoneVerifications).where(ours);
    }

    // Only an invalid/unroutable destination (Twilio 400/404) is the caller's
    // fault. 401/403/429 are config/rate-limit conditions and must not be
    // reported as a bad phone number.
    const status = (err as { status?: number }).status;
    if (status === 400 || status === 404) {
      throw new ValidationError("We couldn't send a code to that number. Please check it and try again.");
    }
    throw err;
  }

  return { sent: true };
}

export interface VerifyPhoneVerificationInput {
  orgId: string;
  profileId: string;
  otp: string;
  env?: NodeJS.ProcessEnv;
}

type VerifyOutcome = { kind: "verified" } | { kind: "already" } | { kind: "wrong" } | { kind: "replaced" };

export async function verifyPhoneVerification(
  input: VerifyPhoneVerificationInput,
): Promise<{ verified: true; alreadyVerified?: boolean }> {
  const env = input.env ?? process.env;
  assertEnabled(env);
  const secret = env.PHONE_VERIFICATION_HMAC_SECRET as string;

  // Lock the row for the whole read-compare-count sequence so parallel guesses
  // cannot each read attempts < MAX before any increment commits (a burst would
  // otherwise exceed the cap), and a resend cannot swap the code between the
  // check and the mark.
  const outcome = await dbAdmin.transaction(async (tx): Promise<VerifyOutcome> => {
    const [row] = await tx
      .select()
      .from(phoneVerifications)
      .where(and(eq(phoneVerifications.orgId, input.orgId), eq(phoneVerifications.userId, input.profileId)))
      .for("update");
    if (!row) throw new NotFoundError("Phone verification", input.profileId);
    if (row.verifiedAt) return { kind: "already" };

    if (!row.otpExpiresAt || new Date(row.otpExpiresAt).getTime() < Date.now()) {
      throw new ValidationError("Your code has expired. Please request a new one.");
    }
    if ((row.verificationAttempts ?? 0) >= MAX_ATTEMPTS) {
      throw new ConflictError("Too many failed attempts. Please request a new code.");
    }

    const code = row.otpCode;
    if (!code || !safeEqualHex(code, hashOtp(input.otp, secret))) {
      // The increment must survive, so return (not throw) and map it after commit.
      await tx
        .update(phoneVerifications)
        .set({ verificationAttempts: sql`COALESCE(${phoneVerifications.verificationAttempts}, 0) + 1` })
        .where(eq(phoneVerifications.id, row.id));
      return { kind: "wrong" };
    }

    // Condition on the code we validated in case a resend replaced it.
    const [updated] = await tx
      .update(phoneVerifications)
      .set({ verifiedAt: new Date().toISOString(), verificationAttempts: 0 })
      .where(and(eq(phoneVerifications.id, row.id), eq(phoneVerifications.otpCode, code)))
      .returning({ id: phoneVerifications.id });
    return updated ? { kind: "verified" } : { kind: "replaced" };
  });

  if (outcome.kind === "already") return { verified: true, alreadyVerified: true };
  if (outcome.kind === "wrong") throw new ValidationError("Incorrect code. Please try again.");
  if (outcome.kind === "replaced") throw new ConflictError("That code was replaced. Please request a new one.");
  return { verified: true };
}
