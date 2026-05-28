"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Check, Copy, Loader2 } from "lucide-react";

import { WEBHOOK_EVENT_OPTIONS } from "./webhook-event-options";
import type { CreateWebhookEndpointInput, CreateWebhookEndpointResult } from "./webhooks-actions";

interface CreateResult {
  success: boolean;
  data?: CreateWebhookEndpointResult;
  error?: string;
}

interface CreateWebhookFormProps {
  createAction: (input: CreateWebhookEndpointInput) => Promise<CreateResult>;
}

export function CreateWebhookForm({ createAction }: CreateWebhookFormProps) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [eventFilter, setEventFilter] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [, startTransition] = useTransition();
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const dismissButtonRef = useRef<HTMLButtonElement | null>(null);

  const dismissSecretModal = useCallback(() => {
    setSecret(null);
    setSecretCopied(false);
    setError(null);
    // Restore focus to the element that opened the modal (the submit button).
    queueMicrotask(() => triggerRef.current?.focus());
    startTransition(() => router.refresh());
  }, [router]);

  useEffect(() => {
    if (!secret) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    dismissButtonRef.current?.focus();

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissSecretModal();
        return;
      }
      if (event.key !== "Tab") return;

      // Focus trap: cycle Tab between first and last focusable elements.
      const focusables = dialog?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [secret, dismissSecretModal]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await createAction({
        url,
        eventFilters: eventFilter ? [eventFilter] : [],
        isActive,
      });
      if (!result.success) {
        setError(result.error ?? "Failed to create webhook endpoint");
        return;
      }
      // Reset form on success
      setUrl("");
      setEventFilter("");
      setIsActive(true);

      if (result.data?.secret) {
        // Save the currently-focused element (the submit button) so focus can
        // return to it after the secret modal closes.
        triggerRef.current = document.activeElement as HTMLElement | null;
        setSecret(result.data.secret);
      } else {
        startTransition(() => router.refresh());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create webhook endpoint");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="alert alert-error alert-sm">
            <span>{error}</span>
          </div>
        )}

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="webhook-url">
            Endpoint URL
          </label>
          <input
            id="webhook-url"
            type="url"
            className="input input-bordered w-full"
            placeholder="https://example.com/webhooks/playaos"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            disabled={submitting}
          />
          <p className="text-base-content/60 text-xs">Must be an https URL.</p>
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="webhook-event-filter">
            Events
          </label>
          <select
            id="webhook-event-filter"
            className="select select-bordered w-full"
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            disabled={submitting}
          >
            {WEBHOOK_EVENT_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </fieldset>

        <fieldset className="fieldset">
          <label className="label flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              disabled={submitting}
            />
            <span>Active (deliver events to this endpoint)</span>
          </label>
        </fieldset>

        <Button variant="primary" type="submit" loading={submitting}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create Webhook"}
        </Button>
      </form>

      {secret && (
        <dialog
          open
          ref={dialogRef}
          aria-modal="true"
          aria-labelledby="webhook-secret-modal-title"
          aria-describedby="webhook-secret-modal-desc"
          className="modal modal-open"
        >
          <div className="modal-box">
            <h3 id="webhook-secret-modal-title" className="font-bold text-lg">
              Save this signing secret now
            </h3>
            <p id="webhook-secret-modal-desc" className="py-2 text-sm text-warning">
              This secret will not be shown again. Use it to verify the signature on incoming deliveries.
            </p>
            <div className="my-3 flex items-center gap-2 rounded bg-base-200 p-3">
              <code className="flex-1 break-all text-xs">{secret}</code>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(secret);
                    setSecretCopied(true);
                    setTimeout(() => setSecretCopied(false), 1500);
                  } catch {
                    setError("Could not copy to clipboard. Select the secret manually and copy it.");
                  }
                }}
                aria-label={secretCopied ? "Copied" : "Copy"}
              >
                {secretCopied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <div className="modal-action">
              <Button variant="primary" ref={dismissButtonRef} onClick={dismissSecretModal}>
                I've saved it
              </Button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
