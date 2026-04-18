"use client";

import { useState } from "react";

import { useUser } from "@clerk/nextjs";
import { Link2, Unlink } from "lucide-react";

const PROVIDER_LABELS: Record<string, string> = {
  oauth_google: "Google",
  oauth_apple: "Apple",
  oauth_github: "GitHub",
};

export function ConnectedAccountsSection() {
  const { user } = useUser();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  const externalAccounts = user.externalAccounts ?? [];
  const hasPassword = user.passwordEnabled;
  const totalIdentities = externalAccounts.length + (hasPassword ? 1 : 0);

  async function handleConnect(strategy: "oauth_google" | "oauth_apple") {
    setError(null);
    setLoading(strategy);
    try {
      const externalAccount = await user?.createExternalAccount({
        strategy,
        redirectUrl: "/member/settings/account",
      });

      const verificationUrl = externalAccount?.verification?.externalVerificationRedirectURL;
      if (verificationUrl) {
        window.location.href = verificationUrl.toString();
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect account");
    }
    setLoading(null);
  }

  async function handleDisconnect(accountId: string) {
    if (totalIdentities <= 1) {
      setError("You must keep at least one sign-in method");
      return;
    }

    setError(null);
    setLoading(accountId);
    try {
      const account = externalAccounts.find((a) => a.id === accountId);
      if (account) {
        await account.destroy();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disconnect account");
    }
    setLoading(null);
  }

  const connectedProviders = new Set(externalAccounts.map((a) => a.verification?.strategy ?? `oauth_${a.provider}`));

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Link2 className="h-5 w-5" />
          Connected Accounts
        </h2>
        <p className="text-base-content/60 text-sm">Manage your social sign-in connections.</p>

        {error && (
          <div role="alert" className="alert alert-error mt-2 text-sm">
            {error}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {/* Connected accounts */}
          {externalAccounts.map((account) => {
            const label =
              PROVIDER_LABELS[account.verification?.strategy ?? ""] ??
              PROVIDER_LABELS[account.provider] ??
              account.provider;
            const canDisconnect = totalIdentities > 1;

            return (
              <div key={account.id} className="flex items-center justify-between rounded-lg border border-base-300 p-3">
                <div>
                  <p className="font-medium">{label}</p>
                  <p className="text-base-content/60 text-sm">{account.emailAddress}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleDisconnect(account.id)}
                  disabled={!canDisconnect || loading === account.id}
                  title={canDisconnect ? `Disconnect ${label}` : "You must keep at least one sign-in method"}
                >
                  {loading === account.id ? (
                    <span className="loading loading-spinner loading-sm" />
                  ) : (
                    <Unlink className="h-4 w-4" />
                  )}
                </button>
              </div>
            );
          })}

          {/* Connect buttons for unconnected providers */}
          {(["oauth_google", "oauth_apple"] as const).map((strategy) => {
            if (connectedProviders.has(strategy)) return null;
            const label = PROVIDER_LABELS[strategy];
            return (
              <button
                key={strategy}
                type="button"
                className="btn btn-outline w-full justify-start gap-2"
                onClick={() => handleConnect(strategy)}
                disabled={loading === strategy}
              >
                {loading === strategy ? <span className="loading loading-spinner loading-sm" /> : null}
                Connect {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
