"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Check, Copy, Eye, EyeOff, KeyRound, Trash2 } from "lucide-react";

import type { CreateApiKeyResult, RevokeApiKeyResult } from "./actions";

/** Plain serializable row for client → server boundary. */
export interface ApiKeyRow {
  id: string;
  name: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string | null;
}

interface ApiKeysPanelActions {
  createKey: (input: { name: string; scopes: string[]; expiresAt: string | null }) => Promise<CreateApiKeyResult>;
  revokeKey: (keyId: string) => Promise<RevokeApiKeyResult>;
}

interface ApiKeysPanelProps {
  keys: ApiKeyRow[];
  mcpUrl: string;
  /**
   * Available scope strings to render checkboxes for. Passed in from the
   * server (loadDeveloperPageData) rather than imported from @playa-os/db
   * directly — importing the DB package into a client component pulls the
   * `postgres` driver into the client bundle, which breaks the build.
   */
  availableScopes: readonly string[];
  actions: ApiKeysPanelActions;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ApiKeysPanel({ keys, mcpUrl, availableScopes, actions }: ApiKeysPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState("");
  const [newKey, setNewKey] = useState<{ rawKey: string; name: string } | null>(null);
  const [showNewKey, setShowNewKey] = useState(false);
  const [copied, setCopied] = useState<"key" | "config" | null>(null);

  const handleCreate = () => {
    setCreateError(null);
    // `datetime-local` produces a timezone-less string ("2026-04-26T10:30").
    // Interpret it in the user's local timezone here, then send an ISO
    // string with a UTC offset so the server doesn't re-interpret it in
    // its own local timezone (which can shift the expiration or even make
    // a "future" time appear in the past for users in other timezones).
    const expiresAtIso = expiresAt ? new Date(expiresAt).toISOString() : null;
    startTransition(async () => {
      const result = await actions.createKey({
        name: name.trim(),
        scopes: selectedScopes,
        expiresAt: expiresAtIso,
      });
      if (result.success && result.rawKey) {
        setNewKey({ rawKey: result.rawKey, name: name.trim() });
        setShowNewKey(false);
        setName("");
        setSelectedScopes([]);
        setExpiresAt("");
        router.refresh();
      } else {
        setCreateError(result.error ?? "Failed to create key");
      }
    });
  };

  const handleRevoke = (keyId: string, keyName: string) => {
    if (!confirm(`Revoke API key "${keyName}"? This cannot be undone.`)) return;
    startTransition(async () => {
      const result = await actions.revokeKey(keyId);
      if (result.success) {
        router.refresh();
      } else {
        alert(result.error ?? "Failed to revoke key");
      }
    });
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  };

  const copyToClipboard = async (text: string, kind: "key" | "config") => {
    // navigator.clipboard.writeText can fail on insecure contexts (HTTP),
    // browsers without permissions, or when the document loses focus.
    // Fall back to surfacing the error in the create-error banner so the
    // user can still copy manually rather than seeing nothing happen.
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch (_err) {
      setCreateError("Couldn't copy to clipboard. Select the text and copy manually.");
    }
  };

  const mcpConfigSnippet = newKey
    ? JSON.stringify(
        {
          mcpServers: {
            playaos: {
              command: "npx",
              args: ["@playaos/mcp"],
              env: {
                PLAYAOS_API_KEY: newKey.rawKey,
                PLAYAOS_API_URL: mcpUrl,
              },
            },
          },
        },
        null,
        2,
      )
    : null;

  return (
    <div className="space-y-6">
      {/* New key reveal — show once after creation */}
      {newKey && mcpConfigSnippet && (
        <div className="card border-2 border-success bg-success/5">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Key created: {newKey.name}
            </h2>
            <div role="alert" className="alert alert-warning text-sm">
              <span>
                <strong>Copy this key now.</strong> It will not be shown again.
              </span>
            </div>

            <div className="mt-2">
              <div className="font-medium text-sm">Raw key</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-sm">
                  {showNewKey ? newKey.rawKey : "•".repeat(56)}
                </code>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowNewKey((v) => !v)}
                  aria-label={showNewKey ? "Hide key" : "Show key"}
                >
                  {showNewKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => copyToClipboard(newKey.rawKey, "key")}
                >
                  {copied === "key" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === "key" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="mt-4">
              <div className="font-medium text-sm">MCP config snippet</div>
              <p className="mt-1 text-base-content/60 text-xs">
                Paste into your <code>claude_desktop_config.json</code> (or any MCP-aware client).
              </p>
              <div className="mt-2 flex items-start gap-2">
                <pre className="flex-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">
                  {mcpConfigSnippet}
                </pre>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => copyToClipboard(mcpConfigSnippet, "config")}
                >
                  {copied === "config" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === "config" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="card-actions mt-2 justify-end">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNewKey(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create form */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Create new key</h2>

          {createError && (
            <div role="alert" className="alert alert-error text-sm">
              <span>{createError}</span>
            </div>
          )}

          <div className="form-control">
            <label className="label" htmlFor="key-name">
              <span className="label-text">Name</span>
            </label>
            <input
              id="key-name"
              type="text"
              className="input input-bordered"
              placeholder="e.g. Claude Desktop"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              disabled={isPending}
            />
          </div>

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Scopes</legend>
            <div className="grid gap-2 md:grid-cols-2">
              {availableScopes.map((scope) => (
                <label key={scope} className="label cursor-pointer justify-start gap-2">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selectedScopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                    disabled={isPending}
                    aria-label={scope}
                  />
                  <code className="font-mono text-sm">{scope}</code>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="form-control">
            <label className="label" htmlFor="key-expires">
              <span className="label-text">Expiration (optional)</span>
            </label>
            <input
              id="key-expires"
              type="datetime-local"
              className="input input-bordered"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              disabled={isPending}
            />
          </div>

          <div className="card-actions justify-end">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleCreate}
              disabled={isPending || !name.trim() || selectedScopes.length === 0}
            >
              {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
              Create key
            </button>
          </div>
        </div>
      </div>

      {/* Active keys list */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Active keys</h2>
          {keys.length === 0 ? (
            <p className="text-base-content/60 text-sm">No active API keys. Create one above to get started.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scopes</th>
                    <th>Created</th>
                    <th>Last used</th>
                    <th>Expires</th>
                    <th className="w-12" />
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td className="font-medium">{k.name}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {k.scopes.map((s) => (
                            <code key={s} className="rounded bg-base-200 px-1.5 py-0.5 font-mono text-xs">
                              {s}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td className="text-sm">{formatDate(k.createdAt)}</td>
                      <td className="text-sm">{formatDate(k.lastUsedAt)}</td>
                      <td className="text-sm">{formatDate(k.expiresAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-error"
                          onClick={() => handleRevoke(k.id, k.name)}
                          disabled={isPending}
                          aria-label={`Revoke key ${k.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
