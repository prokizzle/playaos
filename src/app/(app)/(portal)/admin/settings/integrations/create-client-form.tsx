"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Check, Copy, Loader2 } from "lucide-react";

import type { CreateOAuthClientInput, CreateOAuthClientResult } from "./oauth-clients-actions";

interface CreateResult {
  success: boolean;
  data?: CreateOAuthClientResult;
  error?: string;
}

interface CreateClientFormProps {
  createAction: (input: CreateOAuthClientInput) => Promise<CreateResult>;
}

export function CreateClientForm({ createAction }: CreateClientFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [type, setType] = useState<"public" | "confidential">("public");
  const [redirectUris, setRedirectUris] = useState("");
  const [requiresShortSession, setRequiresShortSession] = useState(false);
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
    // Use a microtask to wait for React to unmount the dialog first.
    queueMicrotask(() => triggerRef.current?.focus());
    startTransition(() => router.refresh());
  }, [router]);

  useEffect(() => {
    if (!secret) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    // Move initial focus to the dismiss button (the safest landing — "I've saved it").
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
      const uris = redirectUris
        .split("\n")
        .map((u) => u.trim())
        .filter((u) => u.length > 0);
      const result = await createAction({
        name,
        type,
        redirectUris: uris,
        requiresShortSession,
      });
      if (!result.success) {
        setError(result.error ?? "Failed to create OAuth client");
        return;
      }
      // Reset form on success
      setName("");
      setRedirectUris("");
      setRequiresShortSession(false);
      setType("public");

      if (result.data?.clientSecret) {
        // Save the currently-focused element (the submit button) so focus can
        // return to it after the secret modal closes.
        triggerRef.current = document.activeElement as HTMLElement | null;
        setSecret(result.data.clientSecret);
      } else {
        startTransition(() => router.refresh());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create OAuth client");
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
          <label className="fieldset-legend" htmlFor="oauth-client-name">
            Name
          </label>
          <input
            id="oauth-client-name"
            type="text"
            className="input input-bordered w-full"
            placeholder="e.g. Camp A website"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={submitting}
          />
        </fieldset>

        <fieldset className="fieldset">
          <legend className="fieldset-legend">Type</legend>
          <div className="flex gap-4">
            <label className="label flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="oauth-client-type"
                className="radio radio-sm"
                checked={type === "public"}
                onChange={() => setType("public")}
                disabled={submitting}
              />
              <span>Public (browser / SPA — PKCE only)</span>
            </label>
            <label className="label flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="oauth-client-type"
                className="radio radio-sm"
                checked={type === "confidential"}
                onChange={() => setType("confidential")}
                disabled={submitting}
              />
              <span>Confidential (server-side — has secret)</span>
            </label>
          </div>
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="oauth-redirect-uris">
            Redirect URIs (one per line)
          </label>
          <textarea
            id="oauth-redirect-uris"
            className="textarea textarea-bordered w-full"
            rows={3}
            placeholder={"https://camp.example.com/auth/callback\nhttps://staging.camp.example.com/auth/callback"}
            value={redirectUris}
            onChange={(e) => setRedirectUris(e.target.value)}
            required
            disabled={submitting}
          />
          <p className="text-base-content/60 text-xs">Must be https (or http://localhost for dev).</p>
        </fieldset>

        <fieldset className="fieldset">
          <label className="label flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={requiresShortSession}
              onChange={(e) => setRequiresShortSession(e.target.checked)}
              disabled={submitting}
            />
            <span>Require short session (15 min token TTL)</span>
          </label>
        </fieldset>

        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create OAuth Client"}
        </button>
      </form>

      {secret && (
        <dialog
          open
          ref={dialogRef}
          aria-modal="true"
          aria-labelledby="oauth-secret-modal-title"
          aria-describedby="oauth-secret-modal-desc"
          className="modal modal-open"
        >
          <div className="modal-box">
            <h3 id="oauth-secret-modal-title" className="font-bold text-lg">
              Save this client secret now
            </h3>
            <p id="oauth-secret-modal-desc" className="py-2 text-sm text-warning">
              This secret will not be shown again. Store it in your server-side environment.
            </p>
            <div className="my-3 flex items-center gap-2 rounded bg-base-200 p-3">
              <code className="flex-1 break-all text-xs">{secret}</code>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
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
              </button>
            </div>
            <div className="modal-action">
              <button type="button" ref={dismissButtonRef} className="btn btn-primary" onClick={dismissSecretModal}>
                I've saved it
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
