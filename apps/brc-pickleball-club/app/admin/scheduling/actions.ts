// app/admin/scheduling/actions.ts
"use server";

import { invalidate } from "@/lib/cache";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import { setAvailability, createBookingToken, selectCalendar, disconnectCalendar } from "@/lib/playaos/scheduling";

// --- Form state types (no "use server" restriction — this file has "use server") ---

function availabilityPayload(formData: FormData) {
  const windows: { dayOfWeek: number; startTime: string; endTime: string }[] = [];
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("day-")) {
      const index = key.replace("day-", "");
      const start = String(formData.get(`start-${index}`) ?? "").trim();
      const end = String(formData.get(`end-${index}`) ?? "").trim();
      const day = Number(value);
      windows.push({ dayOfWeek: day, startTime: start, endTime: end });
    }
  }
  return windows;
}

type Result = { ok: true; reason?: string } | { ok: false; reason: string };

export async function saveAvailability(_prev: Result, formData: FormData): Promise<Result> {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  const parsed = z
    .array(
      z
        .object({
          dayOfWeek: z.number().int().min(0).max(6),
          startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/),
          endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/),
        })
        .refine((window) => window.endTime > window.startTime),
    )
    .max(50)
    .safeParse(availabilityPayload(formData));
  if (!parsed.success) return { ok: false, reason: "Enter valid days and ordered time windows." };
  const windows = parsed.data;

  try {
    await setAvailability(ctx, windows);
    invalidate.adminScheduling();
    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "scheduling-availability-save" },
    });
    return { ok: false, reason: "Could not save. Please try again." };
  }
}

export async function generateBookingToken(
  _prev:
    | { ok: true; token?: string; url?: string; reason?: string }
    | { ok: false; reason: string; token?: string; url?: string },
  formData: FormData,
) {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  const applicationId = String(formData.get("applicationId") ?? "").trim();
  const bookingLinkId = String(formData.get("bookingLinkId") ?? "");
  if (!z.string().uuid().safeParse(applicationId).success || !z.string().uuid().safeParse(bookingLinkId).success)
    return { ok: false as const, reason: "Select a configured booking link and application." };

  try {
    const t = await createBookingToken(ctx, applicationId, bookingLinkId);
    invalidate.adminScheduling();
    return { ok: true as const, token: t.token, url: t.url };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "scheduling-booking-token" },
    });
    return { ok: false as const, reason: "Could not generate booking link." };
  }
}

// --- Google Calendar sync (0.11.0) ---

type CalResult =
  | { ok: true; calendars?: unknown[]; selected?: string; reason?: string }
  | { ok: false; reason: string };

export async function connectCalendar(_prev: CalResult, formData: FormData): Promise<CalResult> {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  const calendarId = String(formData.get("calendarId") ?? "").trim();
  if (!calendarId) return { ok: false, reason: "Select a calendar." };

  try {
    const res = await selectCalendar(ctx, calendarId);
    invalidate.adminScheduling();
    return { ok: true, selected: res.calendarId };
  } catch {
    return { ok: false, reason: "Could not connect calendar." };
  }
}

export async function removeCalendar(_prev: CalResult, _formData: FormData): Promise<CalResult> {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  try {
    await disconnectCalendar(ctx);
    invalidate.adminScheduling();
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not disconnect calendar." };
  }
}
