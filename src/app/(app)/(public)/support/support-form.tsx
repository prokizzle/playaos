"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import type { SupportRequestResult } from "./actions";

/**
 * Support request form (PLA-492).
 *
 * The action is REQUIRED and injected by the server component, never imported here. Importing it
 * would pull the server action's module graph — and its email dependencies — into every unit
 * test of this component, which is exactly what the house component-action pattern exists to
 * avoid. `page.tsx` wires the real action.
 */
export interface SupportFormActions {
  submitSupportRequest: (formData: FormData) => Promise<SupportRequestResult>;
}

export function SupportForm({ actions, camp }: { actions: SupportFormActions; camp?: string }) {
  const submit = actions.submitSupportRequest;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const result = await submit(new FormData(event.currentTarget));
      if (result.success) {
        setSent(true);
        return;
      }
      setError(result.error);
    } catch {
      // A server action can reject outright (dropped connection, deploy mid-request). Without
      // this the form stays disabled forever with no explanation.
      setError("Something went wrong sending your message. Please try again.");
    } finally {
      // finally, not after the await: an early `return` on success would otherwise leave the
      // button spinning behind the success state.
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <div className="alert alert-success" role="status">
        <span>Thanks — we've got your message and will reply by email.</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-4">
      {camp && <input type="hidden" name="camp" value={camp} />}
      {error && (
        // role=alert so a screen reader announces the failure; the visual alert alone would be
        // silent for anyone not looking at that region.
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="support-name">
          Your name
        </label>
        <input id="support-name" name="name" type="text" required maxLength={100} className="input w-full" />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="support-email">
          Your email
        </label>
        <input id="support-email" name="email" type="email" required maxLength={254} className="input w-full" />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="support-subject">
          Subject
        </label>
        <input id="support-subject" name="subject" type="text" required maxLength={200} className="input w-full" />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="support-message">
          How can we help?
        </label>
        <textarea
          id="support-message"
          name="message"
          required
          minLength={10}
          maxLength={5000}
          rows={6}
          className="textarea w-full"
        />
      </fieldset>

      <Button type="submit" variant="primary" loading={submitting} disabled={submitting}>
        {submitting ? "Sending..." : "Send message"}
      </Button>
    </form>
  );
}
