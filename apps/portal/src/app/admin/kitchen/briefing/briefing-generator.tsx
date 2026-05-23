"use client";

import { useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";

import { generateBriefingAction } from "./actions";

interface BriefingGeneratorProps {
  dates: string[];
  menuByDate: Record<string, { date: string; meal_type: string; name: string; description: string | null }[]>;
  headcountByDate: Record<
    string,
    {
      date_value: string | null;
      total_present: number | null;
      vegans: number | null;
      vegetarians: number | null;
      gluten_free: number | null;
      dairy_free: number | null;
      nut_allergies: number | null;
    }
  >;
}

export function BriefingGenerator({ dates, menuByDate, headcountByDate }: BriefingGeneratorProps) {
  const [selectedDate, setSelectedDate] = useState(dates[0] || "");
  const [briefing, setBriefing] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleGenerate() {
    if (!selectedDate) return;

    setIsLoading(true);
    setBriefing(null);

    try {
      const menuItems = menuByDate[selectedDate] || [];
      const headcount = headcountByDate[selectedDate];

      const result = await generateBriefingAction({
        date: selectedDate,
        menuItems: menuItems.map((m) => ({
          meal_type: m.meal_type,
          name: m.name,
          description: m.description,
        })),
        headcount: {
          total_present: headcount?.total_present ?? 0,
          vegans: headcount?.vegans ?? 0,
          vegetarians: headcount?.vegetarians ?? 0,
          gluten_free: headcount?.gluten_free ?? 0,
          dairy_free: headcount?.dairy_free ?? 0,
          nut_allergies: headcount?.nut_allergies ?? 0,
        },
      });

      if (result.success) {
        setBriefing(result.data);
      } else {
        setBriefing(`Failed to generate briefing: ${result.error}`);
      }
    } catch (error) {
      logError(error, { action: "generateBriefing" });
      setBriefing("Failed to generate briefing. Please check that the ANTHROPIC_API_KEY is configured.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCopy() {
    if (briefing) {
      await navigator.clipboard.writeText(briefing);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="space-y-6">
      {/* Date Selector */}
      <div className="flex items-end gap-4">
        <fieldset className="fieldset flex-1">
          <label className="fieldset-legend" htmlFor="briefing-date">
            Select Date
          </label>
          <select
            id="briefing-date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="select select-bordered w-full bg-base-200"
          >
            {dates.length === 0 ? (
              <option value="">No menu items scheduled</option>
            ) : (
              dates.map((date) => (
                <option key={date} value={date}>
                  {new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}
                  {" — "}
                  {(menuByDate[date] || []).map((m) => m.meal_type).join(", ")}
                </option>
              ))
            )}
          </select>
        </fieldset>

        <button
          type="button"
          className="btn btn-primary"
          onClick={handleGenerate}
          disabled={isLoading || !selectedDate}
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Generating...
            </>
          ) : (
            <>
              <Sparkles className="mr-2 h-4 w-4" />
              Generate Briefing
            </>
          )}
        </button>
      </div>

      {/* Preview current data */}
      {selectedDate && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg bg-base-200 p-4">
            <h3 className="mb-2 font-medium">Menu Items</h3>
            <ul className="space-y-1 text-sm">
              {(menuByDate[selectedDate] || []).map((m) => (
                <li key={`${m.date}-${m.meal_type}-${m.name}`}>
                  <span className="badge badge-sm badge-ghost mr-2">{m.meal_type}</span>
                  {m.name}
                </li>
              ))}
              {(menuByDate[selectedDate] || []).length === 0 && (
                <li className="text-base-content/60">No menu items for this date</li>
              )}
            </ul>
          </div>

          <div className="rounded-lg bg-base-200 p-4">
            <h3 className="mb-2 font-medium">Headcount</h3>
            {headcountByDate[selectedDate] ? (
              <ul className="space-y-1 text-sm">
                <li>Total: {headcountByDate[selectedDate].total_present}</li>
                <li>Vegan: {headcountByDate[selectedDate].vegans}</li>
                <li>Vegetarian: {headcountByDate[selectedDate].vegetarians}</li>
                <li>Gluten-free: {headcountByDate[selectedDate].gluten_free}</li>
                <li>Dairy-free: {headcountByDate[selectedDate].dairy_free}</li>
                <li>Nut allergies: {headcountByDate[selectedDate].nut_allergies}</li>
              </ul>
            ) : (
              <p className="text-base-content/60 text-sm">No headcount data</p>
            )}
          </div>
        </div>
      )}

      {/* Generated Briefing */}
      {briefing && (
        <div className="relative">
          <div className="absolute top-2 right-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleCopy}>
              {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <div className="prose prose-sm max-w-none rounded-lg bg-base-200 p-6">
            <pre className="whitespace-pre-wrap font-sans">{briefing}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
