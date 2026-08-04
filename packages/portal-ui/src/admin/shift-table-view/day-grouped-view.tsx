"use client";

import { useMemo } from "react";

import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import { Trash2 } from "lucide-react";

import { DEFAULT_ROLE_LABELS } from "./shift-roles";
import { StatusBadge } from "./status-badge";
import type { Shift, ShiftRoleOption } from "./types";

export function DayGroupedView({
  shifts,
  onDeleteShift,
  roleLabels = DEFAULT_ROLE_LABELS,
}: {
  shifts: Shift[];
  onDeleteShift?: (shiftId: string) => void;
  roleLabels?: ShiftRoleOption[];
}) {
  // Group by date, then by shift type within each date
  const grouped = useMemo(() => {
    const byDate = new Map<string, Shift[]>();
    for (const s of shifts) {
      const list = byDate.get(s.shift_date) || [];
      list.push(s);
      byDate.set(s.shift_date, list);
    }
    // Sort dates ascending
    const sortedDates = [...byDate.keys()].sort();
    return sortedDates.map((date) => {
      const dayShifts = byDate.get(date) || [];
      // Group by shift type
      const byType = new Map<string, Shift[]>();
      for (const s of dayShifts) {
        const list = byType.get(s.shift_type_name) || [];
        list.push(s);
        byType.set(s.shift_type_name, list);
      }
      // Sort types alphabetically
      const sortedTypes = [...byType.keys()].sort();
      return {
        date,
        types: sortedTypes.map((typeName) => ({
          name: typeName,
          shifts: (byType.get(typeName) || []).sort((a, b) => a.start_time.localeCompare(b.start_time)),
        })),
        totalSlots: dayShifts.reduce((sum, s) => sum + s.max_slots, 0),
        totalFilled: dayShifts.reduce((sum, s) => sum + s.signups.length, 0),
      };
    });
  }, [shifts]);

  if (grouped.length === 0) {
    return <p className="py-8 text-center text-base-content/60">No shifts match the current filters.</p>;
  }

  return (
    <div className="space-y-6">
      {grouped.map((day) => (
        <div key={day.date} className="rounded-box border border-base-300">
          {/* Day header */}
          <div className="flex items-center justify-between border-base-300 border-b bg-base-200 px-4 py-3">
            <h3 className="font-bold">{format(parseISO(day.date), "EEEE, MMMM d")}</h3>
            <span className="text-base-content/60 text-sm">
              {day.totalFilled}/{day.totalSlots} slots filled
            </span>
          </div>

          {/* Shift type sections */}
          <div className="divide-y divide-base-200">
            {day.types.map((type) => (
              <div key={type.name} className="px-4 py-3">
                <div className="mb-2 flex items-center gap-2">
                  <h4 className="font-semibold text-sm">{type.name}</h4>
                  <span className="text-base-content/50 text-xs">
                    {type.shifts.length} shift{type.shifts.length !== 1 ? "s" : ""}
                  </span>
                </div>

                <div className="space-y-2">
                  {type.shifts.map((shift) => {
                    return (
                      <div key={shift.id} className="rounded-lg bg-base-200/50 px-3 py-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs">
                              {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}
                            </span>
                            <StatusBadge count={shift.signups.length} max={shift.max_slots} />
                            <span className="text-base-content/60 text-xs">
                              {shift.signups.length}/{shift.max_slots}
                            </span>
                          </div>
                          {onDeleteShift && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="text-error"
                              onClick={() => onDeleteShift(shift.id)}
                              title="Delete shift"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>

                        {shift.signups.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {shift.signups.map((s) => {
                              const roleEntry = roleLabels.find((r) => r.value === s.role);
                              const roleLabel = s.role && s.role !== "volunteer" ? roleEntry?.label : null;
                              const isLead = roleEntry?.isLead ?? s.role === "lead";
                              return (
                                <span
                                  key={s.id}
                                  className={`badge badge-sm ${isLead ? "badge-primary" : "badge-ghost"}`}
                                  title={roleLabel ? `${s.member_name} (${roleLabel})` : s.member_name}
                                >
                                  {s.member_name.split(" ")[0]}
                                  {roleLabel && <span className="ml-0.5 text-[10px] opacity-70">({roleLabel})</span>}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {shift.notes && <p className="mt-1 text-base-content/50 text-xs">{shift.notes}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
