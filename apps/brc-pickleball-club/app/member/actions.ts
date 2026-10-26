// app/member/actions.ts
"use server";

import {
  ApiClientError,
  type MemberProfileDetails,
  type MemberSelfProfilePatch,
  type MemberPreferences,
  type SetPhotoPayload,
} from "@playaos/api-client";
import * as Sentry from "@sentry/nextjs";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberCampYear } from "@/lib/playaos/member-context";
import { readMemberProfile, writeMemberProfile, type MemberProfileReply } from "@/lib/playaos/member-profile";
import { z } from "zod";
import { signupForMemberShift, cancelMemberShiftSignup } from "./shifts/actions";
import type { UpdateProfileState } from "./form-state";

// --- Profile self-update ---

export async function updateProfile(_prev: UpdateProfileState, formData: FormData): Promise<UpdateProfileState> {
  const profile: NonNullable<MemberSelfProfilePatch["profile"]> = {};
  for (const key of [
    "bio",
    "playaName",
    "phone",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
  ] as const) {
    const value = formData.get(key);
    if (typeof value === "string") profile[key] = value.trim() || null;
  }
  if (formData.has("showSocialsInDirectory"))
    profile.showSocialsInDirectory = formData.get("showSocialsInDirectory") === "true";
  const result = await saveMemberProfile({ profile });
  return result.ok ? { status: "success" } : { status: "error", reason: result.reason };
}

async function memberProfileAction<T>(
  operation: (ctx: NonNullable<Awaited<ReturnType<typeof getMemberSession>>>) => Promise<T>,
): Promise<MemberProfileReply<T>> {
  try {
    const ctx = await getMemberSession();
    if (!ctx) return { ok: false, reason: "Your session expired. Please sign in again." };
    return { ok: true, value: await operation(ctx) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, reason: error.issues[0]?.message ?? "Invalid profile input" };
    Sentry.captureException(error, { tags: { kind: "playaos", op: "member-profile" } });
    return {
      ok: false,
      reason:
        error instanceof ApiClientError && error.status >= 400 && error.status < 500
          ? error.message
          : "Profile information is temporarily unavailable. Please try again.",
    };
  }
}
export async function loadMemberProfile(): Promise<MemberProfileReply<MemberProfileDetails>> {
  return memberProfileAction(async (ctx) => readMemberProfile(ctx, await readMemberCampYear(ctx)));
}
export async function saveMemberProfile(patch: MemberSelfProfilePatch): Promise<MemberProfileReply<void>> {
  return memberProfileAction(async (ctx) => {
    await writeMemberProfile(ctx, await readMemberCampYear(ctx), patch);
  });
}

export async function saveMemberYearJoined(yearJoined: number | null): Promise<MemberProfileReply<void>> {
  return memberProfileAction(async (ctx) => {
    const value = z.number().int().min(2000).max(9999).nullable().parse(yearJoined);
    await ctx.client.members.selfUpdate({ yearJoined: value }, { accessToken: ctx.session.accessToken });
  });
}
export async function loadMemberPreferences(): Promise<MemberProfileReply<MemberPreferences>> {
  return memberProfileAction((ctx) => ctx.client.members.getPreferences());
}
const preferencesPatch = z.object({ emailMarketingOptIn: z.boolean().optional() }).strict();
export async function saveMemberPreferences(patch: {
  emailMarketingOptIn?: boolean;
}): Promise<MemberProfileReply<void>> {
  return memberProfileAction(async (ctx) => {
    await ctx.client.members.updatePreferences(preferencesPatch.parse(patch));
  });
}
export async function createMemberPhotoUpload(input: {
  contentType: "image/jpeg" | "image/png" | "image/webp";
  kind: "avatar" | "original";
}): Promise<MemberProfileReply<{ uploadUrl: string; key: string }>> {
  return memberProfileAction(async (ctx) => {
    const parsed = z
      .object({ contentType: z.enum(["image/jpeg", "image/png", "image/webp"]), kind: z.enum(["avatar", "original"]) })
      .strict()
      .parse(input);
    const target = await ctx.client.members.createPhotoUploadUrl(parsed);
    return { uploadUrl: target.uploadUrl, key: target.key };
  });
}
/** A fresh, actor-only URL for the retained original; never falls back to the cropped avatar. */
export async function loadMemberOriginalPhoto(): Promise<MemberProfileReply<{ url: string }>> {
  return memberProfileAction(async (ctx) => {
    const original = await ctx.client.members.selfPhotoDownloadUrl();
    return { url: original.url };
  });
}
export async function saveMemberPhoto(input: SetPhotoPayload): Promise<MemberProfileReply<{ url: string }>> {
  return memberProfileAction(async (ctx) => {
    const parsed = z
      .object({ key: z.string().min(1), originalKey: z.string().min(1).optional() })
      .strict()
      .parse(input);
    const result = await ctx.client.members.setPhoto(parsed);
    return { url: result.avatarUrl };
  });
}

// ActionForm-compatible wrapper — returns a result instead of the
// useActionState (prev, formData) shape.
export type ProfileFormResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function updateProfileForm(formData: FormData): Promise<ProfileFormResult> {
  const result = await updateProfile({ status: "idle" }, formData);
  if (result.status === "error") return { ok: false, error: result.reason };
  return { ok: true };
}

import type { ShiftResult } from "./form-state";

// --- Shift signup ---

export async function signupForShift(_prev: ShiftResult, formData: FormData): Promise<ShiftResult> {
  const shiftId = String(formData.get("shiftId") ?? "");
  if (!shiftId) return { ok: false, reason: "Missing shift." };
  const result = await signupForMemberShift(shiftId);
  return result.ok ? { ok: true, ...result.value } : { ok: false, reason: result.reason };
}

export async function cancelShiftSignup(_prev: ShiftResult, formData: FormData): Promise<ShiftResult> {
  const signupId = String(formData.get("signupId") ?? "");
  if (!signupId) return { ok: false, reason: "Missing signup." };
  const result = await cancelMemberShiftSignup(signupId);
  return result.ok ? { ok: true } : { ok: false, reason: result.reason };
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
