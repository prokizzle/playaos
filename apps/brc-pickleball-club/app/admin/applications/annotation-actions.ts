// app/admin/applications/annotation-actions.ts
"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { isValidTag } from "@/lib/playaos/annotation-tags";

// --- addNote ---

export type AddNoteState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; reason: string };

export async function addAnnotationNote(
  _prev: AddNoteState,
  formData: FormData,
): Promise<AddNoteState> {
  const id = String(formData.get("applicationId") ?? "");
  const body = String(formData.get("body") ?? "").trim();
  if (!id) return { status: "error", reason: "Missing application." };
  if (!body) return { status: "error", reason: "Note cannot be empty." };
  if (body.length > 2000) return { status: "error", reason: "Note too long." };

  const ctx = await getSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  try {
    await playaos.admin.applications.addNote(
      id,
      { body },
      { accessToken: ctx.session.accessToken },
    );
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "annotation-add-note" },
    });
    return { status: "error", reason: "Could not save note. Please try again." };
  }

  revalidatePath(`/admin/applications/${id}`);
  return { status: "success" };
}

// --- setTags ---

export type SetTagsState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; reason: string };

export async function setAnnotationTags(
  _prev: SetTagsState,
  formData: FormData,
): Promise<SetTagsState> {
  const id = String(formData.get("applicationId") ?? "");
  const raw = String(formData.get("tags") ?? "");
  const tags = raw ? raw.split(",").map((t) => t.trim()).filter(Boolean) : [];
  if (!id) return { status: "error", reason: "Missing application." };

  const unknown = tags.find((t) => !isValidTag(t));
  if (unknown) return { status: "error", reason: `Unknown tag: "${unknown}".` };

  const ctx = await getSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  try {
    await playaos.admin.applications.setTags(
      id,
      { tags },
      { accessToken: ctx.session.accessToken },
    );
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "annotation-set-tags" },
    });
    return { status: "error", reason: "Could not save tags. Please try again." };
  }

  revalidatePath(`/admin/applications/${id}`);
  return { status: "success" };
}

// --- setScore ---

export type SetScoreState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; reason: string };

const VALID_SCORES = new Set([1, 2, 3, 4, 5]);

export async function setAnnotationScore(
  _prev: SetScoreState,
  formData: FormData,
): Promise<SetScoreState> {
  const id = String(formData.get("applicationId") ?? "");
  const value = Number(formData.get("value"));
  if (!id) return { status: "error", reason: "Missing application." };
  if (!VALID_SCORES.has(value)) return { status: "error", reason: "Score must be 1–5." };

  const ctx = await getSession();
  if (!ctx) return { status: "error", reason: "Unauthorized" };

  try {
    await playaos.admin.applications.setScore(
      id,
      { value },
      { accessToken: ctx.session.accessToken },
    );
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "annotation-set-score" },
    });
    return { status: "error", reason: "Could not save score. Please try again." };
  }

  revalidatePath(`/admin/applications/${id}`);
  return { status: "success" };
}
