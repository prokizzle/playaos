"use client";

import { useState } from "react";

import { deleteProfiles } from "./delete-profiles";
import type { DuplicateGroup } from "./detect-duplicates";
import { DuplicatesTab } from "./duplicates-tab";
import type { AttentionProfile } from "./get-needs-attention";
import type { OrphanProfile } from "./get-orphans";
import { NeedsAttentionTab } from "./needs-attention-tab";
import { OrphansTab } from "./orphans-tab";

type Tab = "duplicates" | "needs-attention" | "orphans";

interface AccountsTabsProps {
  attentionCount: number;
  orphanCount: number;
  duplicateGroups: DuplicateGroup[];
  attentionProfiles: AttentionProfile[];
  orphans: OrphanProfile[];
  actions: {
    sendOrphanInvite: (profileId: string) => Promise<{ invited: true }>;
    /** Bound to the page's rendered event scope; null when the page has no scope to promote into. */
    promoteToActive: ((profileIds: string[]) => Promise<{ promoted: number }>) | null;
  };
}

export function AccountsTabs({
  attentionCount,
  orphanCount,
  duplicateGroups,
  attentionProfiles,
  orphans,
  actions,
}: AccountsTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("duplicates");

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered tabs-sm sm:tabs-md mb-6">
        <button
          type="button"
          role="tab"
          id="tab-duplicates"
          aria-selected={activeTab === "duplicates"}
          aria-controls="panel-duplicates"
          tabIndex={activeTab === "duplicates" ? 0 : -1}
          className={`tab gap-2 ${activeTab === "duplicates" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("duplicates")}
        >
          Duplicates
          {/* Counted from the loaded groups, email matches included, so it always matches the list. */}
          {duplicateGroups.length > 0 && <span className="badge badge-warning badge-sm">{duplicateGroups.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-needs-attention"
          aria-selected={activeTab === "needs-attention"}
          aria-controls="panel-needs-attention"
          tabIndex={activeTab === "needs-attention" ? 0 : -1}
          className={`tab gap-2 ${activeTab === "needs-attention" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("needs-attention")}
        >
          Needs Attention
          {attentionCount > 0 && <span className="badge badge-error badge-sm">{attentionCount}</span>}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-orphans"
          aria-selected={activeTab === "orphans"}
          aria-controls="panel-orphans"
          tabIndex={activeTab === "orphans" ? 0 : -1}
          className={`tab gap-2 ${activeTab === "orphans" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("orphans")}
        >
          Orphans
          {orphanCount > 0 && <span className="badge badge-ghost badge-sm">{orphanCount}</span>}
        </button>
      </div>

      {activeTab === "duplicates" && (
        <div id="panel-duplicates" role="tabpanel" aria-labelledby="tab-duplicates">
          <DuplicatesTab groups={duplicateGroups} />
        </div>
      )}
      {activeTab === "needs-attention" && (
        <div id="panel-needs-attention" role="tabpanel" aria-labelledby="tab-needs-attention">
          <NeedsAttentionTab profiles={attentionProfiles} actions={{ promoteToActive: actions.promoteToActive }} />
        </div>
      )}
      {activeTab === "orphans" && (
        <div id="panel-orphans" role="tabpanel" aria-labelledby="tab-orphans">
          <OrphansTab orphans={orphans} actions={{ deleteProfiles, sendOrphanInvite: actions.sendOrphanInvite }} />
        </div>
      )}
    </div>
  );
}
