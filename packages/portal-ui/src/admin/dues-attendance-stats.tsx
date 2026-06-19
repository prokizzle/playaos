import type { AttendanceSegment, AttendanceSegmentKey } from "@playa-os/portal-data/queries/dues-attendance-segments";
import { StatCard, type StatCardProps } from "@playaos/ui-kit";
import { UserCheck, UserMinus, Users, UserX } from "lucide-react";

// Static per-segment presentation (icon + StatCard variant). Variants are static
// strings so Tailwind's scanner keeps the classes the StatCard maps them to.
const SEGMENT_PRESENTATION: Record<
  AttendanceSegmentKey,
  { icon: StatCardProps["icon"]; variant: NonNullable<StatCardProps["variant"]> }
> = {
  attending: { icon: UserCheck, variant: "success" },
  undecided: { icon: Users, variant: "warning" },
  no_response: { icon: UserMinus, variant: "default" },
  not_attending: { icon: UserX, variant: "default" },
};

interface DuesAttendanceStatsProps {
  segments: AttendanceSegment[];
}

/**
 * Dues metrics broken down by member attendance response (PLA-792 Slice 1).
 * One stat card per segment: member count, base-dues payment rate, and dues
 * collected for that segment.
 */
export function DuesAttendanceStats({ segments }: DuesAttendanceStatsProps) {
  return (
    <section aria-label="Dues by attendance" className="space-y-3">
      <h2 className="font-semibold text-lg">Dues by Attendance</h2>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {segments.map((segment) => {
          const { icon, variant } = SEGMENT_PRESENTATION[segment.key];
          return (
            <StatCard
              key={segment.key}
              icon={icon}
              label={segment.label}
              value={`${segment.memberCount}`}
              sub={`${segment.paidBaseDues} paid base (${segment.paymentRate}%) · $${segment.totalCollected.toLocaleString()}`}
              variant={variant}
            />
          );
        })}
      </div>
    </section>
  );
}
