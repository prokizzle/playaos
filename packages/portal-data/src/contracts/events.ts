import { ORG_FEATURES } from "@playa-os/casl/abilities";
import { ORG_PRESETS } from "@playa-os/casl/presets";
import { z } from "zod";

export const eventStatusSchema = z.enum(["draft", "published", "archived"]);
export const eventRegistrationModeSchema = z.enum(["open", "approval", "invite_only"]);

export type EventStatus = z.infer<typeof eventStatusSchema>;

export function isEventStatusTransitionAllowed(from: EventStatus, to: EventStatus): boolean {
  return from === to || (from === "draft" && to === "published") || (from !== "archived" && to === "archived");
}

/** `events.capacity` is a Postgres int4; a larger value would fail the write as a 500. */
export const EVENT_CAPACITY_MAX = 2_147_483_647;

const slugSchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const timezoneSchema = z.string().transform((value, ctx) => {
  try {
    const timezone = new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
    if (!timezone.startsWith("+") && !timezone.startsWith("-")) return timezone;
  } catch {
    // Invalid zone identifiers are reported through the input contract.
  }
  ctx.addIssue({ code: "custom", message: "Use a valid IANA timezone" });
  return z.NEVER;
});

/** Validate the merged configuration, not an isolated PATCH that could omit publish prerequisites. */
export const eventConfigurationSchema = z
  .strictObject({
    slug: slugSchema,
    name: z.string().trim().min(1).max(200),
    description: z.string().nullable().default(null),
    location: z.string().nullable().default(null),
    status: eventStatusSchema.default("draft"),
    startDate: z.iso.date().nullable().default(null),
    endDate: z.iso.date().nullable().default(null),
    timezone: timezoneSchema.nullable().default(null),
    registrationMode: eventRegistrationModeSchema.default("open"),
    registrationOpensAt: z.iso.datetime({ offset: true }).nullable().default(null),
    registrationClosesAt: z.iso.datetime({ offset: true }).nullable().default(null),
    capacity: z.number().int().positive().max(EVENT_CAPACITY_MAX).nullable().default(null),
    preset: z.enum(ORG_PRESETS).nullable().default(null),
    featureOverrides: z.partialRecord(z.enum(ORG_FEATURES), z.boolean()).default({}),
    referenceSource: z.string().trim().min(1).nullable().default(null),
    referenceId: z.string().trim().min(1).nullable().default(null),
    sourceEventId: z.uuid().nullable().default(null),
  })
  .superRefine((event, ctx) => {
    if (event.startDate && event.endDate && event.startDate > event.endDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be on or after start date" });
    }
    if (event.status === "published") {
      for (const key of ["startDate", "endDate", "timezone"] as const) {
        if (event[key] === null) {
          ctx.addIssue({ code: "custom", path: [key], message: "Published events need dates and a timezone" });
        }
      }
    }
    if (
      event.registrationOpensAt &&
      event.registrationClosesAt &&
      Date.parse(event.registrationOpensAt) > Date.parse(event.registrationClosesAt)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationClosesAt"],
        message: "Registration cannot close before it opens",
      });
    }
    if ((event.referenceSource === null) !== (event.referenceId === null)) {
      ctx.addIssue({ code: "custom", path: ["referenceId"], message: "Supply both reference source and ID" });
    }
  });

export const eventPhaseSchema = z
  .strictObject({
    key: slugSchema,
    label: z.string().trim().min(1).max(120),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
  })
  .refine((phase) => phase.startDate <= phase.endDate, {
    path: ["endDate"],
    message: "Phase end date must be on or after start date",
  });

export type EventConfiguration = z.infer<typeof eventConfigurationSchema>;
export type EventPhaseConfiguration = z.infer<typeof eventPhaseSchema>;
