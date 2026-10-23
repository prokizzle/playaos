"use client";

import { useState } from "react";

import { CheckCircle, Loader2, XCircle } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import { isErr } from "@/lib/errors/result";
import { getSignedGoogleAuthUrl } from "@/lib/google/actions";
import { GOOGLE_CALENDAR_SCOPES, GOOGLE_CONTACTS_SCOPES, GOOGLE_DRIVE_SCOPES } from "@/lib/google/constants";

interface ServiceConfig {
  id: string;
  name: string;
  description: string;
  scopes: readonly string[];
  connected: boolean;
}

interface GoogleServicesPanelProps {
  grantedScopes: string[];
}

const SERVICES: Omit<ServiceConfig, "connected">[] = [
  {
    id: "calendar",
    name: "Google Calendar",
    description: "Interview scheduling and camp event management",
    scopes: GOOGLE_CALENDAR_SCOPES,
  },
  {
    id: "drive",
    name: "Google Drive",
    description: "Browse shared camp documents from Google Drive",
    scopes: GOOGLE_DRIVE_SCOPES,
  },
  {
    id: "contacts",
    name: "Google Contacts",
    description: "Sync member contacts to Google Contacts",
    scopes: GOOGLE_CONTACTS_SCOPES,
  },
];

function isServiceConnected(grantedScopes: string[], serviceScopes: readonly string[]): boolean {
  return serviceScopes.every((s) => grantedScopes.includes(s));
}

export function GoogleServicesPanel({ grantedScopes }: GoogleServicesPanelProps) {
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{ serviceId: string; message: string } | null>(null);

  const hasAnyScopes = grantedScopes.length > 0;

  async function handleConnect(service: Omit<ServiceConfig, "connected">) {
    setConnecting(service.id);
    setConnectError(null);

    try {
      const result = await getSignedGoogleAuthUrl({
        scopes: [...service.scopes],
        returnUrl: "/admin/settings/integrations",
        includeGrantedScopes: hasAnyScopes,
      });
      if (isErr(result)) {
        setConnectError({ serviceId: service.id, message: result.error });
        setConnecting(null);
        return;
      }

      window.location.href = result.data;
    } catch (error) {
      logError(error, { action: "googleConnect", extra: { service: service.id } });
      setConnectError({ serviceId: service.id, message: "Failed to connect. Please try again." });
      setConnecting(null);
    }
  }

  async function handleDisconnect(service: Omit<ServiceConfig, "connected">) {
    if (!confirm(`Disconnect ${service.name}? This will remove access to ${service.name} features.`)) {
      return;
    }

    setDisconnecting(service.id);

    try {
      const response = await fetch("/api/auth/google/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopes: [...service.scopes] }),
      });

      if (!response.ok) {
        throw new Error(`Disconnect failed: ${response.status}`);
      }

      window.location.reload();
    } catch (error) {
      logError(error, { action: "googleDisconnect", extra: { service: service.id } });
    } finally {
      setDisconnecting(null);
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {SERVICES.map((service) => {
        const connected = isServiceConnected(grantedScopes, service.scopes);
        const isDisconnecting = disconnecting === service.id;
        const isConnecting = connecting === service.id;

        return (
          <div key={service.id} className="card bg-base-100 shadow">
            <div className="card-body gap-3">
              <div className="flex items-start justify-between">
                <h3 className="font-semibold text-base-content">{service.name}</h3>
                {connected ? (
                  <span className="badge badge-success gap-1">
                    <CheckCircle className="h-3 w-3" />
                    Connected
                  </span>
                ) : (
                  <span className="badge badge-ghost gap-1">
                    <XCircle className="h-3 w-3" />
                    Not connected
                  </span>
                )}
              </div>

              <p className="text-base-content/70 text-sm">{service.description}</p>
              {connectError?.serviceId === service.id && (
                <p role="alert" className="text-error text-sm">
                  {connectError.message}
                </p>
              )}

              <div className="card-actions mt-auto">
                {connected ? (
                  <button
                    type="button"
                    onClick={() => handleDisconnect(service)}
                    disabled={isDisconnecting}
                    className="btn btn-outline btn-error btn-sm"
                  >
                    {isDisconnecting ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Disconnecting...
                      </>
                    ) : (
                      "Disconnect"
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConnect(service)}
                    disabled={isConnecting}
                    className="btn btn-primary btn-sm"
                  >
                    {isConnecting ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Connecting...
                      </>
                    ) : (
                      "Connect"
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
