// lib/playaos/scheduling.ts
// Server-only helpers for admin interview scheduling + public booking.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { ApiClientError } from "@playaos/api-client";
import { playaos } from "./client";

function isAuthError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  const msg = String(err);
  return /invalid.*token|expired.*token|unauthorized/i.test(msg) && !/booking.*token/i.test(msg);
}

function reportSchedulingError(err: unknown, op: string): never {
  if (isAuthError(err)) {
    Sentry.addBreadcrumb({
      message: `Transient auth error in ${op}`,
      category: "playaos.scheduling",
      level: "info",
    });
  } else {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op },
    });
  }
  throw err;
}

// --- Admin: availability ---

export async function getAvailability(
  interviewerId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.availability.get(interviewerId, {
      accessToken: idToken,
    });
  } catch (err) {
    reportSchedulingError(err, "scheduling-availability-get");
  }
}

export async function setAvailability(
  interviewerId: string,
  windows: { dayOfWeek: number; startTime: string; endTime: string }[],
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.availability.set(
      interviewerId,
      { windows },
      { accessToken: idToken },
    );
  } catch (err) {
    reportSchedulingError(err, "scheduling-availability-set");
  }
}

// --- Admin: booking tokens ---

export async function createBookingToken(
  applicationId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.bookingTokens.create(
      { applicationId, bookingLinkId: "default" },
      { accessToken: idToken },
    );
  } catch (err) {
    reportSchedulingError(err, "scheduling-booking-token-create");
  }
}

export async function getBookingToken(
  applicationId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.bookingTokens.get(applicationId, {
      accessToken: idToken,
    });
  } catch {
    return null; // no token yet — expected before creation
  }
}

// --- Public: booking ---

export async function getSlots(token: string) {
  try {
    return await playaos.schedule.getSlots(token);
  } catch (err) {
    reportSchedulingError(err, "schedule-get-slots");
  }
}

export async function bookSlot(
  token: string,
  payload: { slotUtcStart: string; name: string; email: string; timezone?: string },
) {
  try {
    return await playaos.schedule.book(token, payload);
  } catch (err) {
    reportSchedulingError(err, "schedule-book");
  }
}

export async function cancelBooking(token: string) {
  try {
    return await playaos.schedule.cancel(token);
  } catch (err) {
    reportSchedulingError(err, "schedule-cancel");
  }
}

// --- Admin: Google Calendar sync (0.11.0) ---

export async function getCalendarStatus(
  interviewerId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.calendar.status(interviewerId, {
      accessToken: idToken,
    });
  } catch (err) {
    reportSchedulingError(err, "scheduling-calendar-status");
  }
}

export async function listCalendars(
  interviewerId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.calendar.listCalendars(interviewerId, {
      accessToken: idToken,
    });
  } catch (err) {
    reportSchedulingError(err, "scheduling-calendar-list");
  }
}

export async function selectCalendar(
  interviewerId: string,
  calendarId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.calendar.select(
      interviewerId,
      { calendarId },
      { accessToken: idToken },
    );
  } catch (err) {
    reportSchedulingError(err, "scheduling-calendar-select");
  }
}

export async function disconnectCalendar(
  interviewerId: string,
  idToken: string,
) {
  try {
    return await playaos.admin.scheduling.calendar.disconnect(interviewerId, {
      accessToken: idToken,
    });
  } catch (err) {
    reportSchedulingError(err, "scheduling-calendar-disconnect");
  }
}
