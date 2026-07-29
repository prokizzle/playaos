"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
export type SapStatus = "allocated" | "needs" | "not_needed";

export interface SapGridMember {
  id: string;
  name: string;
  email: string | null;
  buildArrivalDate: string | null;
  sapStatus: SapStatus;
  sapArrivalDate: string | null;
  vehicleDescription: string | null;
}

interface SapArrivalGridProps {
  members: SapGridMember[];
  dates: string[];
}

type SapFilter = "all" | "allocated" | "needs";

const STATUS_BADGE: Record<SapStatus, { label: string; className: string }> = {
  allocated: { label: "SAP", className: "badge badge-success badge-sm" },
  needs: { label: "Needs SAP", className: "badge badge-error badge-sm" },
  not_needed: { label: "N/A", className: "badge badge-ghost badge-sm" },
};

function formatShortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function formatDayOnly(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
}

export function SapArrivalGrid({ members, dates }: SapArrivalGridProps) {
  const [filter, setFilter] = useState<SapFilter>("all");

  const filtered = members.filter((m) => {
    if (filter === "all") return true;
    if (filter === "allocated") return m.sapStatus === "allocated";
    if (filter === "needs") return m.sapStatus === "needs";
    return true;
  });

  // Compute daily totals
  const dailyTotals = dates.map((date) => {
    let present = 0;
    let withSap = 0;
    for (const m of filtered) {
      const arrival = m.sapArrivalDate || m.buildArrivalDate;
      if (arrival && arrival <= date) {
        present++;
        if (m.sapStatus === "allocated") withSap++;
      }
    }
    return { present, withSap };
  });

  const allocatedCount = members.filter((m) => m.sapStatus === "allocated").length;
  const needsCount = members.filter((m) => m.sapStatus === "needs").length;

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-sm">Filter:</span>
        <div className="join">
          <Button
            variant="ghost"
            size="sm"
            className={`join-item ${filter === "all" ? "btn-active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All ({members.length})
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={`join-item ${filter === "allocated" ? "btn-active" : ""}`}
            onClick={() => setFilter("allocated")}
          >
            SAP Holders ({allocatedCount})
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className={`join-item ${filter === "needs" ? "btn-active" : ""}`}
            onClick={() => setFilter("needs")}
          >
            Needs SAP ({needsCount})
          </Button>
        </div>
      </div>

      {/* Grid */}
      <div className="overflow-x-auto rounded-lg border border-base-300">
        <table className="table-sm table">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-base-200">Member</th>
              <th className="bg-base-200">Status</th>
              {dates.map((date) => (
                <th key={date} className="bg-base-200 text-center">
                  <div className="text-xs">{formatDayOnly(date)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={2 + dates.length} className="py-8 text-center text-base-content/60">
                  No members match the current filter
                </td>
              </tr>
            ) : (
              filtered.map((member) => {
                const arrival = member.sapArrivalDate || member.buildArrivalDate;
                const badge = STATUS_BADGE[member.sapStatus];
                return (
                  <tr key={member.id}>
                    <td className="sticky left-0 z-10 bg-base-100">
                      <div className="font-medium text-sm">{member.name}</div>
                      {member.vehicleDescription && (
                        <div className="text-base-content/50 text-xs">{member.vehicleDescription}</div>
                      )}
                    </td>
                    <td>
                      <span className={badge.className}>{badge.label}</span>
                    </td>
                    {dates.map((date) => {
                      const isPresent = arrival != null && arrival <= date;
                      const isArrivalDay = arrival === date;
                      return (
                        <td key={date} className="text-center">
                          {isPresent ? (
                            <span
                              className={`inline-block h-4 w-4 rounded-full ${
                                isArrivalDay
                                  ? "bg-primary ring-2 ring-primary/30"
                                  : member.sapStatus === "allocated"
                                    ? "bg-success/60"
                                    : member.sapStatus === "needs"
                                      ? "bg-error/40"
                                      : "bg-base-content/20"
                              }`}
                              title={
                                isArrivalDay
                                  ? `Arrives ${formatShortDate(date)}`
                                  : `Present since ${arrival ? formatShortDate(arrival) : "unknown"}`
                              }
                            />
                          ) : (
                            <span className="inline-block h-4 w-4" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {/* Totals row */}
          {filtered.length > 0 && (
            <tfoot>
              <tr className="border-base-300 border-t-2 bg-base-200">
                <td className="sticky left-0 z-10 bg-base-200 font-semibold text-sm">Daily Total</td>
                <td />
                {dailyTotals.map((totals, i) => (
                  <td key={dates[i]} className="text-center">
                    <div className="font-bold text-sm">{totals.present}</div>
                    <div className="text-success text-xs">{totals.withSap} SAP</div>
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-base-content/60 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full bg-primary ring-2 ring-primary/30" />
          Arrival day
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full bg-success/60" />
          Present (SAP holder)
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full bg-error/40" />
          Present (needs SAP)
        </div>
      </div>
    </div>
  );
}
