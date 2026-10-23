"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";

export interface SyncButtonActions {
  runCatalogSync: () => Promise<Result<{ campaigns: number; items: number }>>;
}

interface SyncButtonProps {
  actions: SyncButtonActions;
}

export function SyncButton({ actions }: SyncButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function syncCatalog(): Promise<void> {
    setIsLoading(true);
    setMessage(null);
    try {
      const result = await actions.runCatalogSync();
      if (result.success) {
        setMessage(`Synced ${result.data.campaigns} campaigns, ${result.data.items} items.`);
        return;
      }
      setMessage(`Error: ${result.error}`);
    } catch (error) {
      setMessage(`Error: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn btn-primary"
        disabled={isLoading}
        onClick={() => {
          void syncCatalog();
        }}
      >
        {isLoading ? "Syncing..." : "Sync catalog from Givebutter"}
      </button>
      {message && <span className="text-base-content/70 text-sm">{message}</span>}
    </div>
  );
}
