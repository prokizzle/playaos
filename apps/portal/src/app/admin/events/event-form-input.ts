import { EVENT_CAPACITY_MAX, eventRegistrationModeSchema } from "@playa-os/portal-data/contracts/events";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import type { Failure, Success } from "@playa-os/portal-infra/errors/result";
import { z } from "zod";

/** What the organizer event form submits. Every value is the raw form string. */
export interface EventFormValues {
  name: string;
  slug: string;
  description: string;
  location: string;
  startDate: string;
  endDate: string;
  timezone: string;
  registrationMode: string;
  capacity: string;
}

/** A new event's form: a draft with open registration and nothing else set. */
export const EMPTY_EVENT_FORM: EventFormValues = {
  name: "",
  slug: "",
  description: "",
  location: "",
  startDate: "",
  endDate: "",
  timezone: "",
  registrationMode: "open",
  capacity: "",
};

/** An event write result. A rejected field-level validation also carries its field messages. */
export type EventActionResult<T> = Success<T> | (Failure & { fields?: Record<string, string> });

export interface EventSummary {
  id: string;
  status: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === "" ? null : value));

const optionalDate = z
  .string()
  .trim()
  .refine((value) => value === "" || ISO_DATE.test(value), "Use a valid date")
  .transform((value) => (value === "" ? null : value));

/**
 * Shape and type the organizer's form input. The slice 1 writers still validate the merged
 * event (publish prerequisites, date order, IANA timezone, locked fields after publishing).
 */
const eventFormSchema = z.strictObject({
  name: z.string().trim().min(1, "Enter an event name").max(200, "Use at most 200 characters"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Enter a URL name for the event")
    .max(80, "Use at most 80 characters")
    .regex(SLUG, "Use lowercase letters, numbers and single hyphens"),
  description: optionalText(5000),
  location: optionalText(200),
  startDate: optionalDate,
  endDate: optionalDate,
  timezone: optionalText(64),
  registrationMode: eventRegistrationModeSchema,
  capacity: z
    .string()
    .trim()
    .regex(/^\d*$/, "Capacity must be a whole number")
    .transform((value) => (value === "" ? null : Number(value)))
    .refine((value) => value === null || value > 0, "Capacity must be at least 1")
    .refine(
      (value) => value === null || value <= EVENT_CAPACITY_MAX,
      `Capacity must be at most ${EVENT_CAPACITY_MAX.toLocaleString("en-US")}`,
    ),
});

/** Update input: a published event's form omits its locked slug, dates and timezone. */
const eventFormPatchSchema = eventFormSchema.partial();

export type EventFormInput = z.output<typeof eventFormSchema>;
export type EventFormPatch = z.output<typeof eventFormPatchSchema>;

export function parseEventFormInput(input: unknown): EventFormInput {
  return parseOrThrow(eventFormSchema, input);
}

/**
 * Parse an edit. A field the form did not send is left out of the patch, including one sent as
 * `undefined` (server actions carry `undefined` through and `.partial()` keeps the key), so the
 * writer never mistakes it for a change. An emptied field arrives as `null` and still clears.
 */
export function parseEventFormPatch(input: unknown): EventFormPatch {
  const parsed = parseOrThrow(eventFormPatchSchema, input);
  return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined)) as EventFormPatch;
}

const eventIdSchema = z.uuid();

/** True for a well-formed event id. A malformed id can never name one of the org's events. */
export function isEventId(value: unknown): value is string {
  return eventIdSchema.safeParse(value).success;
}

function parseOrThrow<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "event";
    fields[key] ??= issue.message;
  }
  throw new ValidationError(result.error.issues[0]?.message ?? "Check the event details", fields);
}
