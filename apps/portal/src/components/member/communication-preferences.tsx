"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";

export interface CommunicationPreferencesProps {
  emailMarketingOptIn: boolean;
  onToggle: (optIn: boolean) => Promise<Result<void>>;
}

export function CommunicationPreferences({ emailMarketingOptIn, onToggle }: CommunicationPreferencesProps) {
  const [optIn, setOptIn] = useState(emailMarketingOptIn);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle() {
    setLoading(true);
    setError(null);

    const newValue = !optIn;
    const result = await onToggle(newValue);

    if (!result.success) {
      setError(result.error);
    } else {
      setOptIn(newValue);
    }

    setLoading(false);
  }

  return (
    <div className="card border border-base-300 bg-base-100 shadow-sm">
      <div className="card-body">
        <h3 className="card-title text-lg">Communication Preferences</h3>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        {/* Transactional - always on */}
        <div className="flex items-center justify-between py-2">
          <div>
            <p className="font-medium">Account & Application Updates</p>
            <p className="text-base-content/60 text-sm">Status changes, payment confirmations, shift reminders</p>
          </div>
          <span className="badge badge-neutral">Required</span>
        </div>

        <div className="divider my-1 before:bg-base-300 after:bg-base-300" />

        {/* Marketing - toggleable */}
        <div className="flex items-center justify-between py-2">
          <div>
            <p className="font-medium">Community Updates</p>
            <p className="text-base-content/60 text-sm">Events, news, and announcements</p>
          </div>
          <input
            type="checkbox"
            className={`toggle toggle-primary ${loading ? "opacity-50" : ""}`}
            checked={optIn}
            onChange={handleToggle}
            disabled={loading}
          />
        </div>
      </div>
    </div>
  );
}
