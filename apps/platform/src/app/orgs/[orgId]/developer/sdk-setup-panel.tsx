"use client";

import { useActionState, useState } from "react";

import Link from "next/link";

import { Button, Card } from "@playaos/ui-kit";
import { Check, Copy, Key } from "lucide-react";

import { provisionSdkClientSecret, type SdkConfig } from "./actions";

const API_KEY_PLACEHOLDER = "<create a key on the Developer page>";
const CLIENT_ID_PLACEHOLDER = "<provision the Camp portal OAuth client first>";
const CLIENT_SECRET_PLACEHOLDER = "<generate the OAuth client secret>";
const CLIENT_SECRET_NOTE =
  "Server-side only. Required for SDK session persistence (refresh tokens). Generate it once — the raw secret is never shown again.";

interface SdkSetupPanelProps {
  config: SdkConfig;
}

/** The value to render for the client id — the resolved id, or a placeholder when unprovisioned. */
function clientIdValue(clientId: string | null): string {
  return clientId ?? CLIENT_ID_PLACEHOLDER;
}

/** Build the full `.env` block (all seven lines, both groups) as copyable text. */
function buildEnvBlock(config: SdkConfig): string {
  return [
    `PLAYAOS_API_KEY=${API_KEY_PLACEHOLDER}`,
    `PLAYAOS_API_BASE_URL=${config.apiBaseUrl}`,
    `PLAYAOS_CLIENT_SECRET=${CLIENT_SECRET_PLACEHOLDER}`,
    `PLAYAOS_ORG_ID=${config.orgId}`,
    `NEXT_PUBLIC_PLAYAOS_CLIENT_ID=${clientIdValue(config.clientId)}`,
    `NEXT_PUBLIC_PLAYAOS_ORG_SLUG=${config.orgSlug}`,
    `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=${config.authBaseUrl}`,
  ].join("\n");
}

/** Build the AI-agent copy-paste prompt block. */
function buildAiBlock(config: SdkConfig): string {
  return [
    `Set up the PlayaOS developer SDK (@playaos/sdk) in this app. Full instructions: ${config.skillUrl}`,
    "",
    "Config (create PLAYAOS_API_KEY on the PlayaOS Developer page):",
    `PLAYAOS_API_BASE_URL=${config.apiBaseUrl}`,
    `PLAYAOS_ORG_ID=${config.orgId}`,
    `PLAYAOS_CLIENT_SECRET=${CLIENT_SECRET_PLACEHOLDER}  # ${CLIENT_SECRET_NOTE}`,
    `NEXT_PUBLIC_PLAYAOS_CLIENT_ID=${clientIdValue(config.clientId)}`,
    `NEXT_PUBLIC_PLAYAOS_ORG_SLUG=${config.orgSlug}`,
    `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=${config.authBaseUrl}`,
  ].join("\n");
}

export function SdkSetupPanel({ config }: SdkSetupPanelProps) {
  const [copied, setCopied] = useState<"env" | "ai" | "secret" | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const boundAction = provisionSdkClientSecret.bind(null, config.orgId);
  const [generateState, generateAction, isGenerating] = useActionState(boundAction, {
    success: false,
    error: "",
  } as { success: boolean; clientSecret?: string; error?: string });

  const envBlock = buildEnvBlock(config);
  const aiBlock = buildAiBlock(config);
  const missingClient = config.clientId === null;
  const hasSecret = config.hasConfidentialClient || generateState.success;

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
            No <strong>Camp portal</strong> OAuth client is provisioned for this org, so the public client id is a
            placeholder.{" "}
            <Link href={`/orgs/${config.orgId}/integrations`} className="link font-medium">
              Provision the Camp portal OAuth client
            </Link>{" "}
            to fill it in.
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
          <span className="font-mono text-xs break-all">{generateState.clientSecret}</span>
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
            A confidential SDK client already exists. The raw secret was shown when it was provisioned and cannot be
            retrieved. To generate a new one, revoke the existing client on the Integrations page first.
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
          <p className="mt-1 text-xs text-base-content/50">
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
        <div className="space-y-4">
          <div>
            <div className="font-medium text-sm">Server-side (never expose to the browser)</div>
            <pre className="mt-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">
              <code>
                {`PLAYAOS_API_KEY=${API_KEY_PLACEHOLDER}\n`}
                {`PLAYAOS_API_BASE_URL=${config.apiBaseUrl}\n`}
                {`PLAYAOS_CLIENT_SECRET=${CLIENT_SECRET_PLACEHOLDER}\n`}
                {`PLAYAOS_ORG_ID=${config.orgId}`}
              </code>
            </pre>
            <p className="mt-1 text-xs text-base-content/50">{CLIENT_SECRET_NOTE}</p>
          </div>
          <div>
            <div className="font-medium text-sm">Public (safe to expose)</div>
            <pre className="mt-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">
              <code>
                {`NEXT_PUBLIC_PLAYAOS_CLIENT_ID=${clientIdValue(config.clientId)}\n`}
                {`NEXT_PUBLIC_PLAYAOS_ORG_SLUG=${config.orgSlug}\n`}
                {`NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL=${config.authBaseUrl}`}
              </code>
            </pre>
          </div>
        </div>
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
