import type { LucideIcon } from "lucide-react";
import { AlertTriangle, DollarSign, FileText } from "lucide-react";

export interface NeedsAttentionTile {
  icon: LucideIcon;
  iconColor: "error" | "info" | "warning";
  title: string;
  href: string;
}

interface Counts {
  hasPaidDues: boolean;
  unsignedDocsCount: number;
  mandatoryWithoutRsvpCount: number;
}

/**
 * Build the list of "needs attention" tiles for the member dashboard.
 * Order is fixed (dues → docs → meetings) so the UI is stable across renders.
 */
export function selectNeedsAttentionTiles({
  hasPaidDues,
  unsignedDocsCount,
  mandatoryWithoutRsvpCount,
}: Counts): NeedsAttentionTile[] {
  const tiles: NeedsAttentionTile[] = [];

  if (!hasPaidDues) {
    tiles.push({ icon: DollarSign, iconColor: "error", title: "Dues unpaid", href: "/member/pay-dues" });
  }
  if (unsignedDocsCount > 0) {
    const plural = unsignedDocsCount > 1;
    tiles.push({
      icon: FileText,
      iconColor: "info",
      title: `${unsignedDocsCount} document${plural ? "s" : ""} need${plural ? "" : "s"} signing`,
      href: "/member/documents",
    });
  }
  if (mandatoryWithoutRsvpCount > 0) {
    const plural = mandatoryWithoutRsvpCount > 1;
    tiles.push({
      icon: AlertTriangle,
      iconColor: "warning",
      title: `${mandatoryWithoutRsvpCount} meeting${plural ? "s" : ""} need${plural ? "" : "s"} RSVP`,
      href: "/member/meetings",
    });
  }
  return tiles;
}
