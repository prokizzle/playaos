"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { SignInInput } from "./actions";

interface SignInTogglesProps {
  initialValues: SignInInput;
  actions: {
    saveSignInOptions: (input: SignInInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function SignInToggles({ initialValues, actions }: SignInTogglesProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Single source of truth so a patch reads the other toggles from one consistent snapshot
  // (separate per-field state let a fast second toggle send a stale sibling value).
  const [settings, setSettings] = useState<SignInInput>(initialValues);

  const update = (patch: Partial<SignInInput>) => {
    const previous = settings;
    const next = { ...settings, ...patch };
    setSettings(next); // optimistic
    setError(null);
    startTransition(async () => {
      try {
        const result = await actions.saveSignInOptions(next);
        if (result.success) {
          router.refresh();
        } else {
          setSettings(previous); // roll back the optimistic toggle on failure
          setError(result.error ?? "Failed to update sign-in options");
        }
      } catch {
        setSettings(previous);
        setError("Something went wrong. Please try again.");
      }
    });
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={settings.googleEnabled}
          onChange={(e) => update({ googleEnabled: e.target.checked })}
          disabled={isPending}
          aria-label="Google Sign-In enabled"
        />
        <span className="label-text">Google Sign-In</span>
      </label>
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={settings.appleEnabled}
          onChange={(e) => update({ appleEnabled: e.target.checked })}
          disabled={isPending}
          aria-label="Apple Sign-In enabled"
        />
        <span className="label-text">Apple Sign-In</span>
      </label>

      <div className="divider text-xs">Advanced sign-in options</div>

      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={settings.passkeysEnabled}
          onChange={(e) => update({ passkeysEnabled: e.target.checked })}
          disabled={isPending}
          aria-label="Passkey Sign-In enabled"
        />
        <span className="label-text">Passkey Sign-In (WebAuthn)</span>
      </label>
      <p className="text-base-content/60 text-sm">
        Providers are off by default; enable only after configuring them in the Supabase Dashboard.
      </p>
    </div>
  );
}
