"use client";

import { useCallback, useState, useTransition } from "react";

import { buildAgentPrompt } from "@playa-os/shared/developer-setup";

export function CreateKeyButton() {
  const [pending, startTransition] = useTransition();
  const [newKey, setNewKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<"key" | "prompt" | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const copyToClipboard = async (text: string, kind: "key" | "prompt") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setCopyError(null);
    } catch {
      setCopyError("Could not copy. Select the text and copy it manually.");
    }
  };

  const handleCreate = useCallback(() => {
    const label = window.prompt("Key label (e.g., 'my-cli'):");
    if (!label?.trim()) return;

    startTransition(async () => {
      const { createKey } = await import("./actions");
      const raw = await createKey(label.trim());
      setNewKey(raw);
    });
  }, []);

  if (newKey) {
    return (
      <div className="space-y-2">
        <div className="alert alert-success text-sm">
          <span>
            Key created! Copy it now — <strong>it won't be shown again.</strong>
          </span>
        </div>
        <div className="mockup-code">
          <pre className="px-4 py-2 text-xs">
            <code>{newKey}</code>
          </pre>
        </div>
        <button type="button" onClick={() => void copyToClipboard(newKey, "key")} className="btn btn-xs btn-outline">
          {copied === "key" ? "Copied!" : "Copy"}
        </button>
        <pre className="whitespace-pre-wrap rounded bg-base-200 p-4 text-xs">{buildAgentPrompt("MCP", newKey)}</pre>
        <button
          type="button"
          onClick={() => void copyToClipboard(buildAgentPrompt("MCP", newKey), "prompt")}
          className="btn btn-xs btn-outline"
        >
          {copied === "prompt" ? "Copied!" : "Copy setup prompt"}
        </button>
        {copyError && (
          <p role="alert" className="text-error text-sm">
            {copyError}
          </p>
        )}
      </div>
    );
  }

  return (
    <button type="button" onClick={handleCreate} className="btn btn-primary btn-sm" disabled={pending}>
      {pending ? "Creating…" : "Create key"}
    </button>
  );
}

export function RevokeKeyButton({ keyId, label }: { keyId: string; label: string }) {
  const [pending, startTransition] = useTransition();

  const handleRevoke = useCallback(() => {
    if (!window.confirm(`Revoke key "${label}"? This cannot be undone.`)) return;
    startTransition(async () => {
      const { revokeKey } = await import("./actions");
      await revokeKey(keyId);
    });
  }, [keyId, label]);

  return (
    <button type="button" onClick={handleRevoke} className="btn btn-ghost btn-xs text-error" disabled={pending}>
      {pending ? "Revoking…" : "Revoke"}
    </button>
  );
}
