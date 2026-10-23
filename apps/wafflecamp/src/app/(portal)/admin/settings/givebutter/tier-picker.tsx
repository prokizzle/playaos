"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";

export interface TierPickerActions {
  setActiveTier: (input: { tier: "base_dues"; campaignId: number; itemId: number }) => Promise<Result<void>>;
}

interface Campaign {
  id: number;
  title: string;
  status: string;
}

interface Item {
  id: number;
  campaign_id: number;
  name: string;
  active: boolean;
}

interface ActiveTier {
  tier: string;
  campaign_id: number;
  item_id: number;
}

interface TierPickerProps {
  actions: TierPickerActions;
  campaigns: Campaign[];
  items: Item[];
  activeTier: ActiveTier | null;
}

export function TierPicker({ actions, campaigns, items, activeTier }: TierPickerProps) {
  const [campaignId, setCampaignId] = useState<number | null>(activeTier?.campaign_id ?? null);
  const [itemId, setItemId] = useState<number | null>(activeTier?.item_id ?? null);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const activeCampaigns = campaigns.filter((campaign) => campaign.status === "active");
  const activeItems = items.filter((item) => item.campaign_id === campaignId && item.active);

  async function saveTier(): Promise<void> {
    if (campaignId == null || itemId == null) return;

    setMessage(null);
    setIsLoading(true);
    try {
      const result = await actions.setActiveTier({ tier: "base_dues", campaignId, itemId });
      setMessage(result.success ? "Saved." : `Error: ${result.error}`);
    } catch (error) {
      setMessage(`Error: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void saveTier();
      }}
      className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end"
    >
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="givebutter-campaign">
          Campaign
        </label>
        <select
          id="givebutter-campaign"
          className="select select-bordered w-full bg-base-200 sm:w-72"
          value={campaignId ?? ""}
          onChange={(event) => {
            setCampaignId(Number(event.target.value) || null);
            setItemId(null);
          }}
        >
          <option value="">Choose...</option>
          {activeCampaigns.map((campaign) => (
            <option key={campaign.id} value={campaign.id}>
              {campaign.title}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="givebutter-item">
          Item
        </label>
        <select
          id="givebutter-item"
          className="select select-bordered w-full bg-base-200 sm:w-72"
          value={itemId ?? ""}
          onChange={(event) => setItemId(Number(event.target.value) || null)}
          disabled={campaignId == null}
        >
          <option value="">Choose...</option>
          {activeItems.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </fieldset>

      <button type="submit" className="btn btn-primary" disabled={isLoading || campaignId == null || itemId == null}>
        {isLoading ? "Saving..." : "Save Base Dues tier"}
      </button>

      {message && <span className="text-base-content/70 text-sm sm:basis-full">{message}</span>}
    </form>
  );
}
