"use client";

import { type FormEvent, useMemo, useState, useTransition } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button, Card, Field, fieldMessageId, Input, Select, Textarea } from "@playaos/ui-kit";

import type { EventActionResult, EventFormValues, EventSummary } from "./event-form-input";

export interface EventFormActions {
  /** Validated again on the server; the form only shapes what the organizer typed. */
  save: (values: Partial<EventFormValues>) => Promise<EventActionResult<EventSummary>>;
}

export type EventFormStatus = "draft" | "published" | "archived";

interface EventFormProps {
  mode: "create" | "edit";
  status: EventFormStatus;
  defaultValues: EventFormValues;
  actions: EventFormActions;
  cancelHref: string;
}

const FIELD_KEYS = [
  "name",
  "slug",
  "description",
  "location",
  "startDate",
  "endDate",
  "timezone",
  "registrationMode",
  "capacity",
] as const satisfies readonly (keyof EventFormValues)[];

const REGISTRATION_MODES = [
  { value: "open", label: "Open: anyone in the camp can join" },
  { value: "approval", label: "Approval: an organizer confirms each person" },
  { value: "invite_only", label: "Invite only" },
] as const;

/** A URL-safe slug suggestion from the event name, matching the event slug contract. */
export function suggestSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

/**
 * The IANA zones the runtime knows, plus UTC (`Intl.supportedValuesOf` leaves it out) and the
 * stored zone when the runtime does not list it, each once.
 */
export function timezoneOptions(current: string): string[] {
  const supported = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const zones = supported.includes("UTC") ? supported : ["UTC", ...supported];
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

/** Read the enabled fields only: a disabled (locked) field is not part of the submitted patch. */
function readValues(formData: FormData): Partial<EventFormValues> {
  const values: Partial<EventFormValues> = {};
  for (const key of FIELD_KEYS) {
    const value = formData.get(key);
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

/**
 * Create or edit one event's configuration. Once published, the URL name, dates and timezone
 * are locked; an archived event is shown read-only.
 */
export function EventForm({ mode, status, defaultValues, actions, cancelHref }: EventFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [slug, setSlug] = useState(defaultValues.slug);
  const [slugEdited, setSlugEdited] = useState(mode === "edit");
  const [timezone, setTimezone] = useState(defaultValues.timezone);
  const zones = useMemo(() => timezoneOptions(defaultValues.timezone), [defaultValues.timezone]);

  const readOnly = status === "archived";
  const locked = status !== "draft";
  const lockNote = "Locked once the event is published.";

  // onSubmit, not `<form action>`: React resets an action form's uncontrolled fields after the
  // action, which would wipe what the organizer typed when the save is rejected.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await actions.save(readValues(formData));
      if (result.success) {
        router.push(`/admin/events/${result.data.id}`);
        return;
      }
      setError(result.error);
      setFieldErrors(result.fields ?? {});
    });
  }

  const startError = fieldErrors.startDate;
  const endError = fieldErrors.endDate;
  const timezoneError = fieldErrors.timezone;
  const dateHelper = timezone ? `Local date in ${timezone}` : "Choose the event timezone below";

  return (
    <Card>
      <form className="space-y-4" noValidate onSubmit={submit}>
        {error ? (
          <div className="alert alert-error text-sm" role="alert">
            <span>{error}</span>
          </div>
        ) : null}
        {readOnly ? (
          <p className="alert alert-info text-sm">Archived events are read-only.</p>
        ) : locked ? (
          <p className="alert alert-info text-sm">
            This event is published, so its URL name, dates and timezone can no longer change.
          </p>
        ) : null}

        <fieldset className="space-y-4" disabled={readOnly || isPending}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field error={fieldErrors.name} htmlFor="event-name" label="Event name">
              <Input
                aria-describedby={fieldErrors.name ? fieldMessageId("event-name") : undefined}
                aria-invalid={Boolean(fieldErrors.name)}
                defaultValue={defaultValues.name}
                id="event-name"
                name="name"
                onChange={(event) => {
                  if (!slugEdited) setSlug(suggestSlug(event.target.value));
                }}
                required
              />
            </Field>
            <Field
              error={fieldErrors.slug}
              helper={locked ? lockNote : "Lowercase letters, numbers and hyphens."}
              htmlFor="event-slug"
              label="URL name"
            >
              <Input
                aria-describedby={fieldMessageId("event-slug")}
                aria-invalid={Boolean(fieldErrors.slug)}
                disabled={locked}
                id="event-slug"
                name="slug"
                onChange={(event) => {
                  setSlugEdited(true);
                  setSlug(event.target.value);
                }}
                required
                value={slug}
              />
            </Field>
          </div>

          <Field error={fieldErrors.description} htmlFor="event-description" label="Description">
            <Textarea
              aria-invalid={Boolean(fieldErrors.description)}
              defaultValue={defaultValues.description}
              id="event-description"
              name="description"
              rows={3}
            />
          </Field>

          <Field error={fieldErrors.location} htmlFor="event-location" label="Location">
            <Input
              aria-invalid={Boolean(fieldErrors.location)}
              defaultValue={defaultValues.location}
              id="event-location"
              name="location"
            />
          </Field>

          <div className="grid gap-4 md:grid-cols-3">
            <Field error={startError} helper={locked ? lockNote : dateHelper} htmlFor="event-start" label="Start date">
              <Input
                aria-describedby={fieldMessageId("event-start")}
                aria-invalid={Boolean(startError)}
                defaultValue={defaultValues.startDate}
                disabled={locked}
                id="event-start"
                name="startDate"
                type="date"
              />
            </Field>
            <Field error={endError} helper={locked ? lockNote : dateHelper} htmlFor="event-end" label="End date">
              <Input
                aria-describedby={fieldMessageId("event-end")}
                aria-invalid={Boolean(endError)}
                defaultValue={defaultValues.endDate}
                disabled={locked}
                id="event-end"
                name="endDate"
                type="date"
              />
            </Field>
            <Field
              error={timezoneError}
              helper={locked ? lockNote : "Dates and schedules use this timezone."}
              htmlFor="event-timezone"
              label="Timezone"
            >
              <Select
                aria-describedby={fieldMessageId("event-timezone")}
                aria-invalid={Boolean(timezoneError)}
                disabled={locked}
                id="event-timezone"
                name="timezone"
                onChange={(event) => setTimezone(event.target.value)}
                value={timezone}
              >
                <option value="">Choose a timezone</option>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field error={fieldErrors.registrationMode} htmlFor="event-registration" label="Registration">
              <Select defaultValue={defaultValues.registrationMode} id="event-registration" name="registrationMode">
                {REGISTRATION_MODES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              error={fieldErrors.capacity}
              helper="Leave empty for no limit."
              htmlFor="event-capacity"
              label="Capacity"
            >
              <Input
                aria-invalid={Boolean(fieldErrors.capacity)}
                defaultValue={defaultValues.capacity}
                id="event-capacity"
                inputMode="numeric"
                min={1}
                name="capacity"
                type="number"
              />
            </Field>
          </div>
        </fieldset>

        <div className="flex flex-wrap justify-end gap-2">
          <Link className="btn btn-ghost" href={cancelHref} prefetch={false}>
            {readOnly ? "Back to event" : "Cancel"}
          </Link>
          {readOnly ? null : (
            <Button disabled={isPending} type="submit" variant="primary">
              {isPending ? "Saving…" : mode === "create" ? "Create draft event" : "Save changes"}
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
