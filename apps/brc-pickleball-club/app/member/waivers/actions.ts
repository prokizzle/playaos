// app/member/waivers/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { getMemberSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { resolveApplicationId } from "@/lib/playaos/waiver";

export type SignWaiverState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; reason: string };

// Sign the active waiver for the logged-in member. Used with useActionState, so
// it takes (prevState, formData). The drawn signature arrives as a base64 PNG
// data URL in a hidden field; the member's applicationId (required by the sign
// payload but absent from the session) is resolved server-side by userId.
export async function signWaiver(
  _prev: SignWaiverState,
  formData: FormData,
): Promise<SignWaiverState> {
  const ctx = await getMemberSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  const waiverId = String(formData.get("waiverId") ?? "");
  const signerName = String(formData.get("signerName") ?? "").trim();
  const signatureImageData = String(formData.get("signatureImageData") ?? "");

  if (!waiverId) return { status: "error", reason: "Missing waiver." };
  if (!signerName) return { status: "error", reason: "Type your full name to sign." };
  if (!signatureImageData.startsWith("data:image/png;base64,")) {
    return { status: "error", reason: "Draw your signature before submitting." };
  }

  const applicationId = await resolveApplicationId(ctx.claims.profileId);
  if (!applicationId) {
    return {
      status: "error",
      reason: "Couldn't link your application — contact the camp organizers.",
    };
  }

  try {
    await playaos.waivers.sign(
      { waiverId, applicationId, signerName, signatureImageData },
      { accessToken: ctx.session.accessToken },
    );
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "waiver-sign" },
    });
    return { status: "error", reason: "Could not record your signature. Please try again." };
  }

  revalidatePath("/member/waivers");
  revalidatePath("/member");
  return { status: "success" };
}

// Throw-on-error wrapper compatible with WaiverSigner's action prop.
// WaiverSigner expects `(fd: FormData) => Promise<void>` and surfaces
// errors via onError(reason) when the action throws.
export async function signWaiverThrow(formData: FormData): Promise<void> {
  const result = await signWaiver({ status: "idle" }, formData);
  if (result.status === "error") throw new Error(result.reason);
}
