"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { AuthSignInSettings } from "@playa-os/portal-data/settings/auth-sign-in";

import { updateAuthSignInSettings } from "./actions";

interface AuthSignInTogglesProps {
  settings: AuthSignInSettings;
}

export function AuthSignInToggles({ settings }: AuthSignInTogglesProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [localGoogle, setLocalGoogle] = useState(settings.googleEnabled);
  const [localApple, setLocalApple] = useState(settings.appleEnabled);
  const [localPasskeys, setLocalPasskeys] = useState(settings.passkeysEnabled);

  const handleSave = (next: AuthSignInSettings) => {
    setError(null);
    startTransition(async () => {
      const result = await updateAuthSignInSettings(next);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update settings");
      }
    });
  };

  const currentSettings = (): AuthSignInSettings => ({
    googleEnabled: localGoogle,
    appleEnabled: localApple,
    passkeysEnabled: localPasskeys,
  });

  const handleGoogleChange = (checked: boolean) => {
    setLocalGoogle(checked);
    handleSave({ ...currentSettings(), googleEnabled: checked });
  };

  const handleAppleChange = (checked: boolean) => {
    setLocalApple(checked);
    handleSave({ ...currentSettings(), appleEnabled: checked });
  };

  const handlePasskeysChange = (checked: boolean) => {
    setLocalPasskeys(checked);
    handleSave({ ...currentSettings(), passkeysEnabled: checked });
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
          checked={localGoogle}
          onChange={(e) => handleGoogleChange(e.target.checked)}
          disabled={isPending}
          aria-label="Google Sign-In enabled"
        />
        <span className="label-text">Google Sign-In</span>
        {isPending && <span className="loading loading-spinner loading-sm" />}
      </label>
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={localApple}
          onChange={(e) => handleAppleChange(e.target.checked)}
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
          checked={localPasskeys}
          onChange={(e) => handlePasskeysChange(e.target.checked)}
          disabled={isPending}
          aria-label="Passkey Sign-In enabled"
        />
        <span className="label-text">Passkey Sign-In (WebAuthn)</span>
      </label>
      <p className="text-base-content/60 text-sm">
        When disabled, the corresponding button is hidden on the login page. Providers are off by default; enable only
        after configuring them in the Supabase Dashboard. Passkeys require WebAuthn to be enabled for the project.
      </p>
    </div>
  );
}
