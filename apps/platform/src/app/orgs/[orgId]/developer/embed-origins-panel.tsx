"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Check, Globe } from "lucide-react";

import type { EmbedKeyRow, UpdateEmbedOriginsResult } from "./actions";

interface EmbedOriginsPanelActions {
  updateOrigins: (input: { orgId: string; campKeyId: string; origins: string[] }) => Promise<UpdateEmbedOriginsResult>;
}

interface EmbedOriginsPanelProps {
  orgId: string;
  embedKeys: EmbedKeyRow[];
  actions: EmbedOriginsPanelActions;
}

/** Split a textarea value into trimmed, non-empty origin lines. */
function parseOrigins(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function EmbedKeyOrigins({
  orgId,
  embedKey,
  updateOrigins,
}: {
  orgId: string;
  embedKey: EmbedKeyRow;
  updateOrigins: EmbedOriginsPanelActions["updateOrigins"];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [value, setValue] = useState(embedKey.allowedEmbedOrigins.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty = parseOrigins(value).join("\n") !== embedKey.allowedEmbedOrigins.join("\n");

  const handleSave = () => {
    setError(null);
    setSaved(false);
    const origins = parseOrigins(value);
    startTransition(async () => {
      try {
        const result = await updateOrigins({ orgId, campKeyId: embedKey.id, origins });
        if (result.success) {
          // Resync to the server-normalized result so the field reflects what was stored
          // (lowercased hosts, stripped trailing slashes, dedup) and isn't left spuriously dirty.
          if (result.origins) setValue(result.origins.join("\n"));
          setSaved(true);
          router.refresh();
        } else {
          setError(result.error ?? "Failed to save origins");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  return (
    <div className="rounded-lg border border-base-300 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-medium">{embedKey.name}</div>
          <code className="font-mono text-base-content/60 text-xs">{embedKey.keyMasked}</code>
        </div>
      </div>

      <div className="form-control mt-3">
        <label className="label" htmlFor={`origins-${embedKey.id}`}>
          <span className="label-text">Allowed origins</span>
        </label>
        <textarea
          id={`origins-${embedKey.id}`}
          className="textarea textarea-bordered font-mono text-sm"
          rows={4}
          placeholder={"https://yourcamp.org\n*.yourcamp.org"}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          disabled={isPending}
          aria-label={`Allowed origins for ${embedKey.name}`}
        />
        <p className="mt-1 text-base-content/60 text-xs">
          One origin per line. Exact (<code>https://yourcamp.org</code>), subdomain wildcard (
          <code>*.yourcamp.org</code>), or path wildcard (<code>https://yourcamp.org/*</code>). Widgets on any other
          origin are blocked.
        </p>
      </div>

      {error && (
        <div role="alert" className="alert alert-error mt-2 text-sm">
          <span>{error}</span>
        </div>
      )}

      <div className="mt-3 flex justify-end">
        <Button variant="primary" size="sm" loading={isPending} disabled={isPending || !dirty} onClick={handleSave}>
          {saved ? <Check className="h-4 w-4" /> : null}
          {saved ? "Saved" : "Save origins"}
        </Button>
      </div>
    </div>
  );
}

export function EmbedOriginsPanel({ orgId, embedKeys, actions }: EmbedOriginsPanelProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Globe className="h-5 w-5" />
          Embed widget origins
        </h2>
        <p className="text-base-content/60 text-sm">
          The sites allowed to embed this camp's widgets. Until an origin is listed here, the embed API blocks
          cross-origin requests from it (browser CORS).
        </p>

        {embedKeys.length === 0 ? (
          <p className="mt-2 text-base-content/60 text-sm">No embed keys for this org.</p>
        ) : (
          <div className="mt-2 space-y-4">
            {embedKeys.map((embedKey) => (
              <EmbedKeyOrigins
                key={embedKey.id}
                orgId={orgId}
                embedKey={embedKey}
                updateOrigins={actions.updateOrigins}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
