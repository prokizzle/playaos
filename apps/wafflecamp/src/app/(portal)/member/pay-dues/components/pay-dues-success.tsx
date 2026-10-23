"use client";

import type { JSX } from "react";

import Link from "next/link";

import { CheckCircle, PartyPopper } from "lucide-react";

import type { DuesTier } from "@/lib/content";

interface PayDuesSuccessProps {
  /** Selected tier when payment completed; null if unknown. */
  tierId: DuesTier | null;
  /** Distinct dues_payments.category values for this user/year. */
  paidCategories?: string[];
}

const CATEGORY_LABELS: Record<string, string> = {
  base_dues: "Camp dues",
  rv_dues: "RV hookup",
  donation: "Donation to Big Imagination Foundation",
  other: "Processing fee",
};

const KNOWN_CATEGORIES = new Set(Object.keys(CATEGORY_LABELS));

const getPostPaymentMessages = (tierId: DuesTier | null): { body: string; alert: string } => {
  switch (tierId) {
    case "base":
      return {
        body: "Your Base Camp investment is complete.",
        alert: "You're all set — see you on the playa!",
      };
    case "standard":
      return {
        body: "Your Fair Share investment is complete.",
        alert: "You just covered your full share. Camp runs because of members like you.",
      };
    case "supporter":
      return {
        body: "Your All In investment is complete.",
        alert:
          "Thank you — the extras you're helping fund (sound, shade, and infrastructure) are what make camp feel full.",
      };
    case "patron":
      return {
        body: "Your Full Send investment is complete.",
        alert: "Thank you — you're directly carrying part of the communal load.",
      };
    default:
      return {
        body: "Your camp investment has been recorded.",
        alert: "Thank you for supporting camp!",
      };
  }
};

function labelForCategory(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

function rvCallout(categories: string[]): string | null {
  return categories.includes("rv_dues") ? "Your RV 30A hookup fee is paid — you've got a powered site reserved." : null;
}

export const PayDuesSuccess = ({ tierId, paidCategories = [] }: PayDuesSuccessProps): JSX.Element => {
  const { body, alert } = getPostPaymentMessages(tierId);

  // Dedupe at the UI boundary — the hook dedupes, but the prop is callable with raw arrays too.
  const uniqueCategories = [...new Set(paidCategories)];

  // Display order: known categories first (in label order), then any unknowns sorted alphabetically.
  const knownCategories = Object.keys(CATEGORY_LABELS).filter((c) => uniqueCategories.includes(c));
  const unknownCategories = uniqueCategories.filter((c) => !KNOWN_CATEGORIES.has(c)).sort();
  const orderedCategories = [...knownCategories, ...unknownCategories];

  const rvMessage = rvCallout(uniqueCategories);

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-8 text-center">
      <div className="flex justify-center">
        <div className="relative">
          <CheckCircle className="h-16 w-16 text-success" aria-hidden="true" />
          <PartyPopper className="absolute -top-2 -right-3 h-6 w-6 text-warning" aria-hidden="true" />
        </div>
      </div>

      <div className="space-y-2">
        <h1 className="font-bold text-3xl">Payment received!</h1>
        <p className="text-base-content/70 text-lg">{body}</p>
      </div>

      <div className="alert alert-success mx-auto max-w-md">
        <CheckCircle className="h-5 w-5" aria-hidden="true" />
        <span>{alert}</span>
      </div>

      {rvMessage && (
        <div className="alert alert-info mx-auto max-w-md">
          <CheckCircle className="h-5 w-5" aria-hidden="true" />
          <span>{rvMessage}</span>
        </div>
      )}

      {orderedCategories.length > 0 && (
        <div className="mx-auto max-w-md text-left">
          <p className="mb-2 text-base-content/60 text-sm">This payment covered:</p>
          <ul className="space-y-1">
            {orderedCategories.map((category) => (
              <li key={category} className="flex items-center gap-2 text-base-content/80">
                <CheckCircle className="h-4 w-4 text-success" aria-hidden="true" />
                <span>{labelForCategory(category)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex justify-center gap-3 pt-2">
        <Link href="/member" className="btn btn-primary">
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
};
