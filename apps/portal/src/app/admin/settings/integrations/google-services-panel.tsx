"use client";

import { useState } from "react";

import { getSignedGoogleAuthUrl } from "@playa-os/portal-data/google/actions";
import {
  GOOGLE_CALENDAR_SCOPES,
  GOOGLE_CONTACTS_SCOPES,
  GOOGLE_DRIVE_SCOPES,
} from "@playa-os/portal-data/google/constants";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { CheckCircle, Loader2, XCircle } from "lucide-react";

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
    description: "Browse and attach shared camp documents",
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
  return serviceScopes.some((s) => grantedScopes.includes(s));
}

export function GoogleServicesPanel({ grantedScopes }: GoogleServicesPanelProps) {
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);

  const hasAnyScopes = grantedScopes.length > 0;

  async function handleConnect(service: Omit<ServiceConfig, "connected">) {
    setConnecting(service.id);

    try {
      const url = await getSignedGoogleAuthUrl({
        scopes: [...service.scopes],
        returnUrl: "/admin/settings/integrations",
        includeGrantedScopes: hasAnyScopes,
      });
      window.location.href = url;
    } catch (error) {
      logError(error, { action: "googleConnect", extra: { service: service.id } });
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
          <div key={service.id} className="card border border-base-300 bg-base-100">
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
