"use client";

import { useState } from "react";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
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

import { RichText } from "@/components/storyblok-richtext";
import {
  APPLY_SIGNUP_DEFAULTS,
  type ApplySignupBlok,
  blokText,
  getAmenities,
  getEvents,
  getShifts,
  getTiers,
} from "@/lib/storyblok/apply-signup";
import { blokRichText } from "@/lib/storyblok/richtext";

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

export function SignupCampInfo({ blok }: { blok: ApplySignupBlok }) {
  const [isExpanded, setIsExpanded] = useState(false);

  const d = APPLY_SIGNUP_DEFAULTS.camp_info;
  const headerTitle = blokText(blok, "header_title", d.header_title);
  const headerSubtitle = blokText(blok, "header_subtitle", d.header_subtitle);
  const overviewTitle = blokText(blok, "overview_title", d.overview_title);
  const overviewTagline = blokText(blok, "overview_tagline", d.overview_tagline);
  const overviewDescriptionHtml = blokRichText(blok, "overview_description", d.overview_description);
  const eventsTitle = blokText(blok, "events_title", d.events_title);
  const shiftsTitle = blokText(blok, "shifts_title", d.shifts_title);
  const shiftsSummaryHtml = blokRichText(blok, "shifts_summary", d.shifts_summary);
  const amenitiesTitle = blokText(blok, "amenities_title", d.amenities_title);
  const amenitiesFooter = blokText(blok, "amenities_footer", d.amenities_footer);
  const duesTitle = blokText(blok, "dues_title", d.dues_title);
  const duesBodyHtml = blokRichText(blok, "dues_body", d.dues_body);
  const nonprofitNoteHtml = blokRichText(blok, "nonprofit_note", d.nonprofit_note);
  const scholarshipNoteHtml = blokRichText(blok, "scholarship_note", d.scholarship_note);

  const events = getEvents(blok);
  const shifts = getShifts(blok);
  const amenities = getAmenities(blok);
  const tiers = getTiers(blok);

  return (
    <div className="rounded-lg border border-base-300 bg-base-100" {...storyblokEditable(blok as SbBlokData)}>
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-between p-4 text-left hover:bg-base-200/50"
      >
        <div>
          <h2 className="font-semibold text-lg">{headerTitle}</h2>
          <p className="text-base-content/60 text-sm">{headerSubtitle}</p>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-5 w-5 text-base-content/60" />
        ) : (
          <ChevronDown className="h-5 w-5 text-base-content/60" />
        )}
      </button>

      {isExpanded && (
        <div className="space-y-6 border-base-300 border-t p-4">
          {/* Camp Overview */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <PartyPopper className="h-4 w-4 text-primary" />
              {overviewTitle}
            </h3>
            <p className="text-base-content/80 text-sm">{overviewTagline}</p>
            <RichText html={overviewDescriptionHtml} className="mt-2 text-base-content/60 text-sm" />
          </section>

          {/* Key Events */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Calendar className="h-4 w-4 text-primary" />
              {eventsTitle}
            </h3>
            <ul className="space-y-2">
              {events.map((event, i) => (
                <li key={event._uid ?? i} className="text-sm">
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
              {shiftsTitle}
            </h3>
            <RichText html={shiftsSummaryHtml} className="mb-2 text-base-content/60 text-sm" />
            <ul className="space-y-1.5">
              {shifts.map((shift, i) => (
                <li key={shift._uid ?? i} className="flex items-start gap-2 text-sm">
                  <span className="text-success">✓</span>
                  <span>
                    <span className="font-medium">{shift.name}</span>
                    <span className="text-base-content/60"> ({shift.duration})</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Amenities */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Tent className="h-4 w-4 text-primary" />
              {amenitiesTitle}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {amenities.map((amenity, i) => (
                <div key={amenity._uid ?? i} className="flex items-center gap-2 text-base-content/80 text-sm">
                  <AmenityIcon name={amenity.icon} />
                  <span>{amenity.name}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-base-content/60 text-xs">{amenitiesFooter}</p>
          </section>

          {/* Dues Overview */}
          <section className="rounded-lg bg-base-200/50 p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <CreditCard className="h-4 w-4 text-primary" />
              {duesTitle}
            </h3>
            <RichText html={duesBodyHtml} className="mb-3 text-base-content/80 text-sm" />
            <div className="space-y-2">
              {tiers.map((tier, i) => (
                <div key={tier._uid ?? i} className="flex items-center justify-between text-sm">
                  <span className="text-base-content/60">{tier.guideline}</span>
                  <span className="font-medium">{tier.amount}</span>
                </div>
              ))}
            </div>
            <RichText html={nonprofitNoteHtml} className="mt-3 text-base-content/60 text-xs" />
            <div className="mt-3 rounded border border-info/30 bg-info/10 p-2">
              <div className="text-info text-xs">
                <strong>Need help?</strong> <RichText html={scholarshipNoteHtml} className="inline text-info text-xs" />
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
