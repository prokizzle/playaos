"use client";

import { useState } from "react";

import { Loader2 } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import { isErr } from "@/lib/errors/result";
import { getSignedGoogleAuthUrl } from "@/lib/google/actions";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";

interface GoogleConnectButtonProps {
  isConnected: boolean;
  scopes?: readonly string[];
  returnUrl?: string;
  label?: string;
  disconnectLabel?: string;
  hasExistingScopes?: boolean;
}

export function GoogleConnectButton({
  isConnected,
  scopes = GOOGLE_CALENDAR_SCOPES,
  returnUrl = "/admin/settings/scheduling",
  label = "Connect Google Calendar",
  disconnectLabel = "Disconnect Google Calendar",
  hasExistingScopes = false,
}: GoogleConnectButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConnect() {
    setLoading(true);
    setError(null);

    try {
      const result = await getSignedGoogleAuthUrl({
        scopes: [...scopes],
        returnUrl,
        includeGrantedScopes: hasExistingScopes,
      });
      if (isErr(result)) {
        setError(result.error);
        setLoading(false);
        return;
      }

      window.location.href = result.data;
    } catch (err) {
      logError(err, { action: "googleConnect" });
      setError("Failed to connect. Please try again.");
      setLoading(false);
    }
  }

  async function handleDisconnect() {
    if (!confirm("Are you sure you want to disconnect your Google Calendar?")) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/google/disconnect", {
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(`Disconnect failed: ${response.status}`);
      }

      window.location.reload();
      // If reload never completes (e.g. tab closed), reset loading after a timeout so button isn't stuck
      setTimeout(() => setLoading(false), 3000);
    } catch (err) {
      logError(err, { action: "googleDisconnect" });
      setError("Failed to disconnect. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (isConnected) {
    return (
      <div>
        <button type="button" onClick={handleDisconnect} disabled={loading} className="btn btn-outline btn-error">
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Disconnecting...
            </>
          ) : (
            disconnectLabel
          )}
        </button>
        {error && (
          <p role="alert" className="mt-1 text-error text-sm">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <button type="button" onClick={handleConnect} disabled={loading} className="btn btn-primary">
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Connecting...
          </>
        ) : (
          <>
            <svg aria-hidden="true" className="mr-2 h-5 w-5" viewBox="0 0 24 24">
              <path
                fill="currentColor"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="currentColor"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="currentColor"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="currentColor"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            {label}
          </>
        )}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-error text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
