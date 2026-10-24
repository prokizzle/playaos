// app/member/actions.ts
"use server";

import { ApiClientError } from "@playaos/api-client";
import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { getMemberSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import type { UpdateProfileState } from "./form-state";

// --- Profile self-update ---

export async function updateProfile(
  _prev: UpdateProfileState,
  formData: FormData,
): Promise<UpdateProfileState> {
  const ctx = await getMemberSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  // Include all form fields unconditionally. Empty string = user cleared
  // the field → send "" to clear it server-side. `null` only when the
  // field wasn't submitted at all (defensive — our form always submits).
  function field(n: string): string | null {
    const v = formData.get(n);
    return v !== null ? String(v).trim() : null;
  }

  const payload: Record<string, unknown> = {};

  const b  = field("bio");            if (b  !== null) payload.bio = b;
  const pn = field("playaName");      if (pn !== null) payload.playaName = pn;
  const ph = field("phone");          if (ph !== null) payload.phone = ph;
  const ecn = field("emergencyContactName");          if (ecn !== null) payload.emergencyContactName = ecn;
  const ecr = field("emergencyContactRelationship");  if (ecr !== null) payload.emergencyContactRelationship = ecr;
  const ecp = field("emergencyContactPhone");         if (ecp !== null) payload.emergencyContactPhone = ecp;
  const pp  = field("profilePhotoPath");              if (pp  !== null) payload.profilePhotoPath = pp;

  // Checkbox-before-hidden: checked → "true" first in DOM; unchecked →
  // hidden's "false" is the only value.
  payload.showSocialsInDirectory = formData.get("showSocialsInDirectory") === "true";

  const yj = field("yearJoined");
  if (yj !== null) {
    const n = Number(yj);
    if (yj === "" || !Number.isFinite(n) || n < 2000) payload.yearJoined = null;
    else payload.yearJoined = n;
  }

  try {
    await playaos.members.selfUpdate(payload, {
      accessToken: ctx.session.accessToken,
    });
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "member-self-update" },
    });
    return { status: "error", reason: "Could not save profile. Please try again." };
  }

  return { status: "success" };
}

// ActionForm-compatible wrapper — returns a result instead of the
// useActionState (prev, formData) shape.
export type ProfileFormResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function updateProfileForm(
  formData: FormData,
): Promise<ProfileFormResult> {
  const result = await updateProfile({ status: "idle" }, formData);
  if (result.status === "error") return { ok: false, error: result.reason };
  return { ok: true };
}

import type { ShiftResult } from "./form-state";

// --- Shift signup ---

export async function signupForShift(
  _prev: ShiftResult,
  formData: FormData,
): Promise<ShiftResult> {
  const ctx = await getMemberSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const shiftId = String(formData.get("shiftId") ?? "");
  if (!shiftId) return { ok: false, reason: "Missing shift." };

  try {
    const res = await playaos.members.shifts.signup(
      { shiftId },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/member/shifts");
    return { ok: true, signupId: res.signupId, waitlisted: res.waitlisted };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "shift-signup" },
    });
    return { ok: false, reason: "Could not sign up. Please try again." };
  }
}

export async function cancelShiftSignup(
  _prev: ShiftResult,
  formData: FormData,
): Promise<ShiftResult> {
  const ctx = await getMemberSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const signupId = String(formData.get("signupId") ?? "");
  if (!signupId) return { ok: false, reason: "Missing signup." };

  try {
    await playaos.members.shifts.cancel(signupId, {
      accessToken: ctx.session.accessToken,
    });
    revalidatePath("/member/shifts");
    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "shift-cancel" },
    });
    return { ok: false, reason: "Could not cancel. Please try again." };
  }
}

import type { PayDuesResult } from "./form-state";

// Resolve the hosted dues-payment page for the logged-in member. Called from a
// client button which then opens the URL (popup when modalSupported, else a
// full redirect). The pk_live key stays server-side; the client only ever sees
// the returned URL. Returns a tagged result instead of throwing so the button
// can show an inline error without tripping the whole route's error boundary.
export async function getDuesPaymentUrl(): Promise<PayDuesResult> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { ok: false, reason: "Your session expired. Please sign in again." };
    const page = await ctx.client.payments.page(ctx.claims.profileId);
    return { ok: true, provider: page.provider, url: page.url, modalSupported: page.modalSupported };
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 422 && error.code === "NO_PROVIDER") {
      return {
        ok: false,
        reason: "Online dues payments are not configured for this camp. Please contact your camp organizers.",
      };
    }
    Sentry.captureException(error, { tags: { kind: "playaos", op: "member-payment-page" } });
    return { ok: false, reason: "Could not start payment. Please try again." };
  }
}
