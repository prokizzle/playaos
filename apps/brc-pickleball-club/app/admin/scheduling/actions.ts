// app/admin/scheduling/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import {
  setAvailability,
  createBookingToken,
  selectCalendar,
  disconnectCalendar,
} from "@/lib/playaos/scheduling";

// --- Form state types (no "use server" restriction — this file has "use server") ---

function availabilityPayload(formData: FormData) {
  const windows: { dayOfWeek: number; startTime: string; endTime: string }[] = [];
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("day-")) {
      const index = key.replace("day-", "");
      const start = String(formData.get(`start-${index}`) ?? "").trim();
      const end = String(formData.get(`end-${index}`) ?? "").trim();
      const day = Number(value);
      if (Number.isFinite(day) && start && end) {
        windows.push({ dayOfWeek: day, startTime: start, endTime: end });
      }
    }
  }
  return windows;
}

type Result = { ok: true; reason?: string } | { ok: false; reason: string };

export async function saveAvailability(
  _prev: Result,
  formData: FormData,
): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const windows = availabilityPayload(formData);
  if (windows.length === 0) return { ok: false, reason: "Add at least one window." };

  try {
    await setAvailability(ctx.claims.profileId, windows, ctx.session.accessToken);
    revalidatePath("/admin/scheduling");
    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "scheduling-availability-save" },
    });
    return { ok: false, reason: "Could not save. Please try again." };
  }
}

export async function generateBookingToken(
  _prev: { ok: true; token?: string; url?: string; reason?: string } | { ok: false; reason: string; token?: string; url?: string },
  formData: FormData,
) {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const applicationId = String(formData.get("applicationId") ?? "").trim();
  if (!applicationId) return { ok: false as const, reason: "Application ID is required." };

  try {
    const t = await createBookingToken(applicationId, ctx.session.accessToken);
    revalidatePath("/admin/scheduling");
    return { ok: true as const, token: t.token, url: t.url };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "scheduling-booking-token" },
    });
    return { ok: false as const, reason: "Could not generate booking link." };
  }
}

// --- Google Calendar sync (0.11.0) ---

type CalResult = { ok: true; calendars?: unknown[]; selected?: string; reason?: string } | { ok: false; reason: string };

export async function connectCalendar(
  _prev: CalResult,
  formData: FormData,
): Promise<CalResult> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const calendarId = String(formData.get("calendarId") ?? "").trim();
  if (!calendarId) return { ok: false, reason: "Select a calendar." };

  try {
    const res = await selectCalendar(ctx.claims.profileId, calendarId, ctx.session.accessToken);
    revalidatePath("/admin/scheduling");
    return { ok: true, selected: res.calendarId };
  } catch {
    return { ok: false, reason: "Could not connect calendar." };
  }
}

export async function removeCalendar(
  _prev: CalResult,
  _formData: FormData,
): Promise<CalResult> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  try {
    await disconnectCalendar(ctx.claims.profileId, ctx.session.accessToken);
    revalidatePath("/admin/scheduling");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not disconnect calendar." };
  }
}
