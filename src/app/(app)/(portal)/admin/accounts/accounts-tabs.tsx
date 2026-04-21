"use client";

import { useState } from "react";

import type { DuplicateGroup } from "./detect-duplicates";
import { DuplicatesTab } from "./duplicates-tab";
import type { AttentionProfile } from "./get-needs-attention";
import { NeedsAttentionTab } from "./needs-attention-tab";
import { promoteToActive } from "./promote-to-active";

type Tab = "duplicates" | "needs-attention" | "orphans";

interface AccountsTabsProps {
  duplicateCount: number;
  attentionCount: number;
  orphanCount: number;
  duplicateGroups: DuplicateGroup[];
  attentionProfiles: AttentionProfile[];
}

export function AccountsTabs({
  duplicateCount,
  attentionCount,
  orphanCount,
  duplicateGroups,
  attentionProfiles,
}: AccountsTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("duplicates");

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered mb-6">
        <button
          type="button"
          role="tab"
          className={`tab gap-2 ${activeTab === "duplicates" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("duplicates")}
        >
          Duplicates
          {duplicateCount > 0 && <span className="badge badge-warning badge-sm">{duplicateCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          className={`tab gap-2 ${activeTab === "needs-attention" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("needs-attention")}
        >
          Needs Attention
          {attentionCount > 0 && <span className="badge badge-error badge-sm">{attentionCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          className={`tab gap-2 ${activeTab === "orphans" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("orphans")}
        >
          Orphans
          {orphanCount > 0 && <span className="badge badge-ghost badge-sm">{orphanCount}</span>}
        </button>
      </div>

      {activeTab === "duplicates" && <DuplicatesTab groups={duplicateGroups} />}
      {activeTab === "needs-attention" && (
        <NeedsAttentionTab profiles={attentionProfiles} actions={{ promoteToActive }} />
      )}
      {activeTab === "orphans" && (
        <div className="rounded-lg border border-dashed p-8 text-center text-base-content/60 text-sm">
          Orphan cleanup coming soon (PLA-321).
        </div>
      )}
    </div>
  );
}
