"use client";

import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { Button } from "@playaos/ui-kit";

import { WaiverRenderer } from "@/components/documents/waiver-renderer";

interface PreviewPaneProps {
  draft: WaiverContent;
  vars: WaiverVars;
  canPublish: boolean;
  isPublishing: boolean;
  publishError: string | null;
  onPublish: () => void;
}

export function PreviewPane({ draft, vars, canPublish, isPublishing, publishError, onPublish }: PreviewPaneProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="flex flex-col gap-3 border-base-300 border-b p-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-semibold">Preview</h2>
          <p className="text-base-content/60 text-xs">How members will see this waiver</p>
        </div>
        <Button variant="primary" className="sm:btn-sm" disabled={!canPublish || isPublishing} onClick={onPublish}>
          {isPublishing ? "Publishing..." : "Publish waiver"}
        </Button>
      </div>
      {publishError && (
        <div role="alert" className="alert alert-error mx-4 mt-4 text-sm">
          <span>{publishError}</span>
        </div>
      )}
      <div className="max-h-[70vh] overflow-y-auto p-6">
        <WaiverRenderer content={draft} vars={vars} />
      </div>
    </div>
  );
}
