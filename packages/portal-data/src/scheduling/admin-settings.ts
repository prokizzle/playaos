import { dbAdmin } from "@playa-os/db/client";
import {
  availabilityOverrides,
  bookingLinks,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  profileCalendarFeedTokens,
  profiles,
} from "@playa-os/db/schema";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

import { hasGoogleTokens } from "../google/tokens";
import { SettingsError } from "../settings/admin";
import { randomUUID } from "node:crypto";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/);
export const availabilitySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: time,
    endTime: time,
    timezone: z
      .string()
      .min(1)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, "Invalid timezone"),
  })
  .strict()
  .refine((value) => value.endTime > value.startTime, "End time must follow start time");
export const overrideSchema = z
  .object({
    overrideDate: z.string().date(),
    overrideType: z.enum(["block", "available"]),
    startTime: time.nullable(),
    endTime: time.nullable(),
  })
  .strict()
  .refine(
    (value) =>
      (value.startTime === null && value.endTime === null && value.overrideType === "block") ||
      (value.startTime !== null && value.endTime !== null && value.endTime > value.startTime),
    "Supply an ordered time range, or an all-day block",
  );
export const schedulingOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("feed_settings") }).strict(),
  z.object({ action: z.literal("rotate_feed") }).strict(),
  z
    .object({ action: z.literal("add_availability"), interviewerId: z.string().uuid(), input: availabilitySchema })
    .strict(),
  z.object({ action: z.literal("delete_availability"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("add_override"), interviewerId: z.string().uuid(), input: overrideSchema }).strict(),
  z.object({ action: z.literal("delete_override"), id: z.string().uuid() }).strict(),
  z
    .object({
      action: z.literal("set_type"),
      schedulingType: z.enum(["google", "external", "manual"]),
      externalUrl: z
        .string()
        .url()
        .refine((value) => /^https?:\/\//.test(value))
        .optional(),
    })
    .strict(),
]);
export async function getSchedulingSettings(orgId: string, profileId: string) {
  const interviewer = await dbAdmin.query.interviewers.findFirst({
    where: and(eq(interviewers.orgId, orgId), eq(interviewers.userId, profileId)),
  });
  const [availability, overrides, bookings] = interviewer
    ? await Promise.all([
        dbAdmin.query.interviewerAvailability.findMany({
          where: and(
            eq(interviewerAvailability.orgId, orgId),
            eq(interviewerAvailability.interviewerId, interviewer.id),
          ),
        }),
        dbAdmin.query.availabilityOverrides.findMany({
          where: and(eq(availabilityOverrides.orgId, orgId), eq(availabilityOverrides.interviewerId, interviewer.id)),
        }),
        dbAdmin
          .select({
            id: interviewBookings.id,
            candidateName: interviewBookings.candidateName,
            candidateEmail: interviewBookings.candidateEmail,
            startsAt: interviewBookings.startsAt,
            endsAt: interviewBookings.endsAt,
            applicationId: interviewBookings.applicationId,
          })
          .from(interviewBookings)
          .where(
            and(
              eq(interviewBookings.orgId, orgId),
              eq(interviewBookings.interviewerId, interviewer.id),
              eq(interviewBookings.status, "confirmed"),
              gt(interviewBookings.startsAt, new Date().toISOString()),
            ),
          )
          .orderBy(asc(interviewBookings.startsAt)),
      ])
    : [[], [], []];
  const links = await dbAdmin.query.bookingLinks.findMany({
    where: and(eq(bookingLinks.orgId, orgId), eq(bookingLinks.isActive, true)),
    columns: { id: true, title: true },
    orderBy: [asc(bookingLinks.title), asc(bookingLinks.id)],
  });
  return {
    bookingLinks: links,
    googleConnected: await hasGoogleTokens(profileId),
    interviewer: interviewer
      ? {
          id: interviewer.id,
          schedulingType: interviewer.schedulingType,
          externalSchedulingUrl: interviewer.externalSchedulingUrl,
        }
      : null,
    availability: availability.map((row) => ({
      id: row.id,
      dayOfWeek: row.dayOfWeek,
      startTime: row.startTime,
      endTime: row.endTime,
      timezone: row.timezone,
    })),
    overrides: overrides.map((row) => ({
      id: row.id,
      overrideDate: row.overrideDate,
      overrideType: row.overrideType,
      startTime: row.startTime,
      endTime: row.endTime,
      reason: row.reason,
    })),
    bookings,
  };
}
export async function runSchedulingOperation(
  orgId: string,
  profileId: string,
  operation: z.infer<typeof schedulingOperationSchema>,
) {
  return dbAdmin.transaction(async (tx) => {
    // One actor lock serializes initial token/interviewer creation and rotation.
    await tx.execute(
      sql`select ${profiles.id} from ${profiles} where ${profiles.orgId}=${orgId} and ${profiles.id}=${profileId} for update`,
    );
    const profile = await tx.query.profiles.findFirst({
      where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
      columns: { id: true },
    });
    if (!profile) throw new SettingsError("not_found", "Profile not found");
    // The feed token is a bearer credential kept in a server-only table (not on
    // `profiles`, which every camp member can read).
    if (operation.action === "rotate_feed") {
      const token = randomUUID();
      await tx
        .insert(profileCalendarFeedTokens)
        .values({ profileId, orgId, token })
        .onConflictDoUpdate({
          target: profileCalendarFeedTokens.profileId,
          set: { token, updatedAt: new Date().toISOString() },
        });
      return { token };
    }
    let interviewer = await tx.query.interviewers.findFirst({
      where: and(eq(interviewers.orgId, orgId), eq(interviewers.userId, profileId)),
    });
    if (operation.action === "feed_settings" || operation.action === "set_type") {
      if (!interviewer) {
        [interviewer] = await tx.insert(interviewers).values({ orgId, userId: profileId, isActive: false }).returning();
      }
      if (operation.action === "feed_settings") {
        const existing = await tx.query.profileCalendarFeedTokens.findFirst({
          where: and(eq(profileCalendarFeedTokens.orgId, orgId), eq(profileCalendarFeedTokens.profileId, profileId)),
          columns: { token: true },
        });
        const token = existing?.token ?? randomUUID();
        // The profile row lock above serializes first creation, so a plain insert is safe.
        if (!existing) await tx.insert(profileCalendarFeedTokens).values({ profileId, orgId, token });
        return { token, interviewerId: interviewer.id };
      }
      await tx
        .update(interviewers)
        .set({
          schedulingType: operation.schedulingType,
          externalSchedulingUrl: operation.schedulingType === "external" ? (operation.externalUrl ?? null) : null,
          isActive: true,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(interviewers.orgId, orgId), eq(interviewers.id, interviewer.id)));
      return { interviewerId: interviewer.id };
    }
    if (!interviewer) throw new SettingsError("not_found", "Interviewer not found");
    if (operation.action === "add_availability" || operation.action === "add_override") {
      if (operation.interviewerId !== interviewer.id) throw new SettingsError("not_found", "Interviewer not found");
      if (operation.action === "add_availability") {
        const [row] = await tx
          .insert(interviewerAvailability)
          .values({ ...operation.input, orgId, interviewerId: interviewer.id })
          .returning();
        return {
          availability: {
            id: row.id,
            dayOfWeek: row.dayOfWeek,
            startTime: row.startTime,
            endTime: row.endTime,
            timezone: row.timezone,
          },
        };
      }
      const [row] = await tx
        .insert(availabilityOverrides)
        .values({ ...operation.input, orgId, interviewerId: interviewer.id })
        .returning();
      return {
        override: {
          id: row.id,
          overrideDate: row.overrideDate,
          overrideType: row.overrideType,
          startTime: row.startTime,
          endTime: row.endTime,
          reason: row.reason,
        },
      };
    }
    const table = operation.action === "delete_availability" ? interviewerAvailability : availabilityOverrides;
    const rows = await tx
      .delete(table)
      .where(and(eq(table.orgId, orgId), eq(table.interviewerId, interviewer.id), eq(table.id, operation.id)))
      .returning({ id: table.id });
    if (!rows.length) throw new SettingsError("not_found", "Schedule entry not found");
    return { success: true };
  });
}
