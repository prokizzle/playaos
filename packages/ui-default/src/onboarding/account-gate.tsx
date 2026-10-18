"use client";
import { useState } from "react";

import type { Result } from "./contracts";
import { useOnboardingNavigation } from "./flow-context";

export function AccountGate({
  acknowledge,
  accountSettingsUrl,
}: {
  acknowledge: () => Promise<Result<void>>;
  accountSettingsUrl?: string;
}) {
  const navigation = useOnboardingNavigation();
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    const result = await acknowledge();
    if (result.success) await navigation.refresh();
    setBusy(false);
  }
  return (
    <div className="space-y-4 text-center">
      <h1 className="font-bold text-2xl">{navigation.titles.account ?? "Your account is ready"}</h1>
      <p>
        {navigation.descriptions.account ??
          "You can manage your sign-in settings whenever you need to. Setting another password is optional."}
      </p>
      {accountSettingsUrl && (
        <a href={accountSettingsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
          Account settings
        </a>
      )}
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
        Continue
      </button>
    </div>
  );
}
