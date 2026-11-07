"use client";

import { type FormEvent, useState, useTransition } from "react";

import { Button, Field, Input, Select } from "@playaos/ui-kit";

interface AddDateFormProps {
  /** Bound by the page to the rendered scope token (ADR-132); the action re-authorizes it. */
  create: (formData: FormData) => Promise<{ success: boolean; error?: string }>;
}

/**
 * The add-date form. A refused submit (a date outside the annual year, an archived event) shows
 * the action's message and keeps the draft; only a successful create clears the inputs. A plain
 * `<form action>` would reset the uncontrolled inputs either way and drop the error.
 */
export function AddDateForm({ create }: AddDateFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    startTransition(async () => {
      const result = await create(formData);
      if (result.success) {
        setError(null);
        form.reset();
      } else {
        setError(result.error ?? "Couldn't add that date.");
      }
    });
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-4">
      <Field htmlFor="title" label="Title">
        <Input id="title" name="title" required />
      </Field>
      <Field htmlFor="date" label="Start Date">
        <Input id="date" name="date" type="date" required />
      </Field>
      <Field htmlFor="end_date" label="End Date (optional)">
        <Input id="end_date" name="end_date" type="date" />
      </Field>
      <Field htmlFor="category" label="Category">
        <Select id="category" name="category" defaultValue="event">
          <option value="dues">Dues</option>
          <option value="documents">Documents</option>
          <option value="tickets">Tickets</option>
          <option value="event">Event</option>
          <option value="other">Other</option>
          <option value="system">System</option>
        </Select>
      </Field>
      <Field htmlFor="notify_days" label="Remind (days before)">
        <Input id="notify_days" name="notify_days" placeholder="7, 3, 1" />
      </Field>
      {/* Checkbox keeps DaisyUI styling inline — Field+Checkbox is a
          molecule for a future PR (the layout is sufficiently different
          from a labeled input that wedging it into Field would distort
          the API). */}
      <fieldset className="fieldset">
        <label className="flex cursor-pointer items-center gap-2 pt-6">
          <input
            type="checkbox"
            name="is_visible_checked"
            value="true"
            defaultChecked
            className="checkbox checkbox-sm"
          />
          <span className="text-sm">Visible to members</span>
        </label>
      </fieldset>
      <div className="flex items-end">
        <Button type="submit" disabled={isPending}>
          Add
        </Button>
      </div>
      <Field htmlFor="description" label="Description (optional)" className="md:col-span-4">
        <Input id="description" name="description" />
      </Field>
      {error && (
        <p role="alert" className="text-error text-sm md:col-span-4">
          {error}
        </p>
      )}
    </form>
  );
}
