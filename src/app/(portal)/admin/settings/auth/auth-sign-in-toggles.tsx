"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { AuthSignInSettings } from "@/lib/settings/auth-sign-in";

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

  const handleGoogleChange = (checked: boolean) => {
    setLocalGoogle(checked);
    handleSave({ googleEnabled: checked, appleEnabled: localApple });
  };

  const handleAppleChange = (checked: boolean) => {
    setLocalApple(checked);
    handleSave({ googleEnabled: localGoogle, appleEnabled: checked });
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
      <p className="text-base-content/60 text-sm">
        When disabled, the corresponding button is hidden on the login page. Both are off by default; enable only if
        you have configured the provider in Supabase Dashboard.
      </p>
    </div>
  );
}
