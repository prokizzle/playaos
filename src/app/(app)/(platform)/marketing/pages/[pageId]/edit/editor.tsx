"use client";

import { useCallback, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { type Block, Canvas, EditModeProvider, marketingRegistry } from "@playaos/ui-kit";

import type { publishPage, saveBlocks } from "./actions";

export interface EditorActions {
  readonly saveBlocks: typeof saveBlocks;
  readonly publishPage: typeof publishPage;
}

interface EditorProps {
  readonly pageId: string;
  readonly initialBlocks: ReadonlyArray<Block>;
  readonly actions: EditorActions;
}

type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string };

type PublishStatus =
  | { kind: "idle" }
  | { kind: "publishing" }
  | { kind: "queued"; deploymentId: string }
  | { kind: "error"; message: string };

export function Editor({ pageId, initialBlocks, actions }: EditorProps) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: "idle" });
  const [publishStatus, setPublishStatus] = useState<PublishStatus>({ kind: "idle" });

  const handleSave = useCallback(
    async (blocks: ReadonlyArray<Block>, signal: AbortSignal) => {
      setSaveStatus({ kind: "saving" });
      try {
        const result = await actions.saveBlocks(pageId, blocks);
        // EditModeProvider aborts when a fresher save starts; drop the stale result.
        if (signal.aborted) return;
        if (!result.success) {
          setSaveStatus({ kind: "error", message: result.error });
          return;
        }
        setSaveStatus({ kind: "saved", at: result.data.updatedAt });
      } catch (err) {
        if (signal.aborted) return;
        logError(err, { action: "marketing.pages.editor.save", extra: { pageId } });
        setSaveStatus({ kind: "error", message: err instanceof Error ? err.message : "Save failed" });
      }
    },
    [pageId, actions],
  );

  const handlePublish = useCallback(async () => {
    setPublishStatus({ kind: "publishing" });
    try {
      const result = await actions.publishPage(pageId);
      if (!result.success) {
        setPublishStatus({ kind: "error", message: result.error });
        return;
      }
      setPublishStatus({ kind: "queued", deploymentId: result.data.deploymentId });
    } catch (err) {
      logError(err, { action: "marketing.pages.editor.publish", extra: { pageId } });
      setPublishStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Publish failed",
      });
    }
  }, [pageId, actions]);

  // Disable Publish while a hook is in flight or a build is queued — prevents
  // duplicate deploys from rapid re-clicks. Re-enabled on idle or error.
  const publishInFlight = publishStatus.kind === "publishing" || publishStatus.kind === "queued";

  return (
    <div className="flex flex-col gap-4">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-base-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <h1 className="font-semibold text-lg">Editing /{pageId}</h1>
          <SaveBadge status={saveStatus} />
        </div>
        <div className="flex items-center gap-3">
          <PublishBadge status={publishStatus} />
          <button type="button" className="btn btn-primary btn-sm" onClick={handlePublish} disabled={publishInFlight}>
            {publishStatus.kind === "publishing" ? "Publishing…" : "Publish"}
          </button>
        </div>
      </header>

      <main className="px-4 pb-12">
        <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={handleSave} saveDebounceMs={500}>
          <Canvas registry={marketingRegistry} />
        </EditModeProvider>
      </main>
    </div>
  );
}

function SaveBadge({ status }: { readonly status: SaveStatus }) {
  const isError = status.kind === "error";
  return (
    <output
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      className={isError ? "text-error text-sm" : "text-base-content/60 text-sm"}
    >
      {renderSaveBadge(status)}
    </output>
  );
}

function renderSaveBadge(status: SaveStatus) {
  switch (status.kind) {
    case "idle":
      // Avoid claiming "no unsaved changes" — local edits exist during the
      // debounce window before onSave fires, and we don't track that state here.
      return "Auto-save on";
    case "saving":
      return "Saving…";
    case "saved":
      return `Saved at ${new Date(status.at).toLocaleTimeString()}`;
    case "error":
      return `Save failed: ${status.message}`;
  }
}

function PublishBadge({ status }: { readonly status: PublishStatus }) {
  if (status.kind === "idle") return null;
  const isError = status.kind === "error";
  return (
    <output
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      className={isError ? "text-error text-sm" : "text-base-content/70 text-sm"}
      title={status.kind === "queued" ? `Deployment ${status.deploymentId}` : undefined}
    >
      {renderPublishBadge(status)}
    </output>
  );
}

function renderPublishBadge(status: Exclude<PublishStatus, { kind: "idle" }>) {
  switch (status.kind) {
    case "publishing":
      return "Publishing…";
    case "queued":
      return "Build queued — live in ~30s";
    case "error":
      return `Publish failed: ${status.message}`;
  }
}
