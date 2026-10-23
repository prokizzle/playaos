"use client";

import { useState } from "react";

import {
  Bike,
  Calendar,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Gift,
  PartyPopper,
  ShowerHead,
  Tent,
  Trophy,
  Utensils,
  Zap,
} from "lucide-react";

import type { CmsCampInfo } from "@/lib/cms";
import {
  CAMP_AMENITIES,
  CAMP_EVENTS,
  CAMP_OVERVIEW,
  DUES_INFO,
  DUES_TIERS,
  formatCurrency,
  SHIFT_EXPECTATIONS,
} from "@/lib/content";

interface CampInfoSectionProps {
  cms?: CmsCampInfo | null;
}

export function CampInfoSection({ cms }: CampInfoSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const overview = {
    tagline: cms?.campOverview?.tagline ?? CAMP_OVERVIEW.tagline,
    description: cms?.campOverview?.description ?? CAMP_OVERVIEW.description,
  };

  const events =
    cms?.campEvents && cms.campEvents.length > 0
      ? cms.campEvents.map((e) => ({ name: e.name, day: e.day, description: e.description ?? "" }))
      : [...CAMP_EVENTS];

  const shifts = {
    summary: cms?.shiftExpectations?.summary ?? SHIFT_EXPECTATIONS.summary,
    requirements:
      cms?.shiftExpectations?.requirements && cms.shiftExpectations.requirements.length > 0
        ? cms.shiftExpectations.requirements.map((r) => ({
            name: r.name,
            duration: r.duration ?? "",
            description: r.description ?? "",
          }))
        : [...SHIFT_EXPECTATIONS.requirements],
  };

  const amenities =
    cms?.campAmenities && cms.campAmenities.length > 0
      ? cms.campAmenities.map((a) => ({ name: a.name, icon: a.icon ?? "trophy" }))
      : [...CAMP_AMENITIES];

  const tiers =
    cms?.duesTiers && cms.duesTiers.length > 0
      ? cms.duesTiers.map((t) => ({
          id: t.tierId,
          name: t.name,
          amount: t.amount,
          guideline: t.guideline ?? "",
          description: t.description ?? "",
        }))
      : [...DUES_TIERS];

  const duesInfo = {
    minAmount: cms?.duesInfo?.minAmount ?? DUES_INFO.minAmount,
    maxAmount: cms?.duesInfo?.maxAmount ?? DUES_INFO.maxAmount,
    nonprofitNote: cms?.duesInfo?.nonprofitNote ?? DUES_INFO.nonprofitNote,
    scholarshipNote: cms?.duesInfo?.scholarshipNote ?? DUES_INFO.scholarshipNote,
  };

  return (
    <div className="rounded-lg border border-base-300 bg-base-100">
      {/* Always visible header */}
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-between p-4 text-left hover:bg-base-200/50"
      >
        <div>
          <h2 className="font-semibold text-lg">What You're Signing Up For</h2>
          <p className="text-base-content/60 text-sm">Learn about camp life, expectations, and camp investment</p>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-5 w-5 text-base-content/60" />
        ) : (
          <ChevronDown className="h-5 w-5 text-base-content/60" />
        )}
      </button>

      {/* Expandable content */}
      {isExpanded && (
        <div className="space-y-6 border-base-300 border-t p-4">
          {/* Camp Overview */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <PartyPopper className="h-4 w-4 text-primary" />
              Who We Are
            </h3>
            <p className="text-base-content/80 text-sm">{overview.tagline}</p>
            <p className="mt-2 text-base-content/60 text-sm">{overview.description}</p>
          </section>

          {/* Key Events */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Calendar className="h-4 w-4 text-primary" />
              Key Events
            </h3>
            <ul className="space-y-2">
              {events.map((event) => (
                <li key={event.name} className="text-sm">
                  <span className="font-medium">{event.day}:</span>{" "}
                  <span className="text-base-content/80">{event.name}</span>
                  <span className="text-base-content/60"> — {event.description}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Shift Expectations */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Utensils className="h-4 w-4 text-primary" />
              What We Ask of You
            </h3>
            <p className="mb-2 text-base-content/60 text-sm">{shifts.summary}</p>
            <ul className="space-y-1.5">
              {shifts.requirements.map((req) => (
                <li key={req.name} className="flex items-start gap-2 text-sm">
                  <span className="text-success">✓</span>
                  <span>
                    <span className="font-medium">{req.name}</span>
                    <span className="text-base-content/60"> ({req.duration})</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Amenities */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Tent className="h-4 w-4 text-primary" />
              What We Provide
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {amenities.slice(0, 6).map((amenity) => (
                <div key={amenity.name} className="flex items-center gap-2 text-base-content/80 text-sm">
                  <AmenityIcon name={amenity.icon} />
                  <span>{amenity.name}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-base-content/60 text-xs">
              ...and more! Full power grid, storage, refrigerated kitchen, etc.
            </p>
          </section>

          {/* Dues Overview */}
          <section className="rounded-lg bg-base-200/50 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <CreditCard className="h-4 w-4 text-primary" />
              Camp Investment
            </h3>
            <p className="mb-3 text-base-content/80 text-sm">
              Sliding scale from {formatCurrency(duesInfo.minAmount)} to {formatCurrency(duesInfo.maxAmount)}. We
              believe in making Burning Man accessible — pay what you honestly can.
            </p>

            <div className="space-y-2">
              {tiers.map((tier) => (
                <div key={tier.id} className="flex items-center justify-between text-sm">
                  <span className="text-base-content/60">{tier.guideline}</span>
                  <span className="font-medium">{formatCurrency(tier.amount)}</span>
                </div>
              ))}
            </div>

            <p className="mt-3 text-base-content/60 text-xs">{duesInfo.nonprofitNote}</p>

            <div className="mt-3 rounded border border-info/30 bg-info/10 p-2">
              <p className="text-info text-xs">
                <strong>Need help?</strong> {duesInfo.scholarshipNote}
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function AmenityIcon({ name }: { name: string }) {
  const className = "h-4 w-4 text-base-content/40";
  switch (name) {
    case "zap":
      return <Zap className={className} />;
    case "shower-head":
      return <ShowerHead className={className} />;
    case "tent":
      return <Tent className={className} />;
    case "gift":
      return <Gift className={className} />;
    case "bike":
      return <Bike className={className} />;
    default:
      return <Trophy className={className} />;
  }
}
