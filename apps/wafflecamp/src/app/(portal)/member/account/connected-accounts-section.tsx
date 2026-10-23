"use client";

import { useState } from "react";

import type { UserIdentity } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";

const PROVIDERS = [
  { id: "google", label: "Google", icon: "G" },
  { id: "apple", label: "Apple", icon: "" },
] as const;

interface ConnectedAccountsSectionProps {
  identities: UserIdentity[];
}

export function ConnectedAccountsSection({ identities }: ConnectedAccountsSectionProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Count all identities (including email/password) for the guard
  const totalIdentities = identities.length;

  function getIdentityForProvider(providerId: string) {
    return identities.find((i) => i.provider === providerId);
  }

  async function handleConnect(providerId: string) {
    setError(null);
    setLoading(providerId);
    try {
      const supabase = createClient();
      const { error: linkError } = await supabase.auth.linkIdentity({
        provider: providerId as "google" | "apple",
        options: { redirectTo: `${window.location.origin}/member/account` },
      });
      if (linkError) {
        setError(linkError.message);
      }
      // On success, Supabase redirects to OAuth provider — page will reload after callback
    } catch {
      setError("Failed to connect account. Please try again.");
    } finally {
      setLoading(null);
    }
  }

  async function handleDisconnect(identity: UserIdentity) {
    setError(null);
    setLoading(identity.provider);
    try {
      const supabase = createClient();
      const { error: unlinkError } = await supabase.auth.unlinkIdentity(identity);
      if (unlinkError) {
        setError(unlinkError.message);
      } else {
        // Reload to reflect updated identities
        window.location.reload();
      }
    } catch {
      setError("Failed to disconnect account. Please try again.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Connected Accounts</h2>
        <p className="text-base-content/60 text-sm">
          Link social accounts for easier sign-in. You must always have at least one sign-in method.
        </p>
        <div className="mt-2 space-y-3">
          {PROVIDERS.map(({ id, label, icon }) => {
            const identity = getIdentityForProvider(id);
            const isConnected = !!identity;
            const isLastIdentity = totalIdentities <= 1;
            const isLoading = loading === id;

            return (
              <div key={id} className="flex items-center justify-between rounded-lg border p-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-base-200 font-bold text-sm">
                    {icon}
                  </span>
                  <div>
                    <p className="font-medium">{label}</p>
                    {isConnected && identity.identity_data?.email && (
                      <p className="text-base-content/60 text-xs">{identity.identity_data.email as string}</p>
                    )}
                  </div>
                </div>
                {isConnected ? (
                  <div className="tooltip" data-tip={isLastIdentity ? "You must have at least one sign-in method" : ""}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => handleDisconnect(identity)}
                      disabled={isLastIdentity || isLoading}
                    >
                      {isLoading ? <span className="loading loading-spinner loading-xs" /> : "Disconnect"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => handleConnect(id)}
                    disabled={isLoading}
                  >
                    {isLoading ? <span className="loading loading-spinner loading-xs" /> : "Connect"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {error && <div className="alert alert-error mt-3 text-sm">{error}</div>}
      </div>
    </div>
  );
}
