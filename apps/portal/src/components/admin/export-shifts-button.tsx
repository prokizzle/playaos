"use client";

import { useState } from "react";

import { Download } from "lucide-react";

interface ShiftSignup {
  id: string;
  member_name: string;
  status: string;
  role?: string;
}

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: ShiftSignup[];
  notes?: string;
}

interface ExportShiftsButtonProps {
  shifts: Shift[];
  /** Configurable roles from shift_roles; when provided, used for labels and lead detection. */
  shiftRoles?: { value: string; label: string; isLead?: boolean }[];
}

/**
 * Exports shifts data to CSV format for Google Sheets import
 */
export function ExportShiftsButton({ shifts, shiftRoles }: ExportShiftsButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  const leadSlugs = getLeadRoleSlugs(shiftRoles);
  const formatRoleLabel = (role: string) =>
    shiftRoles ? (shiftRoles.find((r) => r.value === role)?.label ?? role) : formatRoleFallback(role);

  function exportToCSV() {
    setIsExporting(true);

    // Create CSV header
    const headers = [
      "Date",
      "Shift Type",
      "Start Time",
      "End Time",
      "Max Slots",
      "Filled",
      "Coverage",
      "Signups",
      "Lead",
      "Notes",
    ];

    // Create CSV rows
    const rows = shifts.map((shift) => {
      const leadSignup = shift.signups.find((s) => s.role && leadSlugs.includes(s.role));
      const signupNames = shift.signups.map((s) => {
        const roleLabel = s.role && s.role !== "volunteer" ? ` (${formatRoleLabel(s.role)})` : "";
        return `${s.member_name}${roleLabel}`;
      });
      const coverage =
        shift.signups.length >= shift.max_slots ? "Full" : `${shift.max_slots - shift.signups.length} needed`;

      return [
        shift.shift_date,
        shift.shift_type_name,
        shift.start_time?.slice(0, 5) || "",
        shift.end_time?.slice(0, 5) || "",
        shift.max_slots.toString(),
        shift.signups.length.toString(),
        coverage,
        signupNames.join("; "),
        leadSignup?.member_name || "None",
        shift.notes || "",
      ];
    });

    // Escape CSV values
    function escapeCSV(value: string): string {
      if (value.includes(",") || value.includes('"') || value.includes("\n")) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    }

    // Build CSV content
    const csvContent = [headers.map(escapeCSV).join(","), ...rows.map((row) => row.map(escapeCSV).join(","))].join(
      "\n",
    );

    // Create and trigger download
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shifts-export-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setIsExporting(false);
  }

  return (
    <button
      type="button"
      className="btn btn-outline gap-1"
      onClick={exportToCSV}
      disabled={isExporting || shifts.length === 0}
    >
      {isExporting ? <span className="loading loading-spinner loading-sm" /> : <Download className="h-4 w-4" />}
      Export CSV
    </button>
  );
}

export function getLeadRoleSlugs(shiftRoles?: { value: string; label: string; isLead?: boolean }[]): string[] {
  const configuredLeadSlugs = shiftRoles?.filter((r) => r.isLead).map((r) => r.value) ?? [];
  return configuredLeadSlugs.length > 0 ? configuredLeadSlugs : ["lead", "responsible_adult"];
}

function formatRoleFallback(role: string): string {
  switch (role) {
    case "lead":
      return "Lead";
    case "grill_master":
      return "Grill Master";
    case "batter_maker":
      return "Batter Maker";
    case "fluffer":
      return "Fluffer";
    case "responsible_adult":
      return "Lead";
    case "water":
      return "Water";
    case "pump_trucks":
      return "Pump Trucks";
    case "placement":
      return "Placement";
    case "power_hookup":
      return "Power Hookup";
    case "burn_barrel":
      return "Burn Barrel";
    case "compost_recycling":
      return "Compost/Recycling";
    default:
      return role;
  }
}
