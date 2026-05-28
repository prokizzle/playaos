"use client";

import { type FormEvent, useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button, Field, Input } from "@playaos/ui-kit";
import { Check, Copy, Loader2 } from "lucide-react";

import type { GivebutterIntegrationStatus, SaveGivebutterIntegrationInput } from "./givebutter-actions";

type VoidResult = { success: true } | { success: false; error: string };

export interface GivebutterPanelActions {
  save: (input: SaveGivebutterIntegrationInput) => Promise<VoidResult>;
  setActive: (isActive: boolean) => Promise<VoidResult>;
  disconnect: () => Promise<VoidResult>;
}

interface GivebutterPanelProps {
  actions: GivebutterPanelActions;
  initial: GivebutterIntegrationStatus;
}

export function GivebutterPanel({ actions, initial }: GivebutterPanelProps) {
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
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
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "GivebutterPanel.action" });
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    void run(
      () => actions.save({ apiKey, webhookSecret }),
      () => {
        setApiKey("");
        setWebhookSecret("");
      },
    );
  }

  async function copyWebhookUrl() {
    if (!initial.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(initial.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      logError(err, { action: "GivebutterPanel.copy" });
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
            <span className="font-medium text-sm">Webhook URL (paste into Givebutter)</span>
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
          <Field htmlFor="gb-webhook-secret" label="Webhook signing secret">
            <Input
              id="gb-webhook-secret"
              type="password"
              autoComplete="off"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder={initial.connected ? "Enter a new secret to replace" : "Paste the secret from Givebutter"}
            />
          </Field>
          <div className="card-actions flex-wrap gap-2">
            <Button variant="primary" size="sm" type="submit" disabled={busy || !apiKey || !webhookSecret}>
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
