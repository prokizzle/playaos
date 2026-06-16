"use client";

import { useEffect, useId, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import {
  isFeatureEnabled,
  MEMBER_FEATURES,
  type MemberFeatureAccess,
} from "@playa-os/portal-data/settings/member-features";

import { updateMemberFeatureAccess } from "./actions";

const GROUP_ORDER = ["Camp", "Payments", "Resources"] as const;

export function MemberFeatureToggles({ access }: { access: MemberFeatureAccess }) {
  const router = useRouter();
  const baseId = useId();
  const [local, setLocal] = useState<MemberFeatureAccess>(access);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Sync local state when access prop changes (e.g. after router.refresh())
  useEffect(() => {
    setLocal(access);
  }, [access]);

  function onToggle(key: string, enabled: boolean) {
    setError(null);
    setLocal((prev) => ({ ...prev, [key]: enabled }));
    startTransition(async () => {
      try {
        const result = await updateMemberFeatureAccess({ [key]: enabled });
        if (!result.success) {
          // Revert optimistic change on failure.
          setLocal((prev) => ({ ...prev, [key]: !enabled }));
          setError(result.error ?? "Could not save. Please try again.");
          return;
        }
        router.refresh();
      } catch {
        setLocal((prev) => ({ ...prev, [key]: !enabled }));
        setError("Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-6">
      {error ? (
        <div className="alert alert-error text-sm" role="alert">
          {error}
        </div>
      ) : null}

      {GROUP_ORDER.map((group) => {
        const features = MEMBER_FEATURES.filter((f) => f.group === group);
        if (features.length === 0) return null;
        return (
          <fieldset key={group} className="fieldset">
            <legend className="fieldset-legend">{group}</legend>
            <div className="space-y-2">
              {features.map((feature) => {
                const id = `${baseId}-${feature.key}`;
                const enabled = isFeatureEnabled(local, feature.key);
                return (
                  <label key={feature.key} htmlFor={id} className="flex cursor-pointer items-center gap-3">
                    <input
                      id={id}
                      type="checkbox"
                      className="toggle toggle-primary"
                      checked={enabled}
                      disabled={pending}
                      onChange={(e) => onToggle(feature.key, e.target.checked)}
                    />
                    <span className="text-sm">{feature.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
