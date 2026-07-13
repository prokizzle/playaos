"use client";

import { type FormEvent, useState } from "react";

import { Button, Field, Input } from "@playaos/ui-kit";
import { Check, Copy, Loader2 } from "lucide-react";

export interface GivebutterIntegrationStatus {
  connected: boolean;
  isActive: boolean;
  apiKeyLast4: string;
  widgetAccountId: string | null;
  webhookSecretSet: boolean;
  webhookUrl: string;
}

type VoidResult = { success: true } | { success: false; error: string };

export interface GivebutterPanelActions {
  save: (input: { apiKey: string; widgetAccountId: string }) => Promise<VoidResult>;
  setActive: (isActive: boolean) => Promise<VoidResult>;
  disconnect: () => Promise<VoidResult>;
}

interface GivebutterPanelProps {
  actions: GivebutterPanelActions;
  initial: GivebutterIntegrationStatus;
  onChanged?: () => void;
}

export function GivebutterPanel({ actions, initial, onChanged }: GivebutterPanelProps) {
  const [apiKey, setApiKey] = useState("");
  const [widgetAccountId, setWidgetAccountId] = useState(initial.widgetAccountId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function run(fn: () => Promise<VoidResult>, onOk?: () => void) {
    setError(null);
    setBusy(true);
    try {
      const result = await fn();
      if (result.success) {
        onOk?.();
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    void run(
      () => actions.save({ apiKey, widgetAccountId }),
      () => setApiKey(""),
    );
  }

  async function copyWebhookUrl() {
    if (!initial.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(initial.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silent fail — the URL remains selectable inline.
    }
  }

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        {initial.connected && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`badge ${initial.isActive ? "badge-success" : "badge-ghost"}`}>
              {initial.isActive ? "Active" : "Disabled"}
            </span>
            <span className="text-base-content/70">
              API key ••••{initial.apiKeyLast4} · webhook secret {initial.webhookSecretSet ? "set" : "missing"}
            </span>
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {initial.webhookUrl ? (
          <div>
            <span className="font-medium text-sm">
              {initial.connected
                ? "Webhook URL (registered with Givebutter automatically)"
                : "Webhook URL (registered with Givebutter on connect)"}
            </span>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded bg-base-200 p-2 font-mono text-xs">
                {initial.webhookUrl}
              </code>
              <Button variant="outline" size="sm" type="button" onClick={copyWebhookUrl}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">This org has no subdomain yet, so no webhook URL is available.</p>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          <Field htmlFor="gb-widget-account-id" label="Givebutter Widget Account ID">
            <Input
              id="gb-widget-account-id"
              type="text"
              autoComplete="off"
              value={widgetAccountId}
              onChange={(e) => setWidgetAccountId(e.target.value)}
              placeholder="Paste the Account ID from Givebutter Widgets"
            />
          </Field>
          <Field htmlFor="gb-api-key" label="Givebutter API key">
            <Input
              id="gb-api-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={initial.connected ? "Enter a new key to replace" : "Paste your Givebutter API key"}
            />
          </Field>
          <div className="card-actions flex-wrap gap-2">
            <Button variant="primary" size="sm" type="submit" disabled={busy || !apiKey || !widgetAccountId}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {initial.connected ? "Replace credentials" : "Connect Givebutter"}
            </Button>
            {initial.connected && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => actions.setActive(!initial.isActive))}
                >
                  {initial.isActive ? "Disable" : "Enable"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Disconnect Givebutter? The stored credentials will be deleted.")) {
                      void run(() => actions.disconnect());
                    }
                  }}
                >
                  Disconnect
                </Button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
