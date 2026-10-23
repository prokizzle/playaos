"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";
import { cn } from "@/lib/utils";

import type { DuplicateGroup, NeedsAttentionProfile, OrphanProfile } from "./actions";
import { DuplicatesTab } from "./duplicates-tab";
import { NeedsAttentionTab } from "./needs-attention-tab";
import { OrphansTab } from "./orphans-tab";

type Tab = "duplicates" | "attention" | "orphans";

export interface AccountsTabsActions {
  dismissDuplicate: (idA: string, idB: string) => Promise<Result<void>>;
  mergeAccounts: (primaryId: string, duplicateId: string) => Promise<Result<void>>;
  deleteProfiles: (profileIds: string[]) => Promise<Result<void>>;
  promoteToActive: (profileIds: string[]) => Promise<Result<void>>;
}

interface AccountsTabsProps {
  duplicates: DuplicateGroup[] | null;
  needsAttention: NeedsAttentionProfile[] | null;
  orphans: OrphanProfile[] | null;
  actions: AccountsTabsActions;
}

function TabError({ message }: { message: string }) {
  return (
    <div role="alert" className="alert alert-error mt-4">
      <span>{message}</span>
    </div>
  );
}

export function AccountsTabs({ duplicates, needsAttention, orphans, actions }: AccountsTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("duplicates");

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered tabs-sm sm:tabs-md">
        <button
          type="button"
          role="tab"
          className={cn("tab", activeTab === "duplicates" && "tab-active")}
          onClick={() => setActiveTab("duplicates")}
        >
          Duplicates
          {duplicates && duplicates.length > 0 && (
            <span className="badge badge-error badge-sm ml-2">{duplicates.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={cn("tab", activeTab === "attention" && "tab-active")}
          onClick={() => setActiveTab("attention")}
        >
          Needs Attention
          {needsAttention && needsAttention.length > 0 && (
            <span className="badge badge-warning badge-sm ml-2">{needsAttention.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={cn("tab", activeTab === "orphans" && "tab-active")}
          onClick={() => setActiveTab("orphans")}
        >
          Orphans
          {orphans && orphans.length > 0 && <span className="badge badge-ghost badge-sm ml-2">{orphans.length}</span>}
        </button>
      </div>

      <div className="mt-4">
        {activeTab === "duplicates" &&
          (duplicates ? (
            <DuplicatesTab
              groups={duplicates}
              actions={{ dismissDuplicate: actions.dismissDuplicate, mergeAccounts: actions.mergeAccounts }}
            />
          ) : (
            <TabError message="Failed to load duplicate accounts. Try refreshing the page." />
          ))}
        {activeTab === "attention" &&
          (needsAttention ? (
            <NeedsAttentionTab
              profiles={needsAttention}
              actions={{ deleteProfiles: actions.deleteProfiles, promoteToActive: actions.promoteToActive }}
            />
          ) : (
            <TabError message="Failed to load profiles needing attention. Try refreshing the page." />
          ))}
        {activeTab === "orphans" &&
          (orphans ? (
            <OrphansTab profiles={orphans} actions={{ deleteProfiles: actions.deleteProfiles }} />
          ) : (
            <TabError message="Failed to load orphan profiles. Try refreshing the page." />
          ))}
      </div>
    </div>
  );
}
