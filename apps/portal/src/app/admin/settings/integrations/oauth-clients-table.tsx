"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Check, Copy, Loader2 } from "lucide-react";

import type { OAuthClientListItem } from "./oauth-clients-actions";

interface RevokeResult {
  success: boolean;
  error?: string;
}

interface OAuthClientsTableProps {
  clients: OAuthClientListItem[];
  revokeAction: (clientId: string) => Promise<RevokeResult>;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Silent fail — the value remains selectable inline; surfacing a
          // toast/alert here would require plumbing a notification system into
          // this row-level component for a rare insecure-context edge case.
        }
      }}
      aria-label={copied ? "Copied" : "Copy"}
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
    </Button>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString();
}

export function OAuthClientsTable({ clients, revokeAction }: OAuthClientsTableProps) {
  const router = useRouter();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (clients.length === 0) {
    return (
      <p className="text-base-content/60 text-sm">
        No OAuth clients registered yet. Create one below to enable third-party camp sites.
      </p>
    );
  }

  async function handleRevoke(clientId: string) {
    if (!window.confirm("Revoke this OAuth client? Sites using its client ID will stop being able to sign users in.")) {
      return;
    }
    setRevokingId(clientId);
    setError(null);
    try {
      const result = await revokeAction(clientId);
      if (result.success) {
        startTransition(() => router.refresh());
      } else {
        setError(result.error ?? "Failed to revoke client");
      }
    } catch {
      setError("Failed to revoke client");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="alert alert-error alert-sm">
          <span>{error}</span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="table-sm table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Client ID</th>
              <th>Type</th>
              <th>Redirect URIs</th>
              <th>Created</th>
              <th>Last used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => {
              const isExpanded = expanded === c.id;
              const firstUri = c.redirectUris[0] ?? "—";
              const extraUris = c.redirectUris.length - 1;
              return (
                <tr key={c.id}>
                  <td className="font-medium">{c.name}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <code className="text-xs">{c.clientId}</code>
                      <CopyButton value={c.clientId} />
                    </div>
                  </td>
                  <td>
                    <span className={`badge badge-sm ${c.type === "confidential" ? "badge-primary" : "badge-ghost"}`}>
                      {c.type}
                    </span>
                  </td>
                  <td>
                    {isExpanded ? (
                      <ul className="space-y-1">
                        {c.redirectUris.map((u) => (
                          <li key={u}>
                            <code className="text-xs">{u}</code>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <button
                        type="button"
                        className="link link-hover text-left text-xs"
                        onClick={() => setExpanded(c.id)}
                        disabled={extraUris <= 0}
                      >
                        <code>{firstUri}</code>
                        {extraUris > 0 && <span className="ml-1 text-base-content/60">+{extraUris} more</span>}
                      </button>
                    )}
                  </td>
                  <td className="text-base-content/70 text-xs">{formatDate(c.createdAt)}</td>
                  <td className="text-base-content/70 text-xs">{formatDate(c.lastUsedAt)}</td>
                  <td>
                    <Button
                      variant="error"
                      size="xs"
                      disabled={revokingId === c.clientId || isPending}
                      onClick={() => handleRevoke(c.clientId)}
                    >
                      {revokingId === c.clientId ? <Loader2 className="h-3 w-3 animate-spin" /> : "Revoke"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
