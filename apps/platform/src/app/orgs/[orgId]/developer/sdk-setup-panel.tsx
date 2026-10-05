"use client";

import { useActionState, useState } from "react";

import Link from "next/link";

import { buildDeveloperEnv, buildDeveloperPrompt } from "@playa-os/shared/developer-setup";
import { Button, Card } from "@playaos/ui-kit";
import { Check, Copy, Key } from "lucide-react";

import { provisionSdkClientSecret, type SdkConfig } from "./actions";

interface SdkSetupPanelProps {
  config: SdkConfig;
  apiKey?: string;
}

export function SdkSetupPanel({ config, apiKey }: SdkSetupPanelProps) {
  const [savedApiKey, setSavedApiKey] = useState("");
  const [copied, setCopied] = useState<"env" | "ai" | "secret" | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const boundAction = provisionSdkClientSecret.bind(null, config.orgId);
  const [generateState, generateAction, isGenerating] = useActionState(boundAction, {
    success: false,
    error: "",
  });

  const missingClient = config.clientId === null;
  const hasSecret = config.hasConfidentialClient || generateState.success;

  const currentConfig = {
    ...config,
    confidentialClientId: generateState.confidentialClientId ?? config.confidentialClientId,
  };
  const envBlock = buildDeveloperEnv(currentConfig, apiKey ?? savedApiKey, generateState.clientSecret);
  const aiBlock = buildDeveloperPrompt(currentConfig, apiKey ?? savedApiKey, generateState.clientSecret);

  const copyToClipboard = async (text: string, kind: "env" | "ai") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch (_err) {
      setCopyError("Couldn't copy to clipboard. Select the text and copy manually.");
    }
  };

  return (
    <div className="space-y-6">
      {missingClient && (
        <div role="alert" className="alert alert-warning text-sm">
          <span>
            No <strong>Camp portal</strong> OAuth client is provisioned for this org.{" "}
            <Link href={`/orgs/${config.orgId}/integrations`} className="link font-medium">
              Provision the Camp portal OAuth client
            </Link>{" "}
            to fill in the public client id.
          </span>
        </div>
      )}

      {copyError && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{copyError}</span>
        </div>
      )}

      {generateState?.clientSecret ? (
        <div role="alert" className="alert alert-success text-sm">
          <span className="break-all font-mono text-xs">{generateState.clientSecret}</span>
          <Button
            variant="primary"
            size="sm"
            onClick={async () => {
              const secret = generateState.clientSecret;
              if (!secret) return;
              try {
                await navigator.clipboard.writeText(secret);
                setCopied("secret");
                setTimeout(() => setCopied(null), 2000);
              } catch {
                setCopyError("Couldn't copy to clipboard. Select the text and copy manually.");
              }
            }}
          >
            {copied === "secret" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            Copy secret
          </Button>
        </div>
      ) : hasSecret && !generateState.error ? (
        <div role="alert" className="alert text-sm">
          <span>
            A confidential SDK client exists. Use{" "}
            <strong className="font-mono">{config.confidentialClientId ?? "unknown"}</strong> as{" "}
            <code>NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID</code> with your secret for session persistence. The public
            client (<code>NEXT_PUBLIC_PLAYAOS_CLIENT_ID</code>) works without a secret for browser-only PKCE flows.
          </span>
        </div>
      ) : null}

      {generateState?.error && !hasSecret ? (
        <div role="alert" className="alert alert-error text-sm">
          <span>{generateState.error}</span>
        </div>
      ) : null}

      <form action={generateAction} className="mb-4">
        <input type="hidden" name="orgId" value={config.orgId} />
        <Button type="submit" variant="secondary" size="sm" disabled={isGenerating || hasSecret}>
          <Key className="h-4 w-4" />
          {isGenerating ? "Generating…" : hasSecret ? "Secret provisioned" : "Generate SDK client secret"}
        </Button>
        {!hasSecret && (
          <p className="mt-1 text-base-content/50 text-xs">
            Generates a one-time OAuth client secret for SDK session persistence. Copy it immediately — it won't be
            shown again.
          </p>
        )}
      </form>

      <Card
        title="Environment variables"
        subtitle="Add these to your app's .env file."
        className="shadow-sm"
        actions={
          <Button variant="primary" size="sm" onClick={() => copyToClipboard(envBlock, "env")}>
            {copied === "env" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            Copy .env
          </Button>
        }
      >
        {!apiKey && (
          <label className="block text-sm">
            API key (held only on this page)
            <input
              type="password"
              autoComplete="off"
              className="input mt-2 w-full"
              value={savedApiKey}
              onChange={(event) => setSavedApiKey(event.target.value)}
              placeholder="Paste your saved pk_live_* key"
            />
          </label>
        )}
        <h3 className="mt-3 font-medium text-sm">Server-side (never expose to the browser)</h3>
        <pre className="mt-2 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">
          <code>
            {envBlock
              .split("\n")
              .filter((line) => !line.startsWith("NEXT_PUBLIC_"))
              .join("\n")}
          </code>
        </pre>
        <h3 className="mt-3 font-medium text-sm">Public (safe to expose)</h3>
        <pre className="mt-2 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">
          <code>
            {envBlock
              .split("\n")
              .filter((line) => line.startsWith("NEXT_PUBLIC_"))
              .join("\n")}
          </code>
        </pre>
        <p className="mt-2 text-base-content/50 text-xs">
          API keys and client secrets are server-side only. Generated credentials are filled in until you leave this
          page.
        </p>
      </Card>

      <Card
        title="Set up with an AI agent"
        subtitle="Paste this into Claude Code (or any coding agent) to wire up the SDK."
        className="shadow-sm"
        actions={
          <Button variant="primary" size="sm" onClick={() => copyToClipboard(aiBlock, "ai")}>
            {copied === "ai" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            Copy prompt
          </Button>
        }
      >
        <pre
          data-testid="sdk-ai-block"
          className="overflow-x-auto whitespace-pre-wrap rounded bg-base-200 px-3 py-2 font-mono text-xs"
        >
          <code>{aiBlock}</code>
        </pre>
      </Card>
    </div>
  );
}
